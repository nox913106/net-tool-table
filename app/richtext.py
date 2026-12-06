r"""
Rich text in card descriptions (tasks.description) and subtask / comment bodies (task_comments.body).

The board's editor (Tiptap, in the browser) writes Markdown, with GFM line breaks (a single newline is a line
break). Rows written before it (plain text) are converted once by from_plain (app/database.py, also after a
restore; a row written after the editor shipped is left alone when editor_like says the editor could have
written it), and so is plain text that reaches these fields later (plain text boxes, AI replies, imports): it
then shows exactly as typed, bare URLs / e-mail addresses / @mentions still linking. What the editor writes:
  paragraphs separated by a blank line (a single newline inside one is a line break);
  **bold** *italic* ~~strike~~ `code`, ``` fenced code blocks, "## " / "### " headings, "> " quotes,
  "- " bullet lists, "1. " ordered lists;
  [text](url) links (( ) space < > percent-encoded in the url) — a link whose text is its url is written
  as the bare url / e-mail address where the reader links it again as a whole (_URL / _MAIL_WHOLE);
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
import bisect
import html
import re
from functools import lru_cache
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
_TICKS = re.compile("`+")
_DEEP = 8                                                        # links inside a link's text are read this deep at most
_GAP = re.compile(r"[^\S\n]*(?:\n(?:[^\S\n]|>)*)?")             # before / after a link target (one line break; any Unicode space)
_DEST_RUN = re.compile("[^\\s()\ue001\ue002]*")                  # a link target up to the next ( ) or space
_ANGLE = re.compile(r"[^<>\n]*")                                 # a <link target>
# bare URLs (GFM): stop at spaces, < > " \\, CJK and full-width characters, code spans, autolinks and links (the board's
# reader stops at the same characters)
_NOT_URL = "\\s<>\"\\\\\u2e80-\u9fff\uac00-\ud7af\uf900-\ufaff\ufe30-\ufe4f\uff00-\uffef\ue000-\ue003"
# (marked: also right after a letter, "http" in any case, "www." in lower case; the host starts with a letter,
# digit or "-" — "https://*.office.com" is not a link)
_URL = re.compile(rf"(?:[Hh][Tt][Tt][Pp][Ss]?://|www\.)[A-Za-z0-9\-][^{_NOT_URL}]*")
# (the local part ends in a letter, digit, . or _: "窗口-@john.doe" is a mention after "-", not an address; an escape
# ends it, as the board starts afresh after one: "\_adm_@corp.com" is the address "adm_@corp.com", "\+@bob" a mention)
_MAIL = re.compile(r"(?<![A-Za-z0-9._%+\-])[A-Za-z0-9._%+\-]*[A-Za-z0-9._]@[A-Za-z0-9_\-]+"
                   r"(?:\.[A-Za-z0-9_\-]*[A-Za-z0-9])+(?![_\-])")            # the domain as the board reads it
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

# ** __ ~~ delimiters: an opener before a non-space, a closer after one ("__" not inside a word), each opener
# taking the nearest closer; repeated for nested pairs (at most _EMPH_PASSES deep — deeper ones stay as text).
# A single * or _ stays: in plain text it is far more often "2*3*4" or "a*b*c" than italics.
_EMPH = (("**", False), ("__", True), ("~~", False))
_EMPH_PASSES = 8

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
                if not ln.strip(" \t") or _indent(ln) >= 4:
                    fence = (*fence[:3], end if ln.strip(" \t") else fence[3])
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
        elif not ln.strip(" \t"):                       # blank: spaces and tabs only (U+3000, NBSP are text)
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
    spans, ticks = {}, None
    urls, u = _urls(s), 0                             # a bare URL that starts first: nothing starts inside it
    i, n = 0, len(s)
    while i < n:
        ch = s[i]
        while u < len(urls) and urls[u][0] < i:
            u += 1
        if u < len(urls) and urls[u][0] == i:
            i = urls[u][1]
        elif ch == "\\" and i + 1 < n and s[i + 1] in _PUNCT:
            mask[i] = mask[i + 1] = _E
            i += 2
        elif ch == "`":
            j = i
            while j < n and s[j] == "`":
                j += 1
            run = j - i
            if ticks is None:                         # {length: starts} of the backtick runs (a closing one is
                ticks = {}                            # the next run of the same length; escapes do not count there)
                for m in _TICKS.finditer(s):
                    ticks.setdefault(m.end() - m.start(), []).append(m.start())
            starts = ticks.get(run, [])
            x = bisect.bisect_left(starts, j)
            close = starts[x] if x < len(starts) else -1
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


_PAREN_EV = re.compile("[()\"'\\s\ue001\ue002]")


@lru_cache(maxsize=32)
def _paren_index(mask: str):
    """One paragraph's ( ) for link targets: {'(' offset: (closed, offset of its ')' or of the space / code /
    autolink that ends the run first)} and the sorted offsets of " ' ) (where a title can end)."""
    match, stack, ends = {}, [], {'"': [], "'": [], ")": []}
    for m in _PAREN_EV.finditer(mask):
        ch, i = m.group(), m.start()
        if ch in ends:
            ends[ch].append(i)
        if ch == "(":
            stack.append(i)
        elif ch == ")":
            if stack:
                match[stack.pop()] = (True, i)
        elif ch not in ends:                           # a space, code span or autolink: the run ends
            for o in stack:
                match[o] = (False, i)
            stack.clear()
    for o in stack:
        match[o] = (False, len(mask))
    return match, ends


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
        k = j                                          # balanced ( ) in the target, up to a space
        while True:
            k = _DEST_RUN.match(mask, k, hi).end()
            if k >= hi or mask[k] != "(":
                break
            closed, e = _paren_index(mask)[0][k]
            if not closed or e >= hi:                  # never closed: the target runs on to the space / end
                k = min(e, hi) if not closed else hi
                break
            k = e + 1
        url, j = s[j:k], k
    k = _GAP.match(mask, j, hi).end()
    if k > j and k < hi and mask[k] in "\"'(":      # an optional title
        ends = _paren_index(mask)[1][")" if mask[k] == "(" else mask[k]]
        x = bisect.bisect_right(ends, k)
        if x == len(ends) or ends[x] >= hi:
            return None
        k = _GAP.match(mask, ends[x] + 1, hi).end()
    if k < hi and mask[k] == ")":
        return k + 1, _unescape(url)
    return None


