"""
AD 人員名冊 (後台「帳號管理」→「AD 人員名冊」): the people AD knows, so that an administrator can give somebody a level
before they ever signed in, and many at once.

It is kept apart from the accounts on purpose. Somebody in it is no account: they are not in the @ list, not waiting for a
level, not in 組織架構, and when they sign in without having been enabled they become a guest, as without it.

  read()        asks AD for everybody, with the service account or, for this one time, an administrator's own. The answer
                stays in memory: the administrator first sees how many people each department has and leaves some out
  save()        stores the others (directory_people). Those AD has disabled or does not name any more are marked, and
                dropped after KEEP_DAYS
  enable()      makes accounts of some of them, or gives those who are guests a level
  run_if_due()  with a service account: once a day, without the departments left out last time

AD is only read, never written.
"""
import asyncio
import json
import logging
import secrets
import time
from collections import OrderedDict
from typing import List, Optional

from . import ldapauth, org, sysconfig
from .database import get_db

log = logging.getLogger("tool_table")
KEY = "_roster"
STAGE_SECONDS = 30 * 60                 # a read that was not saved is forgotten
KEEP_DAYS = 30
EVERY, AGAIN = 24 * 3600, 3600          # with a service account: once a day; after a failure an hour later
MOST_AT_ONCE = 500
_reading = asyncio.Lock()
_stage: "OrderedDict[str, dict]" = OrderedDict()


async def saved(db) -> Optional[dict]:
    """What was saved last: {at, ts, by, skip: departments left out, count, more, error}. None: there is no roster."""
    cur = await db.execute("SELECT value FROM settings WHERE key = ?", (KEY,))
    row = await cur.fetchone()
    try:
        return json.loads(row[0]) if row else None
    except ValueError:
        return None


