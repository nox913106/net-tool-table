"""
Sync API (app/sync.py has the engine).

Server edition — used by standalone copies, with Authorization: Bearer <device token>
  POST /api/sync/link            {username, password, name, device} → token (public; rate limited like login)
  POST /api/sync/unlink          forget this device's token
  POST /api/sync/push            {rows, tombs, users} → what the server holds where it refused or knew better
  POST /api/sync/pull            {since, want} → changes after `since`, cards the account can see; net: lan | vpn when
                                 the copy's address is in 後台 → 單機版內網／VPN 網段 (absent otherwise)
  PUT  /api/sync/blob/{uid}      an attachment's file, uploaded before its row
  GET  /api/sync/blob/{uid}      an attachment's file; Range: bytes=a-b gives one part (206; ETag / If-Range,
                                 X-Blob-SHA256 to check the whole), so a copy resumes a download cut short
  GET  /api/sync/devices         (signed in) my linked standalone copies; DELETE /api/sync/devices/{id}
  GET  /api/sync/version         (public) the program version standalone copies must run → {build, deps, sha256, size}
  GET  /api/sync/package         (device token / signed in) that program as a zip: a copy updates itself with it

Both editions
  GET  /api/sync/wait?since=N    long poll: returns as soon as anything changed after N (≤ 25 s);
                                 the board uses it to refresh at once when someone else edits

Standalone copy (portable edition, no login)
  GET  /api/sync/client          link state, online, waiting changes, last sync; net: lan | vpn | unknown and
                                 net_source: server | local (what 自動 download speed goes by, app/netkind.py)
  POST /api/sync/client/connect  {server, username, password, verify} → link to a server
  POST /api/sync/client/now      sync now
  POST /api/sync/client/update   check the server's version now (and update to it)
  POST /api/sync/client/disconnect
  GET  /api/sync/client/log      conflicts (both versions kept) and refused / deleted notes
  POST /api/sync/client/resolve  {id, keep: mine|theirs}
  POST /api/sync/client/rate     {rate: auto|1m|512k|off} attachment speed cap (app/syncfiles.py)
  GET  /api/sync/client/file/{image_id}       an attachment not downloaded yet: queue place, progress, next retry
  POST /api/sync/client/file/{image_id}/now   「立即下載」: that attachment first
"""
import hashlib
import json
import re
import secrets
import time
from typing import List, Optional

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field

from .. import config as C
from .. import images as img
from .. import ldapauth, pm, richtext, sync
from ..auth import client_ip, current_user, public_user
from ..database import get_db
from ..roles import board_access

router = APIRouter(prefix="/api/sync", tags=["sync"])
# board rules an administrator sets on the server (and whether the pages made with Vue are on); a linked standalone copy follows them
BOARD_SETTINGS = ("board_tag_colors", "board_history_hours", "board_wip_high", "board_wip_over", "board_supervisor", "board_due_soon_days",
                  "board_overdue_remind_time", "board_windows", "board_load_hours", "board_default_estimate_hours", "vue_pages")
MAX_PAYLOAD = 50 * 1024 * 1024


def _now_ms() -> int:
    return int(time.time() * 1000)


def _server_only():
    if not C.AUTH:
        raise HTTPException(status_code=404, detail="這是單機版；同步伺服器端只在伺服器版提供")


def _signed_in(request: Request) -> dict:
    user = current_user(request)
    if user.get("id") is None:
        raise HTTPException(status_code=401, detail="請先登入")
    return user


async def _json(request: Request) -> dict:
    raw = await request.body()
    if len(raw) > MAX_PAYLOAD:
        raise HTTPException(status_code=413, detail="資料量太大")
    try:
        data = json.loads(raw or b"{}")
    except ValueError:
        raise HTTPException(status_code=400, detail="格式錯誤")
    if not isinstance(data, dict):
        raise HTTPException(status_code=400, detail="格式錯誤")
    return data


# ------------------------------------------------------------------ client updates (server edition)
INSTALLER_URL = "https://github.com/nox913106/net-tool-table/releases/download/latest/IPMS-Setup.exe"
_package = {"build": None, "data": b"", "sha256": ""}


def _client_package() -> dict:
    """The server's own program files, zipped once per version: what a standalone copy installs."""
    from .. import version
    info = version.info(C.PROJECT_ROOT)
    if _package["build"] != info["build"]:
        data = version.package(C.PROJECT_ROOT)
        _package.update(build=info["build"], data=data, sha256=hashlib.sha256(data).hexdigest())
    return {**info, "sha256": _package["sha256"], "size": len(_package["data"])}


@router.get("/version")
async def client_version():
    """Standalone copies compare this with their own build and update when it differs (forced)."""
    _server_only()
    import asyncio
    info = await asyncio.get_running_loop().run_in_executor(None, _client_package)
    return {**info, "installer": C.CLIENT_INSTALLER_URL or INSTALLER_URL}


@router.get("/package")
async def client_package():
    _server_only()
    import asyncio
    from fastapi.responses import Response
    info = await asyncio.get_running_loop().run_in_executor(None, _client_package)
    return Response(_package["data"], media_type="application/zip",
                    headers={"Content-Disposition": f'attachment; filename="ipms-{info["build"]}.zip"',
                             "X-Build": info["build"], "X-Sha256": info["sha256"], "Cache-Control": "no-store"})


# ------------------------------------------------------------------ live updates (both editions)
@router.get("/wait")
async def wait(request: Request, since: int = -1):
    current_user(request)
    deadline = time.monotonic() + 25
    while True:
        word = sync.next_change()
        db = await get_db()
        try:
            seq = await sync.current_seq(db)
        finally:
            await db.close()
        left = deadline - time.monotonic()
        if since < 0 or seq > since or left <= 0 or await request.is_disconnected():
            return {"seq": seq}
        await sync.changed(min(5.0, left), word)       # woken by any change made through this process


# ------------------------------------------------------------------ devices (server)
class LinkIn(BaseModel):
    username: str
    password: str
    name: str = Field("", max_length=80)        # computer name, shown in the device list
    device: str = Field("", max_length=40)


@router.post("/link")
async def link(body: LinkIn, request: Request):
    _server_only()
    from .auth import authenticate
    db = await get_db()
    try:
        user = await authenticate(db, ldapauth.normalize(body.username), body.password, client_ip(request))
        token = secrets.token_urlsafe(32)
        await db.execute("INSERT INTO sync_devices (user_id, token_hash, name, device, last_seen, ip) VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP, ?)",
                         (user["id"], hashlib.sha256(token.encode()).hexdigest(), body.name.strip()[:80] or None,
                          body.device.strip()[:40] or None, client_ip(request)))
        await db.commit()
        return {"token": token, "user": public_user(user), "now": _now_ms()}
    finally:
        await db.close()


async def _issue_device(db, user: dict, name: str, device: str, ip: str) -> str:
    if user.get("role") == "guest":                 # not given a level yet: nothing to sync
        raise HTTPException(status_code=403, detail="帳號尚未開通：目前是訪客，請聯絡系統管理員開通為使用者或以上後再連線")
    token = secrets.token_urlsafe(32)
    await db.execute("INSERT INTO sync_devices (user_id, token_hash, name, device, last_seen, ip) VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP, ?)",
                     (user["id"], hashlib.sha256(token.encode()).hexdigest(), (name or "").strip()[:80] or None,
                      (device or "").strip()[:40] or None, ip))
    return token


# ----------------------------------------------- link by approving in a browser (Microsoft Entra ID, or any sign-in)
# The standalone copy asks for a code; the person opens /link?code=… in a browser where they are signed in
# (Microsoft, AD or local) and approves; the copy then collects its device token. No password reaches the copy.
LINK_REQUESTS: dict = {}            # code → {poll, name, device, ip, at, user_id, denied}
LINK_TTL = 600


class LinkStartIn(BaseModel):
    name: str = ""
    device: str = ""


def _link_gc():
    now = time.time()
    for k in [k for k, v in LINK_REQUESTS.items() if now - v["at"] > LINK_TTL]:
        LINK_REQUESTS.pop(k, None)


@router.post("/link/start")
async def link_start(body: LinkStartIn, request: Request):
    _server_only()
    _link_gc()
    if len(LINK_REQUESTS) > 200:
        raise HTTPException(status_code=429, detail="嘗試次數過多，請 15 分鐘後再試")
    alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
    code = "".join(secrets.choice(alphabet) for _ in range(8))
    poll = secrets.token_urlsafe(24)
    LINK_REQUESTS[code] = {"poll": poll, "name": body.name.strip()[:80], "device": body.device.strip()[:40],
                           "ip": client_ip(request), "at": time.time(), "user_id": None, "denied": False}
    from .auth import entra_redirect_uri
    base = entra_redirect_uri(request, default_only=True).rsplit("/api/", 1)[0]
    return {"code": f"{code[:4]}-{code[4:]}", "poll": poll, "url": f"{base}/link?code={code[:4]}-{code[4:]}", "expires_in": LINK_TTL}


def _link_req(code: str) -> dict:
    _link_gc()
    r = LINK_REQUESTS.get((code or "").replace("-", "").strip().upper())
    if not r:
        raise HTTPException(status_code=404, detail="連結代碼不存在或已過期，請在單機版重新開始")
    return r


@router.get("/link/request")
async def link_request(code: str, request: Request):
    """What the approval page shows: which computer asks to link to my account."""
    _server_only()
    _signed_in(request)
    r = _link_req(code)
    return {"name": r["name"], "ip": r["ip"], "approved": bool(r["user_id"]), "denied": r["denied"]}


class LinkApproveIn(BaseModel):
    code: str
    allow: bool = True


@router.post("/link/approve")
async def link_approve(body: LinkApproveIn, request: Request):
    _server_only()
    user = _signed_in(request)
    if user.get("id") is None or user.get("device_id"):
        raise HTTPException(status_code=403, detail="請在瀏覽器登入後核准")
    r = _link_req(body.code)
    if r["user_id"] or r["denied"]:
        raise HTTPException(status_code=400, detail="這個連結代碼已經處理過了")
    if body.allow:
        r["user_id"] = user["id"]
    else:
        r["denied"] = True
    return {"success": True}


class LinkPollIn(BaseModel):
    poll: str


@router.post("/link/poll")
async def link_poll(body: LinkPollIn, request: Request):
    """The standalone copy asks whether the person approved; once approved, it gets its device token (once)."""
    _server_only()
    _link_gc()
    code = next((k for k, v in LINK_REQUESTS.items() if secrets.compare_digest(v["poll"], body.poll or "")), None)
    if code is None:
        raise HTTPException(status_code=404, detail="連結代碼不存在或已過期，請在單機版重新開始")
    r = LINK_REQUESTS[code]
    if r["denied"]:
        LINK_REQUESTS.pop(code, None)
        raise HTTPException(status_code=403, detail="已在瀏覽器拒絕這台電腦的連結")
    if not r["user_id"]:
        return {"pending": True}
    LINK_REQUESTS.pop(code, None)
    db = await get_db()
    try:
        cur = await db.execute("SELECT * FROM users WHERE id = ? AND active = 1", (r["user_id"],))
        row = await cur.fetchone()
        if not row:
            raise HTTPException(status_code=403, detail="這個帳號已被停用，請洽管理員")
        user = dict(row)
        token = await _issue_device(db, user, r["name"], r["device"], r["ip"])
        await db.commit()
        return {"token": token, "user": public_user(user), "now": _now_ms()}
    finally:
        await db.close()


@router.post("/unlink")
async def unlink(request: Request):
    _server_only()
    user = _signed_in(request)
    if user.get("device_id"):
        db = await get_db()
        try:
            await db.execute("DELETE FROM sync_devices WHERE id = ?", (user["device_id"],))
            await db.commit()
        finally:
            await db.close()
    return {"success": True}


@router.get("/devices")
async def devices(request: Request):
    _server_only()
    user = _signed_in(request)
    db = await get_db()
    try:
        cur = await db.execute("SELECT id, name, created, last_seen, ip FROM sync_devices WHERE user_id = ? ORDER BY last_seen DESC",
                               (user["id"],))
        return [dict(r) for r in await cur.fetchall()]
    finally:
        await db.close()


@router.delete("/devices/{device_id}")
async def drop_device(device_id: int, request: Request):
    _server_only()
    user = _signed_in(request)
    db = await get_db()
    try:
        await db.execute("DELETE FROM sync_devices WHERE id = ? AND user_id = ?", (device_id, user["id"]))
        await db.commit()
        return {"success": True}
    finally:
        await db.close()


# ------------------------------------------------------------------ permissions (server)
RICH_FIELDS = {"tasks": (("description", 5000),), "task_comments": (("body", 4000),)}
# values the board's roll-ups work out (app/routes/tasks.py rollup_subtask / rollup_dates / rollup_status): a copy sends
# what its own roll-up made of them; the server works them out again from what it holds (_recompute) instead of
# taking them, so a person's copy can do what the server lets them do (and the server's tree decides)
SUB_DATES = ("start_at", "due_at", "milestone")           # an item with items below it spans them
SUB_STATUS = ("status", "completed_at")                    # … and follows their status
CARD_STATUS = ("status", "sort_order", "completed_at", "closed_at")   # a card with subtasks follows them
CARD_SPAN = ("start_at", "due_at", "milestone")            # a project card spans its subtasks


