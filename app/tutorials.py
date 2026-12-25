"""
教學影片: short how-to videos with a subtitle file, uploaded by an administrator (never part of the program:
the repository holds none). Everything is in one folder, so a backup or a restore cannot separate the list
from the files:

  <data>/tutorials/index.json      the list, in order: id, title, desc, audience, source, seconds, video, vtt, srt
  <data>/tutorials/<random>.mp4 / .vtt / .srt

Upload: a .zip (any folders inside) or loose files. 「03-看板-篩選.mp4」 with 「03-看板-篩選.zh-TW.vtt / .srt」:
the leading number is the order, the rest the title. A video of the same name is replaced and keeps its title,
description, audience and place; only one kind of subtitle file is enough (the other is made from it).

audience: all | admin (administrators) | server (not on a standalone copy: 賈維斯 is not part of it).

A standalone copy linked to a server shows the server's videos: the list is fetched (and kept for when the server
cannot be reached), a video is downloaded once, in parts and at the attachment speed cap (app/syncfiles.py), into
<data>/tutorials-cache (not in the copy's backups) and then played from there.
"""
import asyncio
import hashlib
import json
import os
import re
import secrets
import shutil
import tempfile
import threading
import time
import unicodedata
import zipfile
from pathlib import Path
from typing import List, Optional, Tuple

from .config import DATA_DIR

DIR = DATA_DIR / "tutorials"
CACHE = DATA_DIR / "tutorials-cache"
FILE_RE = re.compile(r"^[0-9a-f]{24}\.(mp4|vtt|srt)$")
AUDIENCES = ("all", "admin", "server")
MIME = {"mp4": "video/mp4", "vtt": "text/vtt; charset=utf-8", "srt": "application/x-subrip; charset=utf-8"}
MB = 1024 * 1024
MAX_UPLOAD = 500 * MB             # one upload (nginx: 510m)
MAX_VIDEO = 300 * MB
MAX_SUBS = 2 * MB
MAX_ENTRIES = 1000                # files in one .zip
MAX_ITEMS = 300
KEEP_FREE = 500 * MB              # never fill the disk the database is on
_lock = threading.RLock()


# ------------------------------------------------------------------ the list
def load() -> List[dict]:
    try:
        d = json.loads((DIR / "index.json").read_text(encoding="utf-8"))
        return [x for x in d["items"] if isinstance(x, dict) and x.get("id") and FILE_RE.match(x.get("video", {}).get("file") or "")]
    except (OSError, ValueError, KeyError, TypeError, AttributeError):
        return []


def _write(path: Path, data: dict):
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")
    os.replace(tmp, path)


def _save(items: List[dict]):
    _write(DIR / "index.json", {"items": items})


def files_of(item: dict) -> List[str]:
    return [item[k]["file"] for k in ("video", "vtt", "srt") if item.get(k)]


def _sweep(items: List[dict]):
    """Remove files no longer in the list (an upload keeps its files outside the folder until they are)."""
    keep = {f for it in items for f in files_of(it)}
    for f in DIR.iterdir():
        if FILE_RE.match(f.name) and f.name not in keep:
            f.unlink(missing_ok=True)


def visible(item: dict, admin: bool, copy: bool = False) -> bool:
    a = item.get("audience") or "all"
    return admin if a == "admin" else not (a == "server" and copy)


def here(item: dict) -> bool:
    """False: the list came back from a backup without its video files (upload them again)."""
    return (DIR / item["video"]["file"]).is_file()


def shown(item: dict, admin: bool = False) -> dict:
    """One entry for the pages. sha: a standalone copy checks what it downloaded with it."""
    v = item["video"]
    out = {"id": item["id"], "title": item["title"], "desc": item.get("desc") or "", "seconds": item.get("seconds"),
           "size": v["size"], "sha": v["sha256"], "vtt": bool(item.get("vtt")), "srt": bool(item.get("srt")),
           "rev": hashlib.sha256("|".join(files_of(item)).encode()).hexdigest()[:12], "here": True}
    if admin:
        out.update(audience=item.get("audience") or "all", source=item.get("source") or "", updated=item.get("updated"),
                   missing=not all((DIR / f).is_file() for f in files_of(item)))
    return out


