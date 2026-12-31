"""
SQLite Database Module for IPMS
Handles database connection and table creation
"""
import logging
import aiosqlite
import functools
import itertools
import os
import re
import sqlite3
from contextlib import asynccontextmanager
from pathlib import Path

from .config import DATA_DIR

# Gantt fields on cards and subtasks: milestone (one date), predecessors (JSON [{"u": uid, "lag": days}]),
# baseline (planned dates saved with "設定基準線"), actual start
GANTT_COLS = (("milestone", "INTEGER NOT NULL DEFAULT 0"), ("deps", "TEXT"), ("base_start", "TEXT"),
              ("base_due", "TEXT"), ("started_at", "TEXT"), ("win", "TEXT"))   # win: the shared window it needs
# Cards only: kind (ops = everyday work, project = a project with its own pages), the project an ops card
# belongs to, and the projects' order of importance set by the managers
PROJECT_COLS = (("kind", "TEXT NOT NULL DEFAULT 'ops'"), ("project_id", "INTEGER REFERENCES tasks(id) ON DELETE SET NULL"),
                ("rank", "INTEGER"),
                ("outline_style", "TEXT"))   # the level prefix shown before titles (alpha / num / zh / pts / none); a project's applies to its cards

# Database path (TOOL_TABLE_DATA_DIR, default ./data)
DB_DIR = DATA_DIR
DB_PATH = DB_DIR / "tool-table.db"

def ensure_db_dir():
    """Ensure data directory exists"""
    DB_DIR.mkdir(parents=True, exist_ok=True)

# Who is making the change (set per request by app/auth.py) — written to change_log by the capture triggers
import contextvars
ACTOR = contextvars.ContextVar("tt_actor", default=None)
CAPTURE = {"on": False}             # change capture for Teams digests (app/teams.py turns it on when a channel wants changes)

# Fields whose changes go into Teams change digests. Values are logged raw; app/teams.py formats them.
TASK_FIELDS = ("title", "status", "priority", "start_at", "due_at", "milestone", "blocked_reason", "kind", "project_id", "description", "deps", "win", "outline_style")
SUB_FIELDS = ("title", "status", "assignee_id", "start_at", "due_at", "milestone", "body", "deps", "win")


def _capture_sql() -> list:
    """TEMP triggers (this connection only): every change to cards, subtasks and owners → change_log, with the actor."""
    actor = "(SELECT user_id FROM temp.tt_actor LIMIT 1)"
    upd_t = " ".join(f"""INSERT INTO change_log (actor_id, tbl, row_id, card_id, field, old, new)
                         SELECT {actor}, 't', NEW.id, NEW.id, '{f}', OLD.{f}, NEW.{f} WHERE OLD.{f} IS NOT NEW.{f};""" for f in TASK_FIELDS)
    upd_s = " ".join(f"""INSERT INTO change_log (actor_id, tbl, row_id, card_id, field, old, new)
                         SELECT {actor}, 's', NEW.id, NEW.task_id, '{f}', OLD.{f}, NEW.{f}
                         WHERE OLD.{f} IS NOT NEW.{f} AND (NEW.is_task = 1 OR OLD.is_task = 1);""" for f in SUB_FIELDS)
    return [
        f"CREATE TEMP TRIGGER IF NOT EXISTS ttc_t_u AFTER UPDATE ON main.tasks BEGIN {upd_t} END",
        f"""CREATE TEMP TRIGGER IF NOT EXISTS ttc_t_i AFTER INSERT ON main.tasks BEGIN
            INSERT INTO change_log (actor_id, tbl, row_id, card_id, field, old, new) VALUES ({actor}, 't', NEW.id, NEW.id, '+', NULL, NEW.title); END""",
        f"""CREATE TEMP TRIGGER IF NOT EXISTS ttc_t_d AFTER DELETE ON main.tasks BEGIN
            INSERT INTO change_log (actor_id, tbl, row_id, card_id, field, old, new) VALUES ({actor}, 't', OLD.id, OLD.id, '-', OLD.title, NULL); END""",
        f"CREATE TEMP TRIGGER IF NOT EXISTS ttc_s_u AFTER UPDATE ON main.task_comments BEGIN {upd_s} END",
        f"""CREATE TEMP TRIGGER IF NOT EXISTS ttc_s_i AFTER INSERT ON main.task_comments BEGIN
            INSERT INTO change_log (actor_id, tbl, row_id, card_id, field, old, new)
            VALUES ({actor}, CASE WHEN NEW.is_task = 1 THEN 's' ELSE 'c' END, NEW.id, NEW.task_id, '+', NULL,
                    CASE WHEN NEW.is_task = 1 THEN NEW.title ELSE substr(NEW.body, 1, 200) END); END""",
        f"""CREATE TEMP TRIGGER IF NOT EXISTS ttc_s_d AFTER DELETE ON main.task_comments WHEN OLD.is_task = 1 BEGIN
            INSERT INTO change_log (actor_id, tbl, row_id, card_id, field, old, new) VALUES ({actor}, 's', OLD.id, OLD.task_id, '-', OLD.title, NULL); END""",
        f"""CREATE TEMP TRIGGER IF NOT EXISTS ttc_m_i AFTER INSERT ON main.task_members WHEN NEW.role = 'assignee' BEGIN
            INSERT INTO change_log (actor_id, tbl, row_id, card_id, field, old, new) VALUES ({actor}, 'm', NEW.user_id, NEW.task_id, 'assignee', NULL, NEW.user_id); END""",
        f"""CREATE TEMP TRIGGER IF NOT EXISTS ttc_m_d AFTER DELETE ON main.task_members WHEN OLD.role = 'assignee' BEGIN
            INSERT INTO change_log (actor_id, tbl, row_id, card_id, field, old, new) VALUES ({actor}, 'm', OLD.user_id, OLD.task_id, 'assignee', OLD.user_id, NULL); END""",
    ]


# ---- 活動紀錄 (task_activity): who changed what on a card, kept for good and synced like the board (insert only)
# Written by TEMP triggers that every connection gets (get_db), so every route, background job and import is
# covered without touching them. Skipped while a sync is applying the other side's rows (sync_ctx): each change
# is logged once, on the side where it was made, and travels from there as its own row.
#   kind   t card field · s subtask (field, '+' added, '-' deleted, is_task) · c comment ('+', 'reply', '-')
#          m people on the card (assignee / done) · time (minutes: '+', '-', 'minutes') · file ('+', '-')
#          conv 轉成卡片: 'out' on the card the item left (row_uid its uid; old {path, parent: the item above it, uid,
#          assignee: username}, a bare path before; new the card's uid) · 'in' on the new card (old the card it left)
#   auto   0 by a person · 1 a roll-up following the subtasks (系統 依子任務) · 2 the system (overdue sweep, no actor)
#   old / new  as stored (statuses, dates raw), except: people → username, project / parent → its title,
#          description / body → NULL (only "changed"), repeat → "rule|every", baseline → "start|due", blocked → reason
#   row_uid / label  the subtask concerned (its uid, and its title then: still readable once it is deleted)
ACTIVITY_SINCE = "_activity_since"            # settings: when this database started logging (older cards say so)
FRESH = contextvars.ContextVar("tt_fresh_cards", default=None)   # cards made earlier in this request (Excel import)
SYSTEM = contextvars.ContextVar("tt_system", default=False)       # a background job (app/main.py's scheduler: 賈維斯 開始日自動開工): 系統
AUTO_ROLLUP, AUTO_SYSTEM, AUTO_OFF = 1, 2, 3                       # temp.tt_auto kinds (activity())


