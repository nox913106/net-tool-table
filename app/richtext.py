r"""
Rich text in card descriptions (tasks.description) and subtask / comment bodies (task_comments.body).

The board's editor (Tiptap, in the browser) writes Markdown, with GFM line breaks (a single newline is a line
break). Rows written before it (plain text) are converted once by from_plain (app/database.py, also after a
restore), and so is plain text that reaches these fields later (plain text boxes, AI replies, imports): it
then shows exactly as typed, bare URLs / e-mail addresses / @mentions still linking. What the editor writes:
  paragraphs separated by a blank line (a single newline inside one is a line break);
  **bold** *italic* ~~strike~~ `code`, ``` fenced code blocks, "## " / "### " headings, "> " quotes,
  "- " bullet lists, "1. " ordered lists;
  [text](url) links (( ) space < > percent-encoded in the url) — a link whose text is its url is written
  as the bare url / e-mail address;
  @username mentions (never escaped);
  backslash escapes: \\ \` \* \[ \] \~ , \_ (unless between two ASCII letters / digits), \< (before a
  letter, / ! ?), \& (before something that looks like an entity), and at the start of a line \# \> \+ \- \=
  \| and "1\." (so a typed "- x" or "# x" stays text);
  no raw HTML except <strong> / <em> where bold and italic overlap (to_plain drops those tags; the board
  shows any other HTML as the text it is).

Everything the server shows outside the board (notifications, search snippets, Excel, the daily report,
Teams, AI prompts) goes through to_plain / excerpt so no Markdown leaks; @mentions are read from
mention_scan (not from code, link targets, URLs or e-mail addresses); sanitize drops link targets that are
not http(s), mailto or relative, in the forms CommonMark reads, before anything is stored (the board also
refuses any other target when it shows a link). Standard library only (no Markdown package:
the portable build bundles its dependencies).
"""
import html
import re
from typing import List, Optional, Tuple

# @username — not after an ASCII letter / digit / _ / "." (an e-mail address) or another @; CJK right before it is
# fine ("請@kevin"); a sentence's full stop is not part of it ("@john.doe." → john.doe). The board's editor and
# reader use the same rule (frontend/assets/js/common.js, MENTION_BEFORE).
MENTION_RE = re.compile(r"(?<![\w@.])@([A-Za-z0-9._\-]{0,63}[A-Za-z0-9_\-])", re.ASCII)

_PUNCT = frozenset("!\"#$%&'()*+,-./:;<=>?@[\\]^_`{|}~")          # what a backslash escapes (ASCII punctuation)
_UNESC = re.compile(r"\\([!-/:-@\[-`{-~])")

# A paragraph is scanned on a masked copy of the same length: escaped pairs, code spans, autolinks and
# (for emphasis) links / bare URLs are replaced by these private-use characters.
_E, _C, _A, _L = "\ue000", "\ue001", "\ue002", "\ue003"
_MARKS = re.compile("[\ue000-\ue003]")

_FENCE = re.compile(r"^ {0,3}(`{3,}|~{3,})(.*)$")                # indented 4+: indented code, not a fence
_AUTOLINK = re.compile(r"<([A-Za-z][A-Za-z0-9+.\-]{1,31}:[^\s<>]*"
                       r"|[A-Za-z0-9.!#$%&'*+/=?^_`{|}~\-]+@[A-Za-z0-9](?:[A-Za-z0-9\-]{0,61}[A-Za-z0-9])?"
                       r"(?:\.[A-Za-z0-9](?:[A-Za-z0-9\-]{0,61}[A-Za-z0-9])?)*)>")
