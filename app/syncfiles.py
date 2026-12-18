"""
Standalone copy: attachment files to and from the server, gently.

A file sent over a VPN at full speed (FortiClient SSL VPN to a FortiGate …) can fill the tunnel until the VPN
drops it; a download that then starts again from byte 0 each time the tunnel is back knocks it down again, and
while it failed, nothing else synced. So:

  - Files come down in the background, one at a time, never as part of a sync cycle: cards, comments and the
    copy's own changes keep syncing while a file waits. The queue is fed by each sync (rows whose file is not
    here yet: task_images.stored = '') and, at start, by every such row left from before.
  - In parts of PART bytes (GET /api/sync/blob/{uid} with Range) into <data>/attachments-incoming/<uid>.part,
    resumed from what already arrived after any failure (If-Range with the server's ETag: a file that changed
    starts over); the size and the SHA-256 the server gives are checked before the file is stored.
    A file of at most one part goes in one plain request, as before.
  - Paced: one speed cap for attachment traffic of this copy, both ways (RATES; 自動 = 2 MB/s ≈ 16 Mbit/s,
    well under what an SSL VPN tunnel carries — and no cap on the office network: app/netkind.py tells lan / vpn /
    unknown, only lan lifts it), small socket buffers so the cap holds on the wire too, and a pause between parts
    (both only while capped). A transfer cut midway (download or upload) halves the cap (down to FLOOR); a run of good
    parts, or CALM without a cut, raises it back one step at a time.
  - A file that fails waits before it is tried again: 30 s, 1, 2, 4 … up to 30 minutes (5 s when the attempt
    still moved the download forward). While the server cannot be reached the queue waits for the sync loop to
    reach it again; it never probes the server by itself, and a request that got no answer at all holds the whole
    queue for WAIT_FIRST (the next file is not tried right after). 「立即下載」 puts a file first and tries it at once.
  - A server from before parts (no Range) sends the whole file: taken the same way, paced, from the start.

Uploads (PUT /api/sync/blob/{uid}) stay one request with the whole file, as the server expects; the body is
written in chunks at the same cap.
"""
import asyncio
import hashlib
import http.client
import json
import re
import socket
import ssl
import threading
import time
import urllib.error
import urllib.request
from pathlib import Path
from typing import Optional

from . import config as C
from . import images as img
from . import sync
from .database import get_db

MB = 1024 * 1024
PART = 1 * MB                     # bytes per request
CHUNK = 16 * 1024                 # read / write unit (the pacer's step)
PAUSE = 0.25                      # seconds between parts (while capped)
TIMEOUT = 30                      # seconds without a byte before a request counts as failed
SOCK_BUF = 128 * 1024             # socket buffers while capped: the cap holds on the wire, not only in this program
RATES = {"auto": 2 * MB, "1m": 1 * MB, "512k": 512 * 1024, "off": None}
FLOOR = 128 * 1024                # the cap never steps down below this
UNCAPPED_STEP = 8 * MB            # 不限速: after a failure the cap starts here (halved: 4 MB/s)
GOOD_PARTS = 8                    # parts in a row without a failure before the cap goes up again
WAIT_FIRST, WAIT_MAX, WAIT_MOVED = 30.0, 1800.0, 5.0
MOVED = 64 * 1024                 # an attempt that added this much to the download counts as progress
LOG_SIZE = PART                   # finished downloads at least this big (or that failed before) go to 同步紀錄

_jobs: dict = {}                  # uid → job (see _job)
_seq = [0]
_active: dict = {"uid": None}
_wake: Optional[asyncio.Event] = None
_pace = {"choice": "auto", "cap": RATES["auto"], "good": 0, "cut": 0.0, "net": "unknown"}
_scanned = {"at": 0.0}
_hold = {"until": 0.0}            # the server could not be reached at all: the whole queue waits (not file after file)
_tasks: set = set()               # background rescans (a reference, so they are not collected half way)
CALM = 300.0                      # no cut for this long: the cap goes up one step (×1.5) even without parts going through