def _activity_sql() -> str:
    """The temp tables and TEMP triggers that write task_activity on this connection (one script)."""
    uid = "lower(hex(randomblob(16)))"
    at = ("strftime('%Y-%m-%d %H:%M:%f', 'now', COALESCE((SELECT v FROM main.sync_state WHERE k = 'offset'), '+0 seconds'))")
    act = ("CASE WHEN EXISTS (SELECT 1 FROM temp.tt_auto WHERE kind = 2) THEN NULL "
           "ELSE (SELECT user_id FROM temp.tt_actor LIMIT 1) END")
    auto = "COALESCE((SELECT MAX(kind) FROM temp.tt_auto WHERE kind < 3), 0)"
    live = "NOT EXISTS (SELECT 1 FROM main.sync_ctx) AND NOT EXISTS (SELECT 1 FROM temp.tt_auto WHERE kind = 3)"
    ins = "INSERT INTO task_activity (uid, at, actor_id, task_id, kind, row_uid, label, field, old, new, auto)"

    def fresh(card):                      # not a card made on this connection (its creation is the one entry)
        return f"NOT EXISTS (SELECT 1 FROM temp.tt_new WHERE id = {card})"

    def alive(card):                      # not a row removed with its card (the card's log goes with it)
        return f"EXISTS (SELECT 1 FROM main.tasks WHERE id = {card})"

    def who(col):
        return f"(SELECT username FROM main.users WHERE id = {col})"

    def ttl(table, col):                  # a project's / parent's title (a deleted one: its number)
        return (f"CASE WHEN {col} IS NULL THEN NULL ELSE COALESCE((SELECT title FROM main.{table} WHERE id = {col}), "
                f"'#' || {col}) END")

    def changes(fields):                  # (field, old, new, changed) rows → a derived table
        return " UNION ALL ".join(f"SELECT '{f}' AS f, {o} AS o, {n} AS n, ({ch}) AS ch" for f, o, n, ch in fields)

    def plain(*names, both="1"):
        return [(f, f"OLD.{f}", f"NEW.{f}", f"{both} AND OLD.{f} IS NOT NEW.{f}") for f in names]

    rep = "CASE WHEN {r}.repeat IS NULL THEN NULL ELSE {r}.repeat || '|' || COALESCE({r}.repeat_every, 1) END"
    base = ("CASE WHEN {r}.base_start IS NULL AND {r}.base_due IS NULL THEN NULL "
            "ELSE COALESCE({r}.base_start, '') || '|' || COALESCE({r}.base_due, '') END")
    blk = "CASE WHEN {r}.blocked_at IS NULL THEN NULL ELSE COALESCE({r}.blocked_reason, '') END"
    card_fields = [
        *plain("title", "status", "priority", "start_at", "due_at", "milestone", "kind", "deps", "win", "outline_style",
               "remind", "tags", "started_at"),
        ("description", "NULL", "NULL", "OLD.description IS NOT NEW.description"),
        ("project_id", ttl("tasks", "OLD.project_id"), ttl("tasks", "NEW.project_id"), "OLD.project_id IS NOT NEW.project_id"),
        ("repeat", rep.format(r="OLD"), rep.format(r="NEW"),
         "OLD.repeat IS NOT NEW.repeat OR (NEW.repeat IS NOT NULL AND COALESCE(OLD.repeat_every, 1) IS NOT COALESCE(NEW.repeat_every, 1))"),
        ("baseline", base.format(r="OLD"), base.format(r="NEW"), "OLD.base_start IS NOT NEW.base_start OR OLD.base_due IS NOT NEW.base_due"),
        ("blocked", blk.format(r="OLD"), blk.format(r="NEW"),
         "(OLD.blocked_at IS NULL) != (NEW.blocked_at IS NULL) OR (NEW.blocked_at IS NOT NULL AND OLD.blocked_reason IS NOT NEW.blocked_reason)"),
    ]
    both = "OLD.is_task = 1 AND NEW.is_task = 1"
    sub_fields = [
        ("is_task", "OLD.is_task", "NEW.is_task", "OLD.is_task IS NOT NEW.is_task"),
        *plain("title", "status", "start_at", "due_at", "milestone", "deps", "win", "priority", "estimate_minutes", "remind",
               "started_at", both=both),
        ("assignee", who("OLD.assignee_id"), who("NEW.assignee_id"), f"{both} AND OLD.assignee_id IS NOT NEW.assignee_id"),
        ("baseline", base.format(r="OLD"), base.format(r="NEW"),
         f"{both} AND (OLD.base_start IS NOT NEW.base_start OR OLD.base_due IS NOT NEW.base_due)"),
        ("body", "NULL", "NULL", f"{both} AND OLD.body IS NOT NEW.body"),
        ("task_parent_id", ttl("task_comments", "OLD.task_parent_id"), ttl("task_comments", "NEW.task_parent_id"),
         f"{both} AND OLD.task_parent_id IS NOT NEW.task_parent_id"),
    ]
    sub_of = "(SELECT {c} FROM main.task_comments WHERE id = {i} AND is_task = 1)"     # the subtask a row belongs to
    # the columns they read: an UPDATE that sets none of them (updated_at, rank, a uid…) leaves the trigger out entirely
    card_cols = ("title", "status", "priority", "start_at", "due_at", "milestone", "kind", "deps", "win", "outline_style",
                 "remind", "tags", "started_at", "description", "project_id", "repeat", "repeat_every", "base_start",
                 "base_due", "blocked_at", "blocked_reason")
    sub_cols = ("is_task", "title", "status", "start_at", "due_at", "milestone", "deps", "win", "priority",
                "estimate_minutes", "remind", "started_at", "base_start", "base_due", "assignee_id", "body", "task_parent_id")
    return f"""
CREATE TEMP TABLE IF NOT EXISTS tt_actor (user_id INTEGER);
CREATE TEMP TABLE IF NOT EXISTS tt_auto (kind INTEGER NOT NULL);
CREATE TEMP TABLE IF NOT EXISTS tt_new (id INTEGER PRIMARY KEY);
CREATE TEMP TRIGGER IF NOT EXISTS tta_t_i AFTER INSERT ON main.tasks WHEN NOT EXISTS (SELECT 1 FROM main.sync_ctx) BEGIN
  INSERT OR IGNORE INTO tt_new (id) VALUES (NEW.id);
END;
CREATE TEMP TRIGGER IF NOT EXISTS tta_t_u AFTER UPDATE OF {', '.join(card_cols)} ON main.tasks WHEN {live} AND {fresh('NEW.id')} BEGIN
  {ins} SELECT {uid}, {at}, {act}, NEW.id, 't', NULL, NULL, x.f, x.o, x.n, {auto}
  FROM ({changes(card_fields)}) x WHERE x.ch;
END;
CREATE TEMP TRIGGER IF NOT EXISTS tta_s_u AFTER UPDATE OF {', '.join(sub_cols)} ON main.task_comments
WHEN {live} AND (OLD.is_task = 1 OR NEW.is_task = 1) AND {fresh('NEW.task_id')} BEGIN
  {ins} SELECT {uid}, {at}, {act}, NEW.task_id, 's', NEW.uid, CASE WHEN NEW.is_task = 1 THEN NEW.title ELSE OLD.title END,
               x.f, x.o, x.n, {auto}
  FROM ({changes(sub_fields)}) x WHERE x.ch;
END;
CREATE TEMP TRIGGER IF NOT EXISTS tta_c_i AFTER INSERT ON main.task_comments WHEN {live} AND {fresh('NEW.task_id')} BEGIN
  UPDATE task_comments SET uid = {uid} WHERE id = NEW.id AND uid IS NULL AND NEW.is_task = 1;
  {ins} SELECT {uid}, {at}, {act}, NEW.task_id,
    CASE WHEN NEW.is_task = 1 THEN 's' ELSE 'c' END,
    CASE WHEN NEW.is_task = 1 THEN (SELECT uid FROM main.task_comments WHERE id = NEW.id) ELSE {sub_of.format(c='uid', i='NEW.parent_id')} END,
    CASE WHEN NEW.is_task = 1 THEN NEW.title ELSE {sub_of.format(c='title', i='NEW.parent_id')} END,
    CASE WHEN NEW.is_task = 1 OR NEW.parent_id IS NULL OR {sub_of.format(c='1', i='NEW.parent_id')} IS NOT NULL THEN '+' ELSE 'reply' END,
    CASE WHEN NEW.is_task = 1 THEN {sub_of.format(c='title', i='NEW.task_parent_id')} END,
    CASE WHEN NEW.is_task = 1 THEN NEW.title END, {auto};
END;
CREATE TEMP TRIGGER IF NOT EXISTS tta_c_d AFTER DELETE ON main.task_comments
WHEN {live} AND {alive('OLD.task_id')} AND {fresh('OLD.task_id')}
  AND (OLD.parent_id IS NULL OR EXISTS (SELECT 1 FROM main.task_comments WHERE id = OLD.parent_id))
  AND (OLD.task_parent_id IS NULL OR EXISTS (SELECT 1 FROM main.task_comments WHERE id = OLD.task_parent_id)) BEGIN
  {ins} SELECT {uid}, {at}, {act}, OLD.task_id,
    CASE WHEN OLD.is_task = 1 THEN 's' ELSE 'c' END,
    CASE WHEN OLD.is_task = 1 THEN OLD.uid ELSE {sub_of.format(c='uid', i='OLD.parent_id')} END,
    CASE WHEN OLD.is_task = 1 THEN OLD.title ELSE {sub_of.format(c='title', i='OLD.parent_id')} END,
    '-', CASE WHEN OLD.is_task = 1 THEN OLD.title END, NULL, {auto};
END;
CREATE TEMP TRIGGER IF NOT EXISTS tta_m_i AFTER INSERT ON main.task_members WHEN {live} AND NEW.role IN ('assignee', 'pm', 'member') AND {fresh('NEW.task_id')} BEGIN
  {ins} VALUES ({uid}, {at}, {act}, NEW.task_id, 'm', NULL, NULL, NEW.role, NULL, {who('NEW.user_id')}, {auto});
END;
CREATE TEMP TRIGGER IF NOT EXISTS tta_m_d AFTER DELETE ON main.task_members
WHEN {live} AND OLD.role IN ('assignee', 'pm', 'member') AND {alive('OLD.task_id')} AND {fresh('OLD.task_id')}
  AND EXISTS (SELECT 1 FROM main.users WHERE id = OLD.user_id) BEGIN
  {ins} VALUES ({uid}, {at}, {act}, OLD.task_id, 'm', NULL, NULL, OLD.role, {who('OLD.user_id')}, NULL, {auto});
END;
CREATE TEMP TRIGGER IF NOT EXISTS tta_m_u AFTER UPDATE OF done_at ON main.task_members
WHEN {live} AND (OLD.done_at IS NULL) != (NEW.done_at IS NULL) AND {fresh('NEW.task_id')} BEGIN
  {ins} VALUES ({uid}, {at}, {act}, NEW.task_id, 'm', NULL, NULL, 'done',
                CASE WHEN NEW.done_at IS NULL THEN {who('NEW.user_id')} END, CASE WHEN NEW.done_at IS NOT NULL THEN {who('NEW.user_id')} END, {auto});
END;
CREATE TEMP TRIGGER IF NOT EXISTS tta_w_i AFTER INSERT ON main.task_time WHEN {live} AND NEW.minutes IS NOT NULL AND {fresh('NEW.task_id')} BEGIN
  {ins} SELECT {uid}, {at}, {act}, NEW.task_id, 'time', c.uid, c.title, '+', NULL, NEW.minutes, {auto}
  FROM main.task_comments c WHERE c.id = NEW.comment_id;
END;
CREATE TEMP TRIGGER IF NOT EXISTS tta_w_u AFTER UPDATE OF minutes ON main.task_time
WHEN {live} AND NEW.minutes IS NOT NULL AND OLD.minutes IS NOT NEW.minutes AND {fresh('NEW.task_id')} BEGIN
  {ins} SELECT {uid}, {at}, {act}, NEW.task_id, 'time', c.uid, c.title,
    CASE WHEN OLD.minutes IS NULL THEN '+' ELSE 'minutes' END,
    CASE WHEN OLD.minutes IS NULL THEN 'timer' ELSE OLD.minutes END, NEW.minutes, {auto}
  FROM main.task_comments c WHERE c.id = NEW.comment_id;
END;
CREATE TEMP TRIGGER IF NOT EXISTS tta_w_d AFTER DELETE ON main.task_time
WHEN {live} AND OLD.minutes IS NOT NULL AND {alive('OLD.task_id')} AND {fresh('OLD.task_id')} BEGIN
  {ins} SELECT {uid}, {at}, {act}, OLD.task_id, 'time', c.uid, c.title, '-', OLD.minutes, NULL, {auto}
  FROM main.task_comments c WHERE c.id = OLD.comment_id;
END;
CREATE TEMP TRIGGER IF NOT EXISTS tta_f_i AFTER INSERT ON main.task_images
WHEN {live} AND NEW.pending = 0 AND {fresh('NEW.task_id')}
  AND (NEW.comment_id IS NULL OR {sub_of.format(c='1', i='NEW.comment_id')} IS NOT NULL) BEGIN
  {ins} VALUES ({uid}, {at}, {act}, NEW.task_id, 'file', {sub_of.format(c='uid', i='NEW.comment_id')},
                {sub_of.format(c='title', i='NEW.comment_id')}, '+', NULL, NEW.name, {auto});
END;
CREATE TEMP TRIGGER IF NOT EXISTS tta_f_d AFTER DELETE ON main.task_images
WHEN {live} AND OLD.pending = 0 AND {alive('OLD.task_id')} AND {fresh('OLD.task_id')}
  AND (OLD.comment_id IS NULL OR {sub_of.format(c='1', i='OLD.comment_id')} IS NOT NULL) BEGIN
  {ins} VALUES ({uid}, {at}, {act}, OLD.task_id, 'file', {sub_of.format(c='uid', i='OLD.comment_id')},
                {sub_of.format(c='title', i='OLD.comment_id')}, '-', OLD.name, NULL, {auto});
END;
"""


