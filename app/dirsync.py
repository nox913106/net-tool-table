"""
Directory refresh (目錄同步): read every known AD / Entra account again, without waiting for them to sign in.

Name, e-mail, department and 上級 normally change only when the person signs in. Someone who has not signed
in since a reorganisation would keep the old department. Every few hours (and on 「立即從 AD 更新」 in
帳號管理 / 組織架構) this reads them all:
  - display name, e-mail, AD department (users.ad_department; users.department when not placed in 組織架構),
  - 組織架構: someone not placed by hand moves to the department with their new AD department's name,
  - 上級 from AD's manager attribute / Entra's manager (unless set by hand or worked out from 組織架構).
Only reads: nothing is written to AD or Entra. Accounts AD no longer knows are only counted, never disabled.
"""
import asyncio
import json
import logging
import time
from typing import Optional

from . import ldapauth, org, sysconfig
from .database import get_db

log = logging.getLogger("tool_table")
KEY = "_dirsync"
OPEN_MINUTES = 15                       # opening 帳號管理 / 組織架構 reads AD again when the last read is older
_running = asyncio.Lock()


async def last(db) -> Optional[dict]:
    cur = await db.execute("SELECT value FROM settings WHERE key = ?", (KEY,))
    row = await cur.fetchone()
    try:
        return json.loads(row[0]) if row else None
    except ValueError:
        return None


def available() -> bool:
    from . import entra
    return ldapauth.directory_enabled() or entra.directory_enabled()


async def _manager_id(db, uid: int, login: Optional[str], ad_people: dict) -> Optional[int]:
    """The local account of the manager's login (added as a guest from AD when not known yet)."""
    if not login:
        return None
    cur = await db.execute("SELECT id FROM users WHERE username = ?", (login,))
    row = await cur.fetchone()
    if row:
        return row[0]
    info = ad_people.get(login)
    if info is None:
        info = await asyncio.get_running_loop().run_in_executor(None, ldapauth.lookup, login)
    if not info:
        return None
    cur = await db.execute("""INSERT INTO users (username, source, display_name, email, department, ad_department, role)
                              VALUES (?, 'ldap', ?, ?, ?, ?, 'guest')""",
                           (info["username"], info["display_name"], info["email"], info["department"], info["department"]))
    return cur.lastrowid


def with_password() -> bool:
    """No service account, but AD sign-in is on: an administrator can read AD once with their own account."""
    return ldapauth.enabled() and not ldapauth.directory_enabled()