def find(tid: str) -> Optional[dict]:
    return next((x for x in load() if x["id"] == tid), None)


# ------------------------------------------------------------------ names and contents of uploaded files
_SUBS = re.compile(r"^(?P<stem>.+?)(?:\.(?P<lang>[A-Za-z]{2,3}(?:[-_][A-Za-z]{2,4})?))?\.(?P<ext>vtt|srt)$", re.I)
_NUM = re.compile(r"^\s*(\d{1,3})\s*[-_.、 ]\s*(?=\S)")


def _nice(stem: str) -> Tuple[Optional[int], str]:
    """'03-待辦看板-篩選與版面' → (3, '待辦看板-篩選與版面')"""
    stem = unicodedata.normalize("NFC", stem).strip()
    m = _NUM.match(stem)
    return (int(m.group(1)), stem[m.end():].strip()) if m else (None, stem)


def _key(name: str) -> str:
    return re.sub(r"\s+", " ", unicodedata.normalize("NFC", name)).strip().casefold()


def _zip_name(info: zipfile.ZipInfo) -> str:
    """Names in a zip without the UTF-8 mark: macOS writes UTF-8, Windows (zh-TW) Big5; Python read them as cp437."""
    if info.flag_bits & 0x800:
        return info.filename
    try:
        raw = info.filename.encode("cp437")
    except UnicodeEncodeError:
        return info.filename
    for enc in ("utf-8", "cp950"):
        try:
            return raw.decode(enc)
        except UnicodeDecodeError:
            continue
    return info.filename


def seconds_of(path: Path) -> Optional[int]:
    """The length of an mp4 (moov/mvhd)."""
    try:
        with open(path, "rb") as f:
            def boxes(end):
                while f.tell() + 8 <= end:
                    at = f.tell()
                    head = f.read(8)
                    size, kind, h = int.from_bytes(head[:4], "big"), head[4:], 8
                    if size == 1:
                        size, h = int.from_bytes(f.read(8), "big"), 16
                    elif size == 0:
                        size = end - at
                    if size < h:
                        return
                    yield kind, at + size
                    f.seek(at + size)
            for kind, end in boxes(path.stat().st_size):
                if kind != b"moov":
                    continue
                for k2, _ in boxes(end):
                    if k2 == b"mvhd":
                        d = f.read(32)
                        if d[0] == 1:
                            scale, dur = int.from_bytes(d[20:24], "big"), int.from_bytes(d[24:32], "big")
                        else:
                            scale, dur = int.from_bytes(d[12:16], "big"), int.from_bytes(d[16:20], "big")
                        return round(dur / scale) if scale else None
    except (OSError, IndexError):
        pass
    return None


_TIME = r"(?:\d{1,3}:)?\d{1,2}:\d{2}[.,]\d{1,3}"
_CUE = re.compile(rf"^\s*({_TIME})\s*-->\s*({_TIME})(.*)$")


def _subs_text(data: bytes) -> str:
    for enc in ("utf-8-sig", "utf-16" if data[:2] in (b"\xff\xfe", b"\xfe\xff") else "utf-8", "cp950"):
        try:
            return data.decode(enc).replace("\r\n", "\n").replace("\r", "\n")
        except UnicodeDecodeError:
            continue
    raise ValueError("無法讀取字幕檔的文字編碼（請存成 UTF-8）")