_BRACKET = re.compile(r"[\[\]]")
_DEEP = 8                                                        # links inside a link's text are read this deep at most
_GAP = re.compile(r"[^\S\n]*(?:\n(?:[^\S\n]|>)*)?")             # before / after a link target (one line break; any Unicode space)
_DEST_RUN = re.compile("[^\\s()\ue001\ue002]*")                  # a link target up to the next ( ) or space
_ANGLE = re.compile(r"[^<>\n]*")                                 # a <link target>
# bare URLs (GFM): stop at spaces, < > " \\, CJK and full-width characters, code spans, autolinks and links (the board's
# reader stops at the same characters)
_NOT_URL = "\\s<>\"\\\\\u2e80-\u9fff\uac00-\ud7af\uf900-\ufaff\ufe30-\ufe4f\uff00-\uffef\ue001-\ue003"
_URL = re.compile(rf"(?<![A-Za-z0-9])(?:[Hh][Tt][Tt][Pp][Ss]?://|[Ww][Ww][Ww]\.)[^{_NOT_URL}]+")
# (the local part ends in a letter, digit, . or _: "窗口-@john.doe" is a mention after "-", not an address)
_MAIL = re.compile(r"(?<![A-Za-z0-9._%+\-\ue000])[A-Za-z0-9._%+\-\ue000]*[A-Za-z0-9._\ue000]@[A-Za-z0-9\-]+(?:\.[A-Za-z0-9\-]+)+")
# an address without http(s)://: the editor writes a link to https://medium.com/@alice shown as "medium.com/@alice" bare
_HOSTPATH = re.compile(rf"(?<![A-Za-z0-9@.\-])(?:[A-Za-z0-9\-]+\.)+[A-Za-z]{{2,}}/[^{_NOT_URL}]*")
_ENTITY = re.compile(r"&(?:#[0-9]{1,7}|#[xX][0-9a-fA-F]{1,6}|[A-Za-z][A-Za-z0-9]{1,31});")

_HEAD = re.compile(r"^ {0,3}#{1,6}(?:[ \t]+|$)")
_HEAD_END = re.compile(r"(?:^|[ \t]+)#+[ \t]*$")
_QUOTE = re.compile(r"^ {0,3}> ?")
_HR = re.compile(r"^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$")
_BULLET = re.compile(r"^([ \t]*)[-*+][ \t]+")
_ORDERED = re.compile(r"^[ \t]*\d{1,9}[.)][ \t]+")
_REFDEF = re.compile(r"^( {0,3})\[((?:[^\]\\\n]|\\.)+)\]:[ \t]*\n?[ \t]*(?:<([^>\n]*)>|(\S+))", re.M)

# ** __ ~~ delimiters (each pass repeats until nothing is left to strip). A single * or _ stays: in plain text
# written before the editor it is far more often "2*3*4" or "a*b*c" than italics.
_EMPH = [re.compile(r"(\*\*)(?=[^\s*])(.+?)(?<=[^\s*])(\*\*)", re.S),
         re.compile(r"(?<!\w)(__)(?=[^\s_])(.+?)(?<=[^\s_])(__)(?!\w)", re.S),
         re.compile(r"(~~)(?=[^\s~])(.+?)(?<=[^\s~])(~~)", re.S)]

_HTML_MARK = re.compile(r"</?(?:strong|em)>")                     # the editor writes these where bold and italic overlap
IMAGE = "[圖片]"
_SAFE = ("http:", "https:", "mailto:", "#", "/")


# ---------------------------------------------------------------- scanning
def _unescape(s: str) -> str:
    return _UNESC.sub(r"\1", s)