def _dir() -> Path:
    d = C.DATA_DIR / "attachments-incoming"
    d.mkdir(parents=True, exist_ok=True)
    return d


def _ok_uid(uid) -> bool:
    return isinstance(uid, str) and 0 < len(uid) <= 64 and uid.isascii() and uid.isalnum()


def _part(uid: str) -> Path:
    return _dir() / f"{uid}.part"


def _meta_path(uid: str) -> Path:
    return _dir() / f"{uid}.json"


def _meta(uid: str) -> dict:
    try:
        m = json.loads(_meta_path(uid).read_text(encoding="utf-8"))
        return m if isinstance(m, dict) else {}
    except (OSError, ValueError):
        return {}


def _save_meta(uid: str, m: dict):
    _meta_path(uid).write_text(json.dumps(m), encoding="utf-8")


def _size(p: Path) -> int:
    try:
        return p.stat().st_size
    except OSError:
        return 0


def _forget_part(uid: str):
    for p in (_part(uid), _meta_path(uid)):
        try:
            p.unlink(missing_ok=True)
        except OSError:                   # Windows: held open by an antivirus scan …; rescan removes it later
            pass


# ------------------------------------------------------------------ speed cap
def base() -> Optional[float]:
    """The cap before any step down: the choice's rate; 自動 on the office network (app/netkind.py: lan) has none."""
    if _pace["choice"] == "auto" and _pace["net"] == "lan":
        return None
    return RATES[_pace["choice"]]


def set_choice(choice: str):
    if choice not in RATES:
        choice = "auto"
    _pace.update(choice=choice, good=0, cut=0.0)
    _pace["cap"] = base()


def set_net(kind: str) -> bool:
    """The network changed (lan | vpn | unknown): 自動 switches its cap at once (a part being fetched just goes on, at
    the new pace). A manual choice keeps its own. → True when it changed."""
    if kind not in ("lan", "vpn", "unknown") or kind == _pace["net"]:
        return False
    before = base()
    _pace["net"] = kind
    if _pace["choice"] == "auto" and base() != before:   # (vpn ↔ unknown: the same 2 MB/s; a step down learned stays)
        _pace.update(cap=base(), good=0, cut=0.0)
    return True


def cap() -> Optional[float]:
    _calm()
    return _pace["cap"]


def _slower():
    c = _pace["cap"] or UNCAPPED_STEP
    _pace.update(cap=max(FLOOR, c / 2), good=0, cut=time.monotonic())


def _step_up():
    top = base()
    c = _pace["cap"] * 1.5
    _pace["cap"] = None if top is None and c >= UNCAPPED_STEP else min(c, top) if top else c


def _faster():
    _pace["good"] += 1
    if _pace["good"] < GOOD_PARTS or _pace["cap"] is None:
        return
    _pace["good"] = 0
    _step_up()


def _calm():
    """A stepped-down cap also goes back up with time (one step per CALM without a cut), so one bad VPN moment does
    not keep uploads (inside the sync cycle) and later downloads at the floor all day."""
    if _pace["cap"] is not None and _pace["cut"] and time.monotonic() - _pace["cut"] >= CALM:
        _pace["cut"] = time.monotonic() if _pace["cap"] * 1.5 < (base() or UNCAPPED_STEP) else 0.0
        _step_up()


def upload_failed():
    """A paced upload cut short (app/syncclient._http): the same step down as a download cut mid-file."""
    _slower()


class _Pacer:
    """Shared by downloads and uploads: n bytes may move only once the cap allows (no saved-up bursts)."""

    def __init__(self):
        self.lock = threading.Lock()
        self.t = 0.0

    def take(self, n: int):
        rate = cap()
        if not rate:
            return
        with self.lock:
            now = time.monotonic()
            self.t = max(now, self.t) + n / rate
            wait = self.t - now
        if wait > 0:
            time.sleep(wait)


PACER = _Pacer()


