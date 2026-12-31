"""
Standalone copy (portable edition) ↔ server sync client.

Once linked with an Active Directory account (POST /api/sync/client/connect) the copy works as
that account and keeps syncing in the background:

  online   local edits go up within a couple of seconds; a long poll on the server's
           /api/sync/wait brings other people's edits down as soon as they happen
  offline  edits are kept (sync_clock.dirty) and sent when the server answers again
           (retry every 5 s, slowing to once a minute); "立即同步" tries at once

Each cycle pulls first (so edits on both sides are compared here, where both versions can be
kept for a manual choice), then pushes. The device token lives in sync_state (protected with
Windows DPAPI on the portable edition, so a copied data folder cannot be used elsewhere).
"""
import asyncio
import base64
import http.client
import secrets
import json
import os
import socket
import ssl
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Optional

from fastapi import HTTPException

from . import images as img
from . import netkind, sync
from .database import get_db

LOCAL_USER: Optional[dict] = None
_status = {"online": None, "syncing": False, "last_ok": None, "last_try": None, "error": None, "rev": 0}
_lock: Optional[asyncio.Lock] = None
_remote_seq = {"seen": -1}
_retry = {"at": 0.0, "wait": 5.0}
_task = None
# program version: a copy runs exactly what its server runs (checked on link and every few minutes)
_update = {"state": None, "server": None, "error": None, "installer": None, "checked": 0.0}
UPDATE_EVERY = 300
on_restart = None            # set by portable/launcher.py: stop the server so the new version can start
restart_wanted = False


class SyncError(Exception):
    def __init__(self, msg: str, offline: bool = False, status: int = 0):
        super().__init__(msg)
        self.offline, self.status = offline, status


# ------------------------------------------------------------------ token protection
def _protect(token: str) -> str:
    if sys.platform == "win32":
        try:
            import ctypes
            from ctypes import wintypes

            class BLOB(ctypes.Structure):
                _fields_ = [("cbData", wintypes.DWORD), ("pbData", ctypes.POINTER(ctypes.c_char))]
            raw = token.encode()
            src = BLOB(len(raw), ctypes.cast(ctypes.create_string_buffer(raw, len(raw)), ctypes.POINTER(ctypes.c_char)))
            out = BLOB()
            if ctypes.windll.crypt32.CryptProtectData(ctypes.byref(src), None, None, None, None, 0, ctypes.byref(out)):
                data = ctypes.string_at(out.pbData, out.cbData)
                ctypes.windll.kernel32.LocalFree(out.pbData)
                return "dpapi:" + base64.b64encode(data).decode()
        except Exception:
            pass
    return "plain:" + token


def _unprotect(stored: Optional[str]) -> Optional[str]:
    if not stored:
        return None
    if stored.startswith("plain:"):
        return stored[6:]
    if stored.startswith("dpapi:") and sys.platform == "win32":
        try:
            import ctypes
            from ctypes import wintypes

            class BLOB(ctypes.Structure):
                _fields_ = [("cbData", wintypes.DWORD), ("pbData", ctypes.POINTER(ctypes.c_char))]
            raw = base64.b64decode(stored[6:])
            src = BLOB(len(raw), ctypes.cast(ctypes.create_string_buffer(raw, len(raw)), ctypes.POINTER(ctypes.c_char)))
            out = BLOB()
            if ctypes.windll.crypt32.CryptUnprotectData(ctypes.byref(src), None, None, None, None, 0, ctypes.byref(out)):
                data = ctypes.string_at(out.pbData, out.cbData)
                ctypes.windll.kernel32.LocalFree(out.pbData)
                return data.decode()
        except Exception:
            return None
    return None


# ------------------------------------------------------------------ HTTP
def _request(cfg: dict, method: str, path: str, body=None, raw=None, token: bool = True,
             headers: Optional[dict] = None) -> urllib.request.Request:
    url = cfg["server"] + path
    h = {"X-Tool-Table": "1", "User-Agent": "ToolTable-Portable-Sync", **(headers or {})}
    data = None
    if raw is not None:
        data = raw
        h["Content-Type"] = "application/octet-stream"
    elif body is not None:
        data = json.dumps(body, ensure_ascii=False).encode()
        h["Content-Type"] = "application/json"
    if token and cfg.get("token"):
        h["Authorization"] = "Bearer " + cfg["token"]
    return urllib.request.Request(url, data=data, method=method, headers=h)


def _ssl(cfg: dict):
    return ssl.create_default_context() if cfg.get("verify", True) else ssl._create_unverified_context()


def _fail(e: Exception, cfg: dict, token: bool = True) -> "SyncError":
    """An error of a request to the server → SyncError (offline = the server could not be reached)."""
    if isinstance(e, SyncError):
        return e
    if isinstance(e, urllib.error.HTTPError):
        try:
            detail = json.loads(e.read() or b"{}").get("detail")
        except Exception:
            detail = None
        msg = detail if isinstance(detail, str) else f"伺服器回應 HTTP {e.code}"
        if e.code == 401 and token and cfg.get("token"):      # the device link, not a wrong password while connecting
            msg = "伺服器不再接受這台電腦的連結（可能已被移除或太久沒有同步），請重新連線"
        return SyncError(msg, offline=e.code in (502, 503, 504), status=e.code)
    reason = getattr(e, "reason", e) if isinstance(e, urllib.error.URLError) else e
    if isinstance(reason, ssl.SSLError) and not isinstance(reason, (ssl.SSLEOFError, ssl.SSLZeroReturnError)):
        return SyncError(f"無法驗證伺服器憑證：{reason.reason or reason}", offline=False)
    return SyncError(f"連不到伺服器（{reason}）", offline=True)       # (a TLS connection cut short counts as offline)


def _http(cfg: dict, method: str, path: str, body=None, raw: Optional[bytes] = None, timeout: float = 60,
          token: bool = True, paced: bool = False) -> bytes:
    """paced: an attachment upload, written in chunks at the attachment speed cap (app/syncfiles.py)."""
    req = _request(cfg, method, path, body, raw, token)
    try:
        if paced and raw is not None:
            from . import syncfiles
            res = syncfiles.open_paced(cfg, req, raw, timeout)
        else:
            res = urllib.request.urlopen(req, timeout=timeout, context=_ssl(cfg) if req.full_url.startswith("https") else None)
        with res:
            return res.read()
    except (urllib.error.URLError, socket.timeout, TimeoutError, ConnectionError, OSError, http.client.HTTPException) as e:
        if paced and getattr(req, "sent", 0) and not isinstance(e, urllib.error.HTTPError):
            from . import syncfiles
            syncfiles.upload_failed()                # cut while sending a file: slower next time, as for downloads
        raise _fail(e, cfg, token)


