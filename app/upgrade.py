"""
後台「版本紀錄」: the running version, every version in CHANGELOG.md, new versions on GitHub, and the
「升級到最新版」 button (same design as CFXD_DailyReportDocSys).

English: CHANGELOG.en.md holds the same rows in English (installed and pulled from GitHub the same way).
CHANGELOG.md stays the list of versions; with lang="en" each row's text is taken from the English file
when it has that version, else the Chinese row is kept (a version not translated yet, an older GitHub
copy without the file). The Chinese answers are exactly what they were without the English file.

The service has no root rights and cannot upgrade itself. The button only drops a request file in
<data>/upgrade_request/; the tool-table-upgrade.path unit (root) sees it and runs
`tool-table.sh web-upgrade` — exactly what `tool-table.sh upgrade` does on the host (backup first →
the newest tested version → packages → restart → health check). The request's content is never used (only whether it exists);
the source is always the installed git remote. Progress and the log are written by root to
/var/lib/tool-table-upgrade (readable, not writable, by the service).
"""
import json
import os
import re
import subprocess
import time
import urllib.request
from datetime import datetime
from pathlib import Path

from . import config as C
from .database import DB_DIR

APP_DIR = Path(__file__).resolve().parent.parent
REPO = "nox913106/net-tool-table"
CHANGELOG_URL = "https://raw.githubusercontent.com/" + REPO + "/{ref}/CHANGELOG.md"  # pinned to the commit: no stale CDN copy
CHANGELOG_EN_URL = "https://raw.githubusercontent.com/" + REPO + "/{ref}/CHANGELOG.en.md"
UPGRADE_CMD = "sudo bash /opt/tool-table/scripts/tool-table.sh upgrade"
STATE_DIR = Path(os.environ.get("TOOL_TABLE_UPGRADE_STATE") or "/var/lib/tool-table-upgrade")
REQUEST = DB_DIR / "upgrade_request" / "request.json"
ROW = re.compile(r"^\|\s*(v\d+\.\d+\.\d+)\s*\|\s*([^|]*)\|\s*([^|]*)\|\s*([^|]*)\|\s*(.*)\|\s*$")
TYPES = {"X": "核心架構", "Y": "功能", "Z": "修正", "—": "初版"}
_cache: dict = {}


def _git(*args, timeout=10) -> str:
    try:
        r = subprocess.run(["git", "-c", f"safe.directory={APP_DIR}", "-C", str(APP_DIR), *args],
                           capture_output=True, text=True, timeout=timeout)
        return r.stdout.strip() if r.returncode == 0 else ""
    except (OSError, subprocess.SubprocessError):
        return ""


def current() -> dict:
    v = (APP_DIR / "VERSION").read_text().strip() if (APP_DIR / "VERSION").is_file() else "0.0.0"
    return {"version": v, "commit": _git("rev-parse", "--short=7", "HEAD")}


def parse(text: str) -> list:
    rows = []
    for line in (text or "").splitlines():
        m = ROW.match(line)
        if m:
            v, d, c, t, body = (x.strip() for x in m.groups())
            rows.append({"version": v, "date": d, "commit": c.strip("`"), "type": t, "text": body})
    return rows


def english(rows: list, en_text) -> list:
    """The rows with each text from the English changelog where it has the same version (else unchanged)."""
    en = {r["version"]: r["text"] for r in parse(en_text) if r["text"]} if en_text else {}
    return [{**r, "text": en[r["version"]]} if r["version"] in en else r for r in rows]


def changelog(lang: str = "zh-TW") -> list:
    p = APP_DIR / "CHANGELOG.md"
    rows = parse(p.read_text(encoding="utf-8")) if p.is_file() else []
    if lang == "en" and rows:
        pe = APP_DIR / "CHANGELOG.en.md"
        rows = english(rows, pe.read_text(encoding="utf-8") if pe.is_file() else None)
    return rows


def _cached(key, fn, ttl=300):
    hit = _cache.get(key)
    if hit and time.time() - hit[0] < ttl:
        return hit[1]
    val = fn()
    _cache[key] = (time.time(), val)
    return val