def _sockets(buf: int):
    """socket.create_connection with small send / receive buffers set before connecting."""
    def create(address, timeout=socket._GLOBAL_DEFAULT_TIMEOUT, source_address=None, *args, **kwargs):
        host, port = address
        err = None
        for af, kind, proto, _, sa in socket.getaddrinfo(host, port, 0, socket.SOCK_STREAM):
            s = None
            try:
                s = socket.socket(af, kind, proto)
                s.setsockopt(socket.SOL_SOCKET, socket.SO_RCVBUF, buf)
                s.setsockopt(socket.SOL_SOCKET, socket.SO_SNDBUF, buf)
                if timeout is not socket._GLOBAL_DEFAULT_TIMEOUT:
                    s.settimeout(timeout)
                if source_address:
                    s.bind(source_address)
                s.connect(sa)
                return s
            except OSError as e:
                err = e
                if s is not None:
                    s.close()
        raise err or OSError("getaddrinfo returned no address")
    return create


class _SmallHTTP(http.client.HTTPConnection):
    def __init__(self, *a, **k):
        super().__init__(*a, **k)
        self._create_connection = _sockets(SOCK_BUF)


class _SmallHTTPS(http.client.HTTPSConnection):
    def __init__(self, *a, **k):
        super().__init__(*a, **k)
        self._create_connection = _sockets(SOCK_BUF)


class _SmallHTTPHandler(urllib.request.HTTPHandler):
    def http_open(self, req):
        return self.do_open(_SmallHTTP, req)


class _SmallHTTPSHandler(urllib.request.HTTPSHandler):
    def https_open(self, req):
        return self.do_open(_SmallHTTPS, req, context=self._context)


def _opener(cfg: dict):
    from .syncclient import _ssl
    if cap() is None:
        return urllib.request.build_opener(urllib.request.HTTPSHandler(context=_ssl(cfg)))
    return urllib.request.build_opener(_SmallHTTPHandler(), _SmallHTTPSHandler(context=_ssl(cfg)))   # proxies as urlopen


def open_paced(cfg: dict, req: urllib.request.Request, raw: bytes, timeout: float):
    """An upload: the same single request, its body written CHUNK by CHUNK at the cap."""
    def body():
        for i in range(0, len(raw), CHUNK):
            block = raw[i:i + CHUNK]
            PACER.take(len(block))
            req.sent += len(block)            # (a cut after bytes went out steps the cap down: syncclient._http)
            yield block
    req.sent = 0
    req.data = body()
    req.add_header("Content-Length", str(len(raw)))
    return _opener(cfg).open(req, timeout=timeout)


# ------------------------------------------------------------------ errors: short reasons for people and IT
class FileError(Exception):
    def __init__(self, reason: str, status: int = 0):
        super().__init__(reason)
        self.reason, self.status = reason, status
        self.mid = False                  # cut while bytes were flowing (the kind of failure a slower pace can help)


def _short(e: BaseException) -> FileError:
    if isinstance(e, FileError):
        return e
    from .syncclient import SyncError, _fail
    if isinstance(e, urllib.error.HTTPError):
        if e.code == 404:
            return FileError("伺服器上找不到這個檔案", 404)
        if e.code == 416:
            return FileError("伺服器的檔案已變更", 416)
        return FileError(str(_fail(e, {"token": "x"})), e.code)
    if isinstance(e, SyncError):
        return FileError(str(e), e.status)
    if isinstance(e, urllib.error.URLError) and isinstance(e.reason, BaseException):
        e = e.reason
    if isinstance(e, (socket.timeout, TimeoutError)):
        return FileError("連線逾時（30 秒沒有收到資料）")
    if isinstance(e, ConnectionRefusedError):
        return FileError("伺服器拒絕連線")
    if isinstance(e, socket.gaierror):
        return FileError("找不到伺服器（DNS）")
    if isinstance(e, (ConnectionResetError, ConnectionAbortedError, BrokenPipeError, http.client.RemoteDisconnected,
                      http.client.IncompleteRead, ssl.SSLEOFError, ssl.SSLZeroReturnError)):
        return FileError("連線被中斷")
    if isinstance(e, ssl.SSLError):
        return FileError("無法驗證伺服器憑證")
    if isinstance(e, OSError):
        return FileError(f"網路錯誤（{e.strerror or type(e).__name__}）")
    return FileError(f"下載失敗（{type(e).__name__}）")