class _Guard:
    """The same rules as the board's own endpoints, applied to rows arriving from a standalone copy
    (called by sync.merge for every row: (table, uid, local row or None, changed fields, op) → reason to refuse).
    One per push: it remembers what it took and refused, so the 活動紀錄 of a refused change is dropped with it and
    the server can work the roll-ups out afterwards (_recompute). rewritten collects (table, uid, field) of values kept
    differently from what the copy sent (text cut to the board's rules, derived values not taken), so the copy is
    sent what the server holds."""

    def __init__(self, db, user: dict, rewritten: Optional[set] = None):
        self.db, self.user, self.me = db, user, user["id"]
        self.acc = board_access(user)
        self.rewritten = rewritten
        self.seen: dict = {}
        self.made: set = set()           # uids of the cards this push makes (its tasks come first)
        self.spawn_of: dict = {}         # card uid → the uid of the card whose next occurrence it is (next_id in this push)
        self.spawned: set = set()        # uids of next occurrences made here by a recurring card's roll-up (spawn_next)
        self.rep = None
        self.hints: dict = {}            # ('s', item uid | 't', card uid, field) → (at, auto) of the copy's newest 活動紀錄 entry
        self.stripped: dict = {}         # (table, uid) → {field: value sent}: derived values not taken
        self.kept_status: set = set()    # items whose status the push set by hand (the recompute leaves it, as the routes do)
        self.subs: list = []             # subtask changes taken: (op, card, item id, uid, old parent, new parent, fields, old card)
        self.closed: set = set()         # items the push closed: their running timers stop (as update_subtask does)
        self.reassigned: list = []       # (item, previous assignee): that person's timer on it stops
        self.refused: dict = {}          # (table, uid) → (op, card, row before, changes) of the rows refused here
        self.quiet: set = set()          # refused without a reason shown to the person (records of changes not taken)
        self.taken: dict = {}            # (table, uid) → the fields taken from this push
        self.rolled: set = set()         # ('s', item uid | 't', card uid, field) the copy's roll-ups changed (活動紀錄 auto 1)
        self.card_start: dict = {}       # card id → the actual start a non-editor's copy sent (_recompute keeps it if due)
        self.next_was: dict = {}         # card uid → its next_id before this push set it to a next occurrence made here
        self.hand: dict = {}             # ('s', item uid | 't', card uid, field) → (at, value) of the account's own newest entry
        self.by_hand: set = set()        # … set by hand, then replaced by a roll-up in the same push: taken first (_by_hand)
        self.start_logged: set = set()   # cards whose card_start the copy's own 活動紀錄 entry records (_card_start_entry)
        self.made_room: dict = {}        # card id → its number on the copy: a card this account may only read, moved down there by one dropped above it (_settle)
        self.gone: dict = {}             # subtask uid → {card, parent uid, assignee username} of the subtasks this push deleted
        self.formers: dict = {}          # card id → where the item it was made from sat (_former), or None
        self.left: dict = {}             # card uid → id: cards a PM took out of the project (and may no longer see)
        self.former_cards: set = set()   # cards that took rows from where their item sat (_former_ok): _recompute starts them
        self._pool = None

    def bind(self, rep, payload: dict):
        """sync.merge: the report (what it refused so far) and the copy's 活動紀錄 entries, which say whether a value
        was set by hand (auto 0), by a roll-up (1) or by the overdue sweep (2)."""
        self.rep = rep
        for r in payload.get("rows") or []:
            if isinstance(r, dict) and r.get("t") == "tasks" and isinstance(r.get("v"), dict) and isinstance(r["v"].get("next_id"), str):
                self.spawn_of[r["v"]["next_id"]] = r.get("uid")
            if not (isinstance(r, dict) and r.get("t") == "task_activity" and isinstance(r.get("v"), dict)):
                continue
            v = r["v"]
            kind = v.get("kind")
            key = (kind, v.get("row_uid") if kind == "s" else v.get("task_id"), v.get("field")) if kind in ("s", "t") else None
            if key and isinstance(v.get("at"), str) and v.get("auto") in (0, 1, 2):
                if key not in self.hints or v["at"] >= self.hints[key][0]:
                    self.hints[key] = (v["at"], v["auto"])
                if v["auto"] == 1:
                    self.rolled.add(key)
                if (v["auto"] == 0 and v.get("actor_id") == self.user.get("username") and key[2] in HAND_FIELDS
                        and (v.get("new") is None or isinstance(v["new"], str))
                        and (key not in self.hand or v["at"] >= self.hand[key][0])):
                    self.hand[key] = (v["at"], v.get("new"))

    def hint(self, kind: str, uid, field: str):
        h = self.hints.get((kind, uid, field))
        return h[1] if h else None

    def _by_hand(self, kind: str, key, changes: dict, got: dict):
        """Values a roll-up replaced on the copy (got: just stripped) that the person had set by hand earlier in the same
        offline window (their own 活動紀錄 entry, auto 0): taken as set by hand, as the route wrote them then, so the
        server's roll-up (_recompute) goes on from there and the person's entry stays, as in the server edition. The
        caller checks that this account may set them."""
        for f in HAND_FIELDS:
            h = self.hand.get((kind, key, f))
            if f not in got or h is None:
                continue
            v = h[1]
            if f == "milestone":
                if v not in ("0", "1"):
                    continue
                v = int(v)
            changes[f] = v
            self.by_hand.add((kind, key, f))
            if f == "status":
                changes["completed_at"] = got.get("completed_at") if v == "complete" else None

    def _rewrote(self, table: str, uid: str, fields):
        """Kept differently from what the copy sent (cut, tidied or set as the routes do): the copy is sent the server's."""
        if self.rewritten is not None:
            self.rewritten.update((table, uid, f) for f in fields)

    def strip(self, table: str, uid: str, changes: dict, fields) -> dict:
        """Leave these values out (the server works them out); the copy is then sent the server's."""
        got = {f: changes.pop(f) for f in fields if f in changes}
        if got:
            self.stripped.setdefault((table, uid), {}).update(got)
            if self.rewritten is not None:
                self.rewritten.update((table, uid, f) for f in got)
        return got

    async def visible(self, card) -> bool:
        from .tasks import _visible_sql
        if card not in self.seen:
            where, args = _visible_sql(self.user)
            cur = await self.db.execute(f"SELECT 1 FROM tasks t WHERE t.id = ? AND {where}", (card, *args))
            self.seen[card] = bool(await cur.fetchone())
        return self.seen[card]

    async def _one(self, sql: str, args=()):
        cur = await self.db.execute(sql, args)
        return await cur.fetchone()

    async def _card_uid(self, card):
        r = await self._one("SELECT uid FROM tasks WHERE id = ?", (card,))
        return r[0] if r else None

    def before(self, uid) -> list:
        """The uids of the occurrences before this one in this push, the nearest first."""
        out = []
        while uid in self.spawn_of and self.spawn_of[uid] not in out:
            uid = self.spawn_of[uid]
            out.append(uid)
        return out

    async def _spawned(self, card) -> bool:
        """a next occurrence made in this push (its people, subtasks and files are the card's, copied by spawn_next)"""
        return bool(self.spawned) and await self._card_uid(card) in self.spawned

    async def may(self, table, uid, local, changes, op) -> Optional[str]:
        """The same answer as a call, for a change sync.merge works out itself (e.g. _left_under): nothing is
        remembered as taken or refused, so it neither starts a recompute nor drops 活動紀錄 entries."""
        return await self._check(table, uid, dict(local) if local else None, dict(changes), op)

    async def __call__(self, table, uid, local, changes, op) -> Optional[str]:
        why = await self._check(table, uid, local, changes, op)
        key = (table, uid)
        if why:
            self.stripped.pop(key, None)
            self.by_hand -= {k for k in self.by_hand if k[1] == uid}
            card = (changes.get("task_id") if op == "insert" else (local or {}).get("task_id")) if table != "tasks" else (local or {}).get("_rid")
            self.refused[key] = (op, card, dict(local) if local else {}, dict(changes))
            if self.rewritten is not None:
                self.rewritten.difference_update({x for x in self.rewritten if x[0] == table and x[1] == uid})
            return why
        self.refused.pop(key, None)
        self.taken.setdefault(key, set()).update(changes)
        if table == "task_comments":
            self._took(uid, local, changes, op)
            if op == "delete" and local and local["is_task"]:       # (a conversion's own entry is checked against it)
                r = await self._one("""SELECT (SELECT uid FROM task_comments WHERE id = ?), (SELECT username FROM users WHERE id = ?)""",
                                    (local["task_parent_id"], local["assignee_id"]))
                self.gone[uid] = {"card": local["task_id"], "parent": r[0], "assignee": r[1]}
        return None

    def _took(self, uid, local, changes, op):
        """Remember a subtask change that was taken (what the recompute starts from)."""
        old = dict(local) if local else {}
        is_task = changes.get("is_task", old.get("is_task"))
        if not (is_task or old.get("is_task")):
            return
        if op == "insert":
            self.subs.append(("insert", changes.get("task_id"), None, uid, None, changes.get("task_parent_id"), set(changes), None))
            return
        if op == "delete":
            self.subs.append(("delete", old["task_id"], old["id"], uid, old["task_parent_id"], None, set(), None))
            return
        self.subs.append(("update", changes.get("task_id", old["task_id"]), old["id"], uid, old["task_parent_id"],
                          changes.get("task_parent_id", old["task_parent_id"]), set(changes), old["task_id"]))
        if "status" in changes:
            if ("s", uid, "status") not in self.by_hand:      # (set by hand, then rolled up there: rolled up here too)
                self.kept_status.add(old["id"])
            if changes["status"] in ("complete", "canceled"):
                self.closed.add(old["id"])
        if "assignee_id" in changes and old.get("assignee_id") and changes["assignee_id"] != old["assignee_id"]:
            self.reassigned.append((old["id"], old["assignee_id"]))

    async def _check(self, table, uid, local, changes, op) -> Optional[str]:
        from .tasks import HISTORY_MSG, _fit, is_history
        for f, cap in RICH_FIELDS.get(table, ()):     # Markdown from a copy: the board's own length and link rules
            if isinstance(changes.get(f), str):
                clean = _fit(changes[f], cap)
                if clean != changes[f]:
                    changes[f] = clean
                    if self.rewritten is not None:
                        self.rewritten.add((table, uid, f))
        if table == "tasks":
            return await self._task(uid, local, changes, op)
        if table == "nodes":
            return await self._node(local, changes, op)
        if table == "task_activity" and op != "insert":
            return "活動紀錄只能新增，不能修改或刪除"
        card = changes.get("task_id") if op == "insert" else local["task_id"]
        # hidden: a card made from a subtask (轉成卡片) that this account cannot see, which takes what was added under
        # the subtask where it sat from whoever could add it there, as the conversion moves it on the server (_former_ok)
        hidden = card is not None and not (await self.visible(card) or await self._spawned(card))
        if card is None or (hidden and not (op == "insert" and table in FORMER_TABLES and await self._former(card))):
            return "你看不到這張卡片"
        if table == "task_activity":                 # a record of a change already made: also on a card that has since
            return await self._activity(card, uid, changes)   # become history (closed on the copy, sent after board_history_hours)
        if await is_history(self.db, card):
            return HISTORY_MSG
        if table == "task_comments":
            return (await self._comment(uid, local, changes, op, card, hidden)
                    or (await self._item_values(uid, local, changes, op) if op != "delete" else None))
        if table == "task_members":
            return await self._member(local, changes, op, card)
        if table == "task_watch":                 # one's own notification settings, for a project
            if op == "insert":
                changes["user_id"] = self.me
            elif local["user_id"] != self.me:
                return "只能修改自己的通知設定"
            if op != "delete":
                r = await self._one("SELECT kind FROM tasks WHERE id = ?", (card,))
                if not r or (r[0] or "ops") != "project":
                    return "只有專案可以設定通知"
                if changes.get("mode", "mine" if op == "insert" else local["mode"]) not in ("all", "mine", "digest", "off"):
                    return "不支援的通知模式"
            return None
        if table == "task_time":
            return await self._time(uid, local, changes, op, card, hidden)
        if table == "task_images":
            return await self._image(local, changes, op, card, hidden)
        return "不支援的資料"

    # ---------------------------------------------------------------- 轉成卡片 while a copy was offline
    async def _former(self, card) -> Optional[dict]:
        """A card made from a subtask (it took over the subtask's uid): where that subtask sat — the card it left, the
        item above it there and its assignee — from the conversion's 活動紀錄 entry on that card (written by the server,
        or by a copy and checked when it came: _conv_entry). None for any other card."""
        from .tasks import conv_place
        if card in self.formers:
            return self.formers[card]
        out = None
        uid = await self._card_uid(card)
        r = await self._one("""SELECT task_id, old, at FROM task_activity WHERE kind = 'conv' AND field = 'out' AND row_uid = ?
                               AND task_id != ? ORDER BY at DESC LIMIT 1""", (uid, card)) if uid else None
        if r:
            place = conv_place(r["old"])
            above = await self._one("SELECT id FROM task_comments WHERE uid = ? AND task_id = ? AND is_task = 1 AND parent_id IS NULL",
                                    (place["parent"], r["task_id"])) if place["parent"] else None
            who = await self._one("SELECT id FROM users WHERE username = ?", (place["assignee"],)) if place["assignee"] else None
            out = {"card": r["task_id"], "at": r["at"], "parent": above[0] if above else None, "assignee": who[0] if who else None}
        self.formers[card] = out
        return out

    async def _at_former_place(self, card, anchor, depth: int = 0) -> Optional[dict]:
        """What this account could do where the item card was made from sat, for a row going below anchor (an item of
        card that was below the item there, or None: the item itself) → {editor: of the card it left, owners: the
        assignees above anchor there}. None when card was not made from an item, when anchor was put on card later by
        someone else (never at that place), or when the account cannot see the card the item left."""
        from .tasks import CHAIN_GUARD, _can_edit, _owners_above
        f = await self._former(card)
        if not f or depth > 8 or not await self.visible(f["card"]):
            return None
        owners = set()
        x, n = anchor, 0
        while x is not None and n <= CHAIN_GUARD:
            r = await self._one("""SELECT task_id, task_parent_id, assignee_id, user_id, created_at, is_task, parent_id
                                   FROM task_comments WHERE id = ?""", (x,))
            if not r or r["task_id"] != card or not r["is_task"] or r["parent_id"] is not None:
                return None
            # each item up the chain was on the card when it was made (the conversion moved it there) or was added from
            # that place by this account: never below an item someone else put on the card later
            if r["user_id"] != self.me and not await self._one(
                    "SELECT 1 WHERE julianday(?) <= julianday(?) + 2.0 / 86400", (r["created_at"], f["at"])):
                return None
            if r["assignee_id"] is not None:
                owners.add(r["assignee_id"])
            x, n = r["task_parent_id"], n + 1
        if x is not None:
            return None
        if f["assignee"] is not None:
            owners.add(f["assignee"])
        editor = await _can_edit(self.db, f["card"], self.user)
        if f["parent"] is not None:
            owners |= await _owners_above(self.db, f["parent"])
        up = await self._at_former_place(f["card"], f["parent"], depth + 1)     # that card was made from an item too
        if up:
            owners |= up["owners"]
            editor = editor or up["editor"]
        return {"editor": editor, "owners": owners, "card": f["card"]}

    async def _former_ok(self, card, anchor) -> bool:
        """Whether this account could have added a subtask, time or a file below anchor where the item sat (a card
        editor there, the item's assignee, or one who looks after the item above it)."""
        r = await self._at_former_place(card, anchor)
        if r and (r["editor"] or self.me in r["owners"]):
            self.former_cards.add(card)
            return True
        return False

    async def _conv_entry(self, card, changes) -> Optional[str]:
        """A copy's 轉成卡片 entries: only for a conversion made in this push (the new card made here, the item gone from
        the card it left), and where the item sat is what the server knew of it — _former trusts these entries."""
        from .tasks import _can_edit, conv_place
        if changes.get("field") == "out":                 # (subtask_to_card: an editor of the card the item leaves)
            new_uid = changes.get("row_uid")
            g = self.gone.get(new_uid)
            if (new_uid not in self.made or new_uid in self.spawned or (g and g["card"] != card)
                    or not await _can_edit(self.db, card, self.user)):
                return "這筆活動紀錄記的修改沒有被伺服器接受"
            place = conv_place(changes.get("old"))
            if g:
                place.update(parent=g["parent"], assignee=g["assignee"])
            elif await self._one("SELECT 1 FROM task_comments WHERE uid = ?", (new_uid,)):
                return "這筆活動紀錄記的修改沒有被伺服器接受"       # the item is still here (its deletion did not come)
            else:                                                   # an item made on the copy and converted there
                if place["parent"] and not await self._one("SELECT 1 FROM task_comments WHERE uid = ? AND task_id = ? AND is_task = 1",
                                                           (place["parent"], card)):
                    place["parent"] = None
                if place["assignee"] and not await self._one("SELECT 1 FROM users WHERE username = ?", (place["assignee"],)):
                    place["assignee"] = None
            changes["old"], changes["new"] = json.dumps(place, ensure_ascii=False), new_uid
            return None
        if changes.get("field") == "in":
            mine = await self._card_uid(card)
            g = self.gone.get(mine)
            src = await self._one("SELECT id FROM tasks WHERE uid = ?", (changes["old"],)) if changes.get("old") else None
            if (mine not in self.made or mine in self.spawned or not src or (g and src["id"] != g["card"])
                    or not await _can_edit(self.db, src["id"], self.user)):
                return "這筆活動紀錄記的修改沒有被伺服器接受"
            return None
        return "不支援的資料"

    # ---------------------------------------------------------------- cards
    async def _task(self, uid, local, changes, op) -> Optional[str]:
        from .tasks import HISTORY_MSG, _can_edit, _monthly_anchor, can_delete, can_rank, is_history
        db, me = self.db, self.me
        if op == "insert":
            # the recurring card it goes on from. Closed several times while out of reach, the copy sends a chain: each
            # card is put in before the one that points at it, so the first of them that is here already is what counts
            prev = None
            for before in self.before(uid):
                prev = prev or await self._one("SELECT id, owner_id, repeat FROM tasks WHERE uid = ?", (before,))
            if prev and prev["repeat"] and changes.get("owner_id") == prev["owner_id"] and await self.visible(prev["id"]):
                self.spawned.add(uid)                    # spawn_next: the next occurrence keeps the card's owner
                if self.hint("t", uid, "project_id") != 0:   # … and project, worked out here (_unspawn): this account may not see it
                    changes.pop("project_id", None)
                    self._rewrote("tasks", uid, ("project_id",))
            elif changes.get("owner_id") != me and self.acc["edit"] != "all":
                changes["owner_id"] = me
            why = await self._card_values(uid, None, changes, op)
            if why:
                self.spawned.discard(uid)
                return why
            self.made.add(uid)
            return None
        rid = local["_rid"]
        if not await self.visible(rid):
            return "你已經看不到這張卡片"
        if await is_history(db, rid):
            return HISTORY_MSG
        if op == "delete":
            t = dict(local)
            t["id"] = rid
            return None if await can_delete(db, t, self.user) else "只能刪除自己建立的卡片"
        editor = await _can_edit(db, rid, self.user)
        reach = not editor and await pm.reaches(db, rid, self.user)       # an account whose level is PM looks after this card
        plan = reach or not editor and bool(await pm.runs(db, rid, self.user))      # … or a PM of its project: when it is done (pm.PLAN)
        anyone = set()                                   # what anyone who sees the card sends through the board's routes
        if "updated_at" in changes:
            anyone.add("updated_at")                     # every change on a card (a comment, a subtask) touches it
        if "started_at" in changes and not editor:
            # set once, by the database itself, when work on one of its items first starts: from someone who may not
            # edit the card only as what their items did, which the server checks itself (_recompute keeps the
            # date when one of the card's items has started here; a start the server refused leaves none)
            if local["started_at"] is None and changes["started_at"] is not None:
                self.card_start[rid] = changes["started_at"]
            self.strip("tasks", uid, changes, ("started_at",))
        if "sort_order" in changes and "status" not in changes and not editor:
            if self.hint("t", local["uid"], "status") is None:      # (else it went to another column and came back: nobody put it there)
                self.made_room[rid] = changes["sort_order"] or 0
            self.strip("tasks", uid, changes, ("sort_order",))
        if plan:
            anyone |= pm.PLAN & set(changes)
            if "project_id" in changes and (changes["project_id"] is None or reach):
                anyone.add("project_id")                 # … and that it leaves the project (by level: any other too, _card_values)
                if changes["project_id"] is None:
                    self.left[local["uid"]] = rid
            if "repeat" in changes and "due_at" in changes and changes["due_at"] and (local["repeat"] or "").startswith("monthly") \
                    and changes["repeat"] == _monthly_anchor("monthly", changes["due_at"]):
                anyone.add("repeat")                     # (update_task: a monthly card follows its due day)
        # (a PM's new due date and what the sweep then made of the card arrive together)
        moved = {k: v for k, v in changes.items() if k in anyone} if plan else {}
        swept = "status" in changes and self._swept({**local, **moved}, {k: v for k, v in changes.items() if k not in moved})
        if swept:
            anyone |= {"status", "overdue_from", "sort_order"} & set(changes)    # the overdue sweep: whoever's board asks
        if set(changes) & {*CARD_STATUS, *CARD_SPAN} - anyone:
            subs = await self._one("""SELECT 1 FROM task_comments WHERE task_id = ? AND is_task = 1 AND parent_id IS NULL
                                       AND task_parent_id IS NULL LIMIT 1""", (rid,))
            if subs and not swept and "status" in changes and local["status"] != "canceled" and changes["status"] != "canceled":
                h = self.hint("t", local["uid"], "status")
                if h == 1 or (h is None and not editor):  # its roll-up (a status set by hand: auto 0)
                    got = self.strip("tasks", uid, changes, CARD_STATUS)
                    if editor:
                        self._by_hand("t", local["uid"], changes, got)
            elif subs and not swept and "status" not in changes and not editor:
                self.strip("tasks", uid, changes, CARD_STATUS)   # its roll-up went there and back (its place in the column)
            if subs and (local["kind"] or "ops") == "project" and set(changes) & set(CARD_SPAN):
                hs = [self.hint("t", local["uid"], f) for f in CARD_SPAN if f in changes]
                if 0 not in hs and (1 in hs or not editor):
                    got = self.strip("tasks", uid, changes, CARD_SPAN)
                    if editor:
                        self._by_hand("t", local["uid"], changes, got)
        if "rank" in changes and (local["kind"] or "ops") == "project" and can_rank(self.user):
            anyone.add("rank")                           # the projects' order (order_projects): administrators and managers
        if "next_id" in changes and changes["next_id"] is not None:
            nxt = await self._card_uid(changes["next_id"])
            had = local["next_id"] is not None and await self._one("SELECT 1 FROM tasks WHERE id = ?", (local["next_id"],))
            if nxt in self.spawned and self.spawn_of.get(nxt) == local["uid"]:
                # the next occurrence its roll-up to 完成 made (spawn_next), made here too, once (_after takes it
                # back unless the card is 完成 here once the push is in): one made here meanwhile stays
                if had:
                    self.strip("tasks", uid, changes, ("next_id",))
                else:
                    anyone.add("next_id")
                    self.next_was[local["uid"]] = local["next_id"]
        if set(changes) - anyone and not editor:
            return pm.ONLY_PLAN_MSG if plan else "這張卡片你只能檢視（唯讀）"
        return await self._card_values(uid, local, changes, op)

    async def _card_values(self, uid, local, changes, op) -> Optional[str]:
        """create_task / update_task / set_blocked's rules for the values themselves (app/routes/tasks.py: the request
        models' checks in stored form, deps_stored, check_project), so a push stores nothing the routes would not: a value
        they refuse is refused with their reason, one they tidy is tidied (and the copy sent the server's)."""
        from fastapi import HTTPException as HE
        from .tasks import _can_edit, _check_dates, _check_milestone, check_project, deps_stored, stored_values
        db, me = self.db, self.me
        rid = local["_rid"] if local else None
        try:
            self._rewrote("tasks", uid, stored_values(changes, False))
        except ValueError as e:
            return str(e)
        if local is not None:
            self.strip("tasks", uid, changes, ("owner_id",))         # no route changes who made a card
        if changes.get("blocked_by") is not None and changes["blocked_by"] != me:
            changes["blocked_by"] = me                               # set_blocked: who marked it
            self._rewrote("tasks", uid, ("blocked_by",))
        # 轉成卡片 on the copy: the card takes the item's predecessors and the project of the card it leaves (as _to_card)
        item = None
        if local is None and (changes.keys() & {"deps", "project_id"}):
            item = await self._one("SELECT task_id, deps FROM task_comments WHERE uid = ? AND is_task = 1", (uid,))
            if item and not await _can_edit(db, item["task_id"], self.user):
                item = None
        merged = {**(dict(local) if local else {}), **changes}
        try:
            if "deps" in changes:
                deps = await deps_stored(db, changes["deps"], uid, local["deps"] if local else (item["deps"] if item else None), self.user)
                if deps != changes["deps"]:
                    changes["deps"] = deps
                    self._rewrote("tasks", uid, ("deps",))
            pid = changes.get("project_id")
            if pid is not None and pid != (local["project_id"] if local else None):
                o = await self._one("SELECT id, kind, project_id FROM tasks WHERE id = ?", (item["task_id"],)) if item else None
                if not (o and pid == (o["id"] if (o["kind"] or "ops") == "project" else o["project_id"])):
                    await check_project(db, rid, pid, self.user)
            if (merged.get("kind") or "ops") == "project" and merged.get("project_id") is not None:
                changes["project_id"] = None                         # a project is not part of another project
                self._rewrote("tasks", uid, ("project_id",))
            if changes.keys() & {"start_at", "due_at", "repeat"}:
                _check_dates(merged.get("start_at"), merged.get("due_at"), merged.get("repeat"))
            if changes.keys() & {"milestone", "due_at"}:
                _check_milestone(merged.get("milestone"), merged.get("due_at"))
        except HE as e:
            return e.detail
        nxt = changes.get("next_id")                                 # the next occurrence: a card one sees
        if nxt is not None and nxt != (local["next_id"] if local else None) and await self._card_uid(nxt) not in self.made \
                and not await self.visible(nxt):
            return "你看不到這張卡片"
        return None

    @staticmethod
    def _swept(local, changes) -> bool:
        """The overdue sweep's change (tasks._sweep): any board's open page asks for it, whoever looks at it."""
        from .tasks import STATUSES, CLOSED
        keys = set(changes) - {"updated_at"}
        if changes["status"] == "overdue":
            return (keys <= {"status", "overdue_from", "sort_order"} and local["status"] not in ("overdue",) + CLOSED
                    and not local["repeat"] and bool(local["due_at"]) and local["overdue_ack"] != local["due_at"]
                    and changes.get("overdue_from", local["overdue_from"]) == local["status"])
        if local["status"] == "overdue":
            back = local["overdue_from"] if local["overdue_from"] in STATUSES and local["overdue_from"] not in ("overdue",) + CLOSED else "new"
            return keys <= {"status", "overdue_from"} and changes["status"] == back and changes.get("overdue_from", local["overdue_from"]) is None
        return False

    async def _node(self, local, changes, op) -> Optional[str]:
        me = self.me                               # portal links: only one's own personal area
        if op == "insert":
            changes["owner_id"] = me
        elif local["owner_id"] != me:
            return "公用區只有管理員可以修改" if local["owner_id"] is None else "這不是你的個人區"
        if str(changes.get("url") or "").lower().startswith("file:"):
            return "伺服器上的個人區不能放本機程式"
        parent = changes.get("parent_id")
        if parent is not None:
            p = await self._one("SELECT owner_id, node_type FROM nodes WHERE id = ?", (parent,))
            if not p or p["owner_id"] != me or p["node_type"] != "folder":
                return "只能放在自己個人區的資料夾裡"
        return None

    # ---------------------------------------------------------------- comments and subtasks
    async def _assignee_problem(self, card, who) -> Optional[str]:
        """create_subtask / update_subtask: _check_subtask_assignee (a card made in this push: its maker assigns anyone)."""
        from fastapi import HTTPException as HE
        from .tasks import _check_subtask_assignee
        t = await self._one("SELECT id, uid, owner_id FROM tasks WHERE id = ?", (card,))
        if not t or t["uid"] in self.made:
            return None
        p = await self._one("SELECT id, username, display_name FROM users WHERE id = ?", (who,))
        if not p:
            return "找不到這個帳號"
        try:
            await _check_subtask_assignee(self.db, self.user, dict(t), dict(p))
        except HE as e:
            return e.detail
        return None

    async def _comment(self, uid, local, changes, op, card, hidden=False) -> Optional[str]:
        from .tasks import MOVE_RIGHTS_MSG, _can_edit, _comment_rights, _owners_above, may_move, move_problem, sub_refused
        db, me = self.db, self.me
        editor = not hidden and (await _can_edit(db, card, self.user) or (op == "insert" and await self._spawned(card)))
        adds = editor or (op == "insert" and bool(changes.get("is_task")) and not hidden and await pm.may_add(db, card, self.user))
        if op == "insert":                         # add_comment / create_subtask (and what the person then changed on it)
            if hidden is False and changes.get("user_id") not in (None, me) and await self._former(card):
                # 轉成卡片 on the copy (sync._left_under): the subtask that keeps the item's own time names its author;
                # here the account that sent it is (the copy is sent that)
                self._rewrote("task_comments", uid, ("user_id",))
            changes["user_id"] = me
            if changes.get("is_task"):
                if changes.get("parent_id") is not None:
                    return "回覆不能設為子任務，請用原本的留言"
                parent, former = changes.get("task_parent_id"), False
                if parent is not None:
                    p = await self._one("SELECT task_id, is_task, parent_id FROM task_comments WHERE id = ?", (parent,))
                    if not p or p["task_id"] != card or not p["is_task"] or p["parent_id"] is not None:
                        return "只能在子任務底下新增子任務"
                    if not adds and (hidden or me not in await _owners_above(db, parent)):
                        if not await self._former_ok(card, parent):     # (轉成卡片: below the item where it sat)
                            return "只有能編輯卡片的人或這個子任務的負責人可以新增下層子任務"
                        former = True
                elif not adds:
                    if not await self._former_ok(card, None):
                        return "只有能編輯這張卡片的人可以新增子任務"
                    former = True
                who = changes.get("assignee_id")
                if who is not None and who != me:
                    why = await self._assignee_problem(card, who)
                    if why and former:                  # … whom one could assign there (the item's own assignee too)
                        f = await self._former(card)
                        if who == f["assignee"] or not await self._assignee_problem(f["card"], who):
                            why = None
                    return why
                return None
            if changes.get("parent_id") is not None:     # a reply: under a comment of the same card (one level)
                p = await self._one("SELECT task_id, parent_id, is_task FROM task_comments WHERE id = ?", (changes["parent_id"],))
                if not p or p["task_id"] != card or p["parent_id"] is not None:
                    return "回覆只能放在同一張卡片的留言底下"
                if hidden and not (p["is_task"] and await self._at_former_place(card, changes["parent_id"])):
                    return "你看不到這張卡片"
            elif hidden and not await self._at_former_place(card, None):
                return "你看不到這張卡片"          # (a reply to the item itself became a comment on the card)
            if not editor and (changes.get("assignee_id") is not None or changes.get("task_parent_id") is not None):
                return "沒有指派子任務的權限"
            return None
        rights = await _comment_rights(db, card, local, self.user)
        if op == "delete":                         # delete_comment
            if self.acc["edit"] == "all" or local["user_id"] == me:
                return None
            if local["is_task"] and (editor or me in await _owners_above(db, local["task_parent_id"])):
                return None
            return "只能刪除自己的留言"
        task = rights["edit_task"] or rights["editor"]
        dates = task or rights["plan"]                 # (its dates and milestone: also the project's PM)
        if local["is_task"] and set(changes) & {*SUB_DATES, *SUB_STATUS}:
            below = await self._one("SELECT 1 FROM task_comments WHERE task_parent_id = ? AND is_task = 1 LIMIT 1", (local["id"],))
            if below:                              # values its roll-ups work out
                hs = [self.hint("s", local["uid"], f) for f in SUB_DATES if f in changes]
                if set(changes) & set(SUB_DATES) and not (0 in hs and dates):     # (a milestone set by hand: auto 0)
                    got = self.strip("task_comments", uid, changes, SUB_DATES)
                    if dates:
                        self._by_hand("s", local["uid"], changes, got)
                if "status" in changes and (local["status"] or "new") != "canceled" and changes["status"] != "canceled":
                    h = self.hint("s", local["uid"], "status")
                    if h == 1 or (h is None and not task):
                        got = self.strip("task_comments", uid, changes, SUB_STATUS)
                        if task:
                            self._by_hand("s", local["uid"], changes, got)
                elif "status" not in changes and not task:
                    self.strip("task_comments", uid, changes, ("completed_at",))    # its roll-up went there and back
        if local["is_task"] and "started_at" in changes and not task:
            # set once, by the database itself, when work first starts: from someone who may not change the item only
            # as one of its roll-ups, which the server works out itself (_recompute; a start it refused leaves none)
            self.strip("task_comments", uid, changes, ("started_at",))
        keys = set(changes)
        to = changes.get("task_id", card)
        if to != card and not (to is not None and await _can_edit(db, card, self.user) and await _can_edit(db, to, self.user)):
            return "只有能編輯兩張卡片的人可以把留言移到別張卡片"    # 轉成卡片: one who edits both, neither a history case
        if "task_parent_id" in keys:              # moved under another parent: the same rules as the move route
            why = await move_problem(db, to, local["id"], changes["task_parent_id"])
            if why:
                return why
            if to == card and not await may_move(db, card, local["task_parent_id"], changes["task_parent_id"], self.user):
                return MOVE_RIGHTS_MSG
        if "parent_id" in keys and changes["parent_id"] is not None:
            # add_comment's rule (no route moves a comment later; 轉成卡片 only lets one go to the top of a card)
            if changes.get("is_task", local["is_task"]):
                return "回覆不能設為子任務，請用原本的留言"
            p = await self._one("SELECT task_id, parent_id FROM task_comments WHERE id = ?", (changes["parent_id"],))
            if not p or p["task_id"] != to or p["parent_id"] is not None or changes["parent_id"] == local["id"]:
                return "回覆只能放在同一張卡片的留言底下"
        if "is_task" in keys:                     # update_subtask: is_task only by card editors
            if not rights["editor"]:
                return "只有能編輯這張卡片的人可以設定或指派子任務；子任務負責人可以修改其他內容（上層子任務的負責人也可以指派下層）"
            if changes["is_task"]:
                if local["parent_id"] is not None:
                    return "回覆不能設為子任務，請用原本的留言"
            else:
                if await self._one("SELECT 1 FROM task_comments WHERE task_parent_id = ? LIMIT 1", (local["id"],)):
                    return "這個子任務底下還有子任務，請先刪除或移走它們"
                if changes.get("task_parent_id", local["task_parent_id"]):
                    return "下層子任務不能改回一般留言，可以直接刪除"
        if "assignee_id" in keys:
            if not rights["assign"]:
                return "沒有指派子任務的權限"
            who = changes["assignee_id"]
            if who is not None and who != me and who != local["assignee_id"]:
                why = await self._assignee_problem(to, who)
                if why:
                    return why
        if "user_id" in keys and not (local["user_id"] is None and changes["user_id"] == me):
            return "不能修改留言的作者"
        if keys & {"body", "edited_at"} and not rights["edit_body"]:
            return "只能修改自己的留言"
        if "sort_order" in keys and to == card:   # order_subtasks / move: under a parent one looks after (the top level: editors)
            parent = changes.get("task_parent_id", local["task_parent_id"])
            if not (rights["editor"] or (parent is not None and me in await _owners_above(db, parent))):
                return "只有能編輯卡片的人或上層子任務的負責人可以調整順序"
        if keys & {"base_start", "base_due"} and not rights["editor"]:
            return "只有能編輯卡片的人可以設定基準日期"
        if keys - {"body", "edited_at", "assignee_id", "task_parent_id", "sort_order", "is_task", "user_id", "task_id",
                   "base_start", "base_due"} and not task:
            rest = keys - {"body", "edited_at", "assignee_id", "task_parent_id", "sort_order", "is_task", "user_id", "task_id"}
            if sub_refused(rights, rest):
                return pm.ONLY_PLAN_MSG if rights["plan"] else "沒有修改這個子任務的權限"
        return None

    async def _item_values(self, uid, local, changes, op) -> Optional[str]:
        """create_subtask / update_subtask / add_comment's rules for the values themselves (SubtaskIn's checks in stored
        form, deps_stored), as _card_values does for a card."""
        from fastapi import HTTPException as HE
        from .tasks import _check_milestone, deps_stored, stored_values
        try:
            self._rewrote("task_comments", uid, stored_values(changes, True))
        except ValueError as e:
            return str(e)
        merged = {**(dict(local) if local else {}), **changes}
        if "deps" in changes:
            try:
                deps = await deps_stored(self.db, changes["deps"], uid, local["deps"] if local else None, self.user)
            except HE as e:
                return e.detail
            if deps != changes["deps"]:
                changes["deps"] = deps
                self._rewrote("task_comments", uid, ("deps",))
        if not merged.get("is_task"):
            return None
        if "title" in changes and not changes["title"]:
            if local is not None:
                return "請輸入子任務名稱"
            changes["title"] = "子任務"
            self._rewrote("task_comments", uid, ("title",))
        if merged.get("milestone") and merged.get("start_at") is not None and changes.keys() & {"milestone", "start_at"}:
            changes["start_at"] = merged["start_at"] = None          # a milestone is one date: its due date
            self._rewrote("task_comments", uid, ("start_at",))
        start, due = merged.get("start_at"), merged.get("due_at")
        if changes.keys() & {"start_at", "due_at"} and start and due and start[:10] > due[:10]:
            return "開始日不能晚於到期日"
        bs, bd = merged.get("base_start"), merged.get("base_due")
        if changes.keys() & {"base_start", "base_due"} and bs and bd and bs[:10] > bd[:10]:
            return "基準線的開始日不能晚於到期日"
        if changes.keys() & {"milestone", "due_at"}:
            try:
                _check_milestone(merged.get("milestone"), due)
            except HE as e:
                return e.detail
        return None

    # ---------------------------------------------------------------- people on the card
    async def _may_assign(self, card) -> Optional[str]:
        """update_task's rule for the card's assignees: its creator anyone; otherwise within the departments / people one
        manages (a supervisor's own card: its team)."""
        from .tasks import _dept_sql, _involved_sql, _team_sql
        t = await self._one("SELECT owner_id FROM tasks WHERE id = ?", (card,))
        if t and t["owner_id"] == self.me:
            return None
        acc = self.acc
        if acc["edit"] == "all":
            return None
        checks = []
        if acc["edit"] == "dept" and acc["depts"]:
            checks.append(_dept_sql("t", acc["depts"]))
        if acc["team_edit"]:
            if acc["team"]:
                checks.append(_team_sql("t", acc["team"]))
            checks.append(_involved_sql("t", self.me, edit=True))
        for sql, args in checks:
            if await self._one(f"SELECT 1 FROM tasks t WHERE t.id = ? AND {sql}", (card, *args)):
                return "__check"
        return "這張卡片不屬於你管理的部門或下級，不能改負責人"

    async def _member(self, local, changes, op, card) -> Optional[str]:
        from fastapi import HTTPException as HE
        from .tasks import _can_edit, _check_assignees
        db, me = self.db, self.me
        role = changes.get("role") if op == "insert" else local["role"]
        target = changes.get("user_id") if op == "insert" else local["user_id"]
        if role in pm.ROLES:                       # set_person / drop_person (routes/project_people.py)
            return await self._project_person(role, target, local, changes, op, card)
        if op == "update":                         # collab_done
            if set(changes) - {"done_at"}:
                return "協作人資料只能標記完成"
            return None if target == me or await _can_edit(db, card, self.user) else "只有協作人本人或卡片編輯者可以標記完成"
        if role == "assignee":                     # update_task's assignees
            if op == "insert" and await self._card_uid(card) in self.made:
                return None                       # a card made in this push: its maker assigns anyone (as when making one)
            if not await _can_edit(db, card, self.user):
                return "沒有指派負責人的權限"
            why = await self._may_assign(card)     # None: anyone; "__check": the people one manages; else why not
            if why not in (None, "__check"):
                return why
            if why is None or op == "delete":
                return None
            p = await self._one("SELECT id, username, display_name FROM users WHERE id = ?", (target,))
            try:
                await _check_assignees(db, self.user, card, [dict(p)] if p else [])
            except HE as e:
                return e.detail
            return None
        if role != "mention":
            return "不支援的協作人類型"
        return None if op == "insert" or target == me or await _can_edit(db, card, self.user) else "沒有移除協作人的權限"

    async def _project_person(self, role, target, local, changes, op, card) -> Optional[str]:
        """A project's PM or member: who may name them (app/pm.py), only on a project, a PM's period in order."""
        kind = await self._one("SELECT kind FROM tasks WHERE id = ?", (card,))
        if not kind or (kind[0] or "ops") != "project":                      # (no project any more: pm.ended took them off)
            return None if op == "delete" and await self._edits(card) else "只有專案有 PM 和成員"
        if op == "update" and set(changes) - {"from_on", "until_on"}:
            return "PM 與成員只能新增、移除或修改期間"
        if role == pm.MEMBER:
            changes.pop("from_on", None), changes.pop("until_on", None)
            if op == "delete" and target == self.me:
                return None
            return None if await pm.can_invite(self.db, card, self.user) else "只有這個專案的 PM 或能指定 PM 的人可以管理成員"
        if op != "delete":
            v = {**(local or {}), **changes}
            why = pm.period_problem(v.get("from_on"), v.get("until_on"))
            if why:
                return why
        if not await pm.can_appoint(self.db, card, self.user):
            return "只有專案建立者、部門看板管理者（RW）和看板總管理者（RW）可以指定 PM"
        if op != "delete":
            await self.db.execute("DELETE FROM project_pm_ask WHERE task_id = ?", (card,))
        return None

    async def _edits(self, card) -> bool:
        from .tasks import _can_edit
        return await _can_edit(self.db, card, self.user)

    # ---------------------------------------------------------------- time and files
    async def _time(self, uid, local, changes, op, card, hidden=False) -> Optional[str]:
        from .tasks import _can_edit, _comment_rights, _owners_above
        db, me = self.db, self.me
        if op != "delete":
            why = await self._time_values(uid, local, changes, op)
            if why:
                return why
        editor = not hidden and await _can_edit(db, card, self.user)
        if op == "insert":                         # add_time / the timer: on a subtask one looks after (or as a card editor)
            changes["user_id"] = me
            c = await self._one("SELECT task_id, is_task FROM task_comments WHERE id = ?", (changes.get("comment_id"),))
            if not c or c["task_id"] != card or not c["is_task"]:
                return "工時只能記在同一張卡片的子任務上"
            if (not editor and (hidden or me not in await _owners_above(db, changes["comment_id"]))
                    and not await self._former_ok(card, changes["comment_id"])):      # (轉成卡片: where the item sat)
                return "只有子任務（或上層子任務）負責人或能編輯卡片的人可以記錄工時"
            return None
        if op == "update" and changes.keys() & {"task_id", "comment_id"}:     # 轉成卡片: moved with its subtask
            to = changes.get("task_id", card)
            if not (editor and (to == card or (to is not None and await _can_edit(db, to, self.user)))):
                return "只有能編輯兩張卡片的人可以把工時移到別張卡片"
            c = await self._one("SELECT 1 FROM task_comments WHERE id = ? AND task_id = ? AND is_task = 1 AND parent_id IS NULL",
                                (changes.get("comment_id", local["comment_id"]), to))
            if not c:
                return "工時只能記在同一張卡片的子任務上"
            if not changes.keys() - {"task_id", "comment_id"}:
                return None
        if local["user_id"] == me or editor:      # edit_time / delete_time: one's own entries, or a card editor
            return None
        if (op == "update" and set(changes) <= {"ended_at", "minutes"} and local["ended_at"] is None
                and local["started_at"] is not None):
            # someone else's running timer, stopped there because its item was closed or given to someone else
            # (update_subtask / rollup_subtask): by who may change the item; otherwise the server stops it itself
            c = await self._one("SELECT * FROM task_comments WHERE id = ?", (local["comment_id"],))
            if c and (await _comment_rights(db, card, c, self.user))["edit_task"]:
                return None
            self.strip("task_time", uid, changes, ("ended_at", "minutes"))
            return None
        return "只能修改自己記錄的工時" if op == "update" else "只能刪除自己記錄的工時"

    async def _time_values(self, uid, local, changes, op) -> Optional[str]:
        """add_time / the timer / edit_time: minutes 1 min to 24 h (a timer: the time it ran), none while it runs (and
        not changed then); its start never moves and its end is set once, when it stops; a day YYYY-MM-DD; a note of
        200 characters at most (cut, as the routes do)."""
        if op == "update" and "started_at" in changes:
            return "只能修改自己記錄的工時"
        if op == "update" and "ended_at" in changes:
            if changes["ended_at"] is None:
                return "只能修改自己記錄的工時"
            if local["ended_at"] is not None:            # stopped here too meanwhile (its item closed): that stop stays
                self.strip("task_time", uid, changes, ("ended_at", "minutes"))
        v = {**(local or {}), **changes}
        for f in ("started_at", "ended_at"):
            if f in changes and changes[f] is not None and not (isinstance(changes[f], str) and TIME_RE.match(changes[f])):
                return "工時資料不正確"
        if "ended_at" in changes and changes["ended_at"] is not None and await self._one(
                "SELECT 1 WHERE julianday(?) > julianday('now', '+1 day')", (changes["ended_at"],)):
            return "工時資料不正確"
        if "work_date" in changes and changes["work_date"] is not None and not (
                isinstance(changes["work_date"], str) and re.match(r"^\d{4}-\d{2}-\d{2}$", changes["work_date"])):
            return "日期格式應為 YYYY-MM-DD"
        if "note" in changes and changes["note"] is not None:
            note = str(changes["note"]).strip()[:200]
            if note != changes["note"]:
                changes["note"] = note
                if self.rewritten is not None:
                    self.rewritten.add(("task_time", uid, "note"))
        if op == "insert" or "minutes" in changes:
            m = v.get("minutes")
            running = v.get("ended_at") is None and v.get("started_at") is not None
            if running:
                if m is not None:
                    return "計時中的工時要先停止才能改時數"
            elif not isinstance(m, int) or isinstance(m, bool) or m < 1:
                return "工時要在 1 分鐘到 24 小時之間"
            elif m > 24 * 60:
                # only as long as a timer ran (worked out when it stops: whole minutes, give or take one)
                ran = await self._one("SELECT (julianday(?) - julianday(?)) * 1440", (v.get("ended_at"), v.get("started_at"))) \
                    if v.get("started_at") and v.get("ended_at") else None
                if ran is None or ran[0] is None or abs(m - ran[0]) > 1.5:
                    return "工時要在 1 分鐘到 24 小時之間"
        return None

    async def _image(self, local, changes, op, card, hidden=False) -> Optional[str]:
        from .tasks import _can_edit, _comment_rights
        db, me = self.db, self.me
        editor = not hidden and await _can_edit(db, card, self.user)

        async def comment_ok(cid) -> Optional[str]:
            c = await self._one("SELECT * FROM task_comments WHERE id = ?", (cid,))
            if not c or c["task_id"] != card:
                return "附件只能放在同一張卡片的留言或子任務上"
            if not hidden and (await _comment_rights(db, card, c, self.user))["edit_body"]:
                return None
            # 轉成卡片: a file on what was below the item where it sat (an item, or one's own reply there)
            if c["is_task"]:
                ok = await self._former_ok(card, cid) or (c["user_id"] == me and await self._at_former_place(card, cid))
            else:
                ok = c["user_id"] == me and await self._at_former_place(card, c["parent_id"])
            return None if ok else "不能修改這則留言的附件"
        if op == "insert":                         # upload_image: a card file by its editors; a comment's by who may change it
            changes["user_id"] = me
            if changes.get("comment_id") is None:   # (轉成卡片: the item's own files became the card's)
                return (None if editor or await self._spawned(card) or await self._former_ok(card, None)
                        else "這張卡片你只能檢視（唯讀），可以留言")
            return await comment_ok(changes["comment_id"])
        if op == "update" and changes.keys() & {"task_id", "comment_id"}:     # 轉成卡片: with its item, or a card file
            to = changes.get("task_id", card)
            if to != card and not (to is not None and editor and await _can_edit(db, to, self.user)):
                return "只有能編輯兩張卡片的人可以把附件移到別張卡片"
            target = changes.get("comment_id", local["comment_id"])
            if target is not None:
                cur = await db.execute("SELECT 1 FROM task_comments WHERE id = ? AND task_id = ?", (target, to))
                if not await cur.fetchone():
                    return "附件只能放在同一張卡片的留言或子任務上"
            return None if editor else "只能刪除或修改自己上傳的附件"
        if local["comment_id"] is None:            # delete_image: a card file by its editors
            return None if editor else "這張卡片你只能檢視（唯讀），可以留言"
        if await self._one("SELECT 1 FROM task_comments WHERE id = ?", (local["comment_id"],)) is None:
            return None if editor or local["user_id"] == me else "不能修改這則留言的附件"
        return await comment_ok(local["comment_id"])

    # ---------------------------------------------------------------- 活動紀錄
    async def _activity(self, card, uid, changes) -> Optional[str]:
        """活動紀錄 from a copy: only what the account itself did there (or the copy's roll-ups, logged without a person,
        on a card it may edit; or the overdue sweep, which anyone's board runs), in the shape the board writes — and
        never the record of a change this push did not take (refused, or a derived value the server works out itself:
        its own record of that comes from _recompute). Those go quietly: the refusal of the change itself is shown."""
        from .tasks import _can_edit
        auto = changes.get("auto")
        if changes.get("kind") not in ACTIVITY_KINDS or auto not in (0, 1, 2):
            return "不支援的資料"
        actor = changes.get("actor_id")
        if actor != self.me and not (actor is None and (auto == 2 or (auto and await _can_edit(self.db, card, self.user)))):
            return "活動紀錄只能記錄自己做的修改"
        for f, cap in (("field", 40), ("row_uid", 64), ("label", 300), ("old", 2000), ("new", 2000)):
            v = changes.get(f)
            if v is not None and not isinstance(v, str):
                v = str(v)
            changes[f] = v[:cap] if isinstance(v, str) else None
        if not isinstance(changes.get("at"), str) or not AT_RE.match(changes["at"]):
            changes["at"] = time.strftime("%Y-%m-%d %H:%M:%S", time.gmtime())
        if await self._not_taken(card, changes) or (changes["kind"] == "conv" and await self._conv_entry(card, changes)):
            self.quiet.add(uid)
            return "這筆活動紀錄記的修改沒有被伺服器接受"
        if actor is None and auto == 2 and await self._one(
                """SELECT 1 FROM task_activity WHERE task_id = ? AND actor_id IS NULL AND auto = 2 AND kind = ? AND field IS ?
                   AND old IS ? AND new IS ? AND abs(julianday(at) - julianday(?)) < 1""",
                (card, changes["kind"], changes["field"], changes["old"], changes["new"], changes["at"])):
            self.quiet.add(uid)                        # the server's own sweep logged the same change
            return "伺服器已經記錄了這項系統修改"
        return None

    async def _not_taken(self, card, changes) -> bool:
        kind, field, row = changes["kind"], changes["field"], changes.get("row_uid")
        rejected = {(t, u) for t, u, _ in (self.rep.rejected if self.rep else [])}
        if row and ("task_comments", row) in rejected:
            info = self.refused.get(("task_comments", row))
            if kind in ("s", "conv") or info is None or info[0] == "insert":
                return True                             # the item's change was refused (or the item never came to be)
        hand = changes.get("auto") == 0 and changes.get("actor_id") == self.me
        if (kind == "s" and field in self.stripped.get(("task_comments", row), {})
                and not (hand and ("s", row, field) in self.by_hand)):
            return True
        card_uid = await self._card_uid(card)
        if kind == "t":
            if ("tasks", card_uid) in rejected:
                return True
            if field in self.stripped.get(("tasks", card_uid), {}) and not (hand and ("t", card_uid, field) in self.by_hand):
                return not (field == "started_at" and await self._card_start_entry(card, changes))
        if kind == "conv" and field == "in" and ("task_comments", card_uid) in rejected:
            return True                                 # (the new card holds the item's uid)
        if kind == "m":
            who = changes.get("new") or changes.get("old")
            roles = (field,) if field in ("assignee", *pm.ROLES) else ("assignee", "mention")
            if any(("task_members", f"{card_uid}|{who}|{r}") in rejected for r in roles):
                return True
        if kind in ("c", "time", "file"):
            pool = await self._refused_pool()
            k = (card, kind, row, field)
            if pool.get(k):
                pool[k] -= 1
                return True
        if kind in ("s", "t") and field not in ("+", "-") and changes.get("auto") in (0, 1):
            # a value this push did not change here (it went there and back on the copy, or the server holds a newer
            # one): what the copy's roll-ups did to it is what the server's own work out (_recompute), and what a
            # person did to it stays only if they may still do it here
            key = ("task_comments", row) if kind == "s" else ("tasks", card_uid)
            if not set(ACTIVITY_COLS.get(field, (field,))) & self.taken.get(key, set()):
                if (kind, row if kind == "s" else card_uid, field) in self.rolled:
                    return True
                if not await self._may_change(card, kind, row, field):
                    return True
        return False

    async def _card_start_entry(self, card, changes) -> bool:
        """The copy's own entry of the card's actual start, which _recompute takes from a non-editor's copy (card_start):
        kept, and the date then goes in without an entry of the server's own (one row, the same on every edition)."""
        if card not in self.card_start or changes.get("old") is not None or changes.get("new") != self.card_start[card]:
            return False
        if card in self.start_logged or not await self.started_here(card):
            return False
        self.start_logged.add(card)
        return True

    async def started_here(self, card) -> bool:
        """Whether a card without an actual start has work on it that gives it one (what the database sets it for):
        one of its items started or time logged on it, or work this push brought to a card made from one of its items
        (轉成卡片 while the copy worked under the item: it started here, before it left, as in the server edition)."""
        if await self._one(START_SQL, (card,)):
            return True
        if not self.former_cards or not await self._one("SELECT 1 FROM tasks WHERE id = ? AND started_at IS NULL", (card,)):
            return False
        for c in self.former_cards:
            f = await self._former(c)
            if f and f["card"] == card and await self._one(f"SELECT 1 FROM tasks WHERE id = ? AND {WORK_SQL}", (c,)):
                return True
        return False

    async def _may_change(self, card, kind, row, field) -> bool:
        """Whether this account may change this field of the card (kind t) or of its item row (kind s) here."""
        from .tasks import _can_edit, _comment_rights, sub_refused
        if kind == "t":
            return (await _can_edit(self.db, card, self.user) or (field in pm.PLAN and bool(await pm.runs(self.db, card, self.user)))
                    or (field in pm.PLAN | {"project_id"} and await pm.reaches(self.db, card, self.user)))
        c = await self._one("SELECT * FROM task_comments WHERE uid = ?", (row,))
        if c is None:
            return True                                 # (gone here: nothing to check it against)
        r = await _comment_rights(self.db, c["task_id"], c, self.user)
        return {"assignee": r["assign"], "is_task": r["editor"], "body": r["edit_body"]}.get(field, not sub_refused(r, {field}))

    async def _refused_pool(self) -> dict:
        """(card, kind, item uid, field) → how many refused comments, time entries and files of this push the
        活動紀錄 would have recorded that way (their entries do not name the row itself)."""
        if self._pool is not None:
            return self._pool
        pool: dict = {}
        rejected = {(t, u) for t, u, _ in (self.rep.rejected if self.rep else [])}

        async def sub_uid(cid):
            if cid is None:
                return None
            r = await self._one("SELECT uid, is_task FROM task_comments WHERE id = ?", (cid,))
            return r["uid"] if r and r["is_task"] else None

        def add(k):
            pool[k] = pool.get(k, 0) + 1
        sign = {"insert": "+", "delete": "-"}
        for (table, uid), (op, card, old, new) in self.refused.items():
            if (table, uid) not in rejected:
                continue
            v = {**old, **new}
            if table == "task_comments" and not v.get("is_task") and op in sign:
                parent = await self._one("SELECT uid, is_task FROM task_comments WHERE id = ?", (v.get("parent_id"),)) \
                    if v.get("parent_id") else None
                field = "-" if op == "delete" else "+" if parent is None or parent["is_task"] else "reply"
                add((card, "c", parent["uid"] if parent and parent["is_task"] else None, field))
            elif table == "task_time" and (op in sign or "minutes" in new):
                field = sign.get(op) or ("+" if old.get("minutes") is None else "minutes")
                add((card, "time", await sub_uid(v.get("comment_id")), field))
            elif table == "task_images" and op in sign:
                add((card, "file", await sub_uid(v.get("comment_id")), sign[op]))
        for (table, uid) in self.stripped:                # someone else's timer the server stops itself
            if table == "task_time":
                r = await self._one("SELECT task_id, comment_id FROM task_time WHERE uid = ?", (uid,))
                if r:
                    add((r["task_id"], "time", await sub_uid(r["comment_id"]), "+"))
        self._pool = pool
        return pool