def _links(s: str, mask: str, spans: dict, lo: int = 0, hi: Optional[int] = None):
    """Inline links and images in s[lo:hi] → [(start, end, text_start, text_end, target, is_image)], the outermost
    ones: brackets in the text nest ("[a [b]](url)", "[![alt](img)](url)"); what is inside is read with the text."""
    hi = len(s) if hi is None else hi
    out, opens = [], []
    urls = None
    for m in _BRACKET.finditer(mask, lo, hi):
        k = m.start()
        if mask[k] == "[":
            if urls is None:                          # "https://a.com/[x](y)": all one URL, as the board reads it
                urls = _urls(mask, lo, hi)
            x = bisect.bisect_right(urls, (k, hi + 1)) - 1
            if x >= 0 and urls[x][0] < k < urls[x][1]:
                continue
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


_PARENS = re.compile(r"[()]")
_TRAIL = frozenset("?!.,:;*_'\"~")


_URL_AT = re.compile(r"(?:[Hh][Tt][Tt][Pp][Ss]?://|www\.)[A-Za-z0-9\-]")   # where _URL can start
_FTP = re.compile(r"[Ff][Tt][Pp]://")
# what the board shows as text (common.js url()): up to an "@" that starts an @mention there
_FTP_TEXT = re.compile(r"[Ff][Tt][Pp]://(?:[A-Za-z0-9._:%+\-]|(?<=[A-Za-z0-9_.@])@)*")
_URL_STOP = re.compile(f"[{_NOT_URL}]")


def _url_end(mask: str, a: int, b: int, parens: list, pos: list, last: int) -> int:
    """Where the board's reader (marked's GFM autolink, "backpedal") ends the bare URL mask[a:b], b the end of its
    run: before a "(" that is never closed, before an "&entity;" at the end, and without trailing punctuation (a
    ")" only when it closes no "("). parens / pos: the ( and ) of the run and their positions; last: the index of
    its last ")" (-1: none)."""
    i = bisect.bisect_left(pos, a)                       # the parens of mask[a:b] are parens[i:j]
    j = len(parens)
    k = last if last >= i else i - 1
    if k + 1 < j:                                        # a "(" after the last ")"
        b = parens[k + 1][0]
        j = k + 1
    while b > a:
        c = mask[b - 1]
        if c == ";":
            e = b - 1
            while e > a and mask[e - 1].isascii() and mask[e - 1].isalnum():
                e -= 1
            if e < b - 1 and e > a and mask[e - 1] == "&":
                b = e - 1
                continue
        if c in _TRAIL:
            b -= 1
        elif c == ")" and not (j - i > 1 and parens[j - 2][1] == "("):
            b -= 1
            j -= 1
        else:
            break
    return b