def remote_heads() -> tuple:
    """(tested, main): the newest commit that passed the automated tests — the tag "latest", moved only then
    (.github/workflows/windows-portable.yml); the one an upgrade installs — and the newest on main. '' when there is
    none, both '' when the host cannot reach GitHub or this is not a git checkout."""
    def get():
        out = _git("ls-remote", "origin", "refs/heads/main", "refs/tags/latest", "refs/tags/latest^{}", timeout=15)
        refs = {ref: sha for sha, ref in (x.split()[:2] for x in out.splitlines() if len(x.split()) >= 2)}
        return refs.get("refs/tags/latest^{}") or refs.get("refs/tags/latest", ""), refs.get("refs/heads/main", "")
    return _cached("heads", get, ttl=60)


def contains(commit: str) -> bool:
    """Does the running checkout already include this commit (running at or ahead of it)?"""
    try:
        r = subprocess.run(["git", "-c", f"safe.directory={APP_DIR}", "-C", str(APP_DIR), "merge-base", "--is-ancestor", commit, "HEAD"],
                           capture_output=True, text=True, timeout=10)
        return r.returncode == 0
    except (OSError, subprocess.SubprocessError):
        return False


def _ver(v):
    return tuple(int(x) for x in re.findall(r"\d+", v)[:3])


def _fetch(url: str):
    try:
        with urllib.request.urlopen(url, timeout=8) as r:
            return r.read().decode("utf-8", "replace")
    except Exception:
        return None


def new_versions(cur: str, ref: str = "main", lang: str = "zh-TW"):
    """Versions on GitHub newer than the running one (newest first); None when GitHub cannot be read.
    lang="en": the texts from GitHub's CHANGELOG.en.md where it has the version (else the Chinese row)."""
    text = _cached("changelog:" + ref, lambda: _fetch(CHANGELOG_URL.format(ref=ref)))
    if text is None:
        return None
    rows = [r for r in parse(text) if _ver(r["version"]) > _ver(cur)]
    if lang == "en" and rows:
        rows = english(rows, _cached("changelog.en:" + ref, lambda: _fetch(CHANGELOG_EN_URL.format(ref=ref))))
    return rows


def available() -> bool:
    """Is the host's upgrade trigger installed (it comes with an upgrade run on the host once)?"""
    if not C.AUTH:
        return False
    try:
        r = subprocess.run(["systemctl", "is-active", "tool-table-upgrade.path"], capture_output=True, text=True, timeout=5)
        return r.stdout.strip() == "active"
    except (OSError, subprocess.SubprocessError):
        return False


def log_tail(lines=80) -> str:
    try:
        text = (STATE_DIR / "upgrade.log").read_text(encoding="utf-8", errors="replace")[-20000:]
    except OSError:
        return ""
    return "\n".join(re.sub(r"\x1b\[[0-9;]*m", "", text).splitlines()[-lines:])


def status() -> dict:
    """{state: running / done / error, msg, from, to, at, pending, log}; state is empty if never upgraded."""
    st = {}
    try:
        st = json.loads((STATE_DIR / "status.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        pass
    st["pending"] = REQUEST.exists()
    st["log"] = log_tail()
    return st


def busy() -> bool:
    st = status()
    return st["pending"] or st.get("state") == "running"


def request(user: dict):
    REQUEST.parent.mkdir(parents=True, exist_ok=True)
    tmp = REQUEST.with_suffix(".tmp")
    tmp.write_text(json.dumps({"by": (user or {}).get("username"), "at": datetime.now().isoformat(timespec="seconds")}))
    os.replace(tmp, REQUEST)


def overview(refresh: bool = False, lang: str = "zh-TW") -> dict:
    if refresh:
        _cache.clear()
    cur = current()
    head, main = remote_heads()
    # Up to date only when the tested commit is this one or already contained in it (running ahead of it);
    # any other one means there is something to upgrade to, even if its CHANGELOG adds no row.
    have = lambda sha: bool(cur["commit"]) and (sha.startswith(cur["commit"]) or contains(sha))
    up_to_date = bool(head) and have(head)
    waiting = main if main and main != head and not have(main) else ""       # on main, but not (yet) through the tests
    new = [] if up_to_date or not head else new_versions(cur["version"], head, lang)
    rows = changelog(lang)
    return {
        "current": cur, "rows": rows, "types": TYPES,
        "counts": {k: sum(1 for r in rows if r["type"] == k) for k in ("X", "Y", "Z")},
        "remote": head[:7], "up_to_date": up_to_date, "waiting": waiting[:7],
        "new": new,
        "available": available(), "server": C.AUTH, "status": status(), "cmd": UPGRADE_CMD, "repo": REPO,
    }