_ACTIVITY_SCRIPT = None


def _activity_script() -> str:
    global _ACTIVITY_SCRIPT
    if _ACTIVITY_SCRIPT is None:
        _ACTIVITY_SCRIPT = _activity_sql()
    return _ACTIVITY_SCRIPT


@asynccontextmanager
async def activity(db, kind: int):
    """What this connection writes meanwhile is logged as kind: AUTO_ROLLUP (a roll-up: 系統 依子任務), AUTO_SYSTEM
    (the system, no actor: the overdue sweep) or AUTO_OFF (not logged: a note that repeats an entry already made)."""
    if not db.in_transaction:
        # The temp row below would open a transaction that has no lock yet. What is read in it, then written, fails at once
        # ("database is locked") when another request does the same at that moment: take the write lock first and wait for it.
        await db.execute("BEGIN IMMEDIATE")
    try:
        await db.execute("INSERT INTO temp.tt_auto (kind) VALUES (?)", (kind,))
        added = True
    except Exception:                          # a connection without the activity log (not from get_db)
        added = False
    try:
        yield
    finally:
        if added:
            await db.execute("DELETE FROM temp.tt_auto WHERE rowid = (SELECT MAX(rowid) FROM temp.tt_auto)")


def rolls_up(fn):
    """A roll-up (the card / a subtask following its subtasks): what it changes is logged as 系統 依子任務."""
    @functools.wraps(fn)
    async def inner(db, *args, **kwargs):
        async with activity(db, AUTO_ROLLUP):
            return await fn(db, *args, **kwargs)
    return inner