def subtitles(data: bytes, ext: str) -> Tuple[str, str]:
    """A subtitle file of either kind → (vtt, srt). ValueError when it is not one."""
    text = _subs_text(data)
    if ext == "vtt" and not text.lstrip().startswith("WEBVTT"):
        raise ValueError("不是 WebVTT 字幕檔")
    cues = []
    for block in re.split(r"\n\s*\n", text):
        lines = block.strip("\n").split("\n")
        for i, line in enumerate(lines):
            m = _CUE.match(line)
            if m:
                body = "\n".join(lines[i + 1:]).strip()
                if body:
                    cues.append((m.group(1), m.group(2), m.group(3).rstrip() if ext == "vtt" else "", body))
                break
    if not cues:
        raise ValueError("字幕檔裡沒有字幕")

    def stamp(t: str, sep: str) -> str:
        main, _, ms = t.replace(",", ".").partition(".")
        parts = main.split(":")
        return ":".join(p.zfill(2) for p in ["0"] * (3 - len(parts)) + parts) + sep + ms.ljust(3, "0")
    vtt = text if ext == "vtt" else "WEBVTT\n\n" + "\n\n".join(f"{stamp(a, '.')} --> {stamp(b, '.')}\n{t}" for a, b, _, t in cues) + "\n"
    srt = text if ext == "srt" else "\n\n".join(
        f"{n}\n{stamp(a, ',')} --> {stamp(b, ',')}\n{re.sub(r'<[^>]+>', '', t)}" for n, (a, b, _, t) in enumerate(cues, 1)) + "\n"
    return vtt, srt