def _blocks(md: str) -> List[Tuple[str, int, int]]:
    """[(kind, start, end)]: 'fence' (a fenced code block with its fences, or an indented one) or 'text' (a
    paragraph: consecutive non-blank lines). Blank lines are left out; positions are offsets in md."""
    out, para, fence, pos, listy = [], None, None, 0, False
    for ln in md.split("\n"):
        start, end = pos, pos + len(ln)
        pos = end + 1
        m = _FENCE.match(ln)
        if fence:
            if fence[0] == "    ":                       # indented code: until a less indented line
                if not ln.strip() or _indent(ln) >= 4:
                    fence = (*fence[:3], end if ln.strip() else fence[3])
                    continue
                out.append(("fence", fence[2], fence[3]))
                fence = None
            elif m and m.group(1)[0] == fence[0] and len(m.group(1)) >= fence[1] and not m.group(2).strip():
                out.append(("fence", fence[2], end))
                fence = None
                continue
            else:
                continue
        if m and not (m.group(1)[0] == "`" and "`" in m.group(2)):
            if para:
                out.append(("text", *para))
                para = None
            fence = (m.group(1)[0], len(m.group(1)), start)
        elif not ln.strip():
            if para:
                out.append(("text", *para))
                para = None
        elif para:
            para[1] = end
        elif _indent(ln) >= 4 and not listy:                 # after a blank line, not in a list: indented code
            fence = ("    ", 4, start, end)
        else:
            para = [start, end]
            listy = bool(_BULLET.match(ln) or _ORDERED.match(ln)) or (listy and _indent(ln) >= 2)
    if fence:                                         # an unclosed fence runs to the end
        out.append(("fence", fence[2], fence[3] if fence[0] == "    " else len(md)))
    elif para:
        out.append(("text", *para))
    return out


def _scan(s: str):
    """(mask, spans) of one paragraph: mask is s with escaped pairs, code spans and autolinks masked (same
    length); spans = {start: (end, 'code' | 'auto', the code's text | the autolink's target)}."""
    mask = list(_MARKS.sub("\ufffd", s))
    spans = {}
    i, n = 0, len(s)
    while i < n:
        ch = s[i]
        if ch == "\\" and i + 1 < n and s[i + 1] in _PUNCT:
            mask[i] = mask[i + 1] = _E
            i += 2
        elif ch == "`":
            j = i
            while j < n and s[j] == "`":
                j += 1
            run, k, close = j - i, j, -1
            while close < 0:
                k = s.find("`" * run, k)
                if k < 0:
                    break
                e = k
                while e < n and s[e] == "`":
                    e += 1
                if e - k == run:
                    close = k
                k = e
            if close < 0:                             # no closing run: literal backticks
                i = j
                continue
            inner = s[j:close].replace("\n", " ")
            if len(inner) > 1 and inner[0] == inner[-1] == " " and inner.strip():
                inner = inner[1:-1]
            end = close + run
            mask[i:end] = _C * (end - i)
            spans[i] = (end, "code", inner)
            i = end
        elif ch == "<" and _AUTOLINK.match(s, i):
            m = _AUTOLINK.match(s, i)
            mask[i:m.end()] = _A * (m.end() - i)
            spans[i] = (m.end(), "auto", m.group(1))
            i = m.end()
        else:
            i += 1
    return "".join(mask), spans


def _dest(s: str, mask: str, spans: dict, i: int, hi: int):
    """The '(target "title")' of a link, s[i] being its '(' → (end, target) or None."""
    j = _GAP.match(mask, i + 1, hi).end()
    if j < hi and mask[j] == _A:                      # <target> that also reads as an autolink
        j, url = spans[j][0], spans[j][2]
    elif j < hi and mask[j] == "<":
        m = _ANGLE.match(mask, j + 1, hi)
        if m.end() >= hi or mask[m.end()] != ">":
            return None
        url, j = s[j + 1:m.end()], m.end() + 1
    else:
        k, depth = j, 0
        while True:
            k = _DEST_RUN.match(mask, k, hi).end()
            if k >= hi:
                break
            if mask[k] == "(":
                depth += 1
            elif mask[k] == ")" and depth:
                depth -= 1
            else:
                break
            k += 1
        url, j = s[j:k], k
    k = _GAP.match(mask, j, hi).end()
    if k > j and k < hi and mask[k] in "\"'(":      # an optional title
        e = mask.find(")" if mask[k] == "(" else mask[k], k + 1, hi)
        if e < 0:
            return None
        k = _GAP.match(mask, e + 1, hi).end()
    if k < hi and mask[k] == ")":
        return k + 1, _unescape(url)
    return None


