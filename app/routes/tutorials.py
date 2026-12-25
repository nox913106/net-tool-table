"""
教學影片 (app/tutorials.py): the page every signed-in person sees, and its administration.

  GET    /api/tutorials                     the videos I may see, in order (?manage=1: administrators, with the settings)
  GET    /api/tutorials/{id}/{kind}         kind = video | vtt | srt (?download=1: as a file). Video: Range (seeking, iPhone)
  POST   /api/tutorials/upload              administrators: .zip, .mp4, .vtt, .srt (several files at once)
  PUT    /api/tutorials/{id}                administrators: title, description, audience (only the fields sent)
  POST   /api/tutorials/order               administrators: {ids: [...]}
  DELETE /api/tutorials/{id}                administrators
  GET    /api/sync/tutorials[/{id}/{kind}]  the same for a linked standalone copy (its device token)
  POST   /api/tutorials/{id}/fetch          standalone copy: download this video from the server
  GET    /api/tutorials/{id}/state          standalone copy: how far that is
"""
import shutil
import tempfile
from pathlib import Path
from typing import List, Optional
from urllib.parse import quote

from fastapi import APIRouter, Depends, File, HTTPException, Request, UploadFile
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import Response, StreamingResponse
from pydantic import BaseModel, Field

from .. import config as C
from .. import tutorials as T
from ..auth import current_user, is_admin, require_admin
from ..i18n import tr, translate
from .sync import _blob_body, blob_range

router = APIRouter(tags=["tutorials"])
KINDS = {"video": "mp4", "vtt": "vtt", "srt": "srt"}


def _server():
    if not C.AUTH:
        raise HTTPException(status_code=404, detail="教學影片在伺服器的後台管理；單機版連線後會顯示伺服器的影片")


def _send(p: Optional[Path], ext: str, tag: str, request: Request, title: str, download: bool) -> Response:
    if not p or not p.is_file():
        raise HTTPException(status_code=404, detail="找不到檔案")
    size = p.stat().st_size
    etag = f'"{tag}-{size:x}"'
    headers = {"Accept-Ranges": "bytes", "ETag": etag, "Cache-Control": "private, no-cache", "X-Content-Type-Options": "nosniff"}
    if download:
        headers["Content-Disposition"] = "attachment; filename*=UTF-8''" + quote(f"{title}.{ext}", safe="")
    if request.headers.get("if-none-match") == etag and not request.headers.get("range"):
        return Response(status_code=304, headers=headers)
    rng = blob_range(request.headers.get("range"), size)
    if_range = (request.headers.get("if-range") or "").strip()
    if rng is not None and if_range and if_range != etag:
        rng = None
    if rng == "unsatisfiable":
        return Response(status_code=416, headers={**headers, "Content-Range": f"bytes */{size}"})
    start, end = rng if rng else (0, size - 1)
    headers["Content-Length"] = str(max(0, end - start + 1))
    if rng:
        headers["Content-Range"] = f"bytes {start}-{end}/{size}"
    return StreamingResponse(_blob_body(p, start, end - start + 1), status_code=206 if rng else 200, media_type=T.MIME[ext], headers=headers)


def _file(tid: str, kind: str, request: Request, user: dict, copy: bool, download: bool = False, sha: str = "") -> Response:
    ext = KINDS.get(kind)
    it = T.find(tid)
    if not ext or not it or not T.visible(it, is_admin(user), copy):
        raise HTTPException(status_code=404, detail="找不到這支影片")
    f = it.get("video" if kind == "video" else kind)
    if sha and f and f["sha256"] != sha:                       # a copy half way through a video replaced meanwhile
        raise HTTPException(status_code=404, detail="影片已更新，請重新整理")
    return _send(T.DIR / f["file"] if f else None, ext, f["file"][:24] if f else "", request, it["title"], download)


# ------------------------------------------------------------------ watching
@router.get("/api/tutorials")
async def list_tutorials(request: Request, manage: bool = False):
    """The videos this account may see, in order."""
    user = current_user(request)
    if not C.AUTH:
        return {**await T.copy_list(), "manage": False}
    admin = is_admin(user)
    if manage and not admin:
        raise HTTPException(status_code=403, detail="需要管理員權限")
    return {"linked": True, "offline": False, "manage": admin, "items": [T.shown(x, manage) for x in T.load() if T.visible(x, admin) and (manage or T.here(x))]}


@router.get("/api/tutorials/{tid}/state")
async def state(tid: str, request: Request):
    """Standalone copy: is this video here, or how far is its download."""
    current_user(request)
    if C.AUTH:
        return {"state": "done"}
    it = await T.copy_item(tid)
    if not it:
        raise HTTPException(status_code=404, detail="找不到這支影片")
    return T.public(T.job(it))


@router.post("/api/tutorials/{tid}/fetch")
async def fetch(tid: str, request: Request):
    """Standalone copy: download this video from the server (once; it then also plays offline)."""
    current_user(request)
    if C.AUTH:
        return {"state": "done"}
    it = await T.copy_item(tid)
    if not it:
        raise HTTPException(status_code=404, detail="找不到這支影片")
    return await T.fetch(it)