# ------------------------------------------------------------------ upload
def add(uploads: List[Tuple[str, Path]]) -> dict:
    """uploads: (file name as sent, where it is now). Runs in a worker thread. → {added, replaced, subtitles, skipped}"""
    DIR.mkdir(parents=True, exist_ok=True)
    skipped: List[dict] = []
    with tempfile.TemporaryDirectory(dir=DATA_DIR, prefix=".tutorials-") as tmp:
        stage = Path(tmp)
        got = {}                                            # key → {name, n, video, subs}

        def skip(name, why):
            skipped.append({"name": name, "why": why})

        def take(name: str, path: Path):
            base = unicodedata.normalize("NFC", name.replace("\\", "/").rsplit("/", 1)[-1])
            low = base.lower()
            if low.endswith(".mp4"):
                n, title = _nice(base[:-4])
                if path.stat().st_size > MAX_VIDEO:
                    return skip(base, f"影片太大（上限 {MAX_VIDEO // MB} MB）")
                with open(path, "rb") as f:
                    if f.read(12)[4:8] != b"ftyp":
                        return skip(base, "不是 MP4 影片")
                g = got.setdefault(_key(title), {})
                g.update(name=title, n=n, video=path)
                return None
            m = _SUBS.match(base)
            if m:
                if m.group("lang") and not m.group("lang").lower().startswith("zh"):
                    if m.group("lang").lower() in ("en", "ja", "ko", "vi", "th", "id", "en-us", "en-gb", "ja-jp"):
                        return skip(base, "只使用中文字幕檔")
                    m = re.match(r"^(?P<stem>.+)\.(?P<ext>vtt|srt)$", base, re.I)      # 'v1.abc.srt': part of the name
                n, title = _nice(m.group("stem"))
                ext = m.group("ext").lower()
                try:
                    if path.stat().st_size > MAX_SUBS:
                        raise ValueError("字幕檔太大（上限 2 MB）")
                    data = path.read_bytes()
                    pair = subtitles(data, ext)
                except ValueError as e:
                    return skip(base, str(e))
                g = got.setdefault(_key(title), {})
                g.setdefault("name", title)
                g.setdefault("subs", {})[ext] = pair
                return None
            if low.endswith(".txt") or base.startswith("."):       # a list or note next to the videos
                return None
            return skip(base, "不是 MP4 影片或字幕檔（.vtt／.srt）")

        for name, path in uploads:
            if not name.lower().endswith(".zip"):
                take(name, path)
                continue
            try:
                with zipfile.ZipFile(path) as z:
                    infos = [i for i in z.infolist() if not i.is_dir() and "__MACOSX/" not in i.filename]
                    if len(infos) > MAX_ENTRIES:
                        raise ValueError(f"壓縮檔裡的檔案太多（上限 {MAX_ENTRIES} 個）")
                    left = min(MAX_UPLOAD * 2, shutil.disk_usage(DATA_DIR).free - KEEP_FREE)
                    for i in infos:
                        n = _zip_name(i)
                        if not n.lower().endswith((".mp4", ".vtt", ".srt")):
                            take(n, path)                    # (only its name is looked at)
                            continue
                        out = stage / secrets.token_hex(8)
                        with z.open(i) as src, open(out, "wb") as dst:     # counted while unpacking: the sizes in a zip can lie
                            while block := src.read(MB):
                                left -= len(block)
                                if left < 0:
                                    raise ValueError("磁碟空間不足，或解壓縮後太大")
                                dst.write(block)
                        take(n, out)
            except (zipfile.BadZipFile, NotImplementedError, RuntimeError, EOFError, OSError) as e:
                raise ValueError(f"無法讀取壓縮檔 {name}（{'有密碼' if isinstance(e, RuntimeError) else '可能已損壞'}）")
        need = sum(g["video"].stat().st_size for g in got.values() if g.get("video"))
        if shutil.disk_usage(DATA_DIR).free - need < KEEP_FREE:
            raise ValueError("磁碟空間不足，無法存放影片")

        added, replaced, subs_only = [], [], []
        now = time.strftime("%Y-%m-%d %H:%M")

        def keep(src: Path, ext: str) -> dict:
            name = f"{secrets.token_hex(12)}.{ext}"
            h = hashlib.sha256()
            with open(src, "rb") as a, open(DIR / name, "wb") as b:
                while block := a.read(MB):
                    h.update(block)
                    b.write(block)
            return {"file": name, "size": (DIR / name).stat().st_size, "sha256": h.hexdigest()}

        with _lock:
            items = load()
            by = {_key(x.get("source") or x["title"]): x for x in items}
            fresh = []
            try:
                for key, g in sorted(got.items(), key=lambda kv: (kv[1].get("n") is None, kv[1].get("n") or 0, kv[0])):
                    it = by.get(key)
                    if not it and not g.get("video"):
                        skip(g["name"], "找不到同名的影片，字幕檔沒有使用")
                        continue
                    if not it:
                        if len(items) + len(fresh) >= MAX_ITEMS:
                            skip(g["name"], f"影片太多（上限 {MAX_ITEMS} 支）")
                            continue
                        title = re.sub(r"(?<=[\u4e00-\u9fff])\s*-\s*|\s*-\s*(?=[\u4e00-\u9fff])", "：", g["name"], count=1)
                        it = {"id": secrets.token_hex(6), "title": title[:200], "desc": "", "source": g["name"],
                              "audience": "admin" if g["name"].startswith("後台") else "server" if "賈維斯" in g["name"] else "all"}
                        fresh.append(it)
                        added.append(it["title"])
                    elif g.get("video"):
                        replaced.append(it["title"])
                    else:
                        subs_only.append(it["title"])
                    if g.get("video"):
                        it["seconds"] = seconds_of(g["video"])
                        it["video"] = keep(g["video"], "mp4")
                    subs = g.get("subs") or {}
                    if subs:
                        vtt = (subs.get("vtt") or subs.get("srt"))[0]
                        srt = (subs.get("srt") or subs.get("vtt"))[1]
                        for ext, text in (("vtt", vtt), ("srt", srt)):
                            p = stage / f"sub.{ext}"
                            p.write_text(text, encoding="utf-8", newline="\n")
                            it[ext] = keep(p, ext)
                    it["updated"] = now
                items = items + fresh
                _save(items)
            finally:
                _sweep(load())
    return {"added": added, "replaced": replaced, "subtitles": subs_only, "skipped": skipped}