async def _note(db, info: dict):
    await db.execute("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                     (KEY, json.dumps(info, ensure_ascii=False)))


async def _ask(bind: Optional[tuple] = None) -> dict:
    """Everybody in AD. A failure raises PermissionError or ConnectionError; nobody at all is one, too."""
    if _reading.locked():
        raise ConnectionError("正在讀取 AD 人員，請稍候")
    async with _reading:
        got = await asyncio.get_running_loop().run_in_executor(None, lambda: ldapauth.read_everybody(bind=bind))
    if not got["people"]:
        raise ConnectionError("AD 沒有回傳任何人員：請確認 Base DN、允許登入的篩選，以及讀取用的帳號有查詢權限")
    return got


async def read(user_id: Optional[int], bind: Optional[tuple] = None) -> dict:
    """Ask AD and say what it holds: how many people in each department, what is new since the last time."""
    got = await _ask(bind)
    on = [p for p in got["people"] if not p["off"]]
    db = await get_db()
    try:
        last = await saved(db)
        cur = await db.execute("SELECT username FROM directory_people")
        known = {r[0] for r in await cur.fetchall()}
    finally:
        await db.close()
    depts: dict = {}
    for p in on:
        d = depts.setdefault(p["department"], {"name": p["department"], "count": 0, "new": 0})
        d["count"] += 1
        d["new"] += p["username"] not in known
    names = sorted(depts, key=lambda n: (not n, n))               # nobody's department comes last
    skip = set(last["skip"]) if last else {""} if len(depts) > 1 else set()     # without one: mostly service accounts and shared mailboxes
    token = secrets.token_urlsafe(16)
    now = time.time()
    for k in [k for k, s in _stage.items() if now - s["ts"] > STAGE_SECONDS]:
        del _stage[k]
    while len(_stage) >= 4:
        _stage.popitem(last=False)
    _stage[token] = {"ts": now, "user": user_id, "got": got, "with": bind[0] if bind else ""}
    return {"token": token, "count": len(on), "off": len(got["people"]) - len(on), "odd": got["odd"], "more": got["more"], "first": last is None,
            "departments": [{**depts[n], "skip": n in skip} for n in names]}


def staged(token: str, user_id: Optional[int]) -> Optional[dict]:
    s = _stage.get(token)
    return s if s and s["user"] == user_id and time.time() - s["ts"] <= STAGE_SECONDS else None


def forget(token: str):
    _stage.pop(token, None)


async def store(db, got: dict, skip: List[str], by: str) -> dict:
    """Put what AD said into the roster, without these departments. Returns (and keeps) the summary."""
    now, out = time.time(), set(skip)
    if not db.in_transaction:
        await db.execute("BEGIN IMMEDIATE")
    cur = await db.execute("SELECT username, state FROM directory_people")
    known = {r[0]: r[1] for r in await cur.fetchall()}
    put, seen, added = [], set(), 0
    for p in got["people"]:
        name = p["username"]
        if name in seen or p["department"] in out or (p["off"] and name not in known):
            continue
        seen.add(name)
        added += name not in known
        put.append((name, p["display_name"], p["email"], p["department"], p["manager"], "off" if p["off"] else "", now))
    await db.executemany("""INSERT INTO directory_people (username, display_name, email, department, manager, state, since) VALUES (?, ?, ?, ?, ?, ?, ?)
                            ON CONFLICT(username) DO UPDATE SET display_name = excluded.display_name, email = excluded.email, department = excluded.department,
                            manager = excluded.manager, since = CASE WHEN state = excluded.state THEN since ELSE excluded.since END, state = excluded.state""", put)
    left_out = {p["username"] for p in got["people"]} - seen
    await db.executemany("DELETE FROM directory_people WHERE username = ?", [(n,) for n in left_out if n in known])
    gone = [] if got["more"] else [n for n in known if n not in seen and n not in left_out]       # not all of them read: nobody is known to be gone
    await db.executemany("UPDATE directory_people SET state = 'gone', since = CASE WHEN state = 'gone' THEN since ELSE ? END WHERE username = ?", [(now, n) for n in gone])
    await db.execute("DELETE FROM directory_people WHERE state != '' AND since < ?", (now - KEEP_DAYS * 86400,))
    cur = await db.execute("SELECT COUNT(*) FROM directory_people WHERE state = ''")
    info = {"at": time.strftime("%Y-%m-%d %H:%M"), "ts": now, "by": by, "skip": sorted(out), "count": (await cur.fetchone())[0], "added": added,
            "more": got["more"], "error": None}
    await _note(db, info)
    return info


async def _accounts(db) -> tuple:
    """The accounts by name, and those of Microsoft sign-ins also by e-mail (their name need not be AD's)."""
    cur = await db.execute("SELECT id, username, source, email, role, active, manager_source FROM users")
    rows = [dict(r) for r in await cur.fetchall()]
    return {r["username"].lower(): r for r in rows}, {r["email"].lower(): r for r in rows if r["source"] == "entra" and r["email"]}


def _account_of(p: dict, by_name: dict, by_mail: dict) -> Optional[dict]:
    return by_name.get(p["username"]) or by_mail.get((p["email"] or "").lower() or None)


async def people(db) -> List[dict]:
    """Everybody in the roster, with the account they have here: account = {role, active} | None."""
    accounts = await _accounts(db)
    cur = await db.execute("SELECT username, display_name, email, department, manager, state FROM directory_people ORDER BY department = '', department, display_name, username")
    out = []
    for r in await cur.fetchall():
        p = dict(r)
        a = _account_of(p, *accounts)
        p["account"] = {"role": a["role"] if a["source"] in ("ldap", "entra") else "", "active": bool(a["active"])} if a else None      # "": the name is a local account's
        out.append(p)
    return out


async def enable(db, names: List[str], role: str) -> dict:
    """Give these people a level: {done: [{username, name, was}], skipped: [{username, name, why}]}. The caller commits."""
    from .team import would_cycle
    want = list(dict.fromkeys(n.strip().lower() for n in names))
    await db.execute("BEGIN IMMEDIATE")                     # nobody else changes accounts between reading and writing them
    by_name, by_mail = await _accounts(db)
    cur = await db.execute(f"SELECT username, display_name, email, department, manager, state FROM directory_people WHERE username IN ({','.join('?' * len(want))})", want)
    found = {r["username"]: dict(r) for r in await cur.fetchall()}
    done, skipped = [], []
    for n in want:
        p = found.get(n)
        a = _account_of(p, by_name, by_mail) if p else None
        why = ("名冊裡沒有這個人" if not p else "AD 已停用這個帳號" if p["state"] == "off" else "AD 找不到這個人" if p["state"] else
               None if not a else "這個帳號名稱已被本機帳號使用" if a["source"] not in ("ldap", "entra") else
               "這個帳號在這裡已停用，請在帳號清單啟用" if not a["active"] else "已經開通了" if a["role"] != "guest" else None)
        if why:
            skipped.append({"username": n, "name": (p or {}).get("display_name") or n, "why": why})
            continue
        if a:
            await db.execute("UPDATE users SET role = ? WHERE id = ?", (role, a["id"]))
            await db.execute("DELETE FROM sessions WHERE user_id = ?", (a["id"],))              # as when the level is changed in the list
            uid = a["id"]
        else:
            cur = await db.execute("INSERT INTO users (username, source, display_name, email, department, ad_department, role) VALUES (?, 'ldap', ?, ?, ?, ?, ?)",
                                   (n, p["display_name"], p["email"], p["department"], p["department"], role))
            uid = cur.lastrowid
            by_name[n] = {"id": uid, "username": n, "source": "ldap", "email": p["email"], "role": role, "active": 1, "manager_source": None}
        await org.place_from_ad(db, uid, p["department"], now=False)
        done.append({"username": n, "name": p["display_name"] or n, "was": "guest" if a else "", "id": uid})
    if sysconfig.ldap().sync_manager:                       # 上級, when they have an account themselves (now that all of these have one)
        for d in done:
            p = found[d["username"]]
            me, boss = _account_of(p, by_name, by_mail), by_name.get(p["manager"] or "")
            if boss and boss["source"] in ("ldap", "entra") and me["manager_source"] not in ("manual", "org") and not await would_cycle(db, d["id"], boss["id"]):
                await db.execute("UPDATE users SET manager_id = ?, manager_source = 'ad' WHERE id = ?", (boss["id"], d["id"]))
    if done:
        await org.apply(db)
    return {"done": done, "skipped": skipped}


def by_itself() -> bool:
    """Read again once a day: with a service account, and not while AD 驗證's automatic update is off."""
    from . import dirsync
    return bool(ldapauth.directory_enabled() and dirsync.every_minutes())


async def run_if_due():
    """From the scheduler."""
    if not by_itself():
        return
    db = await get_db()
    try:
        last = await saved(db)
        now = time.time()
        if not last or now - last["ts"] < EVERY or now - last.get("tried", 0) < AGAIN:
            return
        try:
            got, error = await _ask(), None
        except (PermissionError, ConnectionError) as e:
            error = "AD 服務帳號登入失敗" if isinstance(e, PermissionError) else str(e)
            log.warning("AD roster: %s", error)
        await db.execute("BEGIN IMMEDIATE")
        last = await saved(db)
        if not last:                                        # cleared while AD was read
            return
        if error:
            await _note(db, {**last, "tried": now, "error": error})
        else:
            await store(db, got, last["skip"], "")
        await db.commit()
    finally:
        await db.close()
