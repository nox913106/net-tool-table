"""
PMs: whoever runs one project (named on it, below) and the accounts whose level is PM (roles.py). Neither is part of the
reporting line: a PM is nobody's supervisor.

The level reaches every card of its departments, or of the whole company, whether it is in a project or not: sees it,
comments on it, may change when the work is done (PLAN) and which project the card belongs to. New subtasks and who does
them take being PM of the card's project. Whose card it is is told about every change.

A project's PM and members, set per project:

  pm      sees every card that belongs to the project, comments on them, and may change when the work is done (PLAN:
          dates, milestone, predecessors, shared window, priority), add work to them for the project's people and take
          them out of the project. Descriptions, hours, status and deleting stay with the person whose card it is, who
          is told about every change. On the project card itself a PM works as an editor. from_on / until_on: a deputy's
          period (both days included; empty = no limit).
  member  sees the project card and may be given its work by the PM. Members put their own cards in: a PM can only ask.

Both are rows of task_members on the project card, so they reach the standalone copies like everybody on a card, and
the copies' changes are checked with these same functions (routes/sync._Guard).

Projects that were there before this existed (project_pm_ask) have no PM until a board administrator confirms the
list, when their creators would see cards they could not see before.
"""
import re
from datetime import date
from typing import Iterable, List, Optional

from .roles import board_access

PM, MEMBER = "pm", "member"
ROLES = (PM, MEMBER)
PLAN = frozenset({"start_at", "due_at", "milestone", "deps", "win", "priority"})       # of a card and of a subtask
DAY_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
TODAY = "date('now', 'localtime')"
ONLY_PLAN_MSG = "PM 對別人的卡片只能調整日期、里程碑、前置任務與優先順序，其他內容請由負責人修改"
OTHER_PROJECT = "其他專案"                                 # a project its name is not told of


def active_sql(alias: str) -> str:
    return (f"(({alias}.from_on IS NULL OR {alias}.from_on <= {TODAY}) AND "
            f"({alias}.until_on IS NULL OR {alias}.until_on >= {TODAY}))")


def runs_sql(alias: str, uid):
    """The card (alias) belongs to a project this account is PM of today."""
    return (f"EXISTS (SELECT 1 FROM task_members pj WHERE pj.task_id = {alias}.project_id AND pj.user_id = ? "
            f"AND pj.role = 'pm' AND {active_sql('pj')})", [uid])


async def _val(db, sql: str, args=()):
    cur = await db.execute(sql, args)
    r = await cur.fetchone()
    return r[0] if r else None


async def project_of(db, card_id: Optional[int]) -> Optional[int]:
    """The project a card belongs to; a project card is its own."""
    return await _val(db, "SELECT CASE WHEN kind = 'project' THEN id ELSE project_id END FROM tasks WHERE id = ?", (card_id,))


async def runs(db, card_id: Optional[int], user: dict) -> Optional[int]:
    """The project of this card when the user is its PM today, else None."""
    if user.get("id") is None:
        return None
    pid = await project_of(db, card_id)
    if pid and await _val(db, f"SELECT 1 FROM task_members m WHERE m.task_id = ? AND m.user_id = ? AND m.role = 'pm' AND {active_sql('m')}",
                          (pid, user["id"])):
        return pid
    return None


def reach_sql(alias: str, user: dict):
    """The cards an account whose level is PM looks after (roles.board_access: plan)."""
    acc = board_access(user)
    if acc["plan"] == "all":
        return "1 = 1", []
    if acc["plan"] == "dept" and acc["depts"]:
        from .routes.tasks import _dept_sql
        return _dept_sql(alias, acc["depts"])
    return "0 = 1", []


async def reaches(db, card_id: Optional[int], user: dict) -> bool:
    where, args = reach_sql("t", user)
    return where != "0 = 1" and bool(await _val(db, f"SELECT 1 FROM tasks t WHERE t.id = ? AND {where}", (card_id, *args)))


async def may_add(db, card_id: int, user: dict) -> bool:
    """Whether the user, as PM of its project, may add work to this card (not a history case)."""
    from .routes.tasks import is_history
    return bool(await runs(db, card_id, user)) and not await is_history(db, card_id)