def _links(s: str, mask: str, spans: dict, lo: int = 0, hi: Optional[int] = None):
    """Inline links and images in s[lo:hi] → [(start, end, text_start, text_end, target, is_image)], the outermost
    ones: brackets in the text nest ("[a [b]](url)", "[![alt](img)](url)"); what is inside is read with the text."""
    hi = len(s) if hi is None else hi
    out, opens = [], []
    for m in _BRACKET.finditer(mask, lo, hi):
        k = m.start()
        if mask[k] == "[":
            opens.append(k)
            continue
        if not opens:
            continue
        i = opens.pop()
        if k + 1 >= hi or mask[k + 1] != "(":
            continue
        d = _dest(s, mask, spans, k + 1, hi)
        if not d:
            continue
        a = i - 1 if i > lo and mask[i - 1] == "!" else i
        inner = 0                                     # earlier links that sit inside this one's text
        while inner < len(out) and out[-1 - inner][1] > a:
            inner += 1
        if any(x[0] <= i or x[1] > k for x in out[len(out) - inner:]):
            continue                                  # starts inside an earlier link (e.g. in its target)
        del out[len(out) - inner:]
        out.append((a, d[0], i + 1, k, d[1], a < i))
    return out


def _all_links(s: str, mask: str, spans: dict, lo: int = 0, hi: Optional[int] = None, depth: int = 0):
    """Every link and image in s[lo:hi], also those inside a link's text (to _DEEP levels)."""
    for ln in _links(s, mask, spans, lo, hi):
        yield ln
        if depth < _DEEP:
            yield from _all_links(s, mask, spans, ln[2], ln[3], depth + 1)


def _url_end(mask: str, a: int, b: int) -> int:
    """GFM: trailing punctuation and an unbalanced ')' are not part of a bare URL."""
    while b > a:
        c = mask[b - 1]
        if c in ".,:;!?*_~'\"":
            b -= 1
        elif c == ")" and mask.count(")", a, b) > mask.count("(", a, b):
            b -= 1
        else:
            break
    return b


def _bare(mask: str, lo: int, hi: int):
    """Bare URLs and e-mail addresses in mask[lo:hi] (links already masked) → [(start, end, kind)]."""
    out, m2 = [], list(mask)
    for m in _URL.finditer(mask, lo, hi):
        b = _url_end(mask, m.start(), m.end())
        out.append((m.start(), b, "url"))
        m2[m.start():b] = _L * (b - m.start())
    joined = "".join(m2)
    out += [(m.start(), m.end(), "mail") for m in _MAIL.finditer(joined, lo, hi)]
    return out


def protected_spans(md: Optional[str]) -> List[Tuple[int, int]]:
    """Offsets [(start, end)] in md that are not prose: fenced code, code spans, link targets "(…)",
    autolinks, bare URLs and e-mail addresses. @mentions are never read or rewritten there."""
    out = []
    md = md or ""
    for kind, a, b in _blocks(md):
        if kind == "fence":
            out.append((a, b))
            continue
        s = md[a:b]
        mask, spans = _scan(s)
        out += [(a + st, a + en) for st, (en, _, _) in spans.items()]
        m2 = list(mask)
        for la, lb, ta, tb, _, _ in _all_links(s, mask, spans):
            out.append((a + tb + 1, a + lb))
            m2[tb + 1:lb] = _L * (lb - tb - 1)
        joined = "".join(m2)
        out += [(a + x, a + y) for x, y, _ in _bare(joined, 0, len(s))]
        out += [(a + m.start(), a + m.end()) for m in _HOSTPATH.finditer(joined)]
    return sorted(out)


# ---------------------------------------------------------------- Markdown → plain text
def _emphasis(joined: str, lo: int, hi: int) -> set:
    """Offsets of the emphasis / strike-through delimiters in joined[lo:hi]."""
    idx, txt, drop = list(range(lo, hi)), joined[lo:hi], set()
    for rx in _EMPH:
        while True:
            hits = set()
            for m in rx.finditer(txt):
                hits.update(range(m.start(1), m.end(1)))
                hits.update(range(m.start(3), m.end(3)))
            if not hits:
                break
            drop.update(idx[p] for p in hits)
            keep = [p for p in range(len(txt)) if p not in hits]
            idx, txt = [idx[p] for p in keep], "".join(txt[p] for p in keep)
    return drop