def _guard(db, user: dict, rewritten: Optional[set] = None) -> _Guard:
    return _Guard(db, user, rewritten)


FORMER_TABLES = ("task_comments", "task_time", "task_images")      # what _left_under puts on a card made from an item
NOTE_KINDS = {"assigned", "mention", "comment", "subtask", "blocked", "overdue", "reminder", "project", "plan", "invite"}
ACTIVITY_KINDS = {"t", "s", "c", "m", "time", "file", "conv"}
HAND_FIELDS = ("status", "start_at", "due_at", "milestone")     # values a person sets by hand that a roll-up may replace
# a card's actual start that a non-editor's copy sent is taken while the card has none and work on it started here
WORK_SQL = """(EXISTS (SELECT 1 FROM task_comments WHERE task_id = tasks.id AND is_task = 1 AND started_at IS NOT NULL)
                OR EXISTS (SELECT 1 FROM task_time WHERE task_id = tasks.id))"""
START_SQL = f"SELECT 1 FROM tasks WHERE id = ? AND started_at IS NULL AND {WORK_SQL}"
# 活動紀錄 fields (app/database.py) that stand for other columns
ACTIVITY_COLS = {"assignee": ("assignee_id",), "baseline": ("base_start", "base_due"), "blocked": ("blocked_at", "blocked_reason"),
                 "repeat": ("repeat", "repeat_every")}