def _urls(text: str, lo: int = 0, hi: Optional[int] = None) -> List[Tuple[int, int]]:
    """The bare URLs the board links in text[lo:hi] → [(start, end)] (after a URL cut short, the search goes on
    right after it, as the reader does). Linear: a URL runs to the end of its run of URL characters, so the run's
    end and its parentheses are found once for all the URLs that start in it."""
    hi = len(text) if hi is None else hi
    out, pos, run_end, parens, where, last = [], lo, -1, [], [], -1
    while True:
        m = _URL_AT.search(text, pos, hi)
        if not m:
            return out
        a = m.start()
        if a >= run_end:                                 # a new run (no stop character since the last start)
            st = _URL_STOP.search(text, m.end(), hi)
            run_end = st.start() if st else hi
            parens = [(x.start(), x.group()) for x in _PARENS.finditer(text, a, run_end)]
            where = [x[0] for x in parens]
            last = max((n for n, x in enumerate(parens) if x[1] == ")"), default=-1)
        b = _url_end(text, a, run_end, parens, where, last)
        out.append((a, b))
        pos = b


def _bare(mask: str, lo: int, hi: int):
    """Bare URLs and e-mail addresses in mask[lo:hi] (links already masked) → [(start, end, kind)]."""
    out, m2 = [], list(mask)
    for a, b in _urls(mask, lo, hi):
        out.append((a, b, "url"))
        m2[a:b] = _L * (b - a)
    joined = "".join(m2)
    m = _MAIL.search(joined, lo, hi)
    while m:
        out.append((m.start(), m.end(), "mail"))         # the board starts afresh right after an address, so
        m = _MAIL_HERE.match(joined, m.end(), hi) or _MAIL.search(joined, m.end(), hi)   # another can begin there
    return out                                           # ("a@b.co" "m-x@y.com", "a@b.com\]x@y.com")


_MAIL_HERE = re.compile(_MAIL.pattern[_MAIL.pattern.index(")") + 1:])     # _MAIL without its look-behind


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
def _word(ch: str) -> bool:
    return ch.isalnum() or ch == "_"


def _emph_pairs(txt: str, d: str, word: bool) -> List[Tuple[int, int]]:
    """[(opener, closer)] of delimiter d in txt, left to right (linear: each opener takes the first closer)."""
    c, n, opens, closes = d[0], len(txt), [], []
    p = txt.find(d)
    while p >= 0:
        if p + 2 < n and not txt[p + 2].isspace() and txt[p + 2] != c and not (word and p and _word(txt[p - 1])):
            opens.append(p)
        if p and not txt[p - 1].isspace() and txt[p - 1] != c and not (word and p + 2 < n and _word(txt[p + 2])):
            closes.append(p)
        p = txt.find(d, p + 1)
    out, pos = [], 0
    for p in opens:
        if p < pos:
            continue
        k = bisect.bisect_left(closes, p + 3)          # at least one character between
        if k == len(closes):
            break                                      # no closer for this one: none for any later one either
        out.append((p, closes[k]))
        pos = closes[k] + 2
    return out


def _emphasis(joined: str, lo: int, hi: int) -> set:
    """Offsets of the emphasis / strike-through delimiters in joined[lo:hi]."""
    idx, txt, drop = list(range(lo, hi)), joined[lo:hi], set()
    for d, word in _EMPH:
        for _ in range(_EMPH_PASSES):
            if d not in txt:
                break
            hits = set()
            for a, b in _emph_pairs(txt, d, word):
                hits.update((a, a + 1, b, b + 1))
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
    hosts = bytearray(len(joined))
    for m in _HOSTPATH.finditer(joined):
        hosts[m.start():m.end()] = b"\x01" * (m.end() - m.start())
    for m in MENTION_RE.finditer(joined):             # an @mention is one piece ("@__init__.py" is no bold)
        if not hosts[m.start()]:
            m2[m.start():m.end()] = _L * (m.end() - m.start())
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
        if run is None and ln.strip(" \t") and _indent(ln) >= 4 and (code or not listy):
            lines.append(ln)                            # indented code: as it is
            code = True
            continue
        code = code and not ln.strip(" \t")
        body = ln
        while _QUOTE.match(body):
            body = body[_QUOTE.match(body).end():]
        if not body.strip(" \t") or _HR.match(body) or _HEAD.match(body):
            flush()
            run = None
            if not body.strip(" \t"):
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
    s = re.sub(r"<(?=[A-Za-z0-9/!?.#$%&'*+=^_`{|}~\-])", r"\\<", s)
    s = re.sub(r"&(?=#?[A-Za-z0-9]+;)", r"\\&", s)
    s = re.sub(r"^([ \t]*)([#>+\-=|])", r"\1\\\2", s, flags=re.M)        # would start a heading, quote, list …
    return re.sub(r"^([ \t]*\d{1,9})([.)])(?=[ \t]|$)", r"\1\\\2", s, flags=re.M)