async def _call(cfg, method, path, body=None, raw=None, timeout=60, token=True, as_json=True, paced=False):
    loop = asyncio.get_running_loop()
    data = await loop.run_in_executor(None, lambda: _http(cfg, method, path, body, raw, timeout, token, paced))
    if not as_json:
        return data
    try:
        return json.loads(data or b"{}")
    except ValueError:
        raise SyncError("伺服器回應的不是 IPMS 同步資料（網址正確嗎？）")


def _normalize_server(url: str) -> str:
    url = (url or "").strip().rstrip("/")
    if not url:
        raise HTTPException(status_code=400, detail="請輸入伺服器網址")
    if "://" not in url:
        url = "https://" + url
    p = urllib.parse.urlparse(url)
    if p.scheme not in ("http", "https") or not p.netloc:
        raise HTTPException(status_code=400, detail="伺服器網址格式錯誤，例如 https://tools.corp.local")
    return f"{p.scheme}://{p.netloc}{p.path.rstrip('/')}"


# ------------------------------------------------------------------ config
async def _cfg(db) -> dict:
    token = _unprotect(await sync.state(db, "token"))
    user = await sync.state(db, "user")
    return {"server": await sync.state(db, "server"), "token": token,
            "verify": (await sync.state(db, "verify", "1")) == "1",
            "user": json.loads(user) if user else None,
            "cursor": int(await sync.state(db, "cursor", "0") or 0)}


def _linked(cfg) -> bool:
    return bool(cfg.get("server") and cfg.get("token") and cfg.get("user"))


async def _offset(db, server_ms, sent: float):
    if isinstance(server_ms, (int, float)):
        mid = (sent + time.time()) / 2
        off = server_ms / 1000 - mid
        await sync.set_state(db, "offset", f"{off:+.3f} seconds")


async def _local_account(db, info: dict) -> int:
    cur = await db.execute("SELECT id FROM users WHERE username = ?", (info["username"],))
    r = await cur.fetchone()
    if r:
        await db.execute("UPDATE users SET display_name = ?, email = ?, department = ?, active = 1 WHERE id = ?",
                         (info.get("display_name"), info.get("email"), info.get("department"), r[0]))
        return r[0]
    cur = await db.execute("INSERT INTO users (username, source, display_name, email, department, role, active) "
                           "VALUES (?, 'ldap', ?, ?, ?, 'user', 1)",
                           (info["username"], info.get("display_name"), info.get("email"), info.get("department")))
    return cur.lastrowid


async def _as_local_user(db, uid: int, info: dict) -> dict:
    """Locally the linked account sees the board with its server role (what the server would refuse
    shows read-only here too) and keeps full control of this computer's own portal (local_admin)."""
    ids = sync.Ids(db, server=False)
    team = []
    for name in info.get("team_usernames") or []:
        i = await ids.user_id(name)
        if i:
            team.append(i)
    manager = await ids.user_id(info["manager_username"]) if info.get("manager_username") else None
    return {"id": uid, "username": info["username"], "display_name": info.get("display_name") or info["username"],
            "manager_id": manager,
            "role": info.get("role") or "user", "source": "ldap", "department": info.get("department") or "",
            "email": info.get("email") or "", "active": 1, "scope_departments": info.get("scope_departments") or [],
            "team": team, "supervisor": info.get("supervisor") or "rw", "local_admin": True}


async def startup():
    """Load the link (if any) and start the background loop. Standalone copy only."""
    global LOCAL_USER, _lock, _task
    _lock = asyncio.Lock()
    if os.environ.pop("TOOL_TABLE_UPDATE_FAILED", None):
        _update.update(state="failed", checked=time.time(),
                       error="下載了伺服器的版本，但無法替換程式檔案（可能被防毒或其他程式鎖住）：請關閉 IPMS 再開一次，或執行完整安裝程式")
    db = await get_db()
    try:
        cfg = await _cfg(db)
        if cfg["user"]:
            uid = await _local_account(db, cfg["user"])
            LOCAL_USER = await _as_local_user(db, uid, cfg["user"])
            await db.commit()
    finally:
        await db.close()
    from . import syncfiles
    db = await get_db()
    try:
        rate = await sync.state(db, "blob_rate", "auto")
    finally:
        await db.close()
    _task = [asyncio.create_task(_loop()), asyncio.create_task(_listen()), await syncfiles.startup(rate)]
    return _task


# ------------------------------------------------------------------ link
async def connect(server: str, username: str, password: str, verify: bool = True):
    global LOCAL_USER
    server = _normalize_server(server)
    db = await get_db()
    try:
        device = await sync.state(db, "device")
        old = await _cfg(db)
    finally:
        await db.close()
    cfg = {"server": server, "verify": verify}
    sent = time.time()
    try:
        res = await _call(cfg, "POST", "/api/sync/link", {"username": username, "password": password,
                                                           "name": socket.gethostname()[:80], "device": device}, token=False, timeout=30)
    except SyncError as e:
        raise HTTPException(status_code=400, detail=str(e))
    await _finish_link(server, verify, res, sent, old)


BROWSER_LINK: dict = {}                 # the link waiting for approval in a browser: {server, verify, poll, code, url, at}


async def connect_browser_start(server: str, verify: bool = True) -> dict:
    """Link by approving in a browser (Microsoft Entra ID or any sign-in): ask the server for a code and the page to open."""
    server = _normalize_server(server)
    db = await get_db()
    try:
        device = await sync.state(db, "device")
    finally:
        await db.close()
    cfg = {"server": server, "verify": verify}
    try:
        res = await _call(cfg, "POST", "/api/sync/link/start", {"name": socket.gethostname()[:80], "device": device}, token=False, timeout=30)
    except SyncError as e:
        raise HTTPException(status_code=400, detail=str(e))
    if not res.get("poll") or not res.get("url"):
        raise HTTPException(status_code=400, detail="伺服器沒有回應連結資訊（網址是 IPMS 伺服器嗎？）")
    BROWSER_LINK.clear()
    BROWSER_LINK.update(server=server, verify=verify, poll=res["poll"], code=res["code"], url=res["url"], at=time.time())
    return {"code": res["code"], "url": res["url"], "expires_in": res.get("expires_in", 600)}


async def connect_browser_poll() -> dict:
    """Has the person approved yet? → {pending: true} or the status once linked."""
    if not BROWSER_LINK:
        raise HTTPException(status_code=400, detail="連結代碼不存在或已過期，請在單機版重新開始")
    cfg = {"server": BROWSER_LINK["server"], "verify": BROWSER_LINK["verify"]}
    sent = time.time()
    try:
        res = await _call(cfg, "POST", "/api/sync/link/poll", {"poll": BROWSER_LINK["poll"]}, token=False, timeout=30)
    except SyncError as e:
        BROWSER_LINK.clear()
        raise HTTPException(status_code=400, detail=str(e))
    if res.get("pending"):
        return {"pending": True, "code": BROWSER_LINK["code"], "url": BROWSER_LINK["url"]}
    server, verify = BROWSER_LINK["server"], BROWSER_LINK["verify"]
    BROWSER_LINK.clear()
    db = await get_db()
    try:
        old = await _cfg(db)
    finally:
        await db.close()
    await _finish_link(server, verify, res, sent, old)
    return {"pending": False}