AT_RE = re.compile(r"^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(\.\d{1,3})?$")
TIME_RE = re.compile(r"^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(:\d{2}(\.\d{1,6})?)?$")


async def _notes_in(db, notes: dict, user: dict, left: Optional[dict] = None):
    """Notifications the copy made for other people (exactly what the server would have sent for the same
    action), and which of the account's own notifications were read there. left: the cards a PM just took out of the
    project, which they no longer see but whose people are told so."""
    from .tasks import _resolve_people, _visible_sql, _who
    where, args = _visible_sql(user)
    who = _who(user)
    for n in (notes.get("new") or [])[:500]:
        if not isinstance(n, dict) or not isinstance(n.get("uid"), str) or not n.get("user") or not n.get("task"):
            continue                                      # what a copy tells people is always about a card
        people = await _resolve_people(db, [str(n["user"])])
        if not people or people[0]["id"] == user["id"]:
            continue
        cur = await db.execute(f"SELECT t.id FROM tasks t WHERE t.uid = ? AND {where}", (str(n["task"]), *args))
        r = await cur.fetchone()
        task_id = r[0] if r else (left or {}).get(str(n["task"]))
        if not task_id:
            continue                                      # its card did not make it here, or the sender cannot see it
        kind = n.get("kind") if n.get("kind") in NOTE_KINDS else "comment"
        text = str(n.get("text") or "")
        if not text.startswith(who):
            text = f"{who}：{text}"                       # whoever sent it is always named, as the board's own notices do
        at = str(n["created_at"])[:19] if n.get("created_at") else None
        if kind == "plan":                                # one notice a card, also when its parts arrive one by one
            await pm.put_plan_note(db, people[0]["id"], task_id, user["id"], text[:300], n["uid"][:40], at)
            continue
        await db.execute("""INSERT OR IGNORE INTO notifications (uid, user_id, task_id, actor_id, kind, text, created_at, synced)
                            VALUES (?, ?, ?, ?, ?, ?, COALESCE(?, CURRENT_TIMESTAMP), 1)""",
                         (n["uid"][:40], people[0]["id"], task_id, user["id"], kind, text[:300], at))
    read = [u for u in (notes.get("read") or []) if isinstance(u, str)][:1000]
    for i in range(0, len(read), 400):
        part = read[i:i + 400]
        await db.execute(f"UPDATE notifications SET read = 1 WHERE user_id = ? AND uid IN ({','.join('?' * len(part))})",
                         (user["id"], *part))