_ESC_ANY = frozenset("\\`*[]~")
_LINE_MARK = re.compile(r"[ \t]*(?:[#>+\-=|]|\d{1,9}[.)](?=[ \t]|$))")
_LT_ESC = re.compile(r"[A-Za-z0-9/!?.#$%&'*+=^_`{|}~\-]")   # "<" that could start a tag or an <address> autolink
_NUM_ITEM = re.compile(r"[ \t]*\d{1,9}[.)](?=[ \t]|$)")
_AMP_ESC = re.compile(r"#?[A-Za-z0-9]+;")
_AMP_IN = re.compile(r"&#?[A-Za-z0-9]+;")              # the board shows "&amp;" in a bare URL as "&"
# an e-mail address as the board's reader (marked, GFM) links it: "@domain", and before it the run of the characters
# it reads as the name, from where that run starts (after a "_" that opens it: that one is escaped, it could open
# italics); the editor writes a link as the bare address only for _MAIL_WHOLE
_MAIL_AT = re.compile(r"@[A-Za-z0-9_\-]+(?:\.[A-Za-z0-9_\-]*[A-Za-z0-9])+(?![_\-])")
_MAIL_NAME = frozenset("ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789._+-")
_MAIL_WHOLE = re.compile(r"[A-Za-z0-9][A-Za-z0-9._+\-]*@[A-Za-z0-9_\-]+(?:\.[A-Za-z0-9_\-]*[A-Za-z0-9])+")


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
    "1." at the start of a line escaped. Bare URLs, e-mail addresses and @mentions the board links are left as
    they are, so they still link (an escape would end the link there); anything else in them is escaped like the
    rest ("https://*.office.com", "nas01/logs/*.log" and "gitlab/x/__init__.py" are not links: their * and _
    would otherwise read as italics). Lines the board reads as indented code (4+ spaces after a blank line)
    stay as typed, since nothing is escaped in code."""
    if not text:
        return text or ""
    s = str(text).replace("\r\n", "\n").replace("\r", "\n")
    spans = []                                           # URLs / addresses / mentions the board links
    for a, b in _urls(s):
        e = _AMP_IN.search(s, a, b)                      # the "&" is escaped: the board's URL ends before it,
        if e:                                            # without what it trims there ("core*&amp;" → "core")
            par = [(x.start(), x.group()) for x in _PARENS.finditer(s, a, e.start())]
            b = _url_end(s, a, e.start(), par, [x[0] for x in par],
                         max((n for n, x in enumerate(par) if x[1] == ")"), default=-1))
        spans.append((a, b))
    hosts = bytearray(len(s))                            # "medium.com/@alice": no mention there (the board agrees)
    for m in _HOSTPATH.finditer(s):
        hosts[m.start():m.end()] = b"\x01" * (m.end() - m.start())
    for m in _MAIL_AT.finditer(s):
        a = b = m.start()
        while a and s[a - 1] in _MAIL_NAME:
            a -= 1
        while a < b and s[a] == "_":
            a += 1
        if a < b and not (s[b - 1] in "+-" and not hosts[b]):     # "ops-@corp.com": the board reads @corp.com
            spans.append((a, m.end()))
    spans += [m.span() for m in MENTION_RE.finditer(s) if not hosts[m.start()]]
    keep, end = bytearray(len(s)), 0                     # left to right: one that starts inside another is not one
    for a, b in sorted(spans):                           # ("@bob_https://x": the mention takes "bob_https")
        if a >= end and b > a:
            keep[a:b] = b"\x01" * (b - a)
            end = b
    # "ftp://": the board shows the editor's as text up to the end of its host; typed text is written "ftp\://", read
    # like any other text (whatever comes before it)
    colon = {m.start() + 3 for m in _FTP.finditer(s) if not keep[m.start()] and not keep[m.start() + 3]}
    out, pos, blank, code = [], 0, True, False
    for line in s.split("\n"):
        start, pos = pos, pos + len(line) + 1
        if not line.strip(" \t"):                       # blank as the board reads it (U+3000 / NBSP are text)
            blank = True
            out.append(line)
            continue
        code = _indent(line) >= 4 and (blank or code)    # an indented code block: shown as typed
        if code and _NUM_ITEM.match(line):               # but the board reads "    1. x" as a list item, and
            code = False                                 # "    1\. x" as code: the line as text, unindented
            k = len(line) - len(line.lstrip(" \t"))
            line, start = line[k:], start + k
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
            if i == mark or ch in _ESC_ANY or (ch == ":" and start + i in colon):
                buf.append("\\")
            elif ch == "_" and not (i and line[i - 1].isascii() and line[i - 1].isalnum()
                                    and i + 1 < len(line) and line[i + 1].isascii() and line[i + 1].isalnum()):
                buf.append("\\")
            elif ch == "<" and _LT_ESC.match(line, i + 1):
                buf.append("\\")
            elif ch == "&" and _AMP_ESC.match(line, i + 1):
                buf.append("\\")
            buf.append(ch)
        out.append("".join(buf))
    return "\n".join(out)


_ED_ESC = frozenset("\\`*[]~_<&")                       # what the editor (26.4.0 on) escapes anywhere
_ED_PREFIX = re.compile(r"[ \t]*(?:(?:[-+*]|\d{1,9}[.)])(?:[ \t]+|$)|>[ \t]?|#{1,6}(?:[ \t]+|$))*")
_ED_ENTITY = re.compile(r"&(?:[A-Za-z]+|#[0-9]+);")         # 26.4.0 escaped "&" before these ("&nbsp;" it writes)
_ED_TAG = re.compile(r"<[A-Za-z/!?]")
# a link 26.4.0's editor made while typing, written as the bare text it linked ("bare" then took any URL, host/path
# or address whose link was itself): nothing in it is the editor's escaping or formatting
_ED_LINKISH = re.compile(rf"(?:[A-Za-z][A-Za-z0-9+.\-]*://|[Ww][Ww][Ww]\.)[^{_NOT_URL}]+"
                         rf"|(?<![A-Za-z0-9@.\-])(?:[A-Za-z0-9\-]+\.)+[A-Za-z]{{2,}}/[^{_NOT_URL}]*")
_UNDERS = re.compile(r"_+")
_ED_CLOSE = re.compile(r"[*~]+(?=[?!.,:;'\")\]]*$)")
_ED_RUN = re.compile(r"\*+|~+")
_ESC_PAIR = re.compile(_E + _E)


def _ed_marks(c: str, n: int) -> Optional[int]:
    """The marks a run of n c's turns on or off where 26.4.0's editor wrote it (1 italic, 2 bold, 4 strike; 0 for a
    lone "~" it left as typed), None for a run it never writes."""
    if c == "*":
        return n if n <= 3 else None
    return 0 if n == 1 else 4 if n <= 3 else None


def _ASCII_ALNUM(c: str) -> bool:
    return c.isascii() and c.isalnum()


def _ed_step(st: int, marks: Optional[int], w: str, a: int, b: int, lo: int, hi: int) -> Optional[int]:
    """The open marks after a run w[a:b] of the line w[lo:hi] that turns marks on or off: a mark it opens has a
    non-space after it, one it closes a non-space before it (the editor moves spaces out of marks; a "~~~" that
    closes ends with the struck text's own "~", which may follow a space: "~~10:00 ~~~12:00"); None if not. A lone * between two letters
    or digits ("5*60", "a*b") or opening before "." ("*.log") is no mark: that is how plain text has them, while
    the editor rarely starts or ends italic inside an English word or number."""
    if marks is None:
        return None
    if w[a] == "*" and b - a == 1 and (a and _ASCII_ALNUM(w[a - 1]) and b < len(w) and _ASCII_ALNUM(w[b])
                                       or marks & ~st and w[b:b + 1] == "."):
        return None
    space_before = a <= lo or w[a - 1].isspace()
    space_after = b >= hi or w[b].isspace()
    if marks & ~st and space_after:
        return None
    if marks & st and space_before and not (b - a == 3 and w[a] == "~"):
        return None
    return st ^ marks


def _ed_mask_prefixes(s: str, mask: str, m2: list) -> None:
    """Masks in m2 the list / quote / heading marks at each line start of s, and a "1\\." "\\-" written there."""
    pos = 0
    for line in s.split("\n"):
        p0 = pos + (len(line) if _HR.match(line) else _ED_PREFIX.match(line).end())
        m2[pos:p0] = _L * (p0 - pos)
        d = p0
        while d < pos + len(line) and s[d].isdigit():
            d += 1
        for e in (p0, d):
            if e + 1 < len(s) and mask[e] == _E and (s[e + 1] in "#>+-=|" if e == p0 else s[e + 1] in ".)"):
                m2[e:e + 2] = _L * 2
        pos += len(line) + 1


def _ed_links(t: str, w: Optional[str] = None) -> Tuple[List[Tuple[int, int]], bool]:
    """The links 26.4.0's editor wrote bare (_ED_LINKISH runs of t) → ([(start, end)], ok). Outside them every
    unescaped * and ~~ it wrote opens or closes bold / italic / strike, and each line closes what it opened (it
    closes marks at a line break). The * and ~ a link ends with ("https://a.com/api/*") may be such marks
    ("**https://a.com/docs**", "~~www.a.com~~,", "https://a.com/x**已更新**": a mark typed right after a link) or
    linked text: whichever leaves every line's marks paired. A mark opened there closes outside links (two
    "https://a.com/api/*, https://b.com/api/*" are a list of addresses), and not next to a path or word: plain
    text has "https://a.com/static/*（備註）; /uploads/*", "url/*；*.log 除外" as more wildcards. When more than one way pairs: the one
    leaving the fewest addresses that end "/*", "/**" or ".*" (a link the mark wraps aside) without a * of their
    own ("*see https://a.com/x/** and https://b.com/y/* done"; stars opening a mark leave none), then the one closing marks at the earliest link,
    as Markdown pairs them ("*see https://wiki/ops* and https://a.com/api/*"). w: t with what is no mark masked
    (same length). ok: False when some line pairs no way (its links then keep what they end with)."""
    runs = []
    for m in _ED_LINKISH.finditer(t):
        x, y = m.span()
        c = _ED_CLOSE.search(t, x + 1, y)
        runs.append((x, c.start() if c else y, c.end() if c else y, y))
    w2 = list(t if w is None else w)
    for x, _, ce, _ in runs:
        w2[x:ce] = _L * (ce - x)                       # the link and what it ends with: decided below
    w = "".join(w2)
    end = [y for _, _, _, y in runs]
    tails = [(cx, ce, i) for i, (_, cx, ce, _) in enumerate(runs) if cx < ce]
    glob = {i: cx - ce if t[cx - 1] in "/." and not (runs[i][0] and t[runs[i][0] - 1] in "*~") else 0
            for cx, ce, i in tails}                    # -(its * count) for an address ending "/*" "/**" ".*"
    ok, r, lo = True, 0, 0
    for line in t.split("\n"):
        hi = lo + len(line)
        events = [(m.start(), m.end(), -1) for m in _ED_RUN.finditer(w, lo, hi)]
        while r < len(tails) and tails[r][0] < hi + 1:
            if tails[r][0] >= lo:
                events.append(tails[r])
            r += 1
        events.sort()
        # open marks (| those opened at a link << 3) → (previous, how many the link left out, addresses left
        # without their own *); the fewest of those, then the marks closing at the earliest link (as Markdown pairs)
        best, back = {0: (None, 0, 0)}, []
        for a, b, i in events:
            new = {}
            for st, (_, _, bare) in best.items():
                if i < 0:
                    s2 = _ed_step(st, _ed_marks(t[a], b - a), w, a, b, lo, hi)
                    if s2 is not None and st >> 3 & st & ~s2 and any(
                            c in "/._-" or _ASCII_ALNUM(c) for c in (t[a - 1], t[b:b + 1] or " ")):
                        s2 = None                      # a mark opened at a link closes next to no path or word
                    if s2 is not None:
                        s2 &= ~((st & ~s2 & 7) << 3)   # what it closed is open no more
                        if s2 not in new or bare < new[s2][2]:
                            new.pop(s2, None)          # (its place: the order of preference of the ways there)
                            new[s2] = (st, 0, bare)
                    continue
                for k in range(min(b - a, 8), -1, -1):  # its last k characters are marks
                    s2, p = st, b - k
                    while s2 is not None and p < b:
                        q = p
                        while q < b and t[q] == t[p]:
                            q += 1
                        marks = None if t[p] == "~" and q - p != 2 else _ed_marks(t[p], q - p)
                        s3 = None if not marks or s2 >> 3 & marks & s2 else _ed_step(s2, marks, w, p, q, lo, hi)
                        s2 = None if s3 is None else s3 & ~((s2 & marks) << 3) | (marks & ~s2 & 7) << 3
                        p = q
                    if s2 is not None:
                        b2 = bare + (glob[i] and k == -glob[i] and not s2 & 7 & ~st)
                        if s2 not in new or b2 < new[s2][2]:
                            new.pop(s2, None)
                            new[s2] = (st, k, b2)
            back.append(new)
            best = new
            if not best:
                break
        if 0 in best:
            st = 0
            for (a, b, i), step in zip(reversed(events), reversed(back)):
                st, k, _ = step[st]
                if k:
                    end[i] = b - k                     # the link ends before the marks
        else:
            ok = False
        lo = hi + 1
    return [(x, e) for (x, _, _, _), e in zip(runs, end)], ok


def editor_like(md: Optional[str]) -> bool:
    """False when md holds something the board's editor (26.4.0 on) never writes, so it can only be plain text
    (for rows of uncertain origin, saved after 26.4.0 came out): outside code, links, URLs and @mentions, a
    backslash that is not one of the editor's escapes, an unclosed `, a [ or ] that is not a link, a "_" that is
    not inside a word, a "*" or "~~" that opens or closes no bold / italic / strike on its line (_ed_links), "<"
    before a letter, or "&" before an entity ("&nbsp;" aside). Text without any of these may be either; it is
    taken as the editor's (lists, headings, quotes, code and emphasis it writes are kept)."""
    if not md:
        return True
    for kind, a, b in _blocks(md):
        if kind == "fence":
            lines = md[a:b].split("\n")
            m = _FENCE.match(lines[0])
            if m and not (len(lines) > 1 and _FENCE.match(lines[-1]) and not _FENCE.match(lines[-1]).group(2).strip()
                          and _FENCE.match(lines[-1]).group(1)[0] == m.group(1)[0]
                          and len(_FENCE.match(lines[-1]).group(1)) >= len(m.group(1))):
                return False                                 # the editor closes every code block it writes
            continue
        s = md[a:b]
        mask, spans = _scan(s)
        m2 = list(mask)
        for la, lb, ta, tb, _, _ in _links(s, mask, spans):
            m2[la:ta] = _L * (ta - la)
            m2[tb:lb] = _L * (lb - tb)
        joined = "".join(m2)
        for x, y, _ in _bare(joined, 0, len(s)):
            m2[x:y] = _L * (y - x)
        for m in MENTION_RE.finditer(s):
            m2[m.start():m.end()] = _L * (m.end() - m.start())
        for m in _HTML_MARK.finditer(mask):
            m2[m.start():m.end()] = _L * (m.end() - m.start())
        _ed_mask_prefixes(s, mask, m2)                       # list / quote / heading marks; "1\." "\-" at a line start
        links, ok = _ed_links(joined, "".join(m2))
        if not ok:
            return False                                     # a * or ~~ that opens or closes nothing it wrote
        for x, y in links:
            m2[x:y] = _L * (y - x)
        t = "".join(m2)
        for m in _ESC_PAIR.finditer(t):                     # escape pairs still in t (line-start ones are masked)
            if s[m.start() + 1] not in _ED_ESC:
                return False                                 # "\." "\-" … where the editor writes none
        if "\\" in t or "`" in t or "[" in t or "]" in t or _ED_TAG.search(t):
            return False
        if any(m.group() != "&nbsp;" for m in _ED_ENTITY.finditer(t)):
            return False
        for m in _UNDERS.finditer(t):
            x, y = m.span()
            if not (x and y < len(t) and t[x - 1].isascii() and t[x - 1].isalnum()
                    and t[y].isascii() and t[y].isalnum() and y - x == 1):
                return False                                 # the editor escapes every "_" outside a word
    return True