# ------------------------------------------------------------------ one request (in a worker thread)
_CR = re.compile(r"^\s*bytes\s+(\d+)-(\d+)/(\d+)\s*$", re.I)


def _get(cfg: dict, uid: str, have: int, want: Optional[int], etag: Optional[str], job: dict) -> dict:
    """GET the file, or bytes have … have+want-1 of it (want None: the whole file, no Range).
    Appends to the .part file as bytes arrive, so a cut keeps what came. → {status, etag, sha, total}."""
    from .syncclient import _request
    headers = {}
    if want:
        headers["Range"] = f"bytes={have}-{have + want - 1}"
        if etag and have:
            headers["If-Range"] = etag
    req = _request(cfg, "GET", f"/api/sync/blob/{uid}", headers=headers)
    try:
        res = _opener(cfg).open(req, timeout=TIMEOUT)
    except Exception as e:  # noqa: BLE001 — every failure becomes a short reason
        raise _short(e)
    with res:
        h = res.headers
        out = {"status": res.status, "etag": h.get("ETag"), "sha": (h.get("X-Blob-SHA256") or "").lower() or None}
        length = int(h["Content-Length"]) if (h.get("Content-Length") or "").isdigit() else None
        if res.status == 206:
            m = _CR.match(h.get("Content-Range") or "")
            if not m or int(m.group(1)) != have:
                raise FileError("伺服器回應的範圍不正確", 416)      # (416: what is here is dropped, the next try starts over)
            if have and etag and out["etag"] and out["etag"] != etag:
                raise FileError("伺服器的檔案已變更", 416)           # a part of another file (If-Range not honoured)
            out["total"] = int(m.group(3))
            mode = "ab"
        elif res.status == 200:
            out["total"] = length                 # the whole file (a server from before parts, or a changed file)
            mode = "wb"
            have = 0
        else:
            raise FileError(f"伺服器回應 HTTP {res.status}", res.status)
        _save_meta(uid, {"etag": out["etag"], "sha": out["sha"], "total": out["total"]})   # before any byte: a cut keeps them
        got = 0
        with open(_part(uid), mode) as f:
            try:
                while True:
                    block = res.read(CHUNK)
                    if not block:
                        break
                    f.write(block)
                    got += len(block)
                    job["done"] = have + got
                    PACER.take(len(block))
            except Exception as e:  # noqa: BLE001
                err = _short(e)
                err.mid = True
                raise err
        if length is not None and got < length:
            err = FileError("連線被中斷")
            err.mid = True
            raise err
    return out


# ------------------------------------------------------------------ the queue
def _job(uid: str, name: str = "", size=None) -> dict:
    _seq[0] += 1
    return {"uid": uid, "name": name or "", "size": size, "done": _size(_part(uid)), "state": "queued", "order": _seq[0],
            "fails": 0, "tries": 0, "retry_at": 0.0, "error": None, "logged": False, "ranged": False}


def kick():
    if _wake is not None:
        _wake.set()


def enqueue(uids):
    """Files the last sync found missing (sync.Report.need_blobs)."""
    added = False
    for uid in uids or []:
        if _ok_uid(uid) and uid not in _jobs:
            _jobs[uid] = _job(uid)
            added = True
    if added:
        t = asyncio.get_running_loop().create_task(rescan(force=True))
        _tasks.add(t)
        t.add_done_callback(_tasks.discard)