# ---- rich text (app/richtext.py): descriptions and comment bodies are Markdown since 26.4.0
RICH_SINCE = "2026-12-05T20:26:32"        # 26.4.0, the first version whose editor writes Markdown, was published (UTC, as sync_clock)
RICH_FIELDS = (("tasks", "description"), ("task_comments", "body"))


def _md_plain(s):
    """SQL md_plain(text): what a description / comment reads as (search matches what people see)."""
    from . import richtext
    return richtext.to_plain(s) if s else s


def rich_text_once(con) -> int:
    """Rows written before the editor are plain text: turn them, once, into Markdown that shows exactly as it
    was typed (richtext.from_plain). Text saved since 26.4.0 may already be the editor's Markdown: kept (only
    the bare links 26.4.0 wrote unescaped are fixed, richtext.editor_fix) unless it holds something the editor
    never writes (richtext.editor_like). Not an edit: no sync clock moves and nothing is sent (every standalone copy runs
    this itself when it updates to this version, before it syncs). con: a sqlite3 connection — init_db runs it
    at every start (once per database), backup.restore on the restored file. Returns the rows changed."""
    from . import richtext
    tables = {r[0] for r in con.execute("SELECT name FROM sqlite_master WHERE type = 'table'")}
    if "settings" not in tables or con.execute("SELECT 1 FROM settings WHERE key = '_migr_richtext'").fetchone():
        return 0
    changed, quiet = 0, "sync_ctx" in tables
    if quiet:
        con.execute("INSERT INTO sync_ctx (k) VALUES (-26)")
    try:
        for table, field in RICH_FIELDS:
            if table not in tables:
                continue
            cols = {r[1] for r in con.execute(f"PRAGMA table_info({table})")}
            ts = (f"(SELECT c.ts FROM sync_clock c WHERE c.tbl = '{table}' AND c.uid = x.uid AND c.field = '{field}')"
                  if "sync_clock" in tables and "uid" in cols else "NULL")
            rows = con.execute(f"SELECT x.id, x.{field}, {ts} FROM {table} x "
                               f"WHERE x.{field} IS NOT NULL AND x.{field} != ''").fetchall()
            for rid, text, at in rows:
                if at and at >= RICH_SINCE and richtext.editor_like(text):
                    new = richtext.editor_fix(text)           # saved by the editor (or could have been)
                else:
                    new = richtext.from_plain(text)
                if new != text:
                    con.execute(f"UPDATE {table} SET {field} = ? WHERE id = ?", (new, rid))
                    changed += 1
    finally:
        if quiet:
            con.execute("DELETE FROM sync_ctx WHERE k = -26")
    con.execute("INSERT OR REPLACE INTO settings (key, value) VALUES ('_migr_richtext', '1')")
    return changed


def close_open_once(con) -> int:
    """Cards closed before 26.13.0 may still have open subtasks; in the 歷史區 nobody can change them any more and the
    case looks unfinished. Once per database: every open item of a closed card is closed the same way (complete /
    canceled), as closing a card now does (routes/tasks.close_below), dated when the card was closed. Not logged in
    活動紀錄 and the card itself is not touched. A copy linked to a server gets this from the server. con: a sqlite3
    connection (init_db at start, backup.restore on the restored file). Returns the items changed."""
    cols = {r[1] for r in con.execute("PRAGMA table_info(tasks)")}
    tables = {r[0] for r in con.execute("SELECT name FROM sqlite_master WHERE type = 'table'")}
    if "closed_at" not in cols or not {"settings", "sync_state", "task_comments", "task_time"} <= tables \
            or con.execute("SELECT 1 FROM settings WHERE key = '_migr_close_open'").fetchone():
        return 0
    n = 0
    if not con.execute("SELECT 1 FROM sync_state WHERE k = 'token' AND COALESCE(v, '') != ''").fetchone():
        at = "(SELECT COALESCE(t.completed_at, t.closed_at, t.updated_at) FROM tasks t WHERE t.id = task_id)"
        todo = """SELECT c.id FROM task_comments c JOIN tasks t ON t.id = c.task_id WHERE c.is_task = 1
                  AND t.status IN ('complete', 'canceled') AND COALESCE(c.status, 'new') NOT IN ('complete', 'canceled')"""
        con.execute(f"""UPDATE task_time SET ended_at = MAX(started_at, {at}),
                               minutes = MAX(1, CAST(ROUND((julianday(MAX(started_at, {at})) - julianday(started_at)) * 1440) AS INTEGER))
                        WHERE ended_at IS NULL AND started_at IS NOT NULL AND comment_id IN ({todo})""")
        n = con.execute(f"""UPDATE task_comments SET status = (SELECT t.status FROM tasks t WHERE t.id = task_id),
                                   completed_at = CASE WHEN (SELECT t.status FROM tasks t WHERE t.id = task_id) = 'complete' THEN {at} END
                            WHERE id IN ({todo})""").rowcount
    con.execute("INSERT OR REPLACE INTO settings (key, value) VALUES ('_migr_close_open', '1')")
    return n


_WRITES = re.compile(r"(?:\s|--[^\n]*\n|/\*.*?\*/)*(?:INSERT|UPDATE|DELETE|REPLACE|WITH|BEGIN|SAVEPOINT)\b", re.I | re.S)
_SQL_CALLS = {"execute", "executemany", "executescript", "_execute_insert", "_execute_fetchall"}


_warned = set()


def _warn_once(what: str, e: Exception):
    if what not in _warned:
        _warned.add(what)
        logging.getLogger("tool_table").error("%s: %s (SQLite %s)", what, e, sqlite3.sqlite_version)


def activity_since_once(con):
    """Until 26.20.3 the triggers named their tables "main.…", which SQLite up to 3.50
    refuses inside a trigger (Ubuntu 22.04 / 24.04, Debian 12 / 13): there 活動紀錄 stayed empty although it said since when
    it was kept. Once per database, on such a host: kept from now on."""
    if con.execute("SELECT 1 FROM settings WHERE key = '_migr_activity_since'").fetchone():
        return
    try:
        con.execute("CREATE TEMP TRIGGER tt_probe AFTER DELETE ON main.sync_ctx BEGIN DELETE FROM main.sync_ctx WHERE k = -99; END")
        con.execute("DROP TRIGGER temp.tt_probe")
    except sqlite3.OperationalError:
        con.execute("UPDATE settings SET value = strftime('%Y-%m-%d %H:%M:%S', 'now') WHERE key = ?", (ACTIVITY_SINCE,))
    con.execute("INSERT OR REPLACE INTO settings (key, value) VALUES ('_migr_activity_since', '1')")