def _shown(url: str) -> str:
    return url[7:] if url[:7].lower() == "mailto:" else url


def _inline(s: str, links: str, mask=None, spans=None, lo: int = 0, hi: Optional[int] = None, depth: int = 0) -> str:
    """One paragraph's inline Markdown (s[lo:hi]) as plain text."""
    if mask is None:
        mask, spans = _scan(s)
    hi = len(s) if hi is None else hi
    units, m2 = {}, list(mask[lo:hi])                 # this part only: a paragraph of many links stays linear
    for a, b, ta, tb, url, img in (_links(s, mask, spans, lo, hi) if depth <= _DEEP else []):
        units[a] = (b, "link", (ta, tb, url, img))
        m2[a - lo:b - lo] = _L * (b - a)
    for a, b, kind in _bare("".join(m2), 0, hi - lo):
        units[a + lo] = (b + lo, kind, None)
        m2[a:b] = _L * (b - a)
    joined = "".join(m2)
    drop = {p + lo for p in _emphasis(joined, 0, hi - lo)}
    for m in _HTML_MARK.finditer(joined):             # outside code, escapes, links and URLs (masked)
        drop.update(range(m.start() + lo, m.end() + lo))
    out, i = [], lo
    while i < hi:
        if i in units:
            b, kind, p = units[i]
            if kind == "link":
                ta, tb, url, img = p
                text = _inline(s, links, mask, spans, ta, tb, depth + 1).strip()
                shown = _shown(url)
                if img:
                    out.append(f"{IMAGE} {text}".strip())
                elif links == "name" or not shown:
                    out.append(text or shown)
                elif not text or text in (url, shown) or url in ("http://" + text, "https://" + text):
                    out.append(shown)
                else:
                    out.append(f"{text} ({shown})")
            else:
                out.append(_unescape(s[i:b]))
            i = b
        elif i in spans:
            b, kind, v = spans[i]
            out.append(v if kind == "code" else _shown(v))
            i = b
        elif i in drop:
            i += 1
        elif mask[i] == _E:
            out.append(s[i + 1])
            i += 2
        elif s[i] == "&" and _ENTITY.match(s, i):
            m = _ENTITY.match(s, i)
            out.append(html.unescape(m.group(0)))
            i = m.end()
        else:
            out.append(s[i])
            i += 1
    return "".join(out)


def to_plain(md: Optional[str], links: str = "name (url)", keep_lines: bool = True) -> str:
    """Markdown → readable plain text. Escapes undone; ** __ ~~ ` markers, heading #s and "> " dropped;
    bullets → "• ", "1. " kept; links → "name (url)" (just the url when the name is the url), or just "name"
    with links='name'; images → "[圖片] alt"; fenced code kept as it is; @mentions stay "@username".
    keep_lines=False: everything on one line (whitespace collapsed). Plain text written before the editor
    comes out as it was (a backslash only escapes ASCII punctuation, so C:\\temp stays)."""
    if not md:
        return ""
    lines: List[str] = []
    run = None                                         # [first line's prefix, [content lines]] of one paragraph
    fence = None
    listy = False                                      # the last paragraph was a list item: indented lines continue it
    code = False                                       # in an indented code block

    def flush():
        if run:
            lines.extend((run[0] + _inline("\n".join(run[1]), links)).split("\n"))

    for ln in str(md).replace("\r\n", "\n").replace("\r", "\n").split("\n"):
        m = _FENCE.match(ln)
        if fence:
            if m and m.group(1)[0] == fence[0] and len(m.group(1)) >= fence[1] and not m.group(2).strip():
                fence = None
            else:
                lines.append(ln)
            continue
        if m and not (m.group(1)[0] == "`" and "`" in m.group(2)):
            flush()
            run, fence = None, (m.group(1)[0], len(m.group(1)))
            continue
        if run is None and ln.strip() and _indent(ln) >= 4 and (code or not listy):
            lines.append(ln)                            # indented code: as it is
            code = True
            continue
        code = code and not ln.strip()
        body = ln
        while _QUOTE.match(body):
            body = body[_QUOTE.match(body).end():]
        if not body.strip() or _HR.match(body) or _HEAD.match(body):
            flush()
            run = None
            if not body.strip():
                lines.append("")
            elif _HR.match(body):
                lines.append(body.strip())
            else:
                lines.append(_inline(_HEAD_END.sub("", body[_HEAD.match(body).end():]).strip(), links))
            continue
        bm, om = _BULLET.match(body), _ORDERED.match(body)
        if run is None:
            listy = bool(bm or om) or (listy and _indent(ln) >= 2)
        if bm or om:
            flush()
            run = [bm.group(1) + "• ", [body[bm.end():]]] if bm else [body[:om.end()], [body[om.end():]]]
        elif run is None:
            run = ["", [body]]
        else:
            run[1].append(body)
    flush()
    out = "\n".join(lines)
    return " ".join(out.split()) if not keep_lines else out