async def _notes_out(db, user: dict) -> list:
    """The account's own notifications for its copies' 🔔 (賈維斯's stay here: a copy has no 賈維斯)."""
    await db.execute("UPDATE notifications SET uid = lower(hex(randomblob(12))) WHERE uid IS NULL AND user_id = ?", (user["id"],))
    cur = await db.execute("""SELECT n.uid, n.kind, n.text, n.read, n.created_at, t.uid AS task, a.username AS actor
                              FROM notifications n LEFT JOIN tasks t ON t.id = n.task_id LEFT JOIN users a ON a.id = n.actor_id
                              WHERE n.user_id = ? AND n.kind NOT IN ('aipm', 'aipm_my', 'aipm_close')
                              ORDER BY n.id DESC LIMIT 200""", (user["id"],))
    return [dict(r) for r in await cur.fetchall()]


async def _known_accounts(db, names):
    """People the copy assigned or @mentioned who never signed in here: add them from the AD directory,
    the way the board does when someone picks them on the server."""
    from .tasks import _resolve_people
    names = [n for n in names if isinstance(n, str)][:200]
    missing = []
    for i in range(0, len(names), 400):
        part = names[i:i + 400]
        cur = await db.execute(f"SELECT username FROM users WHERE username IN ({','.join('?' * len(part))})", part)
        have = {r[0] for r in await cur.fetchall()}
        missing += [n for n in part if n not in have]
    for i in range(0, len(missing), 20):
        await _resolve_people(db, missing[i:i + 20])