def update(tid: str, **values) -> Optional[dict]:
    with _lock:
        items = load()
        it = next((x for x in items if x["id"] == tid), None)
        if it:
            it.update(values)
            _save(items)
        return it


def remove(tid: str) -> Optional[dict]:
    with _lock:
        items = load()
        it = next((x for x in items if x["id"] == tid), None)
        if it:
            items.remove(it)
            _save(items)
            _sweep(items)
        return it


def reorder(ids: List[str]):
    with _lock:
        items = load()
        at = {tid: n for n, tid in enumerate(ids)}
        items.sort(key=lambda x: at.get(x["id"], len(at)))       # (one added meanwhile stays at the end)
        _save(items)


# ------------------------------------------------------------------ a standalone copy: the server's videos
_jobs: dict = {}                                              # sha → {state: active | done | error, done, size, error}


def _who(cfg: dict) -> str:
    return hashlib.sha256(f"{cfg.get('server')}|{(cfg.get('user') or {}).get('username')}".encode()).hexdigest()


def cached(sha: str, kind: str = "mp4") -> Optional[Path]:
    if not re.fullmatch(r"[0-9a-f]{64}", sha or ""):
        return None
    return CACHE / f"{sha}.{kind}"


def _cache_index() -> dict:
    try:
        d = json.loads((CACHE / "index.json").read_text(encoding="utf-8"))
        return d if isinstance(d.get("items"), list) else {}
    except (OSError, ValueError, AttributeError):
        return {}


def _here(it: dict) -> bool:
    p = cached(it.get("sha"))
    return bool(p and p.is_file() and all(_sub(it, k).is_file() for k in ("vtt", "srt") if it.get(k)))


def _sub(it: dict, kind: str) -> Path:
    return CACHE / f"{it['sha']}.{it['rev']}.{kind}"


async def _link():
    from . import syncclient as sc
    from .database import get_db
    db = await get_db()
    try:
        cfg = await sc._cfg(db)
    finally:
        await db.close()
    return cfg if sc._linked(cfg) else None


async def copy_list() -> dict:
    """{linked, offline, items}: the server's list, or the one kept from last time when it cannot be reached."""
    from . import syncclient as sc
    cfg = await _link()
    if not cfg:
        return {"linked": False, "offline": False, "items": []}
    old, offline = _cache_index(), False
    items = old.get("items") or [] if old.get("who") == _who(cfg) else []
    try:
        res = await sc._call(cfg, "GET", "/api/sync/tutorials", timeout=15)
        items = [x for x in (res.get("items") or []) if isinstance(x, dict) and cached(x.get("sha")) and all(re.fullmatch(r"[0-9a-f]{12}", str(x.get(k) or "")) for k in ("id", "rev"))]
        await asyncio.get_running_loop().run_in_executor(None, _keep_list, _who(cfg), items)
    except sc.SyncError as e:
        if e.status == 404:                                    # a server from before 教學影片
            items = []
        else:
            offline = True
    return {"linked": True, "offline": offline, "items": [{**x, "here": _here(x)} for x in items]}


def _keep_list(who: str, items: List[dict]):
    with _lock:
        _write(CACHE / "index.json", {"who": who, "items": items})
        keep = {x["sha"] for x in items}
        for f in CACHE.iterdir():                             # replaced or removed on the server
            if f.name != "index.json" and f.name[:64] not in keep:
                f.unlink(missing_ok=True)


async def copy_item(tid: str) -> Optional[dict]:
    cfg = await _link()
    d = _cache_index()
    if not cfg or d.get("who") != _who(cfg):
        return None
    return next((x for x in d["items"] if x.get("id") == tid), None)


def job(it: dict) -> dict:
    if _here(it):
        return {"state": "done", "done": it["size"], "size": it["size"]}
    return dict(_jobs.get(it["sha"]) or {"state": "none", "done": 0, "size": it["size"]})


