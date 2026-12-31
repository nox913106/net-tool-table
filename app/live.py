"""
What has changed, for the open pages of the administration (GET /api/system/live, ui/src/admin/live.js): each reads its
data again when its own kind of data has changed, by whoever: another administrator, a scheduled job, a command on the host.

Every kind (a "topic") has a number that is different after every change:
  tables    counted by triggers in live_topics, so no code that writes has to remember it. Settings: "settings" for those of
            「外觀與設定」 and 「首頁版面」; an internal one ("_sys_backup" …) is a topic of its own, by its key.
  files     what the page shows from the disk (icons, backups, videos …): when they were last written.
  db        which file the database is: a restore puts another one in its place, and then everything may be different.
Only the numbers are told, never what has changed.
"""
import asyncio
import hashlib
import json
import sqlite3
import time
from pathlib import Path
from typing import Dict, List, Optional

from . import config as C
from . import sync
from .database import DB_PATH, get_db

# table: (topic, the events that count). audit_log: only what is added; that rows past their time are cleaned away is no news.
TABLES = {
    "nodes": ("nodes", "iud"), "auth_links": ("auth_links", "iud"), "users": ("users", "iud"),
    "org_units": ("org", "iud"), "org_members": ("org", "iud"), "directory_people": ("roster", "iud"),
    "ai_providers": ("ai", "iud"), "ai_usage": ("ai", "i"), "audit_log": ("audit", "i"),
}
EVENTS = {"i": "INSERT", "u": "UPDATE", "d": "DELETE"}


def statements() -> List[str]:
    """The table and its triggers, made anew at every start (app/database.py) and in a database that is restored."""
    out = ["CREATE TABLE IF NOT EXISTS live_topics (topic TEXT PRIMARY KEY, n INTEGER NOT NULL)"]

    def add(table: str, event: str, topic: str, when: str = ""):
        # No conflict clause in here: that of the statement which fires the trigger (INSERT OR REPLACE, OR IGNORE) would count instead.
        name = f"live_{table}_{event}"
        out.append(f"DROP TRIGGER IF EXISTS {name}")
        out.append(f"""CREATE TRIGGER {name} AFTER {EVENTS[event]} ON {table} {when} BEGIN
            INSERT INTO live_topics (topic, n) SELECT {topic}, 0 WHERE NOT EXISTS (SELECT 1 FROM live_topics WHERE topic = {topic});
            UPDATE live_topics SET n = n + 1 WHERE topic = {topic};
        END""")

    for table, (topic, events) in TABLES.items():
        for e in events:
            add(table, e, f"'{topic}'")
    for e in "iud":
        key = "OLD.key" if e == "d" else "NEW.key"
        add("settings", e, f"(CASE WHEN substr({key}, 1, 1) = '_' THEN {key} ELSE 'settings' END)",
            "WHEN OLD.value IS NOT NEW.value" if e == "u" else "")
    return out


async def install(db):
    for sql in statements():
        await db.execute(sql)


def install_in(con: sqlite3.Connection):
    """The same in a database file that is about to take the place of this one (app/backup.py)."""
    have = {r[0] for r in con.execute("SELECT name FROM sqlite_master WHERE type = 'table'")}
    if have >= {*TABLES, "settings"}:                    # else: from a version before one of them; the next start makes them all
        for sql in statements():
            con.execute(sql)


# ------------------------------------------------------------------ files
def _files() -> Dict[str, List[Path]]:
    from . import backup, tutorials, upgrade
    from .routes import reports, system
    return {
        "icons": [C.ICON_DIR], "backups": [backup.BACKUP_DIR], "tutorials": [tutorials.DIR / "index.json"],
        "reports": [reports.TEMPLATE, reports.META],
        "tls": [system.REQ_DIR / "result.json", system.REQ_DIR / "state.json", system.TLS_CERT],
        "upgrade": [upgrade.STATE_DIR / "status.json", upgrade.REQUEST],
    }


def _stamp(p: Path) -> str:
    try:
        s = p.stat()
        return f"{s.st_ino}.{s.st_mtime_ns}.{s.st_size}"
    except OSError:
        return "-"


_known: Dict[str, str] = {}
_looking: Optional[asyncio.Future] = None


def _look() -> Dict[str, str]:
    out = {topic: "/".join(_stamp(p) for p in paths) for topic, paths in _files().items()}
    try:
        out["db"] = str(DB_PATH.stat().st_ino)
    except OSError:
        out["db"] = "-"
    return out


async def _on_disk() -> Dict[str, str]:
    """Off the event loop, and one look at a time for all pages: the backups may be on a network drive that does not answer.
    Then what was known before stands."""
    global _looking, _known
    if _looking is None:
        _looking = asyncio.get_running_loop().run_in_executor(None, _look)
    looking = _looking
    done, _ = await asyncio.wait([looking], timeout=2)
    if done:
        if _looking is looking:
            _looking = None
        if not looking.exception():
            _known = looking.result()
    return _known


# ------------------------------------------------------------------ asked by a page
async def topics() -> Dict[str, str]:
    db = await get_db()                                  # first the database: the look at the disk may take a while, and what the page reads meanwhile counts
    try:
        cur = await db.execute("SELECT topic, n FROM live_topics")
        out = {r[0]: str(r[1]) for r in await cur.fetchall()}
    except sqlite3.OperationalError:                     # restored from an old version, and not started again yet
        out = {}
    finally:
        await db.close()
    return {**out, **await _on_disk()}


async def wait(seen: str, gone, seconds: float = 25) -> dict:
    """Answers as soon as something is different from `seen` (the `v` of the answer before; "" = at once), or after `seconds`.
    gone(): has the page been closed?"""
    until = time.monotonic() + seconds
    while True:
        word = sync.next_change()                        # taken before looking: a change in between is not missed
        now = await topics()
        v = hashlib.sha256(json.dumps(now, sort_keys=True).encode()).hexdigest()[:16]
        left = until - time.monotonic()
        if v != seen or left <= 0 or await gone():
            return {"v": v, "topics": now}
        await sync.changed(min(5.0, left), word)         # changes that do not come through this process: within five seconds
