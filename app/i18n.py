"""
Server-side languages (Traditional Chinese, English).

The server's own texts are written in Traditional Chinese. app/i18n_en.json maps each one
(with {0} {1} … where values are filled in) to English. Responses are translated on the way
out, for people using the English interface:
  - error messages (detail / validation messages) of every API response,
  - a short list of fields that only ever hold texts the server wrote (notification text,
    problem descriptions, role names, sync log labels …), never what people typed.
Text with values filled in is recognised by pattern: “「主機房」落後基準線 5 天…” →
““主機房” is 5 days behind its baseline…”. People's own content is left as it is.

tr(zh, *args) translates one text for code that builds output itself (Excel, Teams).
Counts: an English value can choose a form by a number, '{0} {0|day|days}' → '1 day' / '3 days'
(the singular when value 0 is 1); the same syntax as _t() in the web pages (assets/js/i18n.js).
The language of a request: the X-Lang header the web pages send, else the account's language.
"""
import contextvars
import json
import re
from pathlib import Path
from typing import Optional

LANG = contextvars.ContextVar("tt_lang", default="zh-TW")
_EN = json.loads(Path(__file__).with_name("i18n_en.json").read_text(encoding="utf-8"))
_HAN = re.compile(r"[一-鿿]")
_PH = re.compile(r"\{(\d+)\}")
_PL = re.compile(r"\{(\d+)\|([^|{}]*)\|([^{}]*)\}")


def _one(v) -> bool:
    try:
        return abs(float(str(v).replace(",", "").strip())) == 1
    except ValueError:
        return False


def _fill(s: str, vals) -> str:
    """{n|one|other} by the count, then {n}; vals: a list (tr) or a dict of str keys (translate)."""
    if isinstance(vals, (list, tuple)):
        vals = {str(i): v for i, v in enumerate(vals)}
    s = _PL.sub(lambda m: (m.group(2) if _one(vals[m.group(1)]) else m.group(3)) if m.group(1) in vals else m.group(0), s)
    return _PH.sub(lambda m: str(vals[m.group(1)]) if m.group(1) in vals else m.group(0), s)


def _patterns():
    out = []
    for zh, en in _EN.items():
        if not _PH.search(zh):
            continue
        literal = _PH.sub("", zh)
        if not _HAN.search(literal) and literal != "「」":   # “{0} {1}” would match anything; “「{0}」{1}” is a quoted name and a text
            continue
        seen, rx = set(), ""
        for part in re.split(r"(\{\d+\})", zh):
            m = _PH.fullmatch(part)
            if m:
                g = m.group(1)
                rx += f"(?P=a{g})" if g in seen else f"(?P<a{g}>.*?)"
                seen.add(g)
            else:
                rx += re.escape(part)
        out.append((len(literal), re.compile("^" + rx + "$", re.S), en, zh))
    out.sort(key=lambda x: -x[0])               # the most specific first
    return out


_PATTERNS = _patterns()


def lang() -> str:
    return LANG.get()


def carry(fn):
    """fn for an executor thread (run_in_executor does not carry context variables), run in this request's language."""
    ctx = contextvars.copy_context()
    return lambda *a, **k: ctx.run(fn, *a, **k)


# added to the AI's instructions for a person using the English interface (the prompts themselves are Chinese)
ANSWER_EN = ("\n\nAnswer in English: write all of your text in English, including headings, table headers and the text values "
             "inside any JSON. Keep JSON keys, item codes, account names, dates and the listed option values exactly as given.")


async def person_lang(db, uid) -> str:
    """A person's interface language (their own choice, else the site default) for work done outside a request."""
    try:
        if uid is not None:
            cur = await db.execute("SELECT lang FROM users WHERE id = ?", (uid,))
            r = await cur.fetchone()
            if r and r[0] in ("zh-TW", "en"):
                return r[0]
        cur = await db.execute("SELECT value FROM settings WHERE key = 'language'")
        r = await cur.fetchone()
        return "en" if r and json.loads(r[0]) == "en" else "zh-TW"
    except Exception:  # noqa: BLE001 — a table from an older version: Chinese, as before
        return "zh-TW"


def answer_lang(lang: Optional[str] = None) -> str:
    """The line that makes the AI answer in the reader's language ('' for Chinese: the prompts already ask for it)."""
    return ANSWER_EN if (lang or LANG.get()) == "en" else ""


def tr(zh: str, *args, lang: Optional[str] = None) -> str:
    """One known text in the current (or given) language, with {0} {1} … filled in."""
    s = _EN.get(zh, zh) if (lang or LANG.get()) == "en" else zh
    return _fill(s, args) if args else s


# the patterns whose values are lists of clauses joined with '，' (each clause is translated on its own)
SPLIT_VALUES = {"「{0}」今日摘要：{1}"}


