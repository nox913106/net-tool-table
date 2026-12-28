"""A project's PM and members (the rules: app/pm.py), and the list of the projects from before there were PMs."""
from typing import List, Optional

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field, field_validator

from .. import config as C, pm
from ..auth import current_user, full_user
from ..database import get_db
from ..roles import board_access
from .tasks import HISTORY_MSG, _get_visible, _hold, _one, _resolve_people, _visible_sql, _who, hist_sql, is_history, notify

router = APIRouter(prefix="/api/tasks/projects", tags=["tasks"])
NO_PM = "只有專案建立者、部門看板管理者（RW）和看板總管理者（RW）可以指定 PM"
NO_MEMBER = "只有這個專案的 PM 或能指定 PM 的人可以管理成員"
WAITS = {"ask": "這個專案在有 PM 功能之前就建立了，裡面有你看不到的卡片：要先由看板總管理者（RW）在「專案總覽」確認，才能設定 PM",
         "no": "看板總管理者確認過，這個專案先不設 PM：要指定 PM，請找看板總管理者（RW）"}


class PersonIn(BaseModel):
    username: str = Field(min_length=1, max_length=200)
    role: str
    from_on: Optional[str] = None                  # a PM's period (YYYY-MM-DD, both days included); empty = no limit
    until_on: Optional[str] = None

    @field_validator("role")
    @classmethod
    def v_role(cls, v):
        if v not in pm.ROLES:
            raise ValueError("role 只能是 pm 或 member")
        return v

    @field_validator("from_on", "until_on")
    @classmethod
    def v_day(cls, v):
        return v or None


class WhoIn(BaseModel):
    user_id: int


async def _project(db, pid: int, user: dict) -> dict:
    p = await _get_visible(db, pid, user)
    if (p.get("kind") or "ops") != "project":
        raise HTTPException(status_code=400, detail="這張卡片不是專案")
    if await is_history(db, pid):
        raise HTTPException(status_code=403, detail=HISTORY_MSG)
    return p


async def _need(db, pid: int, role: str, user: dict):
    if role == pm.PM:
        if not await pm.can_appoint(db, pid, user):
            cur = await db.execute("SELECT 1 FROM tasks WHERE id = ? AND owner_id = ?", (pid, user.get("id")))
            why = await pm.waits(db, pid, user) if await cur.fetchone() else None
            raise HTTPException(status_code=403, detail=WAITS.get(why, NO_PM))
    elif not await pm.can_invite(db, pid, user):
        raise HTTPException(status_code=403, detail=NO_MEMBER)


@router.post("/{pid}/people")
async def set_person(pid: int, body: PersonIn, request: Request):
    """Name a PM (or change a PM's period), or ask somebody into the project (a member). → the project card"""
    user = current_user(request)
    why = pm.period_problem(body.from_on, body.until_on) if body.role == pm.PM else None
    if why:
        raise HTTPException(status_code=400, detail=why)
    db = await get_db()
    try:
        p = await _project(db, pid, user)
        await _need(db, pid, body.role, user)
        found = await _resolve_people(db, [body.username])
        if not found:
            raise HTTPException(status_code=400, detail=f"找不到帳號 {body.username}")
        who = found[0]
        await _hold(db)
        cur = await db.execute("SELECT from_on, until_on FROM task_members WHERE task_id = ? AND user_id = ? AND role = ?", (pid, who["id"], body.role))
        had = await cur.fetchone()
        if body.role == pm.PM:
            if had:
                await db.execute("UPDATE task_members SET from_on = ?, until_on = ? WHERE task_id = ? AND user_id = ? AND role = 'pm'",
                                 (body.from_on, body.until_on, pid, who["id"]))
            else:
                await db.execute("INSERT INTO task_members (task_id, user_id, role, from_on, until_on) VALUES (?, ?, 'pm', ?, ?)",
                                 (pid, who["id"], body.from_on, body.until_on))
                days = f"（{pm.md(body.from_on) if body.from_on else '即日起'}～{pm.md(body.until_on) if body.until_on else ''}）" if body.from_on or body.until_on else ""
                await notify(db, {who["id"]}, pid, user, "project", f"{_who(user)} 把你設為專案「{p['title']}」的 PM{days}")
            await db.execute("DELETE FROM project_pm_ask WHERE task_id = ?", (pid,))      # somebody who may has decided
        elif not had:
            await db.execute("INSERT INTO task_members (task_id, user_id, role) VALUES (?, ?, 'member')", (pid, who["id"]))
            await pm.invite(db, user, pid, who)
        await db.execute("UPDATE tasks SET updated_at = CURRENT_TIMESTAMP WHERE id = ?", (pid,))
        await db.commit()
        return await _one(db, pid, user)
    finally:
        await db.close()