async def _finish_link(server: str, verify: bool, res: dict, sent: float, old: dict):
    """The server gave this computer a device token for an account: make this copy that account and start syncing."""
    global LOCAL_USER
    user, token = res.get("user"), res.get("token")
    if not user or not token:
        raise HTTPException(status_code=400, detail="伺服器沒有回應連結資訊（網址是 IPMS 伺服器嗎？）")
    if old.get("user") and old["user"].get("username") != user["username"] and old.get("server"):
        raise HTTPException(status_code=400, detail=f"這台電腦的資料屬於 {old['user'].get('display_name') or old['user']['username']}，"
                                                    "不能改連另一個帳號（請改用另一份單機版）")
    db = await get_db()
    try:
        uid = await _local_account(db, user)
        # what was made here before linking belongs to this account
        await db.execute("UPDATE tasks SET owner_id = ? WHERE owner_id IS NULL", (uid,))
        for table in ("task_comments", "task_time", "task_images"):
            await db.execute(f"UPDATE {table} SET user_id = ? WHERE user_id IS NULL", (uid,))
        await db.execute("UPDATE task_activity SET actor_id = ? WHERE actor_id IS NULL AND auto = 0", (uid,))
        if not old.get("user"):                      # first link: this computer's links become my 個人區
            await db.execute("UPDATE nodes SET owner_id = ? WHERE owner_id IS NULL", (uid,))
        await sync.seed_dirty(db)
        await sync.set_state(db, "server", server)
        await sync.set_state(db, "token", _protect(token))
        await sync.set_state(db, "verify", "1" if verify else "0")
        await sync.set_state(db, "user", json.dumps(user, ensure_ascii=False))
        if old.get("server") != server:
            await sync.set_state(db, "cursor", "0")
        if old.get("server") != server or (old.get("user") or {}).get("username") != user.get("username"):
            await sync.set_state(db, "profile_since", "0")        # another account: take its whole profile
            await db.execute("UPDATE profile SET dirty = 1 WHERE user_id = 0")
        await _offset(db, res.get("now"), sent)
        LOCAL_USER = await _as_local_user(db, uid, user)
        await db.commit()
    finally:
        await db.close()
    _retry["at"] = 0
    _update.update(checked=0.0, state=None if _update["state"] != "restarting" else "restarting")
    try:
        await sync_now()
    except Exception:
        pass


async def disconnect():
    """Stop syncing. The data stays here and keeps working offline."""
    global LOCAL_USER
    db = await get_db()
    try:
        cfg = await _cfg(db)
    finally:
        await db.close()
    if _linked(cfg):
        try:
            await _call(cfg, "POST", "/api/sync/unlink", {}, timeout=10)
        except Exception:
            pass
    db = await get_db()
    try:
        await sync.set_state(db, "token", None)
        await db.commit()
    finally:
        await db.close()
    _status.update(online=None, error=None)
    netkind.forget()


# ------------------------------------------------------------------ network: office or VPN (app/netkind.py)
_net_seen = {"kind": None, "due": False}
NET_NOTES = {"lan": "改為內網，{0}", "vpn": "改為 VPN，{0}", "unknown": "無法判斷是內網或 VPN，{0}"}   # 同步紀錄 (what: 網路)
NET_SPEED = {"lan": "自動不限速", "vpn": "自動最高 2 MB/s", "unknown": "自動最高 2 MB/s"}


async def check_net(cfg: dict, force: bool = False, apply: bool = True):
    """Look at the network again when due (each cycle; at once when the server or this computer's address changed).
    apply=False: a slower cap (vpn / unknown) applies at once, no cap (lan) only after the next pull, once the server
    has had its say (its VPN 網段 may know better); the sync loop then runs a cycle soon."""
    if not cfg.get("server"):
        return
    from . import syncfiles
    loop = asyncio.get_running_loop()
    try:
        await loop.run_in_executor(None, netkind.check, cfg["server"], force)
    except Exception:  # noqa: BLE001 — the judgment stays as it was
        pass
    if apply:
        await apply_net()
    else:
        kind, _ = netkind.current()
        if kind != "lan":
            syncfiles.set_net(kind)                  # (no 同步紀錄 line yet: apply_net writes it after the pull)
        elif syncfiles._pace["net"] != "lan":
            _net_seen["due"] = True
    if netkind.stale() or _net_seen["due"]:
        sync.poke()                                  # ask the server again soon


async def apply_net():
    """The attachment speed follows the judgment at once; one 同步紀錄 line when it changes (also across restarts)."""
    from . import syncfiles
    kind, source = netkind.current()
    syncfiles.set_net(kind)
    if kind == _net_seen["kind"]:
        return
    _net_seen["kind"] = kind
    db = await get_db()
    try:
        if await sync.state(db, "net_kind") != kind:
            auto = syncfiles._pace["choice"] == "auto"
            note = NET_NOTES[kind].replace("{0}", NET_SPEED[kind] if auto else "下載速度依手動設定")
            if source == "server":
                note += "（依伺服器設定的網段）"
            await db.execute("INSERT INTO sync_log (kind, tbl, note) VALUES ('net', 'net', ?)", (note,))
            await sync.set_state(db, "net_kind", kind)
            await db.commit()
    finally:
        await db.close()
    _status["rev"] += 1


# ------------------------------------------------------------------ one cycle
async def sync_now():
    """Pull, then push. Raises nothing: the outcome is in status()."""
    if _lock is None:
        return
    async with _lock:
        db = await get_db()
        try:
            cfg = await _cfg(db)
        finally:
            await db.close()
        if not _linked(cfg):
            return
        _status.update(syncing=True, last_try=time.time())
        try:
            if not await _check_version(cfg):
                raise SyncError(_update["error"] or "這份 IPMS 的版本與伺服器不同，需要更新")
            await check_net(cfg, apply=False)
            await _pull(cfg)
            await apply_net()                        # the server's word on the network (its 網段) first, else this computer's
            _net_seen["due"] = False
            await _push(cfg)
            await _profile(cfg)
            _status.update(online=True, error=None, last_ok=time.time())
            _retry.update(at=0, wait=5.0)
            from . import syncfiles
            try:
                await syncfiles.rescan()
            except Exception:                        # (a file it could not look at: the sync itself went fine)
                pass
            syncfiles.kick()                         # attachments come down after (never inside) a sync cycle
        except SyncError as e:
            _status.update(online=False if e.offline else True, error=str(e))
            _retry["at"] = time.time() + _retry["wait"]
            _retry["wait"] = min(60.0, _retry["wait"] * 2)
        except Exception as e:                       # never let the loop die
            _status.update(error=f"同步失敗：{e}")
            _retry["at"] = time.time() + _retry["wait"]
        finally:
            _status["syncing"] = False