async def rescan(force: bool = False):
    """Every row whose file is not here yet is in the queue; files of rows gone (card removed) leave it."""
    if not force and time.time() - _scanned["at"] < 30:
        return
    _scanned["at"] = time.time()
    db = await get_db()
    try:
        cur = await db.execute("SELECT uid, name, size FROM task_images WHERE stored = '' AND uid IS NOT NULL")
        rows = {r[0]: (r[1], r[2]) for r in await cur.fetchall() if _ok_uid(r[0])}
    finally:
        await db.close()
    for uid, (name, size) in rows.items():
        j = _jobs.get(uid)
        if j is None:
            _jobs[uid] = _job(uid, name, size)
        else:
            j["name"], j["size"] = name or j["name"], size if size is not None else j["size"]
    for uid in [u for u in _jobs if u not in rows and u != _active["uid"]]:
        _jobs.pop(uid, None)
        _forget_part(uid)
    try:                                              # parts of files no row wants any more
        for p in _dir().iterdir():
            if p.stem not in rows and p.suffix in (".part", ".json") and p.stem != _active["uid"]:
                p.unlink(missing_ok=True)
    except OSError:
        pass
    kick()


def _queue() -> list:
    """Waiting files in the order they will be fetched (those moved first by 立即下載 lead)."""
    return sorted((j for j in _jobs.values() if j["state"] != "bad"), key=lambda j: j["order"])


def _next() -> Optional[dict]:
    now = time.time()
    if now < _hold["until"]:
        return None
    for j in _queue():
        if j["retry_at"] <= now:
            return j
    return None


def _can_run() -> bool:
    from . import syncclient as sc
    return sc._status.get("online") is True and not sc._update.get("state")


async def startup(choice: Optional[str]):
    global _wake
    _wake = asyncio.Event()
    set_choice(choice or "auto")
    await rescan(force=True)
    return asyncio.create_task(_worker())


async def _worker():
    while True:
        try:
            due = [j["retry_at"] for j in _jobs.values() if j["state"] == "wait"] + ([_hold["until"]] if _hold["until"] else [])
            delay = max(0.5, min([10.0] + [d - time.time() for d in due]))
            try:
                await asyncio.wait_for(_wake.wait(), delay)
            except asyncio.TimeoutError:
                pass
            _wake.clear()
            if not _jobs or not _can_run():
                continue
            from . import syncclient as sc
            db = await get_db()
            try:
                cfg = await sc._cfg(db)
            finally:
                await db.close()
            if not sc._linked(cfg):
                continue
            job = _next()
            if job:
                await _run(cfg, job)
                kick()                                     # the next one, if any
        except asyncio.CancelledError:
            raise
        except Exception:  # noqa: BLE001 — the queue never dies
            await asyncio.sleep(5)


async def _row(uid: str):
    db = await get_db()
    try:
        cur = await db.execute("""SELECT i.name, i.size, t.title FROM task_images i LEFT JOIN tasks t ON t.id = i.task_id
                                  WHERE i.uid = ? AND i.stored = ''""", (uid,))
        return await cur.fetchone()
    finally:
        await db.close()


async def _run(cfg: dict, job: dict):
    uid = job["uid"]
    loop = asyncio.get_running_loop()
    _active["uid"] = uid
    job.update(state="active", ranged=False, error=None)
    job["tries"] += 1
    start = _size(_part(uid))
    try:
        while True:
            row = await _row(uid)
            if row is None:                               # removed meanwhile, or stored by another way
                _jobs.pop(uid, None)
                _forget_part(uid)
                return
            job["name"], job["card"] = row[0] or job["name"], row[2]
            if row[1] is not None:
                job["size"] = row[1]
            meta = _meta(uid)
            have = _size(_part(uid))
            if have and not meta.get("etag"):           # nothing to check what is here against: start over
                _forget_part(uid)
                have, meta = 0, {}
            total = meta.get("total")
            if total is not None and have >= total:
                break
            await _net_moved(cfg)
            whole = have == 0 and job["size"] is not None and job["size"] <= PART
            info = await loop.run_in_executor(None, _get, cfg, uid, have, None if whole else PART, meta.get("etag"), job)
            got = _size(_part(uid))
            meta = {"etag": info["etag"], "sha": info["sha"], "total": info["total"] if info["total"] is not None else got}
            _save_meta(uid, meta)                         # (a 200 without Content-Length: its size is what came)
            job["size"], job["done"] = meta["total"], got
            if info["status"] == 206:
                job["ranged"] = True
            _faster()
            if info["status"] == 200 or got >= meta["total"]:
                break
            if any(j["order"] < job["order"] and j["retry_at"] <= time.time() for j in _queue() if j is not job):
                job["state"] = "queued"                   # 立即下載 on another file: it goes first; this one resumes later
                return
            if _pace["cap"]:
                await asyncio.sleep(PAUSE)                # (不限速 on the office network: no pause either)
        await _finish(job)
    except FileError as e:
        await _failed(job, e, _size(_part(uid)) - start)
    except Exception as e:  # noqa: BLE001
        await _failed(job, _short(e), _size(_part(uid)) - start)
    finally:
        _active["uid"] = None