@router.post("/{pid}/invite")
async def ask_again(pid: int, body: WhoIn, request: Request):
    """Ask a member (and their supervisor) once more to choose the cards that go into the project."""
    user = current_user(request)
    db = await get_db()
    try:
        await _project(db, pid, user)
        await _need(db, pid, pm.MEMBER, user)
        cur = await db.execute("""SELECT u.id, u.username, u.display_name FROM task_members m JOIN users u ON u.id = m.user_id
                                  WHERE m.task_id = ? AND m.user_id = ? AND m.role = 'member'""", (pid, body.user_id))
        who = await cur.fetchone()
        if not who:
            raise HTTPException(status_code=404, detail="這個人不是專案成員")
        await pm.invite(db, user, pid, dict(who))
        await db.commit()
        return {"success": True}
    finally:
        await db.close()


@router.delete("/{pid}/people/{user_id}")
async def drop_person(pid: int, user_id: int, request: Request, role: str = pm.MEMBER):
    """Take a PM or a member off the project (a member may leave by themselves). Their cards stay in it.
    → {card}: the project card, or null when it is no longer one of those the user sees"""
    user = current_user(request)
    if role not in pm.ROLES:
        raise HTTPException(status_code=400, detail="role 只能是 pm 或 member")
    db = await get_db()
    try:
        p = await _project(db, pid, user)
        if not (role == pm.MEMBER and user_id == user.get("id")):
            await _need(db, pid, role, user)
        cur = await db.execute("DELETE FROM task_members WHERE task_id = ? AND user_id = ? AND role = ?", (pid, user_id, role))
        if cur.rowcount:
            await db.execute("UPDATE tasks SET updated_at = CURRENT_TIMESTAMP WHERE id = ?", (pid,))
            if role == pm.PM:
                await notify(db, {user_id}, pid, user, "project", f"{_who(user)} 取消了你在專案「{p['title']}」的 PM")
        await db.commit()
        where, args = _visible_sql(user)
        cur = await db.execute(f"SELECT 1 FROM tasks t WHERE t.id = ? AND {where}", (pid, *args))
        return {"card": await _one(db, pid, user) if await cur.fetchone() else None}
    finally:
        await db.close()


# ------------------------------------------------------------------ the projects from before there were PMs
def may_answer(user: dict) -> dict:
    if board_access(user)["edit"] != "all" or user.get("id") is None:
        raise HTTPException(status_code=403, detail="只有看板總管理者（RW）可以確認")
    return user