async def _recompute(db, guard: "_Guard", rep: sync.Report):
    """The roll-ups the board's routes run after a change (rollup_subtask, rollup_dates, rollup_status and the timers
    update_subtask stops), run for what this push changed and worked out from what the server now holds. The values a
    copy's own roll-ups made are not taken (_Guard.strip): both editions end up with these. Each item is worked out
    once, the deepest first, so its 活動紀錄 gets one entry, as when the routes ran one after another on the copy."""
    from .tasks import CHAIN_GUARD, CLOSED, STOP_SQL, derive_status
    from ..database import AUTO_OFF, AUTO_ROLLUP, activity

    async def one(sql, args=()):
        cur = await db.execute(sql, args)
        return await cur.fetchone()

    async def by_uid(table, uid):
        r = await one(f"SELECT id FROM {table} WHERE uid = ?", (uid,))
        return r[0] if r else None

    chain: dict = {}                                  # item id → (card, parent) of every item met walking up

    async def up(cid, stop_canceled=False) -> list:
        """cid and the items above it (to a canceled one, exclusive, when stop_canceled: rollup_subtask stops there)"""
        out, n = [], 0
        while cid and n <= CHAIN_GUARD:
            r = await one("SELECT task_id, task_parent_id, status, is_task FROM task_comments WHERE id = ?", (cid,))
            if not r or not r["is_task"] or (stop_canceled and (r["status"] or "new") == "canceled"):
                break
            chain[cid] = (r["task_id"], r["task_parent_id"])
            out.append(cid)
            cid, n = r["task_parent_id"], n + 1
        return out

    def depth(cid) -> int:
        d, x = 0, cid
        while x in chain and d <= CHAIN_GUARD:
            d, x = d + 1, chain[x][1]
        return d

    status_from, date_from, card_status, card_span = set(), set(), set(), set()
    for op, card, cid, uid, old_parent, new_parent, keys, old_card in guard.subs:
        if op == "insert":
            status_from.add(new_parent); date_from.add(new_parent)
            card_span.add(card)
            continue
        if op == "delete":
            status_from.add(old_parent); date_from.add(old_parent)
            card_span.add(card)
            continue
        now = await one("SELECT task_id, task_parent_id FROM task_comments WHERE id = ?", (cid,))
        parent = now["task_parent_id"] if now else new_parent
        if "task_parent_id" in keys or "task_id" in keys:
            status_from |= {old_parent, parent}; date_from |= {old_parent, parent}
            card_span |= {card, old_card}
        if "status" in keys:
            status_from.add(parent)
        if keys & {"start_at", "due_at", "status", "milestone"}:
            date_from.add(cid)
            card_span.add(card)
    for (table, uid), got in guard.stripped.items():
        if table == "task_comments":
            cid = await by_uid(table, uid)
            if set(got) & set(SUB_STATUS):
                status_from.add(cid)
            if set(got) & set(SUB_DATES):
                date_from.add(cid)
            r = await one("SELECT task_id FROM task_comments WHERE id = ?", (cid,))
            if r:
                card_span.add(r[0])
        elif table == "tasks":
            rid = await by_uid(table, uid)
            if set(got) & set(CARD_STATUS):
                card_status.add(rid)
            if set(got) & set(CARD_SPAN):
                card_span.add(rid)

    # a card's actual start a non-editor's copy sent (_Guard._task): kept when one of its items has started here or time
    # was logged on it (what the database sets it for), before the roll-ups below set it to today; its 活動紀錄 entry
    # is the copy's own when that came along (_Guard._card_start_entry), else one of the roll-up's
    for card, at in guard.card_start.items():
        async with activity(db, AUTO_OFF if card in guard.start_logged or card in guard.former_cards else AUTO_ROLLUP):
            if await guard.started_here(card):
                await db.execute("UPDATE tasks SET started_at = ? WHERE id = ?", (at, card))
    # a card made from an item (轉成卡片) takes the item's actual start, as the conversion does: when what was added
    # where the item sat came after it (sync._left_under), the earliest start of what it brought (no entry: the
    # conversion's own value). A copy that cannot see the card has no card to send it on.
    async with activity(db, AUTO_OFF):
        for card in guard.former_cards:
            if await one(START_SQL, (card,)):
                await db.execute("""UPDATE tasks SET started_at = (SELECT MIN(x) FROM (
                                        SELECT started_at AS x FROM task_comments WHERE task_id = ?1 AND is_task = 1
                                        UNION ALL SELECT COALESCE(work_date, date(created_at, 'localtime')) FROM task_time WHERE task_id = ?1))
                                    WHERE id = ?1 AND started_at IS NULL""", (card,))
    async with activity(db, AUTO_ROLLUP):
        # subtasks with subtasks follow their status (rollup_subtask), from the deepest up; a status the push set by
        # hand stays, as the route keeps it
        items = set()
        for cid in status_from - {None}:
            items.update(await up(cid, stop_canceled=True))
        for cid in sorted(items, key=depth, reverse=True):
            if cid in guard.kept_status:
                continue
            c = await one("SELECT status, started_at FROM task_comments WHERE id = ?", (cid,))
            cur = await db.execute("""SELECT COALESCE(status, 'new') AS s FROM task_comments
                                      WHERE task_parent_id = ? AND is_task = 1 AND COALESCE(status, 'new') != 'canceled'""", (cid,))
            states = [r["s"] for r in await cur.fetchall()]
            if not c or not states or (c["status"] or "new") == "canceled":
                continue
            want = derive_status(states, 0)
            if want != (c["status"] or "new"):
                # its actual start: the day work below it really started (on a copy, maybe days before this push), not
                # the day of the push (the database's own trigger, which also gives one to a card that has none yet)
                begun = None
                if want not in ("new", "planning") and not c["started_at"]:
                    begun = (await one("""SELECT COALESCE(MIN(started_at), CASE WHEN ? = 'ongoing'
                                            THEN MIN(date(completed_at, 'localtime')) END) FROM task_comments
                                            WHERE task_parent_id = ? AND is_task = 1""", (want, cid)))[0]
                if begun:
                    await db.execute("UPDATE tasks SET started_at = ? WHERE id = ? AND started_at IS NULL", (begun, chain[cid][0]))
                await db.execute("""UPDATE task_comments SET status = ?, started_at = COALESCE(started_at, ?),
                                    completed_at = CASE WHEN ? = 'complete' THEN CURRENT_TIMESTAMP END WHERE id = ?""",
                                 (want, begun, want, cid))
                if want in CLOSED:
                    await db.execute(STOP_SQL + "comment_id = ?", (cid,))
                date_from.add(cid)                    # (a status change can change which items count for its parent's dates)
        # … and span the items below them (rollup_dates)
        items = set()
        for cid in date_from - {None}:
            items.update(await up(cid))
        for cid in sorted(items, key=depth, reverse=True):
            lo, hi = await one("""SELECT MIN(COALESCE(start_at, due_at)), MAX(COALESCE(due_at, start_at)) FROM task_comments
                                  WHERE task_parent_id = ?1 AND is_task = 1 AND COALESCE(status, 'new') != 'canceled'
                                  AND (SELECT COALESCE(status, 'new') FROM task_comments WHERE id = ?1) != 'canceled'""", (cid,))
            if lo or hi:
                await db.execute("""UPDATE task_comments SET start_at = ?, due_at = ?, milestone = 0
                                    WHERE id = ? AND (COALESCE(start_at, '') != COALESCE(?, '') OR COALESCE(due_at, '') != COALESCE(?, ''))""",
                                 (lo, hi, cid, lo, hi))
            card_span.add(chain[cid][0])
        # a project card spans its subtasks
        for card in card_span - {None}:
            r = await one("SELECT kind, status FROM tasks WHERE id = ?", (card,))
            if not r or r[0] != "project" or r[1] == "canceled":
                continue
            lo, hi = await one("""SELECT MIN(COALESCE(start_at, due_at)), MAX(COALESCE(due_at, start_at)) FROM task_comments
                                  WHERE task_id = ? AND task_parent_id IS NULL AND is_task = 1 AND parent_id IS NULL
                                  AND COALESCE(status, 'new') != 'canceled'""", (card,))
            if lo or hi:
                await db.execute("""UPDATE tasks SET start_at = ?, due_at = ?, milestone = 0 WHERE id = ?
                                    AND (COALESCE(start_at, '') != COALESCE(?, '') OR COALESCE(due_at, '') != COALESCE(?, ''))""",
                                 (lo, hi, card, lo, hi))
    # timers the routes stop besides (update_subtask): on an item the push closed, and the previous assignee's
    for cid in guard.closed:
        await db.execute(STOP_SQL + "comment_id = ?", (cid,))
    for cid, who in guard.reassigned:
        await db.execute(STOP_SQL + "comment_id = ? AND user_id = ?", (cid, who))
    return card_status