async def may_plan(db, card_id: int, user: dict) -> bool:
    """Whether the user, as PM of its project or by their level, may change when this card's work is done (not a history case)."""
    from .routes.tasks import is_history
    return bool(await runs(db, card_id, user) or await reaches(db, card_id, user)) and not await is_history(db, card_id)


async def may_move(db, card_id: int, user: dict) -> bool:
    """Whether the user may, by their level, say which project somebody else's card belongs to."""
    from .routes.tasks import _can_edit, is_history
    return await reaches(db, card_id, user) and not await _can_edit(db, card_id, user) and not await is_history(db, card_id)


async def people(db, project_ids: Iterable[int]) -> dict:
    """{project id: {'pm': [...], 'member': [...]}} for the page, in the order they were added."""
    ids, out = list({i for i in project_ids if i}), {}
    for i in range(0, len(ids), 400):
        part = ids[i:i + 400]
        cur = await db.execute(f"""SELECT m.task_id, m.role, m.from_on, m.until_on, {active_sql('m')} AS on_now,
                                          u.id, u.username, u.display_name, u.department FROM task_members m
                                   JOIN users u ON u.id = m.user_id
                                   WHERE m.role IN ('pm', 'member') AND m.task_id IN ({','.join('?' * len(part))})
                                   ORDER BY m.created_at, u.username""", part)
        for r in await cur.fetchall():
            p = {"id": r["id"], "username": r["username"], "name": r["display_name"] or r["username"], "department": r["department"]}
            if r["role"] == PM:
                p.update({"from": r["from_on"], "until": r["until_on"], "active": bool(r["on_now"])})
            out.setdefault(r["task_id"], {PM: [], MEMBER: []})[r["role"]].append(p)
    return out


async def active_pms(db, pid: int) -> set:
    cur = await db.execute(f"SELECT m.user_id FROM task_members m WHERE m.task_id = ? AND m.role = 'pm' AND {active_sql('m')}", (pid,))
    return {r[0] for r in await cur.fetchall()}


async def crew(db, pid: int) -> set:
    """The project's people: its PMs and members, its creator and assignees, and whoever has a card in it."""
    out = set()
    for sql in ("SELECT user_id FROM task_members WHERE task_id = ? AND role IN ('pm', 'member', 'assignee')",
                "SELECT owner_id FROM tasks WHERE id = ?", "SELECT owner_id FROM tasks WHERE project_id = ?",
                """SELECT m.user_id FROM task_members m JOIN tasks t ON t.id = m.task_id
                   WHERE t.project_id = ? AND m.role = 'assignee'"""):
        cur = await db.execute(sql, (pid,))
        out |= {r[0] for r in await cur.fetchall() if r[0]}
    return out


async def can_appoint(db, pid: int, user: dict) -> bool:
    """Who names a project's PM: its creator, a board administrator (RW), a department board administrator (RW) of its
    departments. While an existing project waits for the board administrator's word, its creator does not (waits)."""
    if user.get("id") is None:
        return False
    acc = board_access(user)
    if acc["edit"] == "all":
        return True
    if acc["edit"] == "dept" and acc["depts"]:
        from .routes.tasks import _dept_sql
        d, args = _dept_sql("t", acc["depts"])
        if await _val(db, f"SELECT 1 FROM tasks t WHERE t.id = ? AND {d}", (pid, *args)):
            return True
    return (await _val(db, "SELECT owner_id FROM tasks WHERE id = ?", (pid,)) == user["id"]
            and not await waits(db, pid, user))


async def waits(db, pid: int, user: dict) -> Optional[str]:
    """Why its creator may not name the PM of a project from before there were PMs: "ask", nobody has confirmed it yet;
    "no", the answer was no PM; None, they may. Nothing to confirm when they see every card in it anyway: it gives them
    none they do not see today. (A copy does not know the cards they do not see: there it is what the server says.)"""
    from . import config as C
    state = await _val(db, "SELECT state FROM project_pm_ask WHERE task_id = ?", (pid,))
    if state == "ask" and C.AUTH:
        from .routes.tasks import _visible_sql
        where, args = _visible_sql(user)
        if not await _val(db, f"SELECT 1 FROM tasks t WHERE t.project_id = ? AND NOT ({where})", (pid, *args)):
            return None
    return state