class _Rows:
    """What a finished query found, used like the sqlite3 cursor it was read from (see _Db)."""
    arraysize = 1

    def __init__(self, cur):
        self.description, self.rowcount, self.lastrowid = cur.description, cur.rowcount, cur.lastrowid
        self.connection, self.row_factory = cur.connection, cur.row_factory
        try:
            self._left = iter(cur.fetchall())
        finally:
            cur.close()

    def fetchone(self):
        return next(self._left, None)

    def fetchmany(self, size=None):
        return list(itertools.islice(self._left, self.arraysize if size is None else size))

    def fetchall(self):
        return list(self._left)

    def close(self):
        self._left = iter(())


class _Db(aiosqlite.Connection):
    """A connection from get_db. The 活動紀錄 triggers go in just before its first write: a connection that only
    reads (most of them) never pays for them. Installed before any write, so never inside a transaction.

    A query is read to its end at once. While one is only partly read, SQLite keeps the file locked for reading: the
    request's own save then failed at once ("database is locked") when somebody else was saving, and because the error
    held on to the query, the lock stayed after the request and every save waited up to 20 seconds."""
    _tt_todo = None                            # (actor, fresh cards, system) until the triggers are in

    async def _execute(self, fn, *args, **kwargs):
        if (self._tt_todo is not None and getattr(fn, "__name__", "") in _SQL_CALLS and args
                and (fn.__name__ == "executescript" or (isinstance(args[0], str) and _WRITES.match(args[0])))):
            todo, self._tt_todo = self._tt_todo, None
            try:
                await super()._execute(self._tt_install, *todo)
            except Exception as e:             # never let the log get in the way of the work itself, but do say so
                _warn_once("活動紀錄 is not being written", e)
        if getattr(fn, "__name__", "") == "execute":
            return await super()._execute(self._tt_read, fn, *args, **kwargs)
        return await super()._execute(fn, *args, **kwargs)

    @staticmethod
    def _tt_read(fn, *args, **kwargs):         # (on the connection's thread: one hop)
        cur = fn(*args, **kwargs)
        return cur if cur.description is None else _Rows(cur)

    def _tt_install(self, actor, fresh, system=False):   # (on the connection's thread: one hop)
        con = self._conn
        if con.execute("SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' "
                       "AND name IN ('task_activity', 'sync_ctx', 'sync_state')").fetchone()[0] != 3:
            return                             # a database not migrated yet (e.g. a restore in progress): no log
        con.executescript(_activity_script()
                          + "INSERT INTO temp.tt_actor (user_id) SELECT "
                          + f"{int(actor) if actor is not None else 'NULL'} WHERE NOT EXISTS (SELECT 1 FROM temp.tt_actor);"
                          + "".join(f"INSERT OR IGNORE INTO temp.tt_new (id) VALUES ({int(i)});" for i in (fresh or ()))
                          + (f"INSERT INTO temp.tt_auto (kind) VALUES ({AUTO_SYSTEM});" if system else ""))


async def get_db():
    """Get database connection"""
    ensure_db_dir()
    # 20 s instead of 5: a backup reads the whole file in one go, and to a slow disk or NAS that may take longer
    db = await _Db(lambda: sqlite3.connect(DB_PATH, timeout=20), 64)
    db.row_factory = aiosqlite.Row
    await db.execute("PRAGMA foreign_keys = ON")
    await db.create_function("md_plain", 1, _md_plain, deterministic=True)
    db._tt_todo = (ACTOR.get(), FRESH.get(), SYSTEM.get())   # 活動紀錄: who, the cards this request made, a background job (see _Db)
    if CAPTURE["on"]:
        try:
            await db.execute("CREATE TEMP TABLE IF NOT EXISTS tt_actor (user_id INTEGER)")
            for sql in _capture_sql():
                await db.execute(sql)
            await db.execute("INSERT INTO temp.tt_actor (user_id) SELECT ? WHERE NOT EXISTS (SELECT 1 FROM temp.tt_actor)",
                             (ACTOR.get(),))
            await db.commit()                  # the request starts outside a transaction (see activity())
        except Exception as e:                 # never let notifications get in the way of the work itself, but do say so
            _warn_once("card changes are not reported to Teams", e)
    return db