async def _unspawn(db, guard: "_Guard", rep: sync.Report):
    """A next occurrence a copy made (a recurring card's roll-up to 完成: spawn_next, keeping the card's owner) stays
    only when that card is 完成 here once the push is in, and points at it, as spawn_next makes one; otherwise it is
    taken back: the copy removes it (and gets the card's next_id back). One that stays is in the project spawn_next
    would give it, unless it was given another by hand. The earliest first: each goes by the one before it."""
    from ..database import AUTO_OFF, activity
    from .tasks import next_project
    for nu in sorted(guard.spawned, key=lambda u: len(guard.before(u))):
        cur = await db.execute("SELECT id FROM tasks WHERE uid = ?", (nu,))
        n = await cur.fetchone()
        if not n:
            continue
        prev_uid = guard.spawn_of.get(nu)
        cur = await db.execute("SELECT id, status, next_id FROM tasks WHERE uid = ?", (prev_uid,))
        p = await cur.fetchone()
        if p and p["status"] == "complete" and p["next_id"] == n["id"]:
            if guard.hint("t", nu, "project_id") != 0:
                async with activity(db, AUTO_OFF):
                    await db.execute("UPDATE tasks SET project_id = ? WHERE id = ?", (await next_project(db, p["id"]), n["id"]))
            continue
        cur = await db.execute("SELECT stored FROM task_images WHERE task_id = ?", (n["id"],))
        rep.files_removed += [x[0] for x in await cur.fetchall() if x[0]]
        await db.execute("DELETE FROM tasks WHERE id = ?", (n["id"],))
        if p and p["next_id"] == n["id"]:
            await db.execute("UPDATE tasks SET next_id = ? WHERE id = ?", (guard.next_was.get(prev_uid), p["id"]))
        rep.rejected.append(("tasks", nu, "週期卡片還沒有完成，不能先建立下一次"))
        guard.quiet.add(nu)                             # derived (the copy's roll-up): the card's own state is what shows


async def _settle(db, guard: _Guard):
    """The columns a copy placed cards in (dropped or made there). It numbers what it knows of a column. The cards this
    account may not edit (or does not even see) make room for them here and keep the order they have among themselves,
    as with the board's own route."""
    from .tasks import _scope_sql, board_column, number_column
    placed = set()
    for (table, uid), fields in guard.taken.items():
        if table == "tasks" and "sort_order" in fields:
            r = await guard._one("SELECT id FROM tasks WHERE uid = ?", (uid,))
            placed |= {r["id"]} if r else set()
    statuses = set()
    for card in placed | set(guard.made_room):
        r = await guard._one("SELECT status FROM tasks WHERE id = ?", (card,))
        statuses |= {r["status"]} if r else set()
    where, args = _scope_sql(guard.user, "edit")
    for status in statuses:
        cur = await db.execute(f"SELECT t.id FROM tasks t WHERE t.status = ? AND {where}", (status, *args))
        theirs, column = {r["id"] for r in await cur.fetchall()}, await board_column(db, status)
        at, low = {}, None                               # where each card stands; the others never before one that was before them
        for card, n in column:
            if card not in theirs:
                n = guard.made_room.get(card, n)
                n = low = n if low is None else max(low, n)
            at[card] = n
        order = sorted(column, key=lambda c: (at[c[0]], c[0] not in placed))
        first = next((i for i, (card, n) in enumerate(order) if card in placed or at[card] != n), len(order))
        await number_column(db, order, first)


async def _after(db, rep: sync.Report, user: dict, notes: bool = True, guard: Optional[_Guard] = None):
    """What the board's endpoints do besides writing: subtask viewers, the roll-ups (_recompute), summary status,
    notifications (a copy that sends its own notifications — notes=False — is not guessed for)."""
    from .tasks import _members, _sync_subtask_members, _who, close_below, notify, rollup_status
    cards = set()
    for card in {c for c in rep.cards if c}:
        cur = await db.execute("SELECT 1 FROM tasks WHERE id = ?", (card,))
        if await cur.fetchone():
            cards.add(card)
            await _sync_subtask_members(db, card)
    derived = await _recompute(db, guard, rep) if guard else set()
    for card in cards | derived:
        # as the board's own routes: only when subtasks or collaborators changed and the copy did not send the
        # card's status itself (it ran the same roll-up, or set it by hand), so a status set by hand stays;
        # a status the copy's own roll-up worked out is worked out here instead
        if (card in rep.rollup and card not in rep.own_status) or card in derived:
            await rollup_status(db, card)
    # what is still open under something closed follows it (as the routes do): a copy of an older version sends only
    # the card's own status, and an item may have been added here while the copy closed the card
    for card in cards | derived:
        cur = await db.execute("SELECT status FROM tasks WHERE id = ?", (card,))
        r = await cur.fetchone()
        if r:
            await close_below(db, r[0], card)
        cur = await db.execute("""SELECT id, status FROM task_comments WHERE task_id = ? AND is_task = 1 AND status IN ('complete', 'canceled')
                                  AND id IN (SELECT task_parent_id FROM task_comments WHERE task_id = ? AND is_task = 1
                                             AND COALESCE(status, 'new') NOT IN ('complete', 'canceled'))""", (card, card))
        for i, st in await cur.fetchall():
            await close_below(db, st, card, i)
    if guard:
        await _unspawn(db, guard, rep)
        await _settle(db, guard)
    if not notes:
        return
    for table, uid, rowid in rep.inserted:
        if table == "task_comments":
            cur = await db.execute("""SELECT c.body, c.task_id, t.title, t.owner_id FROM task_comments c
                                      JOIN tasks t ON t.id = c.task_id WHERE c.rowid = ?""", (rowid,))
            c = await cur.fetchone()
            if c:
                people = await _members(db, c["task_id"], "assignee") | await _members(db, c["task_id"], "mention") | {c["owner_id"]}
                await notify(db, people, c["task_id"], user, "comment", f"{_who(user)} 在「{c['title']}」留言：{richtext.excerpt(c['body'], 60)}")
        elif table == "task_members":
            cur = await db.execute("""SELECT m.user_id, m.role, m.task_id, t.title FROM task_members m
                                      JOIN tasks t ON t.id = m.task_id WHERE m.rowid = ?""", (rowid,))
            m = await cur.fetchone()
            if m and m["role"] == "assignee":
                await notify(db, [m["user_id"]], m["task_id"], user, "assigned", f"{_who(user)} 把「{m['title']}」指派給你")
            elif m and m["role"] == "mention":
                await notify(db, [m["user_id"]], m["task_id"], user, "mention", f"{_who(user)} 在「{m['title']}」提到你")


# ------------------------------------------------------------------ push / pull (server)
@router.post("/push")
async def push(request: Request):
    _server_only()
    user = _signed_in(request)
    payload = await _json(request)
    db = await get_db()
    try:
        async def staged(uid):
            cur = await db.execute("SELECT stored, mime, kind, size FROM sync_blobs WHERE uid = ?", (uid,))
            r = await cur.fetchone()
            return tuple(r) if r else None
        if isinstance(payload.get("users"), dict):
            await _known_accounts(db, list(payload["users"]))
        rewritten: set = set()
        guard = _guard(db, user, rewritten)
        rep = await sync.merge(db, payload, server=True, guard=guard, blob_for=staged)
        for table, uid, _ in rep.inserted:
            if table == "task_images":
                await db.execute("DELETE FROM sync_blobs WHERE uid = ?", (uid,))
        notes = payload.get("notes")
        await _after(db, rep, user, notes=not isinstance(notes, dict), guard=guard)
        refused = {(t, u) for t, u, _ in rep.rejected}
        for t, u, f in rewritten - {(t, u, f) for t, u, f in rewritten if (t, u) in refused}:
            # kept differently from what the copy sent (a link removed, cut to length, a value the roll-ups work
            # out here): a newer clock here, so the copy takes what the server holds (it holds the clock it sent)
            await db.execute(f"""UPDATE sync_clock SET ts = max({sync.NOW}, strftime('%Y-%m-%dT%H:%M:%f', ts, '+0.001 seconds')),
                                  dev = {sync.DEV}, seq = ? WHERE tbl = ? AND uid = ? AND field = ?""",
                             (await sync.next_seq(db), t, u, f))
        if isinstance(notes, dict):
            await _notes_in(db, notes, user, guard.left)
        await db.commit()
        img.remove(rep.files_removed)

        # tell the copy what we hold where we refused its change or know a later value
        ids = sync.Ids(db, server=True)
        rows, tombs, force, reasons = [], [], [], {}
        back: dict = {}
        for table, uid, why in rep.rejected:
            force.append(uid)
            reasons[uid] = why
            back.setdefault(table, set()).add(uid)
        for table, uid in rep.stale:
            back.setdefault(table, set()).add(uid)
        for table, uids in back.items():
            got = await sync.export_by_uid(db, table, list(uids), ids)
            rows += got
            have = {r["uid"] for r in got}
            for uid in uids - have:
                if uid in reasons:                       # refused new row: the copy removes it
                    tombs.append({"t": table, "uid": uid, "ts": "", "dev": ""})
            if table == "tasks":                        # a refused deletion: the whole card comes back
                refused = [r for r in got if r["uid"] in reasons]
                if refused:
                    cur = await db.execute(f"SELECT id FROM tasks WHERE uid IN ({','.join('?' * len(refused))})",
                                           [r["uid"] for r in refused])
                    card_ids = [r[0] for r in await cur.fetchall()]
                    extra = await sync.export_cards(db, card_ids, ids)
                    for r in extra:
                        if r["t"] != "tasks":
                            rows.append(r)
                            force.append(r["uid"])
        # only what this account may see goes back (a made-up uid must not reveal anything)
        from .tasks import _visible_sql
        where, args = _visible_sql(user)
        cur = await db.execute(f"SELECT t.uid FROM tasks t WHERE {where}", args)
        vis = {r[0] for r in await cur.fetchall()}
        shown = [r for r in rows if (r["v"].get("owner_id") in (None, user["username"]) if r["t"] == "nodes"
                                     else (r["uid"] if r["t"] == "tasks" else r["v"].get("task_id")) in vis)]
        for r in rows:
            if r not in shown and r["uid"] in reasons:
                tombs.append({"t": r["t"], "uid": r["uid"], "ts": "", "dev": ""})
        rows = shown
        for table, uid in rep.dropped:                  # deleted here after the copy's edit
            cur = await db.execute("SELECT ts, dev FROM sync_tomb WHERE tbl = ? AND uid = ?", (table, uid))
            t = await cur.fetchone()
            if t:
                tombs.append({"t": table, "uid": uid, "ts": t[0], "dev": t[1]})
        # records of changes that were not taken (or that the server made itself) go without a reason: the copy
        # removes them and shows the refusal of the change itself
        quiet = [u for u in reasons if u in guard.quiet]
        for u in quiet:
            reasons.pop(u)
        return {"applied": rep.applied, "rows": rows, "tombs": tombs, "force": force, "reasons": reasons, "quiet": quiet,
                "deferred": [[t, u] for t, u in rep.deferred], "users": await sync.people_of(db, rows), "now": _now_ms()}
    finally:
        await db.close()


async def _directory(db) -> dict:
    """Active accounts, so a standalone copy can show names and assign or @mention anyone while offline."""
    cur = await db.execute("""SELECT u.username, u.display_name, u.email, u.department, m.username FROM users u
                              LEFT JOIN users m ON m.id = u.manager_id
                              WHERE u.active = 1 AND u.source IN ('ldap', 'entra', 'demo') ORDER BY u.id LIMIT 5000""")
    return {r[0]: {"display_name": r[1], "email": r[2], "department": r[3], "manager": r[4], "directory": True}
            for r in await cur.fetchall()}


@router.get("/people")
async def people_search(request: Request, q: str = ""):
    """The same people search as the board's pickers (known accounts, then AD) for a linked copy."""
    _server_only()
    user = _signed_in(request)
    from .auth import people
    return [{k: p.get(k) for k in ("username", "display_name", "department", "relation")} for p in await people(q, user)]


@router.get("/mailbook")
async def mail_search(request: Request, q: str = ""):
    """The weekly mail's address search for a linked copy."""
    _server_only()
    from .weekly import find_mail
    return await find_mail(_signed_in(request), q)


@router.get("/pm-waiting")
async def pm_waiting(request: Request):
    """The projects from before there were PMs, for a board administrator on a linked copy (project_people.py)."""
    _server_only()
    from .project_people import may_answer, waiting_list
    may_answer(_signed_in(request))
    db = await get_db()
    try:
        return await waiting_list(db)
    finally:
        await db.close()


@router.post("/pm-waiting")
async def pm_answer(request: Request):
    _server_only()
    from .project_people import answer_waiting, may_answer
    user = may_answer(_signed_in(request))
    body = await _json(request)
    db = await get_db()
    try:
        cur = await db.execute("SELECT id, uid FROM tasks WHERE kind = 'project'")
        ids = {r["uid"]: r["id"] for r in await cur.fetchall()}
        pick = lambda k: [ids[u] for u in (body.get(k) or [])[:2000] if isinstance(u, str) and u in ids]
        return await answer_waiting(db, user, pick("yes"), pick("no"))
    finally:
        await db.close()