async def _net_moved(cfg: dict):
    """Before each part: this computer's address towards the server changed (left the office, the VPN came up …)?
    Then the network is judged again at once, not at the next sync cycle (app/netkind.py)."""
    from . import netkind
    from . import syncclient as sc
    try:
        moved = await asyncio.get_running_loop().run_in_executor(None, netkind.quick, cfg["server"])
    except Exception:  # noqa: BLE001
        return
    if moved:
        await sc.check_net(cfg, force=True, apply=False)   # slower at once; no cap only once the server has answered


def _check(uid: str, meta: dict) -> bytes:
    data = _part(uid).read_bytes()
    if meta.get("total") is not None and len(data) != meta["total"]:
        raise FileError("檔案大小不符")
    if meta.get("sha") and hashlib.sha256(data).hexdigest() != meta["sha"]:
        raise FileError("檔案檢查碼不符")
    return data


async def _finish(job: dict):
    uid = job["uid"]
    loop = asyncio.get_running_loop()
    try:
        data = await loop.run_in_executor(None, _check, uid, _meta(uid))
    except FileError:
        _forget_part(uid)                                  # broken: the next try starts over
        raise
    row = await _row(uid)
    if row is None:
        _jobs.pop(uid, None)
        _forget_part(uid)
        return
    try:
        stored, _, _ = await loop.run_in_executor(None, img.store, data, row[0] or "")
    except ValueError as e:                               # the server's file is not one this program accepts
        _forget_part(uid)
        job.update(state="bad", error=str(e))
        await _log(job, "{0}：無法使用（{1}）", job["name"], str(e))
        return
    db = await get_db()
    try:
        await db.execute("INSERT INTO sync_ctx (k) VALUES (1)")
        cur = await db.execute("UPDATE task_images SET stored = ? WHERE uid = ? AND stored = ''", (stored, uid))
        taken = cur.rowcount > 0                           # (one statement: a sync removing the row meanwhile wins)
        await db.execute("DELETE FROM sync_ctx")
        if taken:
            await db.execute("INSERT OR IGNORE INTO sync_sent_blobs (uid) VALUES (?)", (uid,))
            await db.execute(sync.BUMP)                    # open pages show the file now (GET /api/sync/wait)
        await db.commit()
    finally:
        await db.close()
    if not taken:
        img.remove([stored])
    _jobs.pop(uid, None)
    _forget_part(uid)
    if job["logged"] or len(data) >= LOG_SIZE:
        await _log(job, "{0}：已下載（{1}）", job["name"], size_text(len(data)))
    from . import syncclient as sc
    sc._status["rev"] += 1
    sync.poke()


async def _failed(job: dict, e: FileError, moved: int):
    if e.mid:                                             # not when the server could not be reached at all
        _slower()
    if e.status == 416:                                   # what is here does not fit the server's file
        _forget_part(job["uid"])
    job["error"] = e.reason
    if job["ranged"] and moved >= MOVED:                  # still getting somewhere: go on soon
        wait = WAIT_MOVED
    else:
        job["fails"] += 1
        wait = min(WAIT_MAX, WAIT_FIRST * 2 ** (job["fails"] - 1))
    if e.status == 404:
        wait = max(wait, 600.0)
    if (not e.status or e.status in (502, 503, 504)) and not e.mid and not moved:
        _hold["until"] = time.time() + min(wait, WAIT_FIRST)   # no answer at all (refused, DNS, no route, timeout, the
        #                                                        app behind nginx down): the server, not this file — all wait
    job.update(state="wait", retry_at=time.time() + wait, done=_size(_part(job["uid"])))
    at = time.strftime("%H:%M", time.localtime(job["retry_at"]))
    await _log(job, "{0}：下載中斷，已下載 {1}／{2}（{3}），{4} 重試", job["name"] or job["uid"][:8], size_text(job["done"]),
               size_text(job["size"]) if job["size"] is not None else "?", e.reason, at)