async def can_invite(db, pid: int, user: dict) -> bool:
    """Who names its members: whoever names its PM, and the PM."""
    return await can_appoint(db, pid, user) or user.get("id") in await active_pms(db, pid)


def period_problem(start, end) -> Optional[str]:
    for d in (start, end):
        if d is None:
            continue
        try:
            ok = isinstance(d, str) and DAY_RE.match(d) and date.fromisoformat(d)
        except ValueError:
            ok = False
        if not ok:
            return "日期格式應為 YYYY-MM-DD"
    return "開始日不能晚於結束日" if start and end and start > end else None


async def started(db, card_id: int):
    """A card has become a project: its creator is the PM (an account of the directory; a local administrator is not)."""
    await db.execute("""INSERT OR IGNORE INTO task_members (task_id, user_id, role)
                        SELECT t.id, t.owner_id, 'pm' FROM tasks t JOIN users u ON u.id = t.owner_id
                        WHERE t.id = ? AND t.kind = 'project' AND u.source IN ('ldap', 'entra', 'demo')""", (card_id,))


async def ended(db, card_id: int):
    """No project any more: nobody runs it."""
    await db.execute("DELETE FROM task_members WHERE task_id = ? AND role IN ('pm', 'member')", (card_id,))
    await db.execute("DELETE FROM project_pm_ask WHERE task_id = ?", (card_id,))


# ------------------------------------------------------------------ who is told
PRIORITY_ZH = {"high": "高", "normal": "一般", "low": "低"}


def md(v: str) -> str:
    return f"{int(v[5:7])}/{int(v[8:10])}" + (f" {v[11:16]}" if len(v) > 10 else "")


def plan_text(row, fields) -> str:
    """What the schedule says now, for the fields that changed: “開始 1/5、到期 1/9、優先順序：高”."""
    out = []
    if "start_at" in fields and not row["milestone"]:
        out.append(f"開始 {md(row['start_at'])}" if row["start_at"] else "不設開始日")
    if "due_at" in fields:
        out.append(f"到期 {md(row['due_at'])}" if row["due_at"] else "不設到期日")
    if "milestone" in fields:
        out.append("設為里程碑" if row["milestone"] else "取消里程碑")
    if "deps" in fields:
        out.append("前置任務")
    if "win" in fields:
        out.append("共用時段")
    if "priority" in fields:
        out.append(f"優先順序：{PRIORITY_ZH.get(row['priority'] or 'normal', '')}")
    return "、".join(out)


async def tell_plan(db, user: dict, card_id: int, item_id: Optional[int], before, fields):
    """A PM moved somebody else's work: its assignee and the card's people are told what it says now. Someone who has not
    read the last notice about that card yet gets one that covers both, not a second one."""
    from .routes.tasks import _can_edit, _members, _who
    pid = await runs(db, card_id, user)
    if not pid and (not await reaches(db, card_id, user) or await _can_edit(db, card_id, user)):
        return
    cur = await db.execute("SELECT * FROM task_comments WHERE id = ?" if item_id else "SELECT * FROM tasks WHERE id = ?", (item_id or card_id,))
    row = await cur.fetchone()
    changed = [f for f in PLAN if f in fields and (row[f] or None) != (before[f] or None)] if row else []
    if not changed:
        return
    cur = await db.execute("SELECT title, owner_id FROM tasks WHERE id = ?", (card_id,))
    card = await cur.fetchone()
    theirs = {card["owner_id"]} | await _members(db, card_id, "assignee")
    tell = set() if user["id"] in theirs else theirs
    if item_id and row["assignee_id"] != user["id"]:
        tell.add(row["assignee_id"])
    title = (row["title"] or "子任務") if item_id else card["title"]
    where = f"（卡片「{card['title']}」）" if item_id else ""
    head = f"{_who(user)}（{'專案 PM' if pid else 'PM'}）調整了「{title}」"
    text = f"{head}：{plan_text(row, changed)}{where}"[:300]
    for uid in {u for u in tell if u and u != user["id"]}:
        await put_plan_note(db, uid, card_id, user["id"], text)