_ED_MAILISH = re.compile(r"(?<![A-Za-z0-9._%+\-])[A-Za-z0-9._%+\-]*[A-Za-z0-9._]@[A-Za-z0-9_\-]+"
                         r"(?:\.[A-Za-z0-9_\-]*[A-Za-z0-9])+")


def editor_fix(md: Optional[str]) -> str:
    """Markdown from 26.4.0's editor (editor_like) as the board shows what was typed: that version wrote a link it
    made while typing as the bare text it linked, unescaped ("fs01.corp.com/share/_archive/", a URL ending in "_",
    "_adm_@corp.com"), which the board does not read back as one link; each such run (outside code and [text](url)
    links) is written as from_plain writes it. Everything else is left as it is."""
    if not md:
        return md or ""
    edits = []
    for kind, a, b in _blocks(md):
        if kind == "fence":
            continue
        s = md[a:b]
        mask, spans = _scan(s)
        m2 = list(mask)
        for la, lb, _, _, _, _ in _links(s, mask, spans):
            m2[la:lb] = _L * (lb - la)
        t = "".join(m2)
        _ed_mask_prefixes(s, mask, m2)
        runs = _ed_links(t, "".join(m2))[0] + [m.span() for m in _ED_MAILISH.finditer(t)]
        end = 0
        for x, y in sorted(runs):
            if x < end:
                continue                                  # inside an earlier run
            end = y
            f = _FTP_TEXT.match(s, x, y)                  # "ftp://host" reads as typed: only what follows is written
            new = s[x:f.end()] + from_plain(s[f.end():y]) if f else from_plain(s[x:y])
            if new != s[x:y]:
                edits.append((a + x, a + y, new))
    out, pos = [], 0
    for x, y, rep in edits:
        out += [md[pos:x], rep]
        pos = y
    return "".join(out) + md[pos:]