def translate(text, lang: Optional[str] = None, depth: int = 0, split: bool = False):
    """A text the server wrote (possibly with values in it) → English when English is on; anything else unchanged.
    split: the text is made of the server's own clauses joined with '；', '，' or '／' (an audit detail): a text no entry
    or pattern fits as a whole is translated clause by clause. Never for text that can hold what people typed."""
    if (lang or LANG.get()) != "en" or not isinstance(text, str) or not _HAN.search(text):
        return text
    if text in _EN:
        return _EN[text]
    if text.startswith("Value error, "):        # a validator's message, as pydantic words it
        rest = translate(text[13:], "en", depth)
        return rest if rest != text[13:] else text
    best, best_han = text, len(_HAN.findall(text))
    for _, rx, en, zh in _PATTERNS:             # several may fit: keep the one that leaves the least Chinese
        m = rx.match(text)
        if not m:
            continue
        vals = {k[1:]: v for k, v in m.groupdict().items()}
        if depth < 2:
            vals = {k: translate(v, "en", depth + 1, split or zh in SPLIT_VALUES) for k, v in vals.items()}
        out = _fill(en, vals)
        han = len(_HAN.findall(out))
        if han < best_han:
            best, best_han = out, han
    if split and best is text and depth < 4:
        for sep, en_sep in (("；", "; "), ("，", ", "), ("／", " / ")):
            if sep in text:
                out = en_sep.join(translate(x, "en", depth + 1, True) for x in text.split(sep))
                if len(_HAN.findall(out)) < best_han:
                    return out
    return best


# names the server gave (never typed by anyone): the local administrator, the standalone copy's own user,
# the system and Jarvis. A name field holding exactly one of these is shown in the reader's language.
SEEDED_NAMES = {"本機管理員": "Local administrator", "本機": "This computer", "系統": "System", "賈維斯": "Jarvis"}
NAME_FIELDS = {"display_name", "name", "actor", "author", "by", "who", "owner_name", "assignee_name", "user_name", "approver",
               "who_name", "approvers"}


def seeded_name(v, lang: Optional[str] = None):
    """'本機管理員' → 'Local administrator' for English; any other name unchanged."""
    return SEEDED_NAMES.get(v, v) if (lang or LANG.get()) == "en" and isinstance(v, str) else v


# the marks the server starts a comment with (⛔ 卡住：reason, ✅ 解除卡住 …): the reason after them stays as typed
SYS_MARKS = (("⛔ 卡住：", "⛔ Blocked: "), ("✅ 解除卡住：", "✅ Unblocked: "), ("✅ 解除卡住", "✅ Unblocked"),
             ("【結案摘要】", "[Closure summary]"), ("【賈維斯】", "[Jarvis] "))


def sys_mark(text, lang: Optional[str] = None):
    """A comment's leading system mark in the reader's language (the same as common.js shows on the pages)."""
    if (lang or LANG.get()) == "en" and isinstance(text, str):
        for zh, en in SYS_MARKS:
            if text.startswith(zh):
                return en + text[len(zh):]
    return text


def seeded_names(obj):
    """Every name field (NAME_FIELDS) holding a default name, in English: for output built outside a JSON answer (Excel)."""
    return _walk(obj, set())


# fields that only hold texts written by the server (never what people typed)
SERVER_FIELDS = {"detail", "msg", "message", "text", "type_zh", "role_label", "sys_admin_label", "label", "why", "what", "field", "error", "errors", "result"}


def _walk(obj, fields):
    if isinstance(obj, dict):
        return {k: ([translate(x) for x in v] if k in fields and isinstance(v, list) and all(isinstance(x, str) for x in v)
                    else translate(v) if k in fields and isinstance(v, str)
                    else [SEEDED_NAMES.get(x, x) if x in ("本機管理員", "賈維斯") else x for x in v]
                    if k in NAME_FIELDS and isinstance(v, list) and all(isinstance(x, str) for x in v)
                    else SEEDED_NAMES[v] if k in NAME_FIELDS and isinstance(v, str) and v in SEEDED_NAMES
                    and (k != "name" or v in ("本機管理員", "賈維斯"))       # a folder or link may be called 系統
                    else _walk(v, fields)) for k, v in obj.items()}
    if isinstance(obj, list):
        return [_walk(x, fields) for x in obj]
    return obj


PATH_FIELDS = {"/api/sync/client": {"note"},                       # the sync log's notes
               "/api/tasks/projects/analysis": {"title", "type_zh"},  # 結案 / “…：本週超載” (only exact template matches change)
               "/api/tasks/import.xlsx": {"warnings"},                # the import preview's warnings (its change notes: tasks._import_en)
               "/api/system/backup": {"kind", "check", "last_result"},  # 完整 / 增量, the backup check, the last automatic run
               "/api/system/teams": {"last_result"},                  # 「… 頻道：已送出」
               "/api/ai/providers": {"blocked"}}                      # why a service cannot be used (GET /api/ai words its own;
                                                                      # elsewhere under /api/ai and /api/aipm “blocked” is a typed reason)


def localize(data, path: str = ""):
    fields = set(SERVER_FIELDS)
    for prefix, extra in PATH_FIELDS.items():
        if path.startswith(prefix):
            fields |= extra
    return _walk(data, fields)


async def middleware(request, call_next):
    """Set the request's language; for English, translate the server's texts in JSON answers."""
    want = (request.headers.get("x-lang") or request.cookies.get("tt_lang") or "").strip()
    token = LANG.set("en" if want == "en" else "zh-TW")
    try:
        response = await call_next(request)
        if LANG.get() != "en" or not request.url.path.startswith("/api/") \
                or not (response.headers.get("content-type") or "").startswith("application/json"):
            return response
        body = b"".join([chunk async for chunk in response.body_iterator])
        try:
            data = json.loads(body)
        except ValueError:
            data = None
        from starlette.responses import Response
        if data is None:
            return Response(body, status_code=response.status_code, headers=dict(response.headers))
        out = json.dumps(localize(data, request.url.path), ensure_ascii=False).encode()
        headers = {k: v for k, v in response.headers.items() if k.lower() not in ("content-length",)}
        return Response(out, status_code=response.status_code, headers=headers, media_type="application/json")
    finally:
        LANG.reset(token)