def excerpt(md: Optional[str], n: int, links: str = "name") -> str:
    """One line of plain text, cut to n characters after the conversion ("…" when cut)."""
    s = to_plain(md, links=links, keep_lines=False)
    return s if len(s) <= n else s[:n].rstrip() + "…"


def mention_scan(md: Optional[str]) -> str:
    """The text @mentions are read from: no code, link targets, autolinks, bare URLs or e-mail addresses
    ("[文件](https://medium.com/@alice/x)" mentions nobody); escapes undone."""
    if not md:
        return ""
    chars = list(md)
    for a, b in protected_spans(md):
        chars[a:b] = " " * (b - a)
    return _unescape("".join(chars))


# ---------------------------------------------------------------- writing
def escape(text: Optional[str]) -> str:
    """Plain text → Markdown that shows exactly that text (system-written lines in a Markdown field)."""
    if not text:
        return ""
    s = re.sub(r"([\\`*\[\]~])", r"\\\1", str(text))
    s = re.sub(r"(?<![A-Za-z0-9])_|_(?![A-Za-z0-9])", r"\\_", s)
    s = re.sub(r"<(?=[A-Za-z/!?])", r"\\<", s)
    s = re.sub(r"&(?=#?[A-Za-z0-9]+;)", r"\\&", s)
    s = re.sub(r"^([ \t]*)([#>+\-=|])", r"\1\\\2", s, flags=re.M)        # would start a heading, quote, list …
    return re.sub(r"^([ \t]*\d{1,9})([.)])(?=[ \t]|$)", r"\1\\\2", s, flags=re.M)


_ESC_ANY = frozenset("\\`*[]~")
_LINE_MARK = re.compile(r"[ \t]*(?:[#>+\-=|]|\d{1,9}[.)](?=[ \t]|$))")


def _indent(line: str) -> int:
    n = 0
    for ch in line:
        if ch == " ":
            n += 1
        elif ch == "\t":
            n += 4 - n % 4
        else:
            break
    return n


def from_plain(text: Optional[str]) -> str:
    """Plain text (rows written before the editor, plain text boxes, AI replies, imports) → Markdown that the
    board and to_plain show exactly as typed: the same escapes as the editor, and "#", ">", "-", "+", "=", "|",
    "1." at the start of a line escaped. Bare URLs, e-mail addresses and @mentions are left as they are, so
    they still link. Lines the board reads as indented code (4+ spaces after a blank line) stay as typed,
    since nothing is escaped in code."""
    if not text:
        return text or ""
    s = str(text).replace("\r\n", "\n").replace("\r", "\n")
    keep = bytearray(len(s))                             # inside a URL / address / mention: as typed
    for rx in (_URL, _MAIL, _HOSTPATH, MENTION_RE):
        for m in rx.finditer(s):
            b = _url_end(s, m.start(), m.end()) if rx is _URL else m.end()
            keep[m.start():b] = b"\x01" * (b - m.start())
    out, pos, blank, code = [], 0, True, False
    for line in s.split("\n"):
        start, pos = pos, pos + len(line) + 1
        if not line.strip():
            blank = True
            out.append(line)
            continue
        code = _indent(line) >= 4 and (blank or code)    # an indented code block: shown as typed
        blank = False
        if code:
            out.append(line)
            continue
        lm = _LINE_MARK.match(line)
        mark = lm.end() - 1 if lm and not keep[start + lm.end() - 1] else -1
        buf = []
        for i, ch in enumerate(line):
            if keep[start + i]:
                buf.append(ch)
                continue
            if i == mark or ch in _ESC_ANY:
                buf.append("\\")
            elif ch == "_" and not (i and line[i - 1].isascii() and line[i - 1].isalnum()
                                    and i + 1 < len(line) and line[i + 1].isascii() and line[i + 1].isalnum()):
                buf.append("\\")
            elif ch == "<" and re.match(r"[A-Za-z/!?]", line[i + 1:i + 2]):
                buf.append("\\")
            elif ch == "&" and re.match(r"#?[A-Za-z0-9]+;", line[i + 1:]):
                buf.append("\\")
            buf.append(ch)
        out.append("".join(buf))
    return "\n".join(out)


