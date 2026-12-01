"""
組織架構 (後台 → 組織架構): departments as a tree, their 主管, the people in them, 兼任 and 代理主管.
Every change re-derives everyone's 上級 and department at once (app/org.py) and answers with the whole
chart, so the page repaints right away. Server edition only; system administrators only.
"""
import re
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel

from .. import config as C
from .. import org
from ..auth import require_admin
from ..database import get_db

router = APIRouter(prefix="/api/org", tags=["org"])
DATE = re.compile(r"^\d{4}-\d{2}-\d{2}$")


def _server_only():
    if not C.AUTH:
        raise HTTPException(status_code=404, detail="組織架構只在伺服器版設定")


class UnitIn(BaseModel):
    name: str
    parent_id: Optional[int] = None


class UnitUpdate(BaseModel):
    name: Optional[str] = None
    head_id: Optional[int] = None            # 0 = no head
    note: Optional[str] = None


class MoveIn(BaseModel):
    parent_id: Optional[int] = None          # None = top level
    index: Optional[int] = None              # position among the new siblings; None = last


class PersonIn(BaseModel):
    unit_id: Optional[int] = None            # None = 未分配


class MemberIn(BaseModel):
    user_id: int
    role: str                                # concurrent | acting
    date_from: Optional[str] = None
    date_to: Optional[str] = None
    note: Optional[str] = None


class SeedIn(BaseModel):
    departments: Optional[List[str]] = None  # None = every AD department


async def _done(db, request: Request, target: str, detail: str):
    await org.apply(db)
    await db.commit()
    request.state.audit_target = target[:200]
    request.state.audit_detail = detail[:500]
    return await org.state(db)


async def _unit(db, unit_id: int) -> dict:
    cur = await db.execute("SELECT * FROM org_units WHERE id = ?", (unit_id,))
    row = await cur.fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="找不到這個部門")
    return dict(row)


async def _person(db, uid: int) -> dict:
    cur = await db.execute("SELECT id, username, display_name, source, active FROM users WHERE id = ?", (uid,))
    row = await cur.fetchone()
    if not row or row["source"] == "local":
        raise HTTPException(status_code=404, detail="找不到這個帳號")
    return dict(row)


def _name(s: str) -> str:
    s = (s or "").strip()
    if not s:
        raise HTTPException(status_code=400, detail="部門名稱不能是空的")
    if len(s) > 60:
        raise HTTPException(status_code=400, detail="部門名稱最多 60 個字")
    return s


async def _sibling_clash(db, name: str, parent_id: Optional[int], skip: Optional[int] = None):
    cur = await db.execute("SELECT id FROM org_units WHERE name = ? AND parent_id IS ? AND id IS NOT ?", (name, parent_id, skip))
    if await cur.fetchone():
        raise HTTPException(status_code=400, detail=f"同一層已經有「{name}」")


async def _reorder(db, parent_id: Optional[int], unit_id: int, index: Optional[int]):
    cur = await db.execute("SELECT id FROM org_units WHERE parent_id IS ? AND id != ? ORDER BY sort_order, id", (parent_id, unit_id))
    ids = [r[0] for r in await cur.fetchall()]
    ids.insert(len(ids) if index is None else max(0, min(index, len(ids))), unit_id)
    for i, x in enumerate(ids):
        await db.execute("UPDATE org_units SET sort_order = ? WHERE id = ?", (i, x))


@router.get("")
async def get_chart(_: dict = Depends(require_admin)):
    _server_only()
    db = await get_db()
    try:
        return await org.state(db)
    finally:
        await db.close()


@router.post("/units")
async def add_unit(body: UnitIn, request: Request, _: dict = Depends(require_admin)):
    _server_only()
    db = await get_db()
    try:
        name = _name(body.name)
        if body.parent_id is not None:
            await _unit(db, body.parent_id)
        await _sibling_clash(db, name, body.parent_id)
        cur = await db.execute("INSERT INTO org_units (name, parent_id) VALUES (?, ?)", (name, body.parent_id))
        new_id = cur.lastrowid
        await _reorder(db, body.parent_id, new_id, None)
        await org.place_by_name(db, new_id, name)           # people whose AD department has this name
        out = await _done(db, request, name, "新增部門")
        out["created"] = new_id
        return out
    finally:
        await db.close()