@router.post("/pull")
async def pull(request: Request):
    _server_only()
    from .tasks import _visible_sql
    user = _signed_in(request)
    body = await _json(request)
    since = body.get("since") if isinstance(body.get("since"), int) else 0
    want = [u for u in (body.get("want") or []) if isinstance(u, str)][:2000]
    nodes_have = body.get("nodes_have")                 # public links this copy holds (newer copies send it)
    db = await get_db()
    try:
        seq = await sync.current_seq(db)
        # public links: only what this account may see (app/node_access.py)
        from ..node_access import hidden_ids
        hidden = await hidden_ids(db, user)
        cur = await db.execute("SELECT id, uid, parent_id FROM nodes WHERE owner_id IS NULL AND uid IS NOT NULL")
        pub = {r[1]: (r[0], r[2]) for r in await cur.fetchall()}
        pub_visible = [u for u, (i, _) in pub.items() if i not in hidden]
        pub_hidden = {u for u, (i, _) in pub.items() if i in hidden}
        where, args = _visible_sql(user)
        cur = await db.execute(f"SELECT t.id, t.uid FROM tasks t WHERE {where}", args)
        vis = {r[1]: r[0] for r in await cur.fetchall() if r[1]}
        ids = sync.Ids(db, server=True)
        rows, tombs = [], []
        if since <= 0:
            rows = await sync.export_cards(db, list(vis.values()), ids)
            rows += [r for r in await sync.export_rows(db, "nodes", "(owner_id IS NULL OR owner_id = ?)", (user["id"],), ids)
                     if r["uid"] not in pub_hidden]
        else:
            cur = await db.execute("SELECT DISTINCT tbl, uid FROM sync_clock WHERE seq > ?", (since,))
            changed: dict = {}
            for t, u in await cur.fetchall():
                if t in sync.TABLES:
                    changed.setdefault(t, []).append(u)
            for table in sync.ORDER:
                for r in await sync.export_by_uid(db, table, changed.get(table, []), ids):
                    if table == "nodes":
                        if r["v"].get("owner_id") in (None, user["username"]) and r["uid"] not in pub_hidden:
                            rows.append(r)
                        continue
                    card = r["uid"] if table == "tasks" else r["v"].get("task_id")
                    if card in vis:
                        rows.append(r)
            wanted = [vis[u] for u in want if u in vis]
            if wanted:
                have = {(r["t"], r["uid"]) for r in rows}
                rows += [r for r in await sync.export_cards(db, wanted, ids) if (r["t"], r["uid"]) not in have]
            if isinstance(nodes_have, list):            # newly visible (a folder opened to this person): the whole subtree
                have = set(u for u in nodes_have if isinstance(u, str)) | {r["uid"] for r in rows if r["t"] == "nodes"}
                gaps = [u for u in pub_visible if u not in have]
                if gaps:
                    by_id = {i: p for i, p in pub.values()}

                    def depth(u):
                        d, p = 0, pub[u][1]
                        while p is not None and d < 64:
                            d, p = d + 1, by_id.get(p)
                        return d
                    rows += await sync.export_by_uid(db, "nodes", sorted(gaps, key=depth), ids)
            cur = await db.execute("SELECT tbl, uid, ts, dev FROM sync_tomb WHERE seq > ?", (since,))
            tombs = [{"t": r[0], "uid": r[1], "ts": r[2], "dev": r[3]} for r in await cur.fetchall()]
        people = await _directory(db)
        people.update(await sync.people_of(db, rows))
        cur = await db.execute("SELECT * FROM users WHERE id = ?", (user["id"],))
        me = public_user(await cur.fetchone())
        me["supervisor"] = user.get("supervisor")
        if isinstance(user.get("scope_expanded"), list):     # 組織架構: with the departments under them
            me["scope_departments"] = user["scope_expanded"]
        if me.get("manager_id"):
            cur = await db.execute("SELECT username FROM users WHERE id = ?", (me["manager_id"],))
            m = await cur.fetchone()
            me["manager_username"] = m[0] if m else None
        team = list(user.get("team") or [])
        if team:
            cur = await db.execute(f"SELECT username FROM users WHERE id IN ({','.join('?' * len(team))})", team)
            me["team_usernames"] = [r[0] for r in await cur.fetchall()]
        from .settings import read_settings
        site = await read_settings(db)
        board = {k: site.get(k) for k in BOARD_SETTINGS}
        notes = await _notes_out(db, user)
        from ..database import ACTIVITY_SINCE
        cur = await db.execute("SELECT value FROM settings WHERE key = ?", (ACTIVITY_SINCE,))
        since_row = await cur.fetchone()
        # existing projects whose creator may not name a PM yet (app/pm.py): the copy must not offer it either
        cur = await db.execute("SELECT t.uid, t.id, t.owner_id, a.state FROM project_pm_ask a JOIN tasks t ON t.id = a.task_id")
        ask = {r[0]: r[3] for r in await cur.fetchall() if r[0] in vis and (r[2] != user["id"] or await pm.waits(db, r[1], user))}
        cur = await db.execute("SELECT t.uid, p.uid FROM tasks t JOIN tasks p ON p.id = t.project_id")
        belongs = {r[0]: r[1] for r in await cur.fetchall() if r[0] in vis and r[1] in vis}
        await db.commit()
        out = {"rows": rows, "tombs": tombs, "visible": list(vis), "nodes_visible": pub_visible, "seq": seq, "users": people, "me": me, "now": _now_ms(),
               "settings": board, "notes": notes, "activity_since": since_row[0] if since_row else None, "pm_ask": list(ask), "pm_no": [u for u, state in ask.items() if state == "no"],
               "belongs": belongs}
        net = _net_of(request)
        if net:
            out["net"] = net                            # lan | vpn: the copy's 自動 download speed follows it
        return out
    finally:
        await db.close()


def _net_of(request: Request):
    """The copy's address against 後台 → 單機版內網／VPN 網段: 'lan', 'vpn', or None (not in a list: the copy decides)."""
    from .. import netkind, sysconfig
    n = sysconfig.sync_nets()
    if not n.lan and not n.vpn:
        return None
    return netkind.server_says(client_ip(request), n.lan, n.vpn)


# ------------------------------------------------------------------ attachments (server)
@router.put("/blob/{uid}")
async def put_blob(uid: str, request: Request, name: str = ""):
    _server_only()
    _signed_in(request)
    if not uid.isalnum() or len(uid) > 64:
        raise HTTPException(status_code=400, detail="編號錯誤")
    data = await request.body()
    if not data or len(data) > img.MAX_FILE_BYTES:
        raise HTTPException(status_code=413, detail="檔案太大")
    db = await get_db()
    try:
        cur = await db.execute("SELECT 1 FROM task_images WHERE uid = ? UNION ALL SELECT 1 FROM sync_blobs WHERE uid = ?", (uid, uid))
        if await cur.fetchone():
            return {"success": True, "known": True}
        try:
            stored, mime, kind = img.store(data, name)
        except ValueError as e:
            raise HTTPException(status_code=400, detail=str(e))
        await db.execute("INSERT INTO sync_blobs (uid, stored, mime, kind, size) VALUES (?, ?, ?, ?, ?)",
                         (uid, stored, mime, kind, len(data)))
        await db.commit()
        return {"success": True}
    finally:
        await db.close()


@router.put("/icon/{name}")
async def put_icon(name: str, request: Request):
    """An icon file used by a personal link (kept if one with that name already exists)."""
    _server_only()
    _signed_in(request)
    from ..config import MAX_ICON_BYTES
    from .search import safe_icon_path
    dest = safe_icon_path(name)
    if dest.exists():
        return {"success": True, "known": True}
    data = await request.body()
    if not data or len(data) > MAX_ICON_BYTES:
        raise HTTPException(status_code=413, detail="圖示太大")
    dest.parent.mkdir(parents=True, exist_ok=True)
    dest.write_bytes(data)
    return {"success": True}


# A standalone copy fetches big files in parts (Range: bytes=a-b, resumed after a dropped VPN tunnel). The stored
# file never changes (another upload is another random name), so that name and the size are a strong validator:
# ETag / If-Range. X-Blob-SHA256 lets the copy check the joined parts. Without Range: the whole file (older copies).
BLOB_CHUNK = 64 * 1024
_SHA: dict = {}                     # (stored, size, mtime) → sha256 (a file is hashed once, not once per part)
_RANGE = re.compile(r"^\s*bytes\s*=\s*(\d*)\s*-\s*(\d*)\s*$", re.I)


def _blob_sha(p, key) -> str:
    got = _SHA.get(key)
    if got:
        return got
    h = hashlib.sha256()
    with open(p, "rb") as f:
        for block in iter(lambda: f.read(1024 * 1024), b""):
            h.update(block)
    try:                                    # (threads: another request may trim the cache at the same moment)
        while len(_SHA) >= 256:
            _SHA.pop(next(iter(_SHA)), None)
    except (RuntimeError, StopIteration):
        pass
    _SHA[key] = h.hexdigest()
    return h.hexdigest()


def blob_range(header: Optional[str], size: int):
    """One byte range of a Range header → (start, end) inclusive; None = send the whole file (no Range, several
    ranges or one that cannot be read: RFC 9110 lets a server ignore it); 'unsatisfiable' → 416."""
    if not header:
        return None
    m = _RANGE.match(header)
    if not m or (not m.group(1) and not m.group(2)):
        return None
    if m.group(1):
        start = int(m.group(1))
        end = min(int(m.group(2)), size - 1) if m.group(2) else size - 1
        if m.group(2) and int(m.group(2)) < start:
            return None
        if start >= size:
            return "unsatisfiable"
        return start, end
    n = int(m.group(2))                       # bytes=-n: the last n bytes
    if n == 0 or size == 0:
        return "unsatisfiable"
    return max(0, size - n), size - 1


def _blob_body(p, start: int, length: int):
    with open(p, "rb") as f:
        f.seek(start)
        while length > 0:
            block = f.read(min(BLOB_CHUNK, length))
            if not block:
                return
            length -= len(block)
            yield block


@router.get("/blob/{uid}")
async def get_blob(uid: str, request: Request):
    _server_only()
    from fastapi.concurrency import run_in_threadpool
    from fastapi.responses import Response, StreamingResponse
    from .tasks import _visible_sql
    user = _signed_in(request)
    db = await get_db()
    try:
        where, args = _visible_sql(user)
        cur = await db.execute(f"""SELECT i.stored, i.mime, i.name FROM task_images i JOIN tasks t ON t.id = i.task_id
                                   WHERE i.uid = ? AND {where}""", (uid, *args))
        r = await cur.fetchone()
    finally:
        await db.close()
    p = img.path(r["stored"]) if r else None
    if not p or not p.is_file():
        raise HTTPException(status_code=404, detail="找不到檔案")
    st = p.stat()
    size = st.st_size
    etag = f'"{r["stored"].partition(".")[0]}-{size:x}"'
    headers = {"Accept-Ranges": "bytes", "ETag": etag, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff",
               "X-Blob-Size": str(size),
               "X-Blob-SHA256": await run_in_threadpool(_blob_sha, p, (r["stored"], size, st.st_mtime_ns))}
    rng = blob_range(request.headers.get("range"), size)
    if_range = (request.headers.get("if-range") or "").strip()
    if rng is not None and if_range and if_range != etag:     # the copy holds the start of another file: send it whole
        rng = None
    if rng == "unsatisfiable":
        return Response(status_code=416, headers={**headers, "Content-Range": f"bytes */{size}"})
    start, end = rng if rng else (0, size - 1)
    length = max(0, end - start + 1)
    headers["Content-Length"] = str(length)
    if rng:
        headers["Content-Range"] = f"bytes {start}-{end}/{size}"
    return StreamingResponse(_blob_body(p, start, length), status_code=206 if rng else 200, media_type=r["mime"], headers=headers)


# ------------------------------------------------------------------ standalone copy
def _client_only():
    if C.AUTH:
        raise HTTPException(status_code=404, detail="伺服器版不需要連線到其他伺服器")


class ConnectIn(BaseModel):
    server: str = Field(..., max_length=300)
    username: str = Field(..., max_length=120)
    password: str = Field(..., max_length=500)
    verify: bool = True


class ResolveIn(BaseModel):
    id: int
    keep: str


@router.get("/client")
async def client_status():
    from .. import syncclient
    if C.AUTH:
        return {"available": False}
    return await syncclient.status()


@router.post("/client/connect")
async def client_connect(body: ConnectIn):
    _client_only()
    from .. import syncclient
    await syncclient.connect(body.server, body.username, body.password, body.verify)
    return await syncclient.status()


class BrowserConnectIn(BaseModel):
    server: str
    verify: bool = True


@router.post("/client/connect/start")
async def client_connect_start(body: BrowserConnectIn):
    """Link by approving in a browser (Microsoft account, or any sign-in): → {code, url} to open."""
    _client_only()
    from .. import syncclient
    return await syncclient.connect_browser_start(body.server, body.verify)


@router.post("/client/connect/poll")
async def client_connect_poll():
    _client_only()
    from .. import syncclient
    res = await syncclient.connect_browser_poll()
    return res if res.get("pending") else {"pending": False, **(await syncclient.status())}


@router.post("/client/now")
async def client_now():
    _client_only()
    from .. import syncclient
    await syncclient.sync_now()
    return await syncclient.status()


@router.post("/client/update")
async def client_update():
    """Check the server's version now (and update to it when it differs)."""
    _client_only()
    from .. import syncclient
    await syncclient.update_now()
    return await syncclient.status()


@router.post("/client/disconnect")
async def client_disconnect():
    _client_only()
    from .. import syncclient
    await syncclient.disconnect()
    return await syncclient.status()


@router.get("/client/log")
async def client_log(limit: int = 200):
    _client_only()
    from .. import syncclient
    return await syncclient.log(min(max(limit, 1), 500))


class RateIn(BaseModel):
    rate: str = Field(..., max_length=10)


@router.post("/client/rate")
async def client_rate(body: RateIn):
    """The attachment speed cap of this copy (auto | 1m | 512k | off)."""
    _client_only()
    from .. import syncclient
    await syncclient.set_blob_rate(body.rate)
    return await syncclient.status()


@router.get("/client/file/{image_id}")
async def client_file(image_id: int):
    """An attachment of this copy: here, waiting for its turn (N of M), being fetched, or failed (retried when)."""
    _client_only()
    from .. import syncfiles
    res = await syncfiles.about(image_id)
    if res is None:
        raise HTTPException(status_code=404, detail="找不到這個附件")
    return res


@router.post("/client/file/{image_id}/now")
async def client_file_now(image_id: int):
    """「立即下載」: fetch this attachment first, now."""
    _client_only()
    from .. import syncfiles
    res = await syncfiles.now(image_id)
    if res is None:
        raise HTTPException(status_code=404, detail="找不到這個附件")
    return res


@router.post("/client/resolve")
async def client_resolve(body: ResolveIn):
    _client_only()
    from .. import syncclient
    if body.keep not in ("mine", "theirs"):
        raise HTTPException(status_code=400, detail="請選擇保留哪一個版本")
    await syncclient.resolve(body.id, body.keep)
    return {"success": True}
