#!/usr/bin/env python3
"""Translations of the web interface.

The interface is written in Traditional Chinese; every text shown to people goes through
_t('中文', ...) in frontend/assets/js and ui/src (the pages made with Vue). frontend/assets/i18n/en.json maps the Chinese text to
English ({0} {1} … are the values filled in). A count can choose the English form:
'{0} {0|card|cards}' (the singular when value 0 is 1; the same in app/i18n_en.json). The same Chinese word
with another meaning: _tc('scale', '日') has its own key 'scale|日'.

    python3 scripts/i18n.py check   # texts used in the code that have no English yet, or not in a _t() at all in a Vue page (exit 1 if any)
    python3 scripts/i18n.py build   # en.json → en.js (the file the pages load)
"""
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
JS = ROOT / "frontend" / "assets" / "js"
VUE = ROOT / "ui" / "src"
EN_JSON = ROOT / "frontend" / "assets" / "i18n" / "en.json"
EN_JS = ROOT / "frontend" / "assets" / "i18n" / "en.js"
CALL = re.compile(r"""_t\(\s*('(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*")""")
CTX = re.compile(r"""_tc\(\s*'([a-z]+)'\s*,\s*('(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*")""")   # _tc('ctx', '中文') → key 'ctx|中文'


def vue_files():
    return sorted(f for f in VUE.rglob("*") if f.suffix in (".vue", ".js"))


def bare():
    """Chinese in a Vue page outside _t() and comments: it would stay Chinese in the English interface.
    A line that is meant to stay ends with "// not translated: why"."""
    out = []
    for f in vue_files():
        src = re.sub(r"<!--.*?-->|/\*.*?\*/|(?<![:'\"])//[^\n]*", lambda m: "\n" * m.group().count("\n"), re.sub(r"[^\n]*// not translated[^\n]*", "", f.read_text(encoding="utf-8")), flags=re.S)
        src = CTX.sub("", CALL.sub("", src))
        out += [(f.relative_to(ROOT).as_posix(), n, line.strip()) for n, line in enumerate(src.split("\n"), 1) if re.search(r"[\u3400-\u9fff]", line)]
    return out


def used():
    keys = {}
    for f in sorted(JS.glob("*.js")) + vue_files():
        if f.name == "i18n.js":
            continue
        src = f.read_text(encoding="utf-8")
        for ctx, m in [("", m) for m in CALL.finditer(src)] + [(m.group(1) + "|", m) for m in CTX.finditer(src)]:
            lit = m.group(m.lastindex)
            if lit.startswith("'"):
                lit = '"' + lit[1:-1].replace('\\\'', "'").replace('"', '\\"') + '"'
            keys.setdefault(ctx + json.loads(lit), f.name)
    return keys


def build():
    d = json.loads(EN_JSON.read_text(encoding="utf-8"))
    EN_JS.write_text("/* English dictionary: Traditional Chinese source text → English. Generated from en.json (scripts/i18n.py build). */\n"
                     "window.TT_I18N_EN = " + json.dumps(d, ensure_ascii=False, separators=(",", ":")) + ";\n", encoding="utf-8")
    print(f"en.js: {len(d)} entries")


def check():
    d = json.loads(EN_JSON.read_text(encoding="utf-8"))
    miss = {k: f for k, f in used().items() if k not in d and not (re.match(r"[a-z]+\|", k) and k.split("|", 1)[1] in d)}
    bad = [k for k, v in d.items() if sorted(re.findall(r"\{\d+\}", k)) != sorted(re.findall(r"\{\d+\}", v))
           or not set(re.findall(r"\{(\d+)\|", v)) <= set(re.findall(r"\{(\d+)\}", k))]
    for k, f in sorted(miss.items(), key=lambda x: x[1]):
        print(f"missing  {f}: {k!r}")
    for k in bad:
        print(f"placeholders differ: {k!r}")
    loose = bare()
    for f, n, line in loose:
        print(f"not in a _t()  {f}:{n}: {line[:90]}")
    print(f"{len(used())} texts in use, {len(miss)} without English, {len(bad)} with mismatched placeholders")
    return 1 if miss or bad or loose else 0


if __name__ == "__main__":
    cmd = sys.argv[1] if len(sys.argv) > 1 else "check"
    sys.exit(build() or 0 if cmd == "build" else check())