@router.put("/units/{unit_id}")
async def update_unit(unit_id: int, body: UnitUpdate, request: Request, _: dict = Depends(require_admin)):
    _server_only()
    db = await get_db()
    try:
        u = await _unit(db, unit_id)
        what = []
        if body.name is not None:
            name = _name(body.name)
            if name != u["name"]:
                await _sibling_clash(db, name, u["parent_id"], unit_id)
                await db.execute("UPDATE org_units SET name = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?", (name, unit_id))
                await org.place_by_name(db, unit_id, name)
                what.append(f"改名 {u['name']} → {name}")
        if body.head_id is not None:
            head = body.head_id or None
            if head:
                p = await _person(db, head)
                cur = await db.execute("SELECT unit_id FROM users WHERE id = ?", (head,))
                home = (await cur.fetchone())[0]
                ch = org.Chart(await org.load(db))
                if home is None or (home in ch.units and home != unit_id and home in ch.subtree(unit_id)):
                    # not placed yet, or sitting in a department below: the head's own department is this one
                    await db.execute("UPDATE users SET unit_id = ?, unit_source = 'manual' WHERE id = ?", (unit_id, head))
                what.append(f"主管 {p['display_name'] or p['username']}")
            else:
                what.append("主管 （出缺）")
            await db.execute("UPDATE org_units SET head_id = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?", (head, unit_id))
            await db.execute("DELETE FROM org_members WHERE unit_id = ? AND user_id IS ? AND role = 'concurrent'", (unit_id, head))
        return await _done(db, request, u["name"], "；".join(what) or "未變更")
    finally:
        await db.close()


@router.put("/units/{unit_id}/move")
async def move_unit(unit_id: int, body: MoveIn, request: Request, _: dict = Depends(require_admin)):
    _server_only()
    db = await get_db()
    try:
        u = await _unit(db, unit_id)
        if body.parent_id is not None:
            await _unit(db, body.parent_id)
            ch = org.Chart(await org.load(db))
            if body.parent_id in ch.subtree(unit_id):
                raise HTTPException(status_code=400, detail="不能把部門移到自己或自己的下層底下")
        if body.parent_id != u["parent_id"]:
            await _sibling_clash(db, u["name"], body.parent_id, unit_id)
            await db.execute("UPDATE org_units SET parent_id = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?", (body.parent_id, unit_id))
        await _reorder(db, body.parent_id, unit_id, body.index)
        where = "最上層"
        if body.parent_id is not None:
            where = (await _unit(db, body.parent_id))["name"]
        return await _done(db, request, u["name"], f"移到 {where}")
    finally:
        await db.close()


@router.delete("/units/{unit_id}")
async def delete_unit(unit_id: int, request: Request, _: dict = Depends(require_admin)):
    """The department goes; the departments and people in it move up one level."""
    _server_only()
    db = await get_db()
    try:
        u = await _unit(db, unit_id)
        await db.execute("UPDATE org_units SET parent_id = ? WHERE parent_id = ?", (u["parent_id"], unit_id))
        await db.execute("UPDATE users SET unit_id = ?, unit_source = 'manual' WHERE unit_id = ?", (u["parent_id"], unit_id))
        await db.execute("DELETE FROM org_members WHERE unit_id = ?", (unit_id,))
        await db.execute("DELETE FROM org_units WHERE id = ?", (unit_id,))
        return await _done(db, request, u["name"], "刪除部門（下層與人員移到上一層）")
    finally:
        await db.close()


@router.put("/people/{user_id}")
async def place_person(user_id: int, body: PersonIn, request: Request, _: dict = Depends(require_admin)):
    _server_only()
    db = await get_db()
    try:
        p = await _person(db, user_id)
        where = "未分配"
        if body.unit_id is not None:
            where = (await _unit(db, body.unit_id))["name"]
            await db.execute("DELETE FROM org_members WHERE unit_id = ? AND user_id = ? AND role = 'concurrent'", (body.unit_id, user_id))
        else:                                       # out of the chart: no longer heads anything either
            await db.execute("UPDATE org_units SET head_id = NULL WHERE head_id = ?", (user_id,))
        await db.execute("UPDATE users SET unit_id = ?, unit_source = 'manual' WHERE id = ?", (body.unit_id, user_id))
        return await _done(db, request, p["display_name"] or p["username"], f"部門 → {where}")
    finally:
        await db.close()