# ------------------------------------------------------------------ program version (forced update)
def local_build() -> str:
    from . import config as C
    from . import version
    return version.info(C.PROJECT_ROOT)["build"]


async def _check_version(cfg, force: bool = False) -> bool:
    """True when this copy runs the server's version (or the server is too old to say). Otherwise get the
    server's version and restart into it; until then nothing is synced."""
    if _update["state"] in ("downloading", "restarting"):
        return False
    recent = time.time() - _update["checked"] < UPDATE_EVERY
    if not force and recent and _update["state"] is None:
        return True
    if not force and recent and _update["state"] == "failed":    # not a download every minute
        return False
    try:
        info = await _call(cfg, "GET", "/api/sync/version", token=False, timeout=20)
    except SyncError as e:
        if e.status == 404:                          # a server from before version checks
            _update.update(state=None, server=None, error=None, checked=time.time())
            return True
        raise
    _update["checked"] = time.time()
    from . import config as C
    from . import version
    mine = version.info(C.PROJECT_ROOT)
    _update.update(server=info.get("build"), installer=info.get("installer"))
    if not info.get("build") or info["build"] == mine["build"]:
        _update.update(state=None, error=None)
        return True
    if info.get("deps") != mine["deps"]:
        _update.update(state="installer", error="伺服器已更新到需要新元件的版本：請下載並執行完整安裝程式（資料會保留）")
        return False
    if not C.SELF_UPDATE_DIR:
        _update.update(state="manual", error="這份 IPMS 的版本與伺服器不同，且無法自動更新（從原始碼執行）：請更新後再同步")
        return False
    _update.update(state="downloading", error=None)
    try:
        await _download_update(cfg, info, Path(C.SELF_UPDATE_DIR))
    except Exception as e:
        _update.update(state="failed", error=f"自動更新失敗：{e}")
        _update["checked"] = time.time()
        return False
    _update.update(state="restarting")
    asyncio.get_running_loop().call_later(1.5, _restart)    # the page has a moment to show it
    return False


async def _download_update(cfg, info: dict, bundle: Path):
    """Download the server's program, check it, unpack it next to this one (app.new) for the launcher to swap in."""
    import hashlib
    import io
    import shutil
    import zipfile
    from . import version
    data = await _call(cfg, "GET", "/api/sync/package", timeout=300, as_json=False)
    if info.get("sha256") and hashlib.sha256(data).hexdigest() != info["sha256"]:
        raise RuntimeError("下載的檔案不完整（檢查碼不符）")
    new = bundle.parent / (bundle.name + ".new")

    def unpack():
        if new.exists():
            shutil.rmtree(new)
        new.mkdir(parents=True)
        with zipfile.ZipFile(io.BytesIO(data)) as z:
            for name in z.namelist():
                target = (new / name).resolve()
                if not str(target).startswith(str(new.resolve())) or name.startswith(("/", "\\")):
                    raise RuntimeError("更新檔內容不正確")
            z.extractall(new)
        got = version.check_dir(new)
        if got != info["build"]:
            shutil.rmtree(new, ignore_errors=True)
            raise RuntimeError(f"更新後的版本不符（{got}）")
        (new / ".build").write_text(info["build"])
    await asyncio.get_running_loop().run_in_executor(None, unpack)


async def update_now():
    db = await get_db()
    try:
        cfg = await _cfg(db)
    finally:
        await db.close()
    if not _linked(cfg):
        return
    try:
        if _update["state"] == "failed":
            _update["state"] = None
        if await _check_version(cfg, force=True):
            _retry["at"] = 0
            sync.poke()
    except SyncError as e:
        _update["error"] = str(e)


def _restart():
    global restart_wanted
    restart_wanted = True
    if on_restart:
        on_restart()


def update_status() -> dict:
    from . import config as C
    try:
        build = local_build()
    except Exception:
        build = None
    return {"build": build, "state": _update["state"], "server": _update["server"], "error": _update["error"],
            "installer": _update["installer"], "can_update": bool(C.SELF_UPDATE_DIR)}


async def _profile(cfg):
    """This copy's profile (favorites, layout and view choices …) ⇄ the linked account's, last write wins per key."""
    db = await get_db()
    try:
        since = int(await sync.state(db, "profile_since", "0") or 0)
        cur = await db.execute("SELECT key, value, at FROM profile WHERE user_id = 0 AND dirty = 1")
        changes = [{"key": k, "value": v, "at": a} for k, v, a in await cur.fetchall()]
    finally:
        await db.close()
    res = await _call(cfg, "POST", "/api/sync/profile", {"changes": changes, "since": since})
    db = await get_db()
    try:
        for c in changes:                                  # sent: clean unless changed again meanwhile
            await db.execute("UPDATE profile SET dirty = 0 WHERE user_id = 0 AND key = ? AND at = ?", (c["key"], c["at"]))
        for r in res.get("rows") or []:
            cur = await db.execute("SELECT at FROM profile WHERE user_id = 0 AND key = ?", (r["key"],))
            mine = await cur.fetchone()
            if mine is None or r["at"] > mine[0]:
                await db.execute("""INSERT INTO profile (user_id, key, value, at, dirty) VALUES (0, ?, ?, ?, 0)
                                    ON CONFLICT(user_id, key) DO UPDATE SET value = excluded.value, at = excluded.at, dirty = 0""",
                                 (r["key"], r["value"], r["at"]))
        if isinstance(res.get("now"), int):
            await sync.set_state(db, "profile_since", str(max(since, res["now"])))
        await db.commit()
    finally:
        await db.close()


async def _after_merge(db, rep: sync.Report):
    from .routes.tasks import _sync_subtask_members
    for card in {c for c in rep.cards if c}:
        cur = await db.execute("SELECT 1 FROM tasks WHERE id = ?", (card,))
        if await cur.fetchone():
            await _sync_subtask_members(db, card)