def size_text(n) -> str:
    if n is None:
        return "?"
    if n >= MB:
        return f"{n / MB:.1f} MB"
    if n >= 1024:
        return f"{n / 1024:.0f} KB"
    return f"{n} B"


async def _log(job: dict, template: str, *values):
    """One line per file in 同步紀錄 (its latest state), not one per attempt."""
    note = re.sub(r"\{(\d)\}", lambda m: str(values[int(m.group(1))]), template)
    db = await get_db()
    try:
        await db.execute("DELETE FROM sync_log WHERE kind = 'file' AND uid = ?", (job["uid"],))
        await db.execute("INSERT INTO sync_log (kind, tbl, uid, card, note) VALUES ('file', 'task_images', ?, ?, ?)",
                         (job["uid"], job.get("card"), note))
        await db.execute("DELETE FROM sync_log WHERE id < (SELECT MAX(id) - 2000 FROM sync_log)")
        await db.commit()
    finally:
        await db.close()
    job["logged"] = True


# ------------------------------------------------------------------ what the pages show
def _view(j: dict, queue: list) -> dict:
    pos = next((i for i, x in enumerate(queue) if x is j), None)
    return {"state": j["state"], "name": j["name"], "size": j["size"], "done": j["done"], "error": j["error"],
            "retry_at": j["retry_at"] if j["state"] == "wait" else None, "tries": j["tries"],
            "position": pos + 1 if pos is not None else None, "total": len(queue)}


def summary() -> dict:
    queue = _queue()
    active = next((j for j in queue if j["state"] == "active"), None)
    failing = [j for j in queue if j["state"] == "wait"]
    return {"left": len(queue), "active": _view(active, queue) if active else None,
            "failed": len(failing), "bad": sum(1 for j in _jobs.values() if j["state"] == "bad"),
            "next_retry": min((j["retry_at"] for j in failing), default=None),
            "error": failing[0]["error"] if failing else None,
            "rate": _pace["choice"], "cap": cap(), "net": _pace["net"]}


async def _uid_of(image_id: int):
    db = await get_db()
    try:
        cur = await db.execute("SELECT uid, stored, name, size FROM task_images WHERE id = ?", (image_id,))
        return await cur.fetchone()
    finally:
        await db.close()


async def about(image_id: int) -> Optional[dict]:
    """One attachment: here already (done), waiting (its place in the queue), being fetched, or failed (when next)."""
    r = await _uid_of(image_id)
    if not r:
        return None
    from . import syncclient as sc
    base = {"online": sc._status.get("online"), "linked": False}
    db = await get_db()
    try:
        base["linked"] = sc._linked(await sc._cfg(db))
    finally:
        await db.close()
    if r["stored"]:
        return {**base, "state": "done", "name": r["name"], "size": r["size"], "done": r["size"]}
    if r["uid"] not in _jobs:
        await rescan(force=True)
    j = _jobs.get(r["uid"])
    if not j:
        return {**base, "state": "unknown", "name": r["name"], "size": r["size"], "done": 0}
    return {**base, **_view(j, _queue())}


async def now(image_id: int) -> Optional[dict]:
    """「立即下載」: this file first, tried at once (a failed one too)."""
    r = await _uid_of(image_id)
    if not r:
        return None
    if not r["stored"]:
        if r["uid"] not in _jobs:
            await rescan(force=True)
        j = _jobs.get(r["uid"])
        if j:
            j["order"] = min(x["order"] for x in _jobs.values()) - 1
            _hold["until"] = 0.0
            if j["state"] in ("wait", "bad"):
                j.update(state="queued", retry_at=0.0, fails=0)
            kick()
    return await about(image_id)