@router.post("/units/{unit_id}/members")
async def add_member(unit_id: int, body: MemberIn, request: Request, _: dict = Depends(require_admin)):
    _server_only()
    if body.role not in org.ROLES:
        raise HTTPException(status_code=400, detail="身分無效")
    for d in (body.date_from, body.date_to):
        if d and not DATE.match(d):
            raise HTTPException(status_code=400, detail="日期格式應為 YYYY-MM-DD")
    if body.date_from and body.date_to and body.date_to < body.date_from:
        raise HTTPException(status_code=400, detail="結束日不能早於開始日")
    db = await get_db()
    try:
        u = await _unit(db, unit_id)
        p = await _person(db, body.user_id)
        cur = await db.execute("SELECT unit_id FROM users WHERE id = ?", (body.user_id,))
        home = (await cur.fetchone())[0]
        if body.role == "concurrent" and (home == unit_id or u["head_id"] == body.user_id):
            raise HTTPException(status_code=400, detail="這個人已經在這個部門")
        if body.role == "acting" and u["head_id"] == body.user_id:
            raise HTTPException(status_code=400, detail="主管不需要代理自己")
        await db.execute("""INSERT INTO org_members (unit_id, user_id, role, date_from, date_to, note) VALUES (?, ?, ?, ?, ?, ?)
                            ON CONFLICT(unit_id, user_id, role) DO UPDATE SET date_from = excluded.date_from,
                            date_to = excluded.date_to, note = excluded.note""",
                         (unit_id, body.user_id, body.role, body.date_from or None, body.date_to or None, (body.note or "").strip()[:200] or None))
        kind = "兼任" if body.role == "concurrent" else "代理主管"
        span = f"（{body.date_from or '…'} ~ {body.date_to or '…'}）" if body.date_from or body.date_to else ""
        return await _done(db, request, u["name"], f"{kind} {p['display_name'] or p['username']}{span}")
    finally:
        await db.close()


@router.delete("/units/{unit_id}/members/{user_id}/{role}")
async def remove_member(unit_id: int, user_id: int, role: str, request: Request, _: dict = Depends(require_admin)):
    _server_only()
    db = await get_db()
    try:
        u = await _unit(db, unit_id)
        p = await _person(db, user_id)
        await db.execute("DELETE FROM org_members WHERE unit_id = ? AND user_id = ? AND role = ?", (unit_id, user_id, role))
        return await _done(db, request, u["name"], f"移除{'兼任' if role == 'concurrent' else '代理主管'} {p['display_name'] or p['username']}")
    finally:
        await db.close()


@router.post("/auto-managers")
async def auto_managers(request: Request, _: dict = Depends(require_admin)):
    """Everyone in the chart whose 上級 was set by hand (例外) follows the chart again."""
    _server_only()
    db = await get_db()
    try:
        ch = org.Chart(await org.load(db))
        ids = [u["id"] for u in ch.users.values() if u["manager_source"] == "manual" and ch.home(u["id"]) is not None]
        if ids:
            await db.execute(f"UPDATE users SET manager_source = NULL WHERE id IN ({','.join('?' * len(ids))})", ids)
        return await _done(db, request, "例外", f"{len(ids)} 人的上級改回依組織架構")
    finally:
        await db.close()


@router.post("/seed")
async def seed(body: SeedIn, request: Request, _: dict = Depends(require_admin)):
    """Start the chart from AD: one department per AD department name, with the people AD puts there."""
    _server_only()
    db = await get_db()
    try:
        cur = await db.execute("""SELECT DISTINCT COALESCE(ad_department, department) FROM users
                                  WHERE source != 'local' AND COALESCE(ad_department, department) IS NOT NULL
                                  AND COALESCE(ad_department, department) != ''""")
        names = sorted(r[0].strip() for r in await cur.fetchall() if r[0].strip())
        if body.departments is not None:
            names = [n for n in names if n in body.departments]
        made = 0
        for n in names:
            cur = await db.execute("SELECT id FROM org_units WHERE name = ?", (n,))
            row = await cur.fetchone()
            if row:
                uid = row[0]
            else:
                cur = await db.execute("INSERT INTO org_units (name, parent_id, sort_order) VALUES (?, NULL, 9999)", (n,))
                uid = cur.lastrowid
                made += 1
            await db.execute("""UPDATE users SET unit_id = ?, unit_source = 'ad' WHERE source != 'local' AND unit_id IS NULL
                                AND COALESCE(ad_department, department) = ?""", (uid, n))
        cur = await db.execute("SELECT id FROM org_units WHERE parent_id IS NULL ORDER BY sort_order, id")
        for i, r in enumerate(await cur.fetchall()):
            await db.execute("UPDATE org_units SET sort_order = ? WHERE id = ?", (i, r[0]))
        return await _done(db, request, "AD", f"從 AD 部門建立 {made} 個部門")
    finally:
        await db.close()