async def init_db():
    """Initialize database tables"""
    ensure_db_dir()
    async with aiosqlite.connect(DB_PATH) as db:
        # Nodes table - unified hierarchy
        await db.execute("""
            CREATE TABLE IF NOT EXISTS nodes (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                parent_id INTEGER,
                code TEXT UNIQUE,
                name TEXT NOT NULL,
                node_type TEXT NOT NULL CHECK(node_type IN ('folder', 'link')),
                icon TEXT,
                url TEXT,
                sort_order INTEGER DEFAULT 0,
                is_active BOOLEAN DEFAULT TRUE,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (parent_id) REFERENCES nodes(id) ON DELETE CASCADE
            )
        """)
        
        # Auth links table
        await db.execute("""
            CREATE TABLE IF NOT EXISTS auth_links (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                region TEXT NOT NULL,
                name TEXT NOT NULL,
                url TEXT NOT NULL,
                sort_order INTEGER DEFAULT 0,
                is_active BOOLEAN DEFAULT TRUE,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
        """)
        
        # Site settings (key/value, value stored as JSON)
        await db.execute("""
            CREATE TABLE IF NOT EXISTS settings (
                key TEXT PRIMARY KEY,
                value TEXT
            )
        """)

        # Task board (kanban cards)
        await db.execute("""
            CREATE TABLE IF NOT EXISTS tasks (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                title TEXT NOT NULL,
                description TEXT,
                status TEXT NOT NULL DEFAULT 'new',
                priority TEXT NOT NULL DEFAULT 'normal',
                start_at TEXT,
                due_at TEXT,
                remind INTEGER,
                sort_order INTEGER DEFAULT 0,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                completed_at TIMESTAMP
            )
        """)
        await db.execute("CREATE INDEX IF NOT EXISTS idx_tasks_status ON tasks(status, sort_order)")
        cursor = await db.execute("PRAGMA table_info(tasks)")
        task_cols = {row[1] for row in await cursor.fetchall()}
        for col, decl in (("repeat", "TEXT"), ("repeat_every", "INTEGER DEFAULT 1"), ("next_id", "INTEGER"),
                          ("overdue_from", "TEXT"), ("overdue_ack", "TEXT"),
                          ("owner_id", "INTEGER REFERENCES users(id) ON DELETE SET NULL"),
                          ("blocked_at", "TIMESTAMP"), ("blocked_reason", "TEXT"), ("blocked_by", "INTEGER"),
                          ("tags", "TEXT")):
            if col not in task_cols:                       # recurring cards, 卡住 flag (added later)
                await db.execute(f"ALTER TABLE tasks ADD COLUMN {col} {decl}")
        # a card that is finished or dropped is no longer stuck
        await db.execute("""CREATE TRIGGER IF NOT EXISTS tasks_unblock_closed AFTER UPDATE OF status ON tasks
                            WHEN NEW.status IN ('complete', 'canceled') AND NEW.blocked_at IS NOT NULL
                            BEGIN UPDATE tasks SET blocked_at = NULL, blocked_reason = NULL, blocked_by = NULL WHERE id = NEW.id; END""")

        # Accounts (server edition: local break-glass admin + Active Directory users)
        await db.execute("""
            CREATE TABLE IF NOT EXISTS users (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                username TEXT NOT NULL UNIQUE,
                source TEXT NOT NULL DEFAULT 'ldap',          -- local | ldap | entra
                display_name TEXT,
                email TEXT,
                department TEXT,
                role TEXT NOT NULL DEFAULT 'user',            -- superadmin | admin | user
                password_hash TEXT,                           -- local accounts only
                active INTEGER NOT NULL DEFAULT 1,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                last_login TIMESTAMP
            )
        """)
        await db.execute("""
            CREATE TABLE IF NOT EXISTS sessions (
                token_hash TEXT PRIMARY KEY,
                user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                created REAL NOT NULL,
                last_seen REAL NOT NULL,
                ip TEXT,
                user_agent TEXT
            )
        """)
        # AD 人員名冊 (app/roster.py): people AD knows who need not have an account here
        await db.execute("""
            CREATE TABLE IF NOT EXISTS directory_people (
                username TEXT PRIMARY KEY,
                display_name TEXT, email TEXT, department TEXT,
                manager TEXT,                                 -- their 上級's account name
                state TEXT NOT NULL DEFAULT '',               -- '' | off (disabled in AD) | gone (AD did not name them any more)
                since REAL                                    -- when that was first seen
            )
        """)
        # Card people: assignees (set by admins) and @mentioned collaborators
        await db.execute("""
            CREATE TABLE IF NOT EXISTS task_members (
                task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
                user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                role TEXT NOT NULL,                           -- assignee | mention | subtask (sees the card for a subtask) | pm | member (app/pm.py)
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                PRIMARY KEY (task_id, user_id, role)
            )
        """)
        await db.execute("""
            CREATE TABLE IF NOT EXISTS task_comments (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
                user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
                body TEXT NOT NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
        """)
        await db.execute("""
            CREATE TABLE IF NOT EXISTS notifications (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                task_id INTEGER REFERENCES tasks(id) ON DELETE CASCADE,
                actor_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
                kind TEXT NOT NULL,                           -- assigned | mention | comment | subtask | project | card
                text TEXT,
                read INTEGER NOT NULL DEFAULT 0,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
        """)
        cursor = await db.execute("PRAGMA table_info(users)")
        user_cols = {row[1] for row in await cursor.fetchall()}
        if "lang" not in user_cols:                       # the person's interface language (zh-TW | en; NULL = site default)
            await db.execute("ALTER TABLE users ADD COLUMN lang TEXT")
        if "must_change_password" not in user_cols:
            await db.execute("ALTER TABLE users ADD COLUMN must_change_password INTEGER NOT NULL DEFAULT 0")
        if "scope_departments" not in user_cols:          # departments a department manager manages (JSON list)
            await db.execute("ALTER TABLE users ADD COLUMN scope_departments TEXT")
        if "manager_id" not in user_cols:                 # 上級 (reporting line); from AD "manager" or set by an admin
            await db.execute("ALTER TABLE users ADD COLUMN manager_id INTEGER REFERENCES users(id) ON DELETE SET NULL")
            await db.execute("ALTER TABLE users ADD COLUMN manager_source TEXT")   # ad | manual
        # 組織架構: departments as a tree; a person's 上級 is worked out from it (app/org.py)
        await db.execute("""
            CREATE TABLE IF NOT EXISTS org_units (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                parent_id INTEGER REFERENCES org_units(id) ON DELETE SET NULL,
                head_id INTEGER REFERENCES users(id) ON DELETE SET NULL,      -- 主管
                sort_order INTEGER NOT NULL DEFAULT 0,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
        """)
        await db.execute("""
            CREATE TABLE IF NOT EXISTS org_members (
                unit_id INTEGER NOT NULL REFERENCES org_units(id) ON DELETE CASCADE,
                user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                role TEXT NOT NULL,                            -- concurrent (兼任) | acting (代理主管)
                date_from TEXT,                                -- YYYY-MM-DD; NULL = open
                date_to TEXT,
                note TEXT,
                PRIMARY KEY (unit_id, user_id, role)
            )
        """)
        if "unit_id" not in user_cols:                    # the person's own department in 組織架構
            await db.execute("ALTER TABLE users ADD COLUMN unit_id INTEGER REFERENCES org_units(id) ON DELETE SET NULL")
            await db.execute("ALTER TABLE users ADD COLUMN unit_source TEXT")        # ad (matched by name) | manual (placed by hand)
        if "ad_department" not in user_cols:              # the department AD / Entra says; department itself follows 組織架構
            await db.execute("ALTER TABLE users ADD COLUMN ad_department TEXT")
            await db.execute("UPDATE users SET ad_department = department")
        await db.execute("UPDATE users SET role = 'sysadmin' WHERE role = 'admin'")   # older two-role model
        if "sys_admin" not in user_cols:
            # 系統管理 is now an extra identity on top of a level (app/roles.py). The former 系統管理者 level had
            # every board too: they keep that as 看板總管理者（RW）＋系統管理 — lower the level in 帳號管理 if not wanted.
            await db.execute("ALTER TABLE users ADD COLUMN sys_admin INTEGER NOT NULL DEFAULT 0")
        await db.execute("UPDATE users SET sys_admin = 1, role = 'board_admin' WHERE role = 'sysadmin'")
        await db.execute("CREATE INDEX IF NOT EXISTS idx_members_user ON task_members(user_id)")
        await db.execute("""
            CREATE TABLE IF NOT EXISTS task_images (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
                comment_id INTEGER REFERENCES task_comments(id) ON DELETE CASCADE,
                user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
                stored TEXT NOT NULL,
                mime TEXT NOT NULL,
                name TEXT,
                size INTEGER,
                pending INTEGER NOT NULL DEFAULT 0,
                kind TEXT NOT NULL DEFAULT 'image',
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
        """)
        await db.execute("CREATE INDEX IF NOT EXISTS idx_images_task ON task_images(task_id, comment_id)")
        cursor = await db.execute("PRAGMA table_info(task_images)")
        if "kind" not in {row[1] for row in await cursor.fetchall()}:          # images only → images + files
            await db.execute("ALTER TABLE task_images ADD COLUMN kind TEXT NOT NULL DEFAULT 'image'")
        await db.execute("CREATE INDEX IF NOT EXISTS idx_comments_task ON task_comments(task_id)")
        # Comment threads and subtasks (a card is a summary task; a comment can become one of its subtasks)
        cursor = await db.execute("PRAGMA table_info(task_comments)")
        comment_cols = {row[1] for row in await cursor.fetchall()}
        for col, ddl in (("parent_id", "INTEGER REFERENCES task_comments(id) ON DELETE CASCADE"),
                         ("is_task", "INTEGER NOT NULL DEFAULT 0"), ("title", "TEXT"), ("status", "TEXT"),
                         ("start_at", "TEXT"), ("due_at", "TEXT"),
                         ("assignee_id", "INTEGER REFERENCES users(id) ON DELETE SET NULL"),
                         ("estimate_minutes", "INTEGER"), ("completed_at", "TIMESTAMP"), ("sort_order", "INTEGER"),
                         ("priority", "TEXT"), ("remind", "INTEGER"), ("edited_at", "TIMESTAMP"),
                         # a subtask of a subtask (card → subtask → … any number of levels)
                         ("task_parent_id", "INTEGER REFERENCES task_comments(id) ON DELETE CASCADE"),
                         *GANTT_COLS):
            if col not in comment_cols:
                await db.execute(f"ALTER TABLE task_comments ADD COLUMN {col} {ddl}")
        await db.execute("CREATE INDEX IF NOT EXISTS idx_comments_parent ON task_comments(parent_id)")
        await db.execute("CREATE INDEX IF NOT EXISTS idx_comments_task_parent ON task_comments(task_parent_id)")
        await db.execute("""
            CREATE TABLE IF NOT EXISTS task_watch (
                task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
                user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                mode TEXT NOT NULL DEFAULT 'mine',            -- project notifications: all | mine | digest | off
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                PRIMARY KEY (task_id, user_id)
            )
        """)
        await db.execute("""
            CREATE TABLE IF NOT EXISTS task_time (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
                comment_id INTEGER NOT NULL REFERENCES task_comments(id) ON DELETE CASCADE,
                user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
                minutes INTEGER,                              -- NULL while the timer runs
                note TEXT,
                work_date TEXT,                               -- YYYY-MM-DD (local day the work was done)
                started_at TIMESTAMP,                         -- timer entries
                ended_at TIMESTAMP,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
        """)
        await db.execute("CREATE INDEX IF NOT EXISTS idx_time_comment ON task_time(comment_id)")
        cursor = await db.execute("PRAGMA table_info(task_members)")
        member_cols = {row[1] for row in await cursor.fetchall()}
        if "done_at" not in member_cols:                 # a collaborator marked their part done
            await db.execute("ALTER TABLE task_members ADD COLUMN done_at TIMESTAMP")
        # the OpenProject sync was removed: drop its queue triggers and tables (tasks.op_project is left unused)
        for table in ("tasks", "task_comments", "task_time", "task_images"):
            for ev in ("insert", "update", "delete"):
                await db.execute(f"DROP TRIGGER IF EXISTS op_q_{table}_{ev}")
        for table in ("op_links", "op_queue", "op_state", "op_users"):
            await db.execute(f"DROP TABLE IF EXISTS {table}")
        await db.execute("DELETE FROM settings WHERE key = '_sys_openproject'")
        await db.execute("CREATE INDEX IF NOT EXISTS idx_time_user_running ON task_time(user_id, ended_at)")
        await db.execute("CREATE INDEX IF NOT EXISTS idx_notes_user ON notifications(user_id, read)")
        # notifications travel between a standalone copy and the server (uid; synced = 0: not sent yet)
        cursor = await db.execute("PRAGMA table_info(notifications)")
        note_cols = {row[1] for row in await cursor.fetchall()}
        if "uid" not in note_cols:
            await db.execute("ALTER TABLE notifications ADD COLUMN uid TEXT")
        if "synced" not in note_cols:
            await db.execute("ALTER TABLE notifications ADD COLUMN synced INTEGER NOT NULL DEFAULT 0")
        await db.execute("CREATE UNIQUE INDEX IF NOT EXISTS idx_notes_uid ON notifications(uid) WHERE uid IS NOT NULL")
        await db.execute("CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id)")

        # Lightweight schema migration for columns added later
        cursor = await db.execute("PRAGMA table_info(nodes)")
        node_cols = {row[1] for row in await cursor.fetchall()}
        if "description" not in node_cols:
            await db.execute("ALTER TABLE nodes ADD COLUMN description TEXT")
        if "new_tab" not in node_cols:
            await db.execute("ALTER TABLE nodes ADD COLUMN new_tab BOOLEAN DEFAULT TRUE")
        if "color" not in node_cols:
            await db.execute("ALTER TABLE nodes ADD COLUMN color TEXT")
        if "launch_args" not in node_cols:     # local programs (portable edition)
            await db.execute("ALTER TABLE nodes ADD COLUMN launch_args TEXT")
        if "launch_cwd" not in node_cols:
            await db.execute("ALTER TABLE nodes ADD COLUMN launch_cwd TEXT")
        if "owner_id" not in node_cols:       # NULL = 公用區 (public area); an account = its 個人區 (personal area)
            await db.execute("ALTER TABLE nodes ADD COLUMN owner_id INTEGER REFERENCES users(id) ON DELETE CASCADE")
        if "visible_to" not in node_cols:     # public area: who may see it (app/node_access.py); NULL = everyone
            await db.execute("ALTER TABLE nodes ADD COLUMN visible_to TEXT")
        await db.execute("CREATE INDEX IF NOT EXISTS idx_nodes_owner ON nodes(owner_id)")

        # Create indexes
        await db.execute("CREATE INDEX IF NOT EXISTS idx_nodes_parent ON nodes(parent_id)")
        await db.execute("CREATE INDEX IF NOT EXISTS idx_nodes_code ON nodes(code)")
        await db.execute("CREATE INDEX IF NOT EXISTS idx_nodes_type ON nodes(node_type)")
        await db.execute("CREATE INDEX IF NOT EXISTS idx_auth_region ON auth_links(region)")
        
        # One-time: put the new task board on home pages that were customised before it existed
        cursor = await db.execute("SELECT value FROM settings WHERE key = 'home_sections'")
        row = await cursor.fetchone()
        cursor = await db.execute("SELECT 1 FROM settings WHERE key = '_migr_board_section'")
        if row and not await cursor.fetchone():
            import json
            try:
                sections = json.loads(row[0])
                if isinstance(sections, list) and not any(isinstance(x, dict) and x.get("type") == "board" for x in sections):
                    sections.insert(0, {"type": "board"})
                    await db.execute("UPDATE settings SET value = ? WHERE key = 'home_sections'", (json.dumps(sections, ensure_ascii=False),))
            except (TypeError, ValueError):
                pass
        if row:
            await db.execute("INSERT OR REPLACE INTO settings (key, value) VALUES ('_migr_board_section', '1')")

        # Purge orphan nodes left behind before foreign keys were enforced
        while True:
            cursor = await db.execute(
                "DELETE FROM nodes WHERE parent_id IS NOT NULL "
                "AND parent_id NOT IN (SELECT id FROM nodes)"
            )
            if cursor.rowcount == 0:
                break

        # Gantt: milestone, predecessors, baseline, actual start (also on cards)
        cursor = await db.execute("PRAGMA table_info(tasks)")
        task_cols = {row[1] for row in await cursor.fetchall()}
        for col, ddl in (*GANTT_COLS, *PROJECT_COLS):
            if col not in task_cols:
                await db.execute(f"ALTER TABLE tasks ADD COLUMN {col} {ddl}")
        await db.execute("CREATE INDEX IF NOT EXISTS idx_tasks_project ON tasks(project_id)")
        # a project's PM (app/pm.py): the days a deputy runs it (YYYY-MM-DD, both included; NULL = no limit)
        await db.execute("""CREATE TABLE IF NOT EXISTS project_pm_ask (
                                task_id INTEGER PRIMARY KEY REFERENCES tasks(id) ON DELETE CASCADE,
                                state TEXT NOT NULL DEFAULT 'ask')          -- ask: waits for the board administrator | no: they said no""")
        if "from_on" not in member_cols:
            await db.execute("ALTER TABLE task_members ADD COLUMN from_on TEXT")
            await db.execute("ALTER TABLE task_members ADD COLUMN until_on TEXT")
            from .config import AUTH
            if AUTH:                                     # the projects there are: no PM until a board administrator confirms the list
                await db.execute("""INSERT OR IGNORE INTO project_pm_ask (task_id) SELECT id FROM tasks
                                    WHERE kind = 'project' AND status NOT IN ('complete', 'canceled')""")
        # 歷史區: when a card was closed (complete / canceled), whichever way it got there (editor, drag,
        # roll-up, sync, import …); board_history_hours later (default 72) it is a history case (read-only, app/routes/tasks.py)
        if "closed_at" not in task_cols:
            await db.execute("ALTER TABLE tasks ADD COLUMN closed_at TIMESTAMP")
            await db.execute("""UPDATE tasks SET closed_at = COALESCE(completed_at, updated_at, created_at)
                                WHERE status IN ('complete', 'canceled')""")
        await db.execute("DROP TRIGGER IF EXISTS tasks_closed_at")
        await db.execute("""CREATE TRIGGER tasks_closed_at AFTER UPDATE OF status ON tasks
                            WHEN (NEW.status IN ('complete', 'canceled')) != (OLD.status IN ('complete', 'canceled'))
                              AND NEW.closed_at IS OLD.closed_at
                            BEGIN UPDATE tasks SET closed_at = CASE WHEN NEW.status IN ('complete', 'canceled')
                                                               THEN CURRENT_TIMESTAMP END WHERE id = NEW.id; END""")
        await db.execute("DROP TRIGGER IF EXISTS tasks_closed_at_i")
        await db.execute("""CREATE TRIGGER tasks_closed_at_i AFTER INSERT ON tasks
                            WHEN NEW.status IN ('complete', 'canceled') AND NEW.closed_at IS NULL
                            BEGIN UPDATE tasks SET closed_at = COALESCE(NEW.completed_at, CURRENT_TIMESTAMP) WHERE id = NEW.id; END""")
        await db.execute("CREATE INDEX IF NOT EXISTS idx_tasks_closed ON tasks(status, closed_at)")

        # Teams: card / subtask changes waiting to be sent as a digest, and the send queue (app/teams.py)
        await db.execute("""CREATE TABLE IF NOT EXISTS change_log (
                                id INTEGER PRIMARY KEY AUTOINCREMENT, at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                                actor_id INTEGER, tbl TEXT, row_id INTEGER, card_id INTEGER, field TEXT, old TEXT, new TEXT)""")
        await db.execute("CREATE INDEX IF NOT EXISTS idx_change_log_card ON change_log(card_id, at)")
        # each account's profile (favorites, recent, layout and view choices, language …): kept here, never in the
        # browser. user_id 0 = the standalone copy's own; it is synced to the linked account's (LWW per key, at = ms)
        await db.execute("""CREATE TABLE IF NOT EXISTS profile (user_id INTEGER NOT NULL, key TEXT NOT NULL, value TEXT,
                                at INTEGER NOT NULL, dirty INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (user_id, key))""")
        # /dashboard trend lines: one row per day × department × status (counts only, this copy only)
        await db.execute("""CREATE TABLE IF NOT EXISTS dash_snap (day TEXT NOT NULL, dept TEXT NOT NULL, status TEXT NOT NULL,
                                n INTEGER NOT NULL, PRIMARY KEY (day, dept, status))""")
        await db.execute("""CREATE TABLE IF NOT EXISTS teams_queue (
                                id INTEGER PRIMARY KEY AUTOINCREMENT, channel TEXT, kind TEXT, payload TEXT,
                                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP, attempts INTEGER NOT NULL DEFAULT 0,
                                sent_at TIMESTAMP, result TEXT)""")

        # 稽核紀錄 (app/audit.py): never synced, kept across restores
        from . import audit
        await audit.ensure(db)
        # AI 接入點 (app/ai.py): services and their usage, local to each copy
        from . import ai
        await ai.ensure(db)
        from . import aipm, aipm_my
        await aipm.ensure(db)
        await aipm_my.ensure(db)

        # 活動紀錄: who changed what on a card (written by get_db's TEMP triggers, synced insert-only by app/sync.py)
        await db.execute("""CREATE TABLE IF NOT EXISTS task_activity (
                                id INTEGER PRIMARY KEY,
                                uid TEXT,
                                at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%d %H:%M:%f', 'now')),   -- UTC
                                actor_id INTEGER REFERENCES users(id) ON DELETE SET NULL,           -- NULL: the system
                                task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
                                kind TEXT NOT NULL,                  -- t | s | c | m | time | file | conv
                                row_uid TEXT,                        -- the subtask concerned (task_comments.uid)
                                label TEXT,                          -- its title at the time (kept once it is deleted)
                                field TEXT,
                                old TEXT,
                                new TEXT,
                                auto INTEGER NOT NULL DEFAULT 0)""")   # 1 a roll-up, 2 the system
        await db.execute("DROP INDEX IF EXISTS idx_activity_task")
        await db.execute("CREATE INDEX IF NOT EXISTS idx_activity_card ON task_activity(task_id, at, uid)")   # newest first, the same order on every copy
        await db.execute("INSERT OR IGNORE INTO settings (key, value) VALUES (?, strftime('%Y-%m-%d %H:%M:%S', 'now'))",
                         (ACTIVITY_SINCE,))

        # Sync between standalone copies and the server (app/sync.py): uids, clocks, capture triggers
        from . import sync
        await sync.install(db)

        # what has changed, for the open pages of the administration
        from . import live
        await live.install(db)

        # actual start: the first time a card / subtask goes On going or gets time logged
        # (not while a sync is applying the other side's rows: that side recorded its own)
        today = "date('now', 'localtime')"
        quiet = "NOT EXISTS (SELECT 1 FROM sync_ctx)"
        for name, sql in (
            ("tt_started_task_upd", f"AFTER UPDATE OF status ON tasks WHEN NEW.status = 'ongoing' AND NEW.started_at IS NULL AND {quiet} "
                                    f"BEGIN UPDATE tasks SET started_at = {today} WHERE id = NEW.id; END"),
            ("tt_started_task_ins", f"AFTER INSERT ON tasks WHEN NEW.status = 'ongoing' AND NEW.started_at IS NULL AND {quiet} "
                                    f"BEGIN UPDATE tasks SET started_at = {today} WHERE id = NEW.id; END"),
            ("tt_started_sub_upd", f"AFTER UPDATE OF status ON task_comments WHEN NEW.is_task = 1 AND NEW.status = 'ongoing' AND {quiet} "
                                   f"BEGIN UPDATE task_comments SET started_at = {today} WHERE id = NEW.id AND started_at IS NULL; "
                                   f"UPDATE tasks SET started_at = {today} WHERE id = NEW.task_id AND started_at IS NULL; END"),
            ("tt_started_time", f"AFTER INSERT ON task_time WHEN {quiet} "
                                f"BEGIN UPDATE task_comments SET started_at = COALESCE(NEW.work_date, {today}) WHERE id = NEW.comment_id AND started_at IS NULL; "
                                f"UPDATE tasks SET started_at = COALESCE(NEW.work_date, {today}) WHERE id = NEW.task_id AND started_at IS NULL; END"),
        ):
            await db.execute(f"DROP TRIGGER IF EXISTS {name}")
            await db.execute(f"CREATE TRIGGER {name} {sql}")

        await db.commit()
    # once per database: plain text written before the rich-text editor → Markdown that shows as it was typed
    import sqlite3
    con = sqlite3.connect(DB_PATH)
    try:
        n = rich_text_once(con)
        con.commit()
        if n:
            print(f"Rich text: {n} older descriptions / comments kept as they were typed")
        activity_since_once(con)
        con.commit()
        n = close_open_once(con)
        con.commit()
        if n:
            print(f"Closed cards: {n} subtasks still open under them closed too")
        from .aipm_my import personal_user_optional
        personal_user_optional(con)
        con.commit()
    finally:
        con.close()
    print(f"Database initialized at {DB_PATH}")

async def close_db(db):
    """Close database connection"""
    await db.close()
