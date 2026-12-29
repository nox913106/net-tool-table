"""AD 人員名冊 (app/roster.py) for the administrators, server edition only.

  GET    /api/roster          the people, each with the account they have here
  POST   /api/roster/read     read AD now → how many people in each department (nothing is stored yet)
  POST   /api/roster/save     store what was read, without the departments left out
  POST   /api/roster/enable   give some of them a level
  DELETE /api/roster          forget everybody
"""
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel

from .. import audit, ldapauth, roster
from .. import config as C
from ..auth import client_ip, record_failure, require_admin, too_many
from ..database import get_db
from ..roles import ASSIGNABLE, LABELS

router = APIRouter(prefix="/api/roster", tags=["auth"])


def _server_only():
    if not C.AUTH:
        raise HTTPException(status_code=404, detail="AD 人員名冊只在伺服器版")


class ReadIn(BaseModel):
    username: Optional[str] = None                    # without a service account: an AD account to read with, once
    password: Optional[str] = None


class SaveIn(BaseModel):
    token: str
    skip: List[str] = []                              # departments left out; "" = people without one


class EnableIn(BaseModel):
    usernames: List[str]
    role: str


async def _all(db) -> dict:
    return {"saved": await roster.saved(db), "people": await roster.people(db), "ldap": ldapauth.enabled(), "service": ldapauth.directory_enabled(), "auto": roster.by_itself(),
            "most": roster.MOST_AT_ONCE, "keep_days": roster.KEEP_DAYS}


@router.get("")
async def get_roster(_: dict = Depends(require_admin)):
    _server_only()
    db = await get_db()
    try:
        return await _all(db)
    finally:
        await db.close()


@router.post("/read")
async def read(body: ReadIn, request: Request, me: dict = Depends(require_admin)):
    """With the service account, or once with the administrator's own AD account (the password is neither stored nor logged)."""
    _server_only()
    if not ldapauth.enabled():
        raise HTTPException(status_code=400, detail="尚未設定 AD 連線")
    bind = None
    if not ldapauth.directory_enabled():
        who = (body.username or "").strip()
        if not who or not body.password:
            raise HTTPException(status_code=400, detail="沒有設定 AD 服務帳號：請輸入你的 AD 帳號與密碼，用你的權限讀取一次")
        if too_many(client_ip(request), who):
            raise HTTPException(status_code=429, detail="嘗試次數過多，請 15 分鐘後再試")
        bind = (who, body.password)
    try:
        out = await roster.read(me.get("id"), bind)
    except PermissionError:
        if bind:
            record_failure(client_ip(request), bind[0])
        raise HTTPException(status_code=400, detail="AD 帳號或密碼錯誤" if bind else "AD 服務帳號登入失敗：請檢查服務帳號 DN 與密碼")
    except ConnectionError as e:
        raise HTTPException(status_code=502, detail=str(e))
    request.state.audit_detail = (f"以 {bind[0]} 的 AD 帳號讀取；" if bind else "") + f"讀到 {out['count']} 人"
    return out


@router.post("/save")
async def save(body: SaveIn, request: Request, me: dict = Depends(require_admin)):
    _server_only()
    s = roster.staged(body.token, me.get("id"))
    if not s:
        raise HTTPException(status_code=409, detail="這次讀取的結果已經過期，請重新讀取 AD 人員")
    db = await get_db()
    try:
        info = await roster.store(db, s["got"], body.skip, me.get("display_name") or me.get("username") or "")
        out = await _all(db)
        await db.commit()
    finally:
        await db.close()
    roster.forget(body.token)
    request.state.audit_detail = f"名冊 {info['count']} 人，新增 {info['added']} 人"
    return out


@router.post("/enable")
async def enable(body: EnableIn, request: Request, me: dict = Depends(require_admin)):
    _server_only()
    if body.role not in ASSIGNABLE or body.role == "guest":
        raise HTTPException(status_code=400, detail="權限無效")
    if not body.usernames:
        raise HTTPException(status_code=400, detail="請先勾選要開通的人")
    if len(body.usernames) > roster.MOST_AT_ONCE:
        raise HTTPException(status_code=400, detail=f"一次最多開通 {roster.MOST_AT_ONCE} 人")
    db = await get_db()
    try:
        got = await roster.enable(db, body.usernames, body.role)
        label = LABELS[body.role]
        await audit.log_each(db, "user_enable", me, [(d["username"], f"權限 {LABELS['guest']} → {label}" if d["was"] else f"權限 {label}") for d in got["done"]], client_ip(request))
        out = {**await _all(db), "done": [{"username": d["username"], "name": d["name"]} for d in got["done"]], "skipped": got["skipped"]}
        await db.commit()
        return out
    finally:
        await db.close()


@router.delete("")
async def clear(request: Request, _: dict = Depends(require_admin)):
    """Nobody's account changes: only the list goes, and with it the daily read."""
    _server_only()
    db = await get_db()
    try:
        cur = await db.execute("DELETE FROM directory_people")
        await db.execute("DELETE FROM settings WHERE key = ?", (roster.KEY,))
        out = await _all(db)
        await db.commit()
        request.state.audit_detail = f"移除 {cur.rowcount} 人，帳號不受影響"
        return out
    finally:
        await db.close()