@router.get("/api/sync/tutorials")
async def list_for_device(request: Request):
    """For a linked standalone copy: the videos its account may see."""
    _server()
    user = current_user(request)
    return {"items": [T.shown(x) for x in T.load() if T.visible(x, is_admin(user), copy=True) and T.here(x)]}


@router.get("/api/sync/tutorials/{tid}/{kind}")
async def file_for_device(tid: str, kind: str, request: Request, sha: str = ""):
    _server()
    return _file(tid, kind, request, current_user(request), copy=True, sha=sha)


@router.get("/api/tutorials/{tid}/{kind}")
async def play(tid: str, kind: str, request: Request, download: bool = False):
    """The video (Range: seeking) or one of its subtitle files."""
    user = current_user(request)
    if C.AUTH:
        return _file(tid, kind, request, user, copy=False, download=download)
    it = await T.copy_item(tid)
    ext = KINDS.get(kind)
    if not it or not ext or (kind != "video" and not it.get(kind)):
        raise HTTPException(status_code=404, detail="找不到這支影片")
    p = T.cached(it["sha"]) if kind == "video" else T._sub(it, ext)
    return _send(p, ext, it["rev"], request, it["title"], download)


# ------------------------------------------------------------------ administration (server edition)
@router.post("/api/tutorials/upload")
async def upload(request: Request, files: List[UploadFile] = File(...), _: dict = Depends(require_admin)):
    """Add videos and subtitle files (a .zip or loose files). A video of the same name is replaced."""
    _server()
    with tempfile.TemporaryDirectory(dir=C.DATA_DIR, prefix=".tutorials-up-") as tmp:
        got, total = [], 0
        for n, f in enumerate(files):
            p = Path(tmp) / str(n)
            with open(p, "wb") as out:
                while block := await f.read(T.MB):
                    total += len(block)
                    if total > T.MAX_UPLOAD:
                        raise HTTPException(status_code=413, detail="檔案太大（一次上限 500 MB）")
                    if total % (32 * T.MB) < T.MB and shutil.disk_usage(C.DATA_DIR).free < T.KEEP_FREE:
                        raise HTTPException(status_code=400, detail="磁碟空間不足，無法存放影片")
                    out.write(block)
            got.append((f.filename or "", p))
        try:
            res = await run_in_threadpool(T.add, got)
        except ValueError as e:
            raise HTTPException(status_code=400, detail=str(e))
    names = res["added"] + res["replaced"] + res["subtitles"]
    if not names:
        why = "; ".join(f"{x['name']}: {translate(x['why'])}" for x in res["skipped"][:5])
        raise HTTPException(status_code=400, detail=tr("沒有可以加入的影片（{0}）", why) if why else "沒有可以加入的影片")
    request.state.audit_target = "、".join(names[:5]) + (" …" if len(names) > 5 else "")
    request.state.audit_detail = f"新增 {len(res['added'])}；取代 {len(res['replaced'])}；只換字幕 {len(res['subtitles'])}"
    return res


class TutorialIn(BaseModel):
    title: Optional[str] = Field(None, max_length=200)
    desc: Optional[str] = Field(None, max_length=1000)
    audience: Optional[str] = None


class OrderIn(BaseModel):
    ids: List[str] = Field(..., max_length=1000)


@router.post("/api/tutorials/order")
async def order(body: OrderIn, _: dict = Depends(require_admin)):
    """The order of the list."""
    _server()
    await run_in_threadpool(T.reorder, body.ids)
    return {"success": True}


@router.put("/api/tutorials/{tid}")
async def update(tid: str, body: TutorialIn, request: Request, _: dict = Depends(require_admin)):
    """Change the title, description or audience (only the fields sent)."""
    _server()
    values = {k: v.strip() for k, v in body.model_dump(exclude_none=True).items()}
    if values.get("title") == "":
        raise HTTPException(status_code=400, detail="標題不能空白")
    if "audience" in values and values["audience"] not in T.AUDIENCES:
        raise HTTPException(status_code=400, detail="對象不正確")
    it = await run_in_threadpool(lambda: T.update(tid, **values))
    if not it:
        raise HTTPException(status_code=404, detail="找不到這支影片")
    request.state.audit_target = it["title"]
    request.state.audit_detail = "、".join({"title": "標題", "desc": "說明", "audience": "對象"}[k] for k in values)
    return T.shown(it, True)


@router.delete("/api/tutorials/{tid}")
async def delete(tid: str, request: Request, _: dict = Depends(require_admin)):
    """Remove a video and its subtitle files."""
    _server()
    it = await run_in_threadpool(T.remove, tid)
    if not it:
        raise HTTPException(status_code=404, detail="找不到這支影片")
    request.state.audit_target = it["title"]
    return {"success": True}