async def waiting_list(db) -> list:
    """The projects that still have no PM because nobody has said so yet: who made them, how many cards belong to them and
    how many of those their creator does not see today (and would as PM)."""
    cur = await db.execute(f"""SELECT t.id, t.uid, t.title, t.owner_id, u.username, u.display_name, u.department, u.source, u.active
                               FROM project_pm_ask a JOIN tasks t ON t.id = a.task_id LEFT JOIN users u ON u.id = t.owner_id
                               WHERE a.state = 'ask' AND t.kind = 'project' AND NOT {hist_sql()} ORDER BY COALESCE(t.rank, 1e9), t.id""")
    out, seen = [], {}
    for r in await cur.fetchall():
        able = r["owner_id"] is not None and r["active"] and r["source"] in ("ldap", "entra", "demo")
        cur = await db.execute("SELECT COUNT(*) FROM tasks WHERE project_id = ?", (r["id"],))
        cards, new = (await cur.fetchone())[0], 0
        if able and cards:
            if r["owner_id"] not in seen:
                cur = await db.execute("SELECT * FROM users WHERE id = ?", (r["owner_id"],))
                seen[r["owner_id"]] = _visible_sql(await full_user(db, await cur.fetchone()))
            where, args = seen[r["owner_id"]]
            cur = await db.execute(f"SELECT COUNT(*) FROM tasks t WHERE t.project_id = ? AND NOT ({where})", (r["id"], *args))
            new = (await cur.fetchone())[0]
        out.append({"id": r["id"], "uid": r["uid"], "title": r["title"], "cards": cards, "new": new, "able": bool(able),
                    "owner": {"id": r["owner_id"], "username": r["username"], "name": r["display_name"] or r["username"],
                              "department": r["department"]} if r["owner_id"] is not None else None})
    return out


async def answer_waiting(db, user: dict, yes: list, no: list) -> dict:
    """yes: the creator becomes the PM; no: it stays without one (an administrator may still name one)."""
    await _hold(db)
    done = {"yes": 0, "no": 0}
    for pid in dict.fromkeys(yes):
        cur = await db.execute("SELECT t.title, t.owner_id FROM project_pm_ask a JOIN tasks t ON t.id = a.task_id WHERE a.task_id = ?", (pid,))
        r = await cur.fetchone()
        if not r:
            continue
        await pm.started(db, pid)
        await db.execute("DELETE FROM project_pm_ask WHERE task_id = ?", (pid,))
        await db.execute("UPDATE tasks SET updated_at = CURRENT_TIMESTAMP WHERE id = ?", (pid,))
        await notify(db, {r["owner_id"]} & await pm.active_pms(db, pid), pid, user, "project",
                     f"你是專案「{r['title']}」的 PM：可以看到專案裡的所有卡片並調整時程")
        done["yes"] += 1
    for pid in set(no) - set(yes):
        cur = await db.execute("UPDATE project_pm_ask SET state = 'no' WHERE task_id = ? AND state = 'ask'", (pid,))
        done["no"] += cur.rowcount
    await db.commit()
    return done


async def _server(db, method: str, body: Optional[dict] = None):
    """A linked standalone copy: the server's answer (it knows everyone's rights, a copy does not). None: this is not one."""
    if C.AUTH:
        return None
    from .. import syncclient
    cfg = await syncclient._cfg(db)
    if not syncclient._linked(cfg):
        return None
    try:
        return await syncclient._call(cfg, method, "/api/sync/pm-waiting", body, timeout=20)
    except syncclient.SyncError as e:
        raise HTTPException(status_code=503, detail=f"要連上伺服器才能確認：{e}")


@router.get("/waiting")
async def waiting(request: Request):
    may_answer(current_user(request))
    db = await get_db()
    try:
        got = await _server(db, "GET")
        if got is None:
            return await waiting_list(db)
        cur = await db.execute("SELECT id, uid FROM tasks WHERE kind = 'project'")
        here = {r["uid"]: r["id"] for r in await cur.fetchall()}
        return [{**x, "id": here[x["uid"]]} for x in got if x.get("uid") in here]
    finally:
        await db.close()


class Answers(BaseModel):
    yes: List[int] = Field(default=[], max_length=2000)
    no: List[int] = Field(default=[], max_length=2000)


@router.post("/waiting")
async def answer(body: Answers, request: Request):
    """The board administrator's word on those projects."""
    user = may_answer(current_user(request))
    db = await get_db()
    try:
        cur = await db.execute("SELECT id, uid FROM tasks WHERE kind = 'project'")
        uid = {r["id"]: r["uid"] for r in await cur.fetchall()}
        got = await _server(db, "POST", {"yes": [uid[i] for i in body.yes if i in uid], "no": [uid[i] for i in body.no if i in uid]})
        return await answer_waiting(db, user, body.yes, body.no) if got is None else got
    finally:
        await db.close()