async def fetch(it: dict) -> dict:
    """Start (or go on with) the download of one video; the page asks for its progress."""
    j = job(it)
    if j["state"] not in ("done", "active"):
        cfg = await _link()
        _jobs[it["sha"]] = {"state": "active", "done": 0, "size": it["size"]}
        t = asyncio.create_task(_download(cfg, it, _jobs[it["sha"]]))
        _jobs[it["sha"]]["_t"] = t                            # (a task nobody holds may be collected)
    return public(job(it))


def public(j: dict) -> dict:
    return {k: v for k, v in j.items() if not k.startswith("_")}


async def _download(cfg: dict, it: dict, j: dict):
    from . import syncclient as sc
    from . import syncfiles as sf
    loop = asyncio.get_running_loop()
    CACHE.mkdir(parents=True, exist_ok=True)
    final = cached(it["sha"])
    part = final.with_suffix(".part")
    fails = 0
    try:
        for kind in ("vtt", "srt"):                           # small: with the video, so it also has subtitles offline
            if it.get(kind):
                data = await sc._call(cfg, "GET", f"/api/sync/tutorials/{it['id']}/{kind}", as_json=False, timeout=30)
                _sub(it, kind).write_bytes(data)
        while not final.is_file():
            have = part.stat().st_size if part.is_file() else 0
            j["done"] = have
            if have >= it["size"]:
                break
            await sf._net_moved(cfg)
            try:
                await loop.run_in_executor(None, _part, cfg, it, part, have, j)
                sf._faster()
                fails = 0
            except sf.FileError as e:
                if e.mid:
                    sf._slower()
                if e.status in (401, 403, 404, 416):
                    raise
                now = part.stat().st_size if part.is_file() else 0
                fails = 1 if now - have >= sf.MOVED else fails + 1
                if fails >= 4:
                    raise
                await asyncio.sleep(3 * fails)
                continue
            if sf.cap():
                await asyncio.sleep(sf.PAUSE)
        if not final.is_file():                               # (it is here already when only the subtitles are new)
            if await loop.run_in_executor(None, _sha, part) != it["sha"]:
                part.unlink(missing_ok=True)
                raise sf.FileError("檔案檢查碼不符")
            os.replace(part, final)
        j["state"] = "done"
    except Exception as e:  # noqa: BLE001 — every failure is shown on the page with 「重試」
        j.update(state="error", error=str(sf._short(e)))
    finally:
        j.pop("_t", None)


def _sha(p: Path) -> str:
    h = hashlib.sha256()
    with open(p, "rb") as f:
        while block := f.read(MB):
            h.update(block)
    return h.hexdigest()


def _part(cfg: dict, it: dict, part: Path, have: int, j: dict):
    """One part, appended as it arrives (a cut keeps what came), at the attachment speed cap."""
    from . import syncfiles as sf
    from .syncclient import _request
    end = min(have + sf.PART, it["size"]) - 1
    req = _request(cfg, "GET", f"/api/sync/tutorials/{it['id']}/video?sha={it['sha']}", headers={"Range": f"bytes={have}-{end}"})
    try:
        res = sf._opener(cfg).open(req, timeout=sf.TIMEOUT)
    except Exception as e:  # noqa: BLE001
        raise sf._short(e)
    with res, open(part, "ab" if res.status == 206 else "wb") as f:
        got, want = 0, end - have + 1 if res.status == 206 else it["size"]
        try:
            while got < want:
                block = res.read(min(sf.CHUNK, want - got))
                if not block:
                    break
                f.write(block)
                got += len(block)
                j["done"] = (have if res.status == 206 else 0) + got
                sf.PACER.take(len(block))
        except Exception as e:  # noqa: BLE001
            err = sf._short(e)
            err.mid = True
            raise err
        if got < want:
            err = sf.FileError("連線被中斷")
            err.mid = True
            raise err