async def refresh(reason: str = "auto", bind: Optional[tuple] = None) -> dict:
    """Read every active AD / Entra account again. Returns a summary (also kept for the admin page).
    bind = (account, password) of the administrator, when there is no service account (used once, not kept)."""
    if _running.locked():
        return {"error": "目錄同步正在執行中"}
    async with _running:
        started = time.time()
        out = {"at": time.strftime("%Y-%m-%d %H:%M"), "ts": time.time(), "reason": reason, "checked": 0, "changed": 0, "moved": 0,
               "managers": 0, "missing": 0, "error": None, "details": []}
        db = await get_db()
        try:
            cur = await db.execute("""SELECT id, username, source, display_name, email, department, ad_department, unit_id,
                                             manager_id, manager_source FROM users WHERE active = 1 AND source IN ('ldap', 'entra')""")
            people = [dict(r) for r in await cur.fetchall()]
            from . import entra
            from .team import would_cycle
            loop = asyncio.get_running_loop()
            ad = None
            if (bind or ldapauth.directory_enabled()) and any(p["source"] == "ldap" for p in people):
                ad = await loop.run_in_executor(None, lambda: ldapauth.lookup_many([p["username"] for p in people if p["source"] == "ldap"], bind=bind))
                if ad is None:
                    out["error"] = "連不到 AD（或服務帳號無法查詢）"
            sync_mgr = sysconfig.ldap().sync_manager
            for p in people:
                info, mgr_login, mgr_unknown = None, None, False
                if p["source"] == "ldap":
                    if ad is None:
                        continue
                    info = ad.get(p["username"])
                    if info and info.get("manager_dn"):
                        mgr_login = ad["__dn__"].get(info["manager_dn"].lower())
                        mgr_unknown = not mgr_login
                elif entra.directory_enabled() and sysconfig.entra().sync_profile:
                    try:
                        info = await loop.run_in_executor(None, entra.lookup_user, p["email"] or p["username"])
                    except Exception as e:                      # Graph unreachable: keep what we have
                        out["error"] = out["error"] or f"Microsoft Entra：{e}"
                        continue
                    m = (info or {}).get("manager")
                    if m:
                        cur = await db.execute("""SELECT username FROM users WHERE source IN ('ldap', 'entra')
                                                  AND (lower(username) IN (?, ?) OR lower(email) = ?)""",
                                               (m.get("sam") or "-", m.get("upn") or "-", (m.get("email") or "-").lower()))
                        row = await cur.fetchone()
                        mgr_login = row[0] if row else None
                        mgr_unknown = not mgr_login                # signs in later: set then
                else:
                    continue
                out["checked"] += 1
                if not info:
                    out["missing"] += 1
                    continue
                name = info.get("display_name") or p["display_name"]
                email = info.get("email") or p["email"]
                dept = info.get("department") or ""
                what = []
                if (name, email) != (p["display_name"], p["email"]):
                    what.append("姓名／信箱")
                if dept != (p["ad_department"] or ""):
                    what.append(f"部門 {p['ad_department'] or '—'} → {dept or '—'}")
                if what:
                    await db.execute("""UPDATE users SET display_name = ?, email = ?, ad_department = ?,
                                        department = CASE WHEN unit_id IS NULL THEN ? ELSE department END WHERE id = ?""",
                                     (name, email, dept, dept, p["id"]))
                if await org.place_from_ad(db, p["id"], dept, now=False):
                    out["moved"] += 1
                    what.append("組織架構部門")
                follow = (sync_mgr if p["source"] == "ldap" else sysconfig.entra().sync_profile)
                if follow and p["manager_source"] not in ("manual", "org") and not mgr_unknown:
                    mid = await _manager_id(db, p["id"], mgr_login, ad or {}) if mgr_login else None
                    if mgr_login and mid is None:
                        pass                                    # unknown right now: keep what we had
                    elif mid != p["manager_id"] and not (mid and await would_cycle(db, p["id"], mid)):
                        await db.execute("UPDATE users SET manager_id = ?, manager_source = ? WHERE id = ?",
                                         (mid, ("ad" if p["source"] == "ldap" else "entra") if mid else None, p["id"]))
                        out["managers"] += 1
                        what.append("上級")
                if what:
                    out["changed"] += 1
                    if len(out["details"]) < 50:
                        out["details"].append(f"{name}：{'、'.join(what)}")
            await org.apply(db)
            out["seconds"] = round(time.time() - started, 1)
            await db.execute("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                             (KEY, json.dumps(out, ensure_ascii=False)))
            await db.commit()
        finally:
            await db.close()
        return out


def every_minutes() -> int:
    """AD 驗證 → 自動更新間隔 (0 = off)."""
    try:
        return int(sysconfig.ldap().refresh_minutes or 0)
    except (TypeError, ValueError):
        return 60


def age(prev: Optional[dict]) -> Optional[float]:
    """Seconds since the last read (None = never)."""
    if not prev:
        return None
    if prev.get("ts"):
        return max(0.0, time.time() - float(prev["ts"]))
    try:
        return max(0.0, time.time() - time.mktime(time.strptime(prev["at"], "%Y-%m-%d %H:%M")))
    except (KeyError, ValueError):
        return None


async def run_if_due(minutes: Optional[int] = None) -> Optional[dict]:
    """From the scheduler (every few minutes) with the configured interval, or when an admin page opens."""
    if not available():
        return None
    minutes = every_minutes() if minutes is None else minutes
    if not minutes:
        return None
    db = await get_db()
    try:
        a = age(await last(db))
    finally:
        await db.close()
    if a is not None and a < minutes * 60 - 30:
        return None
    res = await refresh("auto")
    if res.get("error"):
        log.warning("directory refresh: %s", res["error"])
    return res