_CUT_AT = re.compile(r"[\s\[\]*_~`&<!\\@]")
_CUT_BLANK = re.compile(r"\n[ \t]*\n")
# the end of an @mention, address, URL, number or word: a cut inside one would show (and mention) another
_CUT_WORD = re.compile(r"(?<![A-Za-z0-9_.\-@/:%+#?=&~!])[A-Za-z0-9_.\-@/:%+#?=&~!]{1,64}$")
_CUT_WORD_CH = re.compile(r"[A-Za-z0-9_.\-@/:%+#?=&~!]")
_CUT_MENTION = re.compile(r"@[A-Za-z0-9._\-]*$")
_CUT_LOCAL = re.compile(r"[A-Za-z0-9._]")


def _word_cut(s: str, nxt: str) -> int:
    """Where to end s, the text before a cut (nxt: the character after it), so as not to end inside an @mention,
    address, URL, number or word: before that word (of up to 64 characters; in a longer run, before its last
    @mention). len(s) when the cut is not inside one, or the word is all of s (not an @mention). Before an "@" is
    inside one when s ends as an address does before it ("bob" of bob@corp.com, "@kevin" of @kevin@corp.com),
    not after "/" or a space ("@frank.li/" "@george")."""
    if not nxt or not _CUT_WORD_CH.match(nxt) or nxt == "@" and not _CUT_LOCAL.match(s[-1:]):
        return len(s)
    w = _CUT_WORD.search(s, max(0, len(s) - 65)) or _CUT_MENTION.search(s, max(0, len(s) - 65))
    return w.start() if w and (w.start() or s.startswith("@")) else len(s)