# the parts of plan_text, in its order, by how they begin
PARTS = (("開始 ", "不設開始日"), ("到期 ", "不設到期日"), ("設為里程碑", "取消里程碑"), ("前置任務",), ("共用時段",), ("優先順序：",))
NOTE_RE = re.compile(r"^(?P<who>.*?（(?:專案 )?PM）調整了)(?P<item>「.*」)：(?P<what>[^「」]*?)(?P<card>（卡片「.*」）)?$", re.S)


def one_note(old: str, new: str, title: str) -> str:
    """Two notices about the same card as one: of the same item, all that changed, each as it is now; else that several
    items did. (title: the card's)"""
    a, b = NOTE_RE.match(old), NOTE_RE.match(new)
    if not b:
        return new
    if not a or (a["who"], a["item"], a["card"]) != (b["who"], b["item"], b["card"]):
        return f"{b['who']}「{title}」裡多個項目的時程"[:300]
    now = {}
    for part in f"{a['what']}、{b['what']}".split("、"):
        k = next((i for i, begins in enumerate(PARTS) if part.startswith(begins)), None)
        if k is not None:
            now[k] = part
    return f"{b['who']}{b['item']}：{'、'.join(now[k] for k in sorted(now))}{b['card'] or ''}"[:300]


MOVES = ("移出專案「", "歸到專案「")                        # a card's project changed: a notice of its own, never one with a schedule


async def put_plan_note(db, uid: int, card_id: int, actor_id: int, text: str, note_uid: Optional[str] = None, at: Optional[str] = None):
    """note_uid, at: of a notice made on a copy (routes/sync._notes_in)."""
    if note_uid and await _val(db, "SELECT 1 FROM notifications WHERE uid = ?", (note_uid,)):
        return
    cur = await db.execute("""SELECT id, text FROM notifications WHERE user_id = ? AND task_id = ? AND actor_id = ? AND kind = 'plan'
                              AND read = 0 AND created_at > datetime('now', '-1 hour') ORDER BY id""", (uid, card_id, actor_id))
    moves = lambda s: any(m in s for m in MOVES)
    old = [] if moves(text) else [r for r in await cur.fetchall() if not moves(r["text"])]
    if old:
        title = await _val(db, "SELECT title FROM tasks WHERE id = ?", (card_id,))
        for r in reversed(old):
            text = one_note(r["text"], text, title)
        await db.execute(f"DELETE FROM notifications WHERE id IN ({','.join('?' * len(old))})", [r["id"] for r in old])
    await db.execute("""INSERT INTO notifications (uid, user_id, task_id, actor_id, kind, text, created_at, synced)
                        VALUES (?, ?, ?, ?, 'plan', ?, COALESCE(?, CURRENT_TIMESTAMP), ?)""",
                     (note_uid, uid, card_id, actor_id, text[:300], at, 1 if note_uid else 0))


async def tell_superiors(db, user: dict, assigned: Iterable[int], card_id: int, title: str):
    """A PM gave someone work who is not below them: that person's supervisor is told too."""
    from .aipm import sees
    from .routes.tasks import _who
    pid = await runs(db, card_id, user)
    if not pid:
        return
    from .team import chain_up
    if user.get("supervisor") == "off":                      # supervisors have nothing to do with the board here
        return
    team, project = set(user.get("team") or []), await _val(db, "SELECT title FROM tasks WHERE id = ?", (pid,))
    for uid in {u for u in assigned if u and u != user["id"] and u not in team}:
        up = await chain_up(db, uid)
        if not up or up[0] == user["id"]:
            continue
        name = await _val(db, "SELECT COALESCE(display_name, username) FROM users WHERE id = ?", (uid,))
        await db.execute("INSERT INTO notifications (user_id, task_id, actor_id, kind, text) VALUES (?, ?, ?, 'project', ?)",
                         (up[0], card_id if await sees(db, up[0], [card_id]) else None, user["id"],
                          f"{_who(user)}（專案「{project}」的 PM）把「{title}」指派給 {name}"[:300]))