async def _pull(cfg):
    global LOCAL_USER
    want = []
    for _ in range(3):
        sent = time.time()
        db = await get_db()
        try:
            cur = await db.execute("SELECT uid FROM nodes WHERE owner_id IS NULL AND uid IS NOT NULL")
            nodes_have = [r[0] for r in await cur.fetchall()]
        finally:
            await db.close()
        res = await _call(cfg, "POST", "/api/sync/pull", {"since": cfg["cursor"], "want": want, "nodes_have": nodes_have},
                          timeout=120)
        netkind.from_server(res.get("net"))         # lan | vpn when the server's 網段 settings know this address
        db = await get_db()
        try:
            await _offset(db, res.get("now"), sent)
            if isinstance(res.get("users"), dict):
                await _directory_in(db, res["users"])
            rep = await sync.merge(db, res, server=False, log=True)
            await _after_merge(db, rep)
            removed = await _reconcile(db, set(res.get("visible") or []))
            removed += await drop_stubs(db, set(res.get("visible") or []))
            if isinstance(res.get("nodes_visible"), list) and await _public_reconcile(db, set(res["nodes_visible"])):
                rep.nodes = True
            cur = await db.execute("SELECT uid FROM tasks WHERE uid IS NOT NULL")
            local = {r[0] for r in await cur.fetchall()}
            cur = await db.execute("SELECT uid FROM sync_tomb WHERE tbl = 'tasks' AND dirty = 1")
            local |= {r[0] for r in await cur.fetchall()}
            missing = [u for u in res.get("visible") or [] if u not in local]
            if isinstance(res.get("settings"), dict):       # the server's board rules (tag colours, load thresholds…)
                from .routes.settings import DEFAULT_SETTINGS, validate_setting
                for k, v in res["settings"].items():
                    if k in DEFAULT_SETTINGS and (k.startswith("board_") or k == "vue_pages"):
                        try:
                            v = validate_setting(k, v)
                        except Exception:
                            continue
                        await db.execute("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                                         (k, json.dumps(v, ensure_ascii=False)))
            if isinstance(res.get("activity_since"), str):   # 活動紀錄 started there: older cards say so here too
                from .database import ACTIVITY_SINCE
                await db.execute("""INSERT INTO settings (key, value) VALUES (?, ?)
                                    ON CONFLICT(key) DO UPDATE SET value = min(value, excluded.value)""",
                                 (ACTIVITY_SINCE, res["activity_since"][:19]))
            if isinstance(res.get("pm_ask"), list):          # existing projects that wait for the board administrator (app/pm.py)
                await db.execute("DELETE FROM project_pm_ask")
                for u in res["pm_ask"]:
                    await db.execute("INSERT OR IGNORE INTO project_pm_ask (task_id, state) SELECT id, ? FROM tasks WHERE uid = ?",
                                     ("no" if u in (res.get("pm_no") or []) else "ask", str(u)))
            if isinstance(res.get("belongs"), dict):
                await _belongs(db, res["belongs"])
            if isinstance(res.get("seq"), int):
                await sync.set_state(db, "cursor", str(res["seq"]))
                cfg["cursor"] = res["seq"]
                _remote_seq["seen"] = max(_remote_seq["seen"], res["seq"])
            if res.get("me", {}).get("username") == (cfg.get("user") or {}).get("username"):
                await sync.set_state(db, "user", json.dumps(res["me"], ensure_ascii=False))
                uid = await _local_account(db, res["me"])
                LOCAL_USER = await _as_local_user(db, uid, res["me"])
            await _notes_in(db, res.get("notes"))
            await db.commit()
        finally:
            await db.close()
        img.remove(rep.files_removed + removed)
        _files_wanted(rep.need_blobs)
        if rep.nodes:
            await _fetch_icons(cfg)
        if rep.nodes:
            _status["nodes_rev"] = _status.get("nodes_rev", 0) + 1
        if rep.applied or removed:
            _status["rev"] += 1
            sync.poke()
        if not missing or missing == want:
            break
        want = missing


async def _belongs(db, projects: dict):
    """{card uid: its project's uid}, both of them cards this account sees. A card that came here before its project did
    (or while the project was not one of ours) could not be put into it: done now. Not one whose project was changed here."""
    cur = await db.execute("""SELECT t.id, t.uid FROM tasks t WHERE t.project_id IS NULL AND t.uid IS NOT NULL AND NOT EXISTS (
                                  SELECT 1 FROM sync_clock s WHERE s.tbl = 'tasks' AND s.uid = t.uid AND s.field = 'project_id' AND s.dirty = 1)""")
    loose = [(i, projects[u]) for i, u in await cur.fetchall() if isinstance(projects.get(u), str)]
    if not loose:
        return
    await db.execute("INSERT INTO sync_ctx (k) VALUES (1)")
    try:
        for i, p in loose:
            await db.execute("UPDATE tasks SET project_id = COALESCE((SELECT id FROM tasks WHERE uid = ? AND kind = 'project'), project_id) WHERE id = ?", (p, i))
    finally:
        await db.execute("DELETE FROM sync_ctx")


async def _directory_in(db, people: dict):
    """Mirror the server's account list (names, departments, reporting lines) for pickers and @mentions."""
    rows = [(u, p) for u, p in people.items() if isinstance(u, str) and isinstance(p, dict) and p.get("directory")]
    if not rows:
        return
    cur = await db.execute("SELECT id, username FROM users")
    have = {r[1]: r[0] for r in await cur.fetchall()}
    for u, p in rows:
        if u in have:
            await db.execute("UPDATE users SET display_name = ?, email = ?, department = ?, active = 1 WHERE id = ?",
                             (p.get("display_name"), p.get("email"), p.get("department"), have[u]))
        else:
            cur = await db.execute("INSERT INTO users (username, source, display_name, email, department, role, active) "
                                   "VALUES (?, 'ldap', ?, ?, ?, 'user', 1)", (u, p.get("display_name"), p.get("email"), p.get("department")))
            have[u] = cur.lastrowid
    for u, p in rows:
        if "manager" in p:
            await db.execute("UPDATE users SET manager_id = ? WHERE id = ?", (have.get(p.get("manager")) if p.get("manager") else None, have[u]))


async def _notes_in(db, notes: list):
    """The account's notifications from the server: new ones appear in 🔔, read there = read here."""
    if LOCAL_USER is None or not isinstance(notes, list):
        return
    me = LOCAL_USER["id"]
    for n in notes[:500]:
        if not isinstance(n, dict) or not isinstance(n.get("uid"), str):
            continue
        cur = await db.execute("SELECT id, read FROM notifications WHERE uid = ?", (n["uid"],))
        r = await cur.fetchone()
        if r:
            if n.get("read") and not r[1]:
                await db.execute("UPDATE notifications SET read = 1, synced = 1 WHERE id = ?", (r[0],))
            continue
        task_id = actor = None
        if n.get("task"):
            cur = await db.execute("SELECT id FROM tasks WHERE uid = ?", (n["task"],))
            t = await cur.fetchone()
            task_id = t[0] if t else None
        if n.get("actor"):
            cur = await db.execute("SELECT id FROM users WHERE username = ?", (n["actor"],))
            a = await cur.fetchone()
            actor = a[0] if a else None
        await db.execute("""INSERT INTO notifications (uid, user_id, task_id, actor_id, kind, text, read, created_at, synced)
                            VALUES (?, ?, ?, ?, ?, ?, ?, COALESCE(?, CURRENT_TIMESTAMP), 1)""",
                         (n["uid"], me, task_id, actor, n.get("kind") or "comment", n.get("text") or "",
                          1 if n.get("read") else 0, n.get("created_at")))
        if n.get("kind") in ("plan", "invite") and task_id and actor:      # it stands for the ones before it, gone from the server (app/pm.py)
            here = [x["uid"] for x in notes[:500] if isinstance(x, dict) and isinstance(x.get("uid"), str)]
            await db.execute(f"""DELETE FROM notifications WHERE user_id = ? AND task_id = ? AND actor_id = ? AND kind = ? AND read = 0
                                 AND uid NOT IN ({','.join('?' * len(here))})""", (me, task_id, actor, n["kind"], *here))


async def _notes_out(db) -> tuple:
    """What this copy owes the server: notifications its user's actions made for other people, and which of
    the user's own notifications were read here. Returns (payload or None, ids sent)."""
    if LOCAL_USER is None:
        return None, []
    me = LOCAL_USER["id"]
    cur = await db.execute("""SELECT n.id, n.uid, n.user_id, n.actor_id, n.kind, n.text, n.read, n.created_at,
                                     u.username, t.uid AS task FROM notifications n
                              LEFT JOIN users u ON u.id = n.user_id LEFT JOIN tasks t ON t.id = n.task_id
                              WHERE n.synced = 0 ORDER BY n.id LIMIT 500""")
    rows = await cur.fetchall()
    new, read, ids = [], [], []
    for r in rows:
        uid = r["uid"]
        if not uid:
            uid = secrets.token_hex(12)
            await db.execute("UPDATE notifications SET uid = ? WHERE id = ?", (uid, r["id"]))
        ids.append(r["id"])
        if r["user_id"] == me:
            if r["read"]:
                read.append(uid)
        elif r["actor_id"] == me and r["username"]:
            new.append({"uid": uid, "user": r["username"], "task": r["task"], "kind": r["kind"], "text": r["text"],
                        "created_at": r["created_at"]})
    await db.commit()
    if not new and not read:
        return None, ids
    return {"new": new, "read": read}, ids


async def remote_people(q: str) -> list:
    """People search on the server (AD directory included) while it is reachable; [] otherwise."""
    db = await get_db()
    try:
        cfg = await _cfg(db)
    finally:
        await db.close()
    if not _linked(cfg) or not _status.get("online"):
        return []
    try:
        res = await _call(cfg, "GET", f"/api/sync/people?q={urllib.parse.quote(q)}", timeout=5)
        return res if isinstance(res, list) else []
    except Exception:
        return []


async def remote_mailbook(q: str) -> list:
    """The server's address search (AD / Entra included) while it is reachable; [] otherwise."""
    db = await get_db()
    try:
        cfg = await _cfg(db)
    finally:
        await db.close()
    if not _linked(cfg) or not _status.get("online"):
        return []
    try:
        res = await _call(cfg, "GET", f"/api/sync/mailbook?q={urllib.parse.quote(q)}", timeout=6)
        return [p for p in res if isinstance(p, dict)] if isinstance(res, list) else []
    except Exception:
        return []


async def _reconcile(db, visible: set) -> list:
    """Cards the account can no longer see (reassigned, role changed) leave this copy — unless
    they still hold edits made here, which go up first."""
    cur = await db.execute("SELECT id, uid FROM tasks WHERE uid IS NOT NULL")
    gone = [(i, u) for i, u in await cur.fetchall() if u not in visible]
    return await _drop_cards(db, gone) if gone else []


async def _drop_cards(db, cards) -> list:
    """Remove these cards ((id, uid)) from this copy only (not sent as deletions), except the ones that still hold
    edits made here: those go up first. → the stored files to remove."""
    files = []
    await db.execute("INSERT INTO sync_ctx (k) VALUES (1)")
    try:
        for card, uid in cards:
            cur = await db.execute("""SELECT 1 FROM sync_clock WHERE dirty = 1 AND (
                                          (tbl = 'tasks' AND uid = ?)
                                       OR (tbl = 'task_comments' AND uid IN (SELECT uid FROM task_comments WHERE task_id = ?))
                                       OR (tbl = 'task_members' AND uid IN (SELECT uid FROM task_members WHERE task_id = ?))
                                       OR (tbl = 'task_watch' AND uid IN (SELECT uid FROM task_watch WHERE task_id = ?))
                                       OR (tbl = 'task_time' AND uid IN (SELECT uid FROM task_time WHERE task_id = ?))
                                       OR (tbl = 'task_images' AND uid IN (SELECT uid FROM task_images WHERE task_id = ?))) LIMIT 1""",
                                   (uid, card, card, card, card, card))
            if await cur.fetchone():
                continue
            cur = await db.execute("SELECT stored FROM task_images WHERE task_id = ?", (card,))
            files += [r[0] for r in await cur.fetchall() if r[0]]
            await db.execute("DELETE FROM tasks WHERE id = ?", (card,))
        for table in sync.ORDER:
            await db.execute(f"DELETE FROM sync_clock WHERE tbl = ? AND uid NOT IN (SELECT uid FROM {table} WHERE uid IS NOT NULL)", (table,))
    finally:
        await db.execute("DELETE FROM sync_ctx")
    return files


async def drop_stubs(db, visible: Optional[set] = None) -> list:
    """Cards held here only to send what was added under an item the server turned into a card this account cannot
    see (sync._left_under): once that is sent they leave, as the server edition shows nothing of them. A card the
    server now lets this account see stays (its own rows come with the next pull). → the stored files to remove."""
    cur = await db.execute("SELECT k FROM sync_state WHERE k LIKE ?", (sync.STUB + "%",))
    keys = [r[0] for r in await cur.fetchall()]
    if not keys:
        return []
    cards = []
    for k in keys:
        uid = k[len(sync.STUB):]
        cur = await db.execute("SELECT id FROM tasks WHERE uid = ?", (uid,))
        r = await cur.fetchone()
        if r and not (visible and uid in visible):
            cards.append((r[0], uid))
    files = await _drop_cards(db, cards)
    for k in keys:
        cur = await db.execute("SELECT 1 FROM tasks WHERE uid = ?", (k[len(sync.STUB):],))
        if not await cur.fetchone() or (visible and k[len(sync.STUB):] in visible):
            await sync.set_state(db, k, None)
    return files


async def _public_reconcile(db, visible: set) -> bool:
    """Public links this account may no longer see (a folder limited to other departments) leave this copy.
    Read-only here, so nothing of this copy's is lost; not sent back as deletions."""
    cur = await db.execute("SELECT id, uid FROM nodes WHERE owner_id IS NULL AND uid IS NOT NULL")
    gone = [i for i, u in await cur.fetchall() if u not in visible]
    if not gone:
        return False
    await db.execute("INSERT INTO sync_ctx (k) VALUES (1)")
    try:
        for i in gone:
            await db.execute("DELETE FROM nodes WHERE id = ?", (i,))
        await db.execute("DELETE FROM sync_clock WHERE tbl = 'nodes' AND uid NOT IN (SELECT uid FROM nodes WHERE uid IS NOT NULL)")
    finally:
        await db.execute("DELETE FROM sync_ctx")
    return True


def _files_wanted(uids):
    """Attachment files this copy does not have yet: fetched in the background (app/syncfiles.py), so a big file on a
    slow or dropping VPN never holds up or fails the sync of cards, comments and this copy's own changes."""
    if uids:
        from . import syncfiles
        syncfiles.enqueue(uids)


def _icon_file(name):
    from .routes.search import safe_icon_path
    try:
        return safe_icon_path(name)
    except Exception:
        return None                                   # a built-in icon name, not a file


async def _fetch_icons(cfg):
    """Icon files used by links that came from the server (public area, my personal links)."""
    db = await get_db()
    try:
        cur = await db.execute("SELECT DISTINCT icon FROM nodes WHERE icon IS NOT NULL AND icon != ''")
        names = [r[0] for r in await cur.fetchall()]
    finally:
        await db.close()
    for name in names:
        p = _icon_file(name)
        if not p or p.exists():
            continue
        try:
            data = await _call(cfg, "GET", "/resource/icon/" + urllib.parse.quote(name), as_json=False, token=False, timeout=30)
        except SyncError:
            continue
        if data and len(data) <= 5 * 1024 * 1024:
            p.parent.mkdir(parents=True, exist_ok=True)
            p.write_bytes(data)


async def _send_icons(cfg, names):
    for name in names:
        p = _icon_file(name)
        if not p or not p.is_file():
            continue
        try:
            await _call(cfg, "PUT", "/api/sync/icon/" + urllib.parse.quote(name), raw=p.read_bytes(), timeout=60)
        except SyncError as e:
            if e.offline:
                raise


async def _push(cfg):
    db = await get_db()
    try:
        payload = await sync.dirty_payload(db)
        notes, note_ids = await _notes_out(db)
        if notes:
            payload["notes"] = notes
        elif payload["rows"] or payload["tombs"]:
            payload["notes"] = {"new": [], "read": []}     # this copy sends its own notifications
        if not payload["rows"] and not payload["tombs"] and not notes:
            if note_ids:
                await db.execute(f"UPDATE notifications SET synced = 1 WHERE id IN ({','.join('?' * len(note_ids))})", note_ids)
                await db.commit()
            return
        uploads = []
        new_images = [r["uid"] for r in payload["rows"] if r["t"] == "task_images"]
        for uid in new_images:
            cur = await db.execute("""SELECT i.stored, i.name FROM task_images i WHERE i.uid = ?
                                      AND NOT EXISTS (SELECT 1 FROM sync_sent_blobs s WHERE s.uid = i.uid)""", (uid,))
            r = await cur.fetchone()
            if r and r[0]:
                uploads.append((uid, r[0], r[1]))
    finally:
        await db.close()
    icons = {r["v"].get("icon") for r in payload["rows"] if r["t"] == "nodes" and r["v"].get("icon")}
    await _send_icons(cfg, icons)
    for uid, stored, name in uploads:                 # files first, so their rows can be applied
        p = img.path(stored)
        if not p or not p.is_file():
            continue
        await _call(cfg, "PUT", f"/api/sync/blob/{uid}?name={urllib.parse.quote(name or stored)}", raw=p.read_bytes(), timeout=300,
                    paced=True)                       # at the attachment speed cap: a big file must not drop a VPN tunnel
        db = await get_db()
        try:
            await db.execute("INSERT OR IGNORE INTO sync_sent_blobs (uid) VALUES (?)", (uid,))
            await db.commit()
        finally:
            await db.close()
    sent = time.time()
    res = await _call(cfg, "POST", "/api/sync/push", payload, timeout=300)
    db = await get_db()
    try:
        await _offset(db, res.get("now"), sent)
        rep = await sync.merge(db, {"rows": res.get("rows") or [], "tombs": res.get("tombs") or [], "users": res.get("users") or {}},
                               server=False, log=True, force=frozenset(res.get("force") or []), reasons=res.get("reasons") or {},
                               quiet=frozenset(res.get("quiet") or []))
        keep = {(t, u) for t, u in res.get("deferred") or []}
        await sync.clear_sent(db, payload, keep)
        rep.files_removed += await drop_stubs(db)
        if note_ids:                                     # sent: the server has them now (others' copies are not kept here)
            marks = ','.join('?' * len(note_ids))
            await db.execute(f"DELETE FROM notifications WHERE id IN ({marks}) AND user_id != ?", (*note_ids, LOCAL_USER["id"]))
            await db.execute(f"UPDATE notifications SET synced = 1 WHERE id IN ({marks})", note_ids)
        await _after_merge(db, rep)
        await db.commit()
    finally:
        await db.close()
    img.remove(rep.files_removed)
    _files_wanted(rep.need_blobs)
    if rep.applied:
        _status["rev"] += 1
        sync.poke()


# ------------------------------------------------------------------ background
async def _loop():
    tick = 0
    while True:
        await sync.changed(2.0)                       # woken by any local change
        tick += 1
        try:
            db = await get_db()
            try:
                cfg = await _cfg(db)
                pending = await sync.pending_count(db) if _linked(cfg) else 0
                if _linked(cfg) and not pending:           # profile changes count too
                    cur = await db.execute("SELECT 1 FROM profile WHERE user_id = 0 AND dirty = 1 LIMIT 1")
                    pending = 1 if await cur.fetchone() else 0
            finally:
                await db.close()
            if not _linked(cfg) or _status["syncing"]:
                continue
            remote = _remote_seq["seen"] > cfg["cursor"]
            due = pending or remote or tick % 30 == 0 or not _status["online"] or netkind.stale() or _net_seen["due"]   # offline: retry (backs off)
            if due and time.time() >= _retry["at"]:
                await sync_now()
        except Exception:
            pass


async def _listen():
    """Long poll the server: return as soon as anything changes there."""
    while True:
        try:
            db = await get_db()
            try:
                cfg = await _cfg(db)
            finally:
                await db.close()
            if not _linked(cfg):
                await asyncio.sleep(2)
                continue
            if _status["online"] is False and time.time() < _retry["at"]:
                await asyncio.sleep(1)
                continue
            res = await _call(cfg, "GET", f"/api/sync/wait?since={cfg['cursor']}", timeout=40)
            seq = res.get("seq")
            if _status["online"] and not _status["error"] and not _status["syncing"]:
                _status["last_ok"] = time.time()          # connected and nothing new: still in sync
            if _status["online"] is False:              # the server answers again: sync now
                _retry["at"] = 0
                sync.poke()
            if isinstance(seq, int) and seq > cfg["cursor"]:
                _remote_seq["seen"] = seq
                sync.poke()
        except SyncError as e:
            if e.offline:
                _status["online"] = False
            await asyncio.sleep(3)
        except Exception:
            await asyncio.sleep(5)


# ------------------------------------------------------------------ status / log
FIELD_LABELS = {
    "title": "標題", "description": "說明", "status": "狀態", "priority": "優先", "start_at": "開始", "due_at": "到期",
    "remind": "提醒", "repeat": "重複", "repeat_every": "重複間隔", "owner_id": "建立者", "blocked_at": "卡住",
    "blocked_reason": "卡住原因", "blocked_by": "標記卡住的人", "body": "內容", "assignee_id": "負責人",
    "estimate_minutes": "預估時間", "is_task": "子任務", "done_at": "協作完成", "minutes": "工時", "note": "工時說明",
    "work_date": "工作日期", "name": "檔名", "parent_id": "所屬留言", "next_id": "下一次",
}
TABLE_LABELS = {"net": "網路", "tasks": "卡片", "task_comments": "留言／子任務", "task_members": "協作人", "task_watch": "專案通知設定", "task_time": "工時", "task_images": "附件",
                "task_activity": "活動紀錄"}
STATUS_ZH = {"recurring": "週期工作", "overdue": "過期未結案", "planning": "規劃中", "new": "新建", "ongoing": "進行中", "pending": "待確認",
             "onhold": "暫停", "complete": "完成", "canceled": "取消"}
STATUS_EN = {"recurring": "Recurring", "overdue": "Overdue", "planning": "Planning", "new": "New", "ongoing": "On going", "pending": "Pending",
             "onhold": "On hold", "complete": "Complete", "canceled": "Canceled"}   # the board's own names


async def status() -> dict:
    from . import syncfiles
    db = await get_db()
    try:
        cfg = await _cfg(db)
        pending = await sync.pending_count(db)
        cur = await db.execute("SELECT COUNT(*) FROM sync_log WHERE kind = 'conflict' AND status = 'open'")
        conflicts = (await cur.fetchone())[0]
        device = await sync.state(db, "device")
    finally:
        await db.close()
    user = cfg.get("user") or {}
    return {"available": True, "linked": _linked(cfg), "server": cfg.get("server"),
            "was_linked": bool(cfg.get("user")) and not cfg.get("token"),
            "user": {"username": user.get("username"), "display_name": user.get("display_name"), "role": user.get("role")} if user else None,
            "online": _status["online"], "syncing": _status["syncing"], "pending": pending, "conflicts": conflicts,
            "last_ok": _status["last_ok"], "last_try": _status["last_try"], "error": _status["error"],
            "rev": _status["rev"], "device": device, "verify": cfg.get("verify", True), "update": update_status(),
            "files": syncfiles.summary(), **netkind.detail()}


async def set_blob_rate(choice: str):
    """單機版 attachment speed: auto (2 MB/s, recommended) | 1m | 512k | off (no cap)."""
    from . import syncfiles
    if choice not in syncfiles.RATES:
        raise HTTPException(status_code=400, detail="下載速度設定無效")
    db = await get_db()
    try:
        await sync.set_state(db, "blob_rate", choice)
        await db.commit()
    finally:
        await db.close()
    syncfiles.set_choice(choice)


async def _display(db, table, field, raw):
    try:
        v = json.loads(raw) if raw is not None else None
    except ValueError:
        v = raw
    from .i18n import tr, lang
    en = lang() == "en"
    if v is None or v == "":
        return tr("（空白）")
    if field in ("owner_id", "blocked_by", "assignee_id", "user_id"):
        cur = await db.execute("SELECT COALESCE(display_name, username) FROM users WHERE id = ?", (v,))
        r = await cur.fetchone()
        return r[0] if r else str(v)
    if field == "status":
        return (STATUS_EN if en else STATUS_ZH).get(v, v)
    if field == "priority":
        return {"low": tr("低"), "normal": tr("一般"), "high": tr("高")}.get(v, v)
    if field == "estimate_minutes" or field == "minutes":
        return tr("{0} 分鐘", v)
    return str(v)


async def log(limit: int) -> list:
    db = await get_db()
    try:
        cur = await db.execute("""SELECT * FROM sync_log ORDER BY (kind = 'conflict' AND status = 'open') DESC, id DESC LIMIT ?""", (limit,))
        rows = await cur.fetchall()
        out = []
        for r in rows:
            card_id = None
            if r["tbl"] == "tasks":
                c = await (await db.execute("SELECT id FROM tasks WHERE uid = ?", (r["uid"],))).fetchone()
                card_id = c[0] if c else None
            elif r["tbl"] in sync.TABLES:
                c = await (await db.execute(f"SELECT {sync.TABLES[r['tbl']]['card']} FROM {r['tbl']} WHERE uid = ?", (r["uid"],))).fetchone()
                card_id = c[0] if c else None
            out.append({"id": r["id"], "at": r["at"], "kind": r["kind"], "what": TABLE_LABELS.get(r["tbl"], r["tbl"]),
                        "card": r["card"], "card_id": card_id, "field": FIELD_LABELS.get(r["field"], r["field"]),
                        "mine": await _display(db, r["tbl"], r["field"], r["mine"]) if r["kind"] != "deleted" else None,
                        "theirs": await _display(db, r["tbl"], r["field"], r["theirs"]) if r["kind"] != "deleted" else None,
                        "winner": r["winner"], "status": r["status"], "note": r["note"]})
        return out
    finally:
        await db.close()


async def resolve(log_id: int, keep: str):
    """Put the chosen version of a conflicting field in place (it then syncs like any edit)."""
    db = await get_db()
    try:
        cur = await db.execute("SELECT * FROM sync_log WHERE id = ? AND kind = 'conflict'", (log_id,))
        r = await cur.fetchone()
        if not r:
            raise HTTPException(status_code=404, detail="找不到這筆衝突")
        if r["status"] == "open" and r["tbl"] in sync.TABLES and r["field"] in sync.TABLES[r["tbl"]]["fields"]:
            value = json.loads(r["mine"] if keep == "mine" else r["theirs"])
            await db.execute(f"UPDATE {r['tbl']} SET {r['field']} = ? WHERE uid = ? AND {r['field']} IS NOT ?",
                             (value, r["uid"], value))
            if r["tbl"] == "task_comments":
                c = await (await db.execute("SELECT task_id FROM task_comments WHERE uid = ?", (r["uid"],))).fetchone()
                if c:
                    from .routes.tasks import rollup_status, _sync_subtask_members
                    await _sync_subtask_members(db, c[0])
                    await rollup_status(db, c[0])
        await db.execute("UPDATE sync_log SET status = ?, resolved_at = CURRENT_TIMESTAMP WHERE id = ?",
                         ("kept-" + keep, log_id))
        await db.commit()
    finally:
        await db.close()
    _status["rev"] += 1
    sync.poke()