def cut(md: str, n: int) -> str:
    """md cut to at most n characters so that what the board shows is the start of what it showed: not inside an
    escape, entity, link, code span or bold / italic mark ("&#20013;", "[報價單](https://…)", "**粗體**" whole or
    not at all). Falls back to the shown text itself (as typed) when no such cut is near."""
    b = _CUT_BLANK.search(md, n, n + 20000)              # what is shown up to there: marks and links end at a
    whole = to_plain(md[:b.start() if b else n + 20000])  # blank line (a very long text is not read to its end)
    v = md[:n]
    for _ in range(40):
        v = v.rstrip()
        k = _word_cut(v, md[len(v):len(v) + 1])
        if k < len(v):
            v = v[:k]                                     # not inside "@alice" / "bob@corp.com" / a URL / "12"
            continue
        if whole.startswith(to_plain(v).rstrip()) and not (len(v) - len(v.rstrip("\\"))) % 2:
            return v
        m = None
        for m in _CUT_AT.finditer(v, max(0, len(v) - 400)):
            pass                                          # the last place a construct could start
        if not m or m.start() == 0:
            break
        v = v[:m.start()]
    v = whole[:n].rstrip()
    return from_plain(v[:_word_cut(v, whole[len(v):len(v) + 1])].rstrip())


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


def fits(md: Optional[str], n: int) -> bool:
    """At most n characters of the text people read (escapes and link addresses do not count)."""
    md = md or ""
    return len(md) <= n or (len(md) <= 4 * n and len(to_plain(md, links="name")) <= n)


def same(a: Optional[str], b: Optional[str]) -> bool:
    """The same text apart from trailing spaces, extra blank lines and line-break style (a save that changes nothing)."""
    return _norm(a) == _norm(b)