async def tell_moved(db, user: dict, into: dict, out: List[dict]):
    """into: {project id: number of cards put in} → its PMs; out: cards a PM took out of the project
    [{id, title, project}] → the cards' people."""
    from .routes.tasks import _members, _who, notify
    for pid, n in into.items():
        title = await _val(db, "SELECT title FROM tasks WHERE id = ?", (pid,))
        await notify(db, await active_pms(db, pid), pid, user, "project", f"{_who(user)} 把 {n} 張卡片放進專案「{title}」")
    for c in out:
        title = await _val(db, "SELECT title FROM tasks WHERE id = ?", (c["project"],))
        owner = await _val(db, "SELECT owner_id FROM tasks WHERE id = ?", (c["id"],))
        await notify(db, {owner} | await _members(db, c["id"], "assignee"), c["id"], user, "plan",
                     f"{_who(user)}（專案 PM）把「{c['title']}」移出專案「{title}」")


async def tell_put(db, user: dict, cards: List[dict]):
    """A PM (by their level) changed the project of somebody else's cards [{id, title, was, to}]: whose cards they are are
    told, in one notice for all of theirs, and so are the PMs of a project they left. (The PMs of the one they went to:
    tell_moved.) A project's name is told only to someone who may open it."""
    from .aipm import sees
    from .routes.tasks import _members, _who, notify
    theirs, gone = {}, {}
    for c in cards:
        owner = await _val(db, "SELECT owner_id FROM tasks WHERE id = ?", (c["id"],))
        for uid in ({owner} | await _members(db, c["id"], "assignee")) - {None, user["id"]}:
            theirs.setdefault((uid, c["to"], None if c["to"] else c["was"]), []).append(c)
        if c["was"]:
            gone[c["was"]] = gone.get(c["was"], 0) + 1
    for (uid, to, was), some in theirs.items():
        title = await _val(db, "SELECT title FROM tasks WHERE id = ?", (to or was,)) if await sees(db, uid, [to or was]) else OTHER_PROJECT
        what = f"「{some[0]['title']}」" if len(some) == 1 else f"你的 {len(some)} 張卡片"
        names = "" if len(some) == 1 else "：" + "、".join(c["title"] for c in some)
        await notify(db, {uid}, some[0]["id"], user, "plan", f"{_who(user)}（PM）把{what}{'歸到' if to else '移出'}專案「{title}」{names}")
    for pid, n in gone.items():
        title = await _val(db, "SELECT title FROM tasks WHERE id = ?", (pid,))
        await notify(db, await active_pms(db, pid), pid, user, "project", f"{_who(user)}（PM）把 {n} 張卡片移出專案「{title}」")


async def invite(db, user: dict, pid: int, person: dict):
    """The person is asked to put their cards in, and so is their supervisor (who may choose them as well)."""
    from .routes.tasks import _who
    from .team import chain_up
    title = await _val(db, "SELECT title FROM tasks WHERE id = ?", (pid,))
    name = person.get("display_name") or person["username"]
    tell = [(person["id"], f"{_who(user)} 邀請你加入專案「{title}」：請選擇要放進專案的卡片")]
    up = await chain_up(db, person["id"])
    if up and up[0] != user["id"] and user.get("supervisor") != "off":
        tell.append((up[0], f"{_who(user)} 邀請 {name} 加入專案「{title}」：你也可以替對方選擇要放進專案的卡片"))
    for uid, text in tell:
        if uid == user["id"]:
            continue
        await db.execute("DELETE FROM notifications WHERE user_id = ? AND task_id = ? AND kind = 'invite' AND read = 0 AND text = ?",
                         (uid, pid, text[:300]))
        await db.execute("INSERT INTO notifications (user_id, task_id, actor_id, kind, text) VALUES (?, ?, ?, 'invite', ?)",
                         (uid, pid, user["id"], text[:300]))