# what only Markdown (the editor) writes: an escape, **, ~~, a [link](…), `code`
_MD_HINT = re.compile(r"\\[!-/:-@\[-`{-~]|\*\*\S|~~\S|\]\(|`[^`\n]+`")


def looks_markdown(text: Optional[str]) -> bool:
    """Text written by the editor rather than typed as plain text (for rows of uncertain origin)."""
    return bool(text) and bool(_MD_HINT.search(text))


def _safe(url: str) -> bool:
    """http(s), mailto and relative (#…, /…) targets only — whatever the case, spaces, control characters,
    entities or escapes in it."""
    u = html.unescape(_unescape(url or ""))
    u = re.sub(r"[\x00-\x20\x7f]+", "", u).lower()
    return u.startswith(_SAFE) and not u.startswith(("//", "/\\"))      # "//host" is another site, as the board reads it


def _sanitize_once(md: str) -> str:
    edits = []
    for kind, a, b in _blocks(md):
        if kind == "fence":
            continue
        s = md[a:b]
        mask, spans = _scan(s)
        for la, lb, ta, tb, url, img in _all_links(s, mask, spans):
            if not _safe(url):                                      # keep the text, drop the link around it
                edits += [(a + la, a + ta, ""), (a + tb, a + lb, "")]
        for st, (en, kind2, target) in spans.items():
            if kind2 == "auto" and not (_safe(target) or re.match(r"^[^:]+@", target)):
                edits.append((a + st, a + en, escape(target)))
        for m in _REFDEF.finditer(s):                               # [label]: target (a reference definition)
            if not _safe(m.group(3) if m.group(3) is not None else m.group(4)):
                p = a + m.start() + len(m.group(1))
                edits.append((p, p, "\\"))
    out, pos = [], 0
    for a, b, rep in sorted(edits):
        if a < pos:
            continue                                                # inside an edit already made: next pass
        out += [md[pos:a], rep]
        pos = b
    return "".join(out) + md[pos:]


def sanitize(md: Optional[str]) -> Optional[str]:
    """Links whose target is not http(s), mailto or relative (#…, /…) — javascript:, data:, vbscript:, file:
    …, however disguised — lose the link and keep their text. Line breaks become \\n. Nothing else changes."""
    if not md:
        return md
    md = str(md).replace("\r\n", "\n").replace("\r", "\n")
    if "](" not in md and "<" not in md and "]:" not in md:
        return md
    for _ in range(5):
        new = _sanitize_once(md)
        if new == md:
            break
        md = new
    return md


def _norm(s: Optional[str]) -> str:
    s = (s or "").replace("\r\n", "\n").replace("\r", "\n")
    s = "\n".join(ln.rstrip() for ln in s.split("\n"))
    return re.sub(r"\n{3,}", "\n\n", s).strip()


def same(a: Optional[str], b: Optional[str]) -> bool:
    """The same text apart from trailing spaces, extra blank lines and line-break style (a save that changes nothing)."""
    return _norm(a) == _norm(b)
