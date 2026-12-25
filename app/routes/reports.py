"""
日報 (Daily Progress Report) from the company Excel template (app/dailyreport.py).

  GET  /api/reports/daily/prefill?scope=card|project|cards&ids=…&from=&to=   what the dialog starts from
  POST /api/reports/daily                                                    the filled workbook (.xlsx)
  GET/POST/DELETE /api/reports/template, GET /api/reports/template/file      後台: the template itself
  GET  /api/sync/report-template                                             a linked standalone copy fetches it

The template holds company and customer details, so it lives in the data folder, never in the code.
What people type that the system does not know (業主, 專案編號, 地點, 環安衛經理, 風險勾選 …) is remembered
per project, so the next report starts with it.
"""
import io
import json
import re
from datetime import date, datetime
from typing import Any, Dict, List, Optional
from urllib.parse import quote

from fastapi import APIRouter, Depends, File, HTTPException, Request, UploadFile
from fastapi.responses import Response
from pydantic import BaseModel

from .. import config as C
from .. import dailyreport as D
from .. import images as img
from .. import richtext
from ..auth import current_user, require_admin
from ..database import DB_DIR, get_db
from ..period import Zone, local_stamp

router = APIRouter(tags=["reports"])
TEMPLATE = DB_DIR / "templates" / "daily_report.xlsx"
META = DB_DIR / "templates" / "daily_report.json"           # {"tags": ["CFXD"]}: which cards / projects use it
DEFAULT_TAGS = ["CFXD"]
MAX_TEMPLATE = 20 * 1024 * 1024


def _tags() -> List[str]:
    try:
        v = json.loads(META.read_text(encoding="utf-8")).get("tags")
        return [t for t in v if isinstance(t, str) and t.strip()] if isinstance(v, list) else list(DEFAULT_TAGS)
    except (OSError, ValueError):
        return list(DEFAULT_TAGS)


def _save_tags(tags: List[str]):
    META.parent.mkdir(parents=True, exist_ok=True)
    META.write_text(json.dumps({"tags": tags}, ensure_ascii=False), encoding="utf-8")


def _norm(t: str) -> str:
    return re.sub(r"\s+", " ", (t or "").strip().lstrip("#＃").strip()).casefold()


async def _tagged(db, card: dict, wanted: List[str]) -> bool:
    """The card, or the project it belongs to, carries one of the template's tags (no tags set = every card)."""
    from .tasks import tags_list
    want = {_norm(t) for t in wanted if _norm(t)}
    if not want:
        return True
    if want & {_norm(t) for t in tags_list(card.get("tags"))}:
        return True
    if card.get("project_id"):
        cur = await db.execute("SELECT tags FROM tasks WHERE id = ?", (card["project_id"],))
        r = await cur.fetchone()
        return bool(r and want & {_norm(t) for t in tags_list(r[0])})
    return False


async def _remote_tags() -> Optional[List[str]]:
    """A linked standalone copy: the server's tags (kept for when it is offline)."""
    from .. import syncclient
    db = await get_db()
    try:
        cfg = await syncclient._cfg(db)
    finally:
        await db.close()
    if not syncclient._linked(cfg):
        return None
    try:
        res = await syncclient._call(cfg, "GET", "/api/sync/report-config", timeout=15)
        tags = [t for t in (res.get("tags") or []) if isinstance(t, str)]
        _save_tags(tags)
        return tags
    except Exception:  # noqa: BLE001
        return None
SECTION_WORDS = [("before", r"事前準備|before\s*ready"), ("live", r"現場準備|live\s*ready"), ("issue", r"問題|issue"),
                 ("customer", r"客戶|customer"), ("work", r"^\s*(工作|work)\b")]
REMEMBER = ("employer", "contractor", "subcontractor", "project_no", "location", "ehs")


async def _ensure_table(db):
    await db.execute("""CREATE TABLE IF NOT EXISTS report_defaults (
                            key TEXT PRIMARY KEY, data TEXT NOT NULL, updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP)""")


async def _template() -> bytes:
    """The uploaded template; a linked standalone copy fetches the server's the first time."""
    if TEMPLATE.is_file():
        return TEMPLATE.read_bytes()
    if not C.AUTH:
        from .. import syncclient
        db = await get_db()
        try:
            cfg = await syncclient._cfg(db)
        finally:
            await db.close()
        if syncclient._linked(cfg):
            try:
                data = await syncclient._call(cfg, "GET", "/api/sync/report-template", as_json=False, timeout=60)
            except Exception as e:  # noqa: BLE001
                raise HTTPException(status_code=503, detail=f"無法從伺服器取得日報範本：{e}")
            if data and not D.check(data):
                TEMPLATE.parent.mkdir(parents=True, exist_ok=True)
                TEMPLATE.write_bytes(data)
                return data
    raise HTTPException(status_code=404, detail="還沒有日報範本：請系統管理員在後台「報表範本」上傳")


def _no_mentions(text: str) -> str:
    """A photo caption without @username (an address such as https://x.com/@bob/post stays whole)."""
    masked = list(text)
    for a, b in richtext.protected_spans(text):
        masked[a:b] = " " * (b - a)
    cut = [(m.start(), m.end()) for m in richtext.MENTION_RE.finditer("".join(masked))]
    for a, b in reversed(cut):
        text = text[:a] + text[b:]
    return " ".join(text.split())


# ---------------------------------------------------------------- 後台: the template

@router.get("/api/reports/template")
async def template_info(_: dict = Depends(require_admin)):
    if not TEMPLATE.is_file():
        return {"exists": False}
    data = TEMPLATE.read_bytes()
    st = TEMPLATE.stat()
    return {"exists": True, "size": st.st_size, "updated": datetime.fromtimestamp(st.st_mtime).strftime("%Y-%m-%d %H:%M"),
            "problems": D.check(data), "tags": _tags()}


class TagsIn(BaseModel):
    tags: List[str] = []


@router.put("/api/reports/template/tags")
async def template_tags(body: TagsIn, request: Request, _: dict = Depends(require_admin)):
    tags, seen = [], set()
    for t in body.tags[:20]:
        n = re.sub(r"\s+", " ", (t or "").strip().lstrip("#＃").strip())[:24]
        if n and n.casefold() not in seen:
            seen.add(n.casefold())
            tags.append(n)
    _save_tags(tags)
    request.state.audit_detail = "套用標籤：" + ("、".join("#" + t for t in tags) or "（全部卡片）")
    return {"tags": tags}


@router.get("/api/reports/daily/config")
async def daily_config(request: Request):
    """For the 日報 buttons: is there a template, and which tags use it."""
    current_user(request)
    if C.AUTH:
        return {"available": TEMPLATE.is_file(), "tags": _tags()}
    tags = await _remote_tags()
    from .. import syncclient
    db = await get_db()
    try:
        linked = syncclient._linked(await syncclient._cfg(db))
    finally:
        await db.close()
    return {"available": TEMPLATE.is_file() or linked, "tags": tags if tags is not None else _tags()}


@router.get("/api/sync/report-config")
async def config_for_device(request: Request):
    current_user(request)
    return {"available": TEMPLATE.is_file(), "tags": _tags()}


@router.post("/api/reports/template")
async def template_upload(request: Request, file: UploadFile = File(...), _: dict = Depends(require_admin)):
    data = await file.read(MAX_TEMPLATE + 1)
    if len(data) > MAX_TEMPLATE:
        raise HTTPException(status_code=400, detail="範本太大（上限 20 MB）")
    probs = D.check(data)
    if probs:
        raise HTTPException(status_code=400, detail="這個檔案不是日報範本：" + "；".join(probs))
    TEMPLATE.parent.mkdir(parents=True, exist_ok=True)
    TEMPLATE.write_bytes(data)
    request.state.audit_target = file.filename or "daily_report.xlsx"
    return await template_info()


@router.delete("/api/reports/template")
async def template_delete(request: Request, _: dict = Depends(require_admin)):
    if TEMPLATE.is_file():
        TEMPLATE.unlink()
    request.state.audit_target = "daily_report.xlsx"
    return {"exists": False}


@router.get("/api/reports/template/file")
async def template_file(_: dict = Depends(require_admin)):
    return Response(await _template(), media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                    headers={"Content-Disposition": "attachment; filename*=UTF-8''" + quote("日報範本.xlsx")})


@router.get("/api/sync/report-template")
async def template_for_device(request: Request):
    current_user(request)
    if not TEMPLATE.is_file():
        raise HTTPException(status_code=404, detail="伺服器還沒有日報範本")
    return Response(TEMPLATE.read_bytes(), media_type="application/octet-stream")


# ---------------------------------------------------------------- what the report starts with
def _day(v) -> Optional[str]:
    return str(v)[:10] if v else None


def _hm(v) -> Optional[str]:
    m = re.search(r"[T ](\d{2}:\d{2})", str(v or ""))
    return m.group(1) if m else None


def _section(title: str) -> Optional[str]:
    t = (title or "").strip().lower()
    for key, rx in SECTION_WORDS:
        if re.search(rx, t, re.I):
            return key
    return None


async def _cards(db, user, scope: str, ids: List[int]) -> List[dict]:
    from .tasks import _get_visible
    out, seen = [], set()

    async def add(i):
        if i in seen:
            return
        try:
            t = await _get_visible(db, i, user)
        except HTTPException:
            return
        seen.add(i)
        out.append(t)
    for i in ids:
        await add(i)
        if scope == "project":
            cur = await db.execute("SELECT id FROM tasks WHERE project_id = ? ORDER BY sort_order, id", (i,))
            for r in await cur.fetchall():
                await add(r[0])
    return out


@router.get("/api/reports/daily/prefill")
async def prefill(request: Request, scope: str = "card", ids: str = "", start: str = "", end: str = "",
                  tz: Optional[int] = None, tz_name: str = ""):
    user = current_user(request)
    zone = Zone(tz, tz_name)                             # completed_at, blocked_at and the pictures' created_at are UTC
    local = lambda v: local_stamp(v, zone)               # noqa: E731
    id_list = [int(x) for x in re.findall(r"\d+", ids)][:200]
    if not id_list:
        raise HTTPException(status_code=400, detail="請選擇卡片或專案")
    tpl = await _template()
    defaults = D.read_defaults(tpl)
    lo, hi = (start or "")[:10] or None, (end or "")[:10] or None
    in_range = lambda d: d is not None and (not lo or d >= lo) and (not hi or d <= hi)
    db = await get_db()
    try:
        await _ensure_table(db)
        cards = await _cards(db, user, scope, id_list)
        if not cards:
            raise HTTPException(status_code=404, detail="找不到卡片（或你沒有權限看到）")
        wanted = _tags()
        cards = [c for c in cards if await _tagged(db, c, wanted)]
        if not cards:
            raise HTTPException(status_code=400, detail=f"這份日報範本只用於標籤 {'、'.join('#' + t for t in wanted)} 的卡片或專案")
        card_ids = [c["id"] for c in cards]
        marks = ",".join("?" * len(card_ids))
        cur = await db.execute("SELECT id, display_name, username FROM users")
        names = {r[0]: r[1] or r[2] for r in await cur.fetchall()}
        cur = await db.execute(f"""SELECT id, task_id, title, status, start_at, due_at, completed_at, started_at, assignee_id, task_parent_id,
                                          sort_order FROM task_comments WHERE task_id IN ({marks}) AND is_task = 1 ORDER BY COALESCE(sort_order, id), id""", card_ids)
        subs = [dict(r) for r in await cur.fetchall()]
        by_id = {s["id"]: s for s in subs}
        parents = {s["task_parent_id"] for s in subs if s["task_parent_id"]}
        card_of = {c["id"]: c for c in cards}
        # the project the report is about: the scope's project, else the card's own project
        root = cards[0]
        if root.get("kind") != "project" and root.get("project_id"):
            from .tasks import _get_visible
            try:                                         # a project they may not open: the report is about the card itself
                root = await _get_visible(db, root["project_id"], user)
            except HTTPException:
                pass
        key = f"p{root['id']}"
        cur = await db.execute("SELECT data FROM report_defaults WHERE key = ?", (key,))
        r = await cur.fetchone()
        saved = json.loads(r[0]) if r else {}
        # rows of the five sections
        sections: Dict[str, list] = {k: [] for k, _ in D.SECTIONS}
        firsts, lasts, done_n, total_n = [], [], 0, 0
        for s in subs:
            if s["id"] in parents:                       # a heading (事前準備 …) or a summary: its items are the rows
                continue
            sec, x, hops = None, by_id.get(s["task_parent_id"]), 0
            while x and not sec and hops < 50:           # the nearest heading above names the section
                sec = _section(x["title"])
                x, hops = by_id.get(x["task_parent_id"]), hops + 1
            d = _day(s["start_at"]) or _day(s["due_at"]) or _day(local(s["completed_at"]))
            if (lo or hi) and not in_range(d):
                continue
            card = card_of.get(s["task_id"]) or {}
            done = s["status"] == "complete"
            if s["status"] != "canceled":
                total_n += 1
                done_n += done
            sections[sec or "work"].append({"name": s["title"] or "", "date": d, "author": names.get(s["assignee_id"]) or names.get(card.get("owner_id")) or "",
                                            "done": done, "ref": f"s{s['id']}"})
            if s["started_at"] or s["start_at"]:
                firsts.append(str(s["started_at"] or s["start_at"]))
            if s["completed_at"]:
                lasts.append(local(s["completed_at"]) or "")
        for c in cards:                                  # cards with no subtasks are rows themselves
            if any(s["task_id"] == c["id"] for s in subs) or c.get("kind") == "project":
                continue
            d = _day(c["start_at"]) or _day(c["due_at"]) or _day(local(c["completed_at"]))
            if (lo or hi) and not in_range(d):
                continue
            done = c["status"] == "complete"
            if c["status"] != "canceled":
                total_n += 1
                done_n += done
            sections["work"].append({"name": c["title"], "date": d, "author": names.get(c["owner_id"]) or "", "done": done, "ref": f"t{c['id']}"})
            if c.get("started_at") or c.get("start_at"):
                firsts.append(str(c.get("started_at") or c.get("start_at")))
            if c.get("completed_at"):
                lasts.append(local(c["completed_at"]) or "")
        for c in cards:                                  # 卡住 → 問題
            if c.get("blocked_reason") and c["status"] not in ("complete", "canceled"):
                sections["issue"].append({"name": f"卡住：{c['title']} — {c['blocked_reason']}", "date": _day(local(c.get("blocked_at"))),
                                          "author": names.get(c.get("blocked_by")) or names.get(c["owner_id"]) or "", "done": False, "ref": f"b{c['id']}"})
        # header
        single = len(cards) == 1 or scope == "card"
        report_day = hi or lo or date.today().isoformat()
        day_times = sorted(_hm(x) for x in firsts if _day(x) == report_day and _hm(x))
        header = {k: (saved.get("header") or {}).get(k, defaults["header"].get(k, "")) for k in REMEMBER}
        header.update(author=user.get("display_name") or user.get("username") or "",
                      project_name=cards[0]["title"] if single else root["title"],
                      date=report_day, time=day_times[0] if day_times else "",
                      pm=names.get(root.get("owner_id")) or "")
        # 現場進度
        start_at = min(firsts) if firsts else None
        all_done = total_n and done_n == total_n
        end_at = max(lasts) if lasts and all_done else None
        late = sorted(_day(c["due_at"]) for c in cards if c.get("due_at") and c["status"] not in ("complete", "canceled") and _day(c["due_at"]) < report_day)
        start_hm = sorted(_hm(x) for x in firsts if _day(x) == _day(start_at) and _hm(x))
        end_hm = sorted(_hm(x) for x in lasts if _day(x) == _day(end_at) and _hm(x))
        progress = {"start_date": _day(start_at), "start_time": start_hm[0] if start_hm else "", "end_date": _day(end_at), "end_time": end_hm[-1] if end_hm else "",
                    "delayed": late[0] if late else "", "pct": round(done_n / total_n * 100) if total_n else 0}
        # photos: the cards' and their comments' pictures
        cur = await db.execute(f"""SELECT i.id, i.task_id, i.comment_id, i.name, i.mime, i.created_at, c.body, c.title
                                   FROM task_images i LEFT JOIN task_comments c ON c.id = i.comment_id
                                   WHERE i.task_id IN ({marks}) AND i.pending = 0 AND i.kind = 'image' ORDER BY i.created_at, i.id""", card_ids)
        photos = []
        for r in await cur.fetchall():
            d = _day(local(r["created_at"]))
            if (lo or hi) and not in_range(d):
                continue
            first = next((ln for ln in richtext.to_plain(r["body"], links="name").split("\n") if ln.strip()), "")
            text = (r["title"] or first.strip() or re.sub(r"\.\w+$", "", r["name"] or "")).strip()
            text = _no_mentions(text)
            photos.append({"id": r["id"], "url": f"/api/tasks/{r['task_id']}/images/{r['id']}", "caption": text[:80].strip(),
                           "date": d, "include": True})
        # HSEQ: who logged time on these cards (in the period), and since the project started
        cur = await db.execute(f"""SELECT user_id, work_date, COALESCE(minutes, 0) AS m FROM task_time WHERE task_id IN ({marks})""", card_ids)
        logs = [dict(r) for r in await cur.fetchall()]
        team: Dict[int, dict] = {}
        titles = saved.get("titles") or {}
        for lg in logs:
            if not lg["user_id"] or not lg["work_date"] or ((lo or hi) and not in_range(lg["work_date"])):
                continue
            p = team.setdefault(lg["user_id"], {"name": names.get(lg["user_id"]) or "", "title": titles.get(names.get(lg["user_id"]) or "", ""),
                                                "start": lg["work_date"], "end": lg["work_date"], "hours": 0.0, "remarks": ""})
            p["start"], p["end"] = min(p["start"], lg["work_date"]), max(p["end"], lg["work_date"])
            p["hours"] += lg["m"] / 60
        team_list = sorted(team.values(), key=lambda p: p["name"])
        for p in team_list:
            p["hours"] = round(p["hours"], 2)
        cur = await db.execute("""SELECT COUNT(DISTINCT user_id), COALESCE(SUM(minutes), 0) FROM task_time
                                   WHERE task_id IN (SELECT id FROM tasks WHERE id = ? OR project_id = ?) AND (work_date IS NULL OR work_date <= ?)""",
                               (root["id"], root["id"], report_day))
        cum_people, cum_min = await cur.fetchone()
        today_hours = round(sum(p["hours"] for p in team_list), 2)
        rows = {str(x["row"]): list((saved.get("hseq_rows") or {}).get(str(x["row"]), ["", "", ""])) for x in defaults["hseq"]}
        rows["6"][:2] = [len(team_list) or "", cum_people or ""]
        rows["8"][:2] = [f"{today_hours:g}hr" if today_hours else "", f"{round(cum_min / 60, 2):g}hr" if cum_min else ""]
        rows["10"][:2] = list(rows["8"][:2])
        hseq = {"itp": saved.get("itp", defaults["itp"]), "labels": defaults["hseq"], "groups": defaults["hseq_groups"],
                "rows": rows, "team": team_list, "others": saved.get("others") or []}
        risks = saved.get("risks") or [r["checked"] for r in defaults["risks"]]
        return {"key": key, "project": {"id": root["id"], "title": root["title"]}, "cards": [{"id": c["id"], "title": c["title"]} for c in cards],
                "range": {"start": lo, "end": hi}, "header": header, "risk_labels": [r["label"] for r in defaults["risks"]], "risks": risks,
                "sections": sections, "progress": progress, "note": richtext.to_plain(cards[0].get("description"), links="name (url)") if single else "",
                "photos": photos, "hseq": hseq}
    finally:
        await db.close()


# ---------------------------------------------------------------- the workbook
class Row(BaseModel):
    name: str = ""
    date: Optional[str] = None
    author: Optional[str] = None
    done: bool = False


class Photo(BaseModel):
    id: int
    caption: str = ""


class Person(BaseModel):
    name: str = ""
    title: Optional[str] = ""
    start: Optional[str] = None
    end: Optional[str] = None
    hours: Any = None
    remarks: Optional[str] = ""


class DailyIn(BaseModel):
    key: str = ""
    header: Dict[str, Any] = {}
    risks: List[bool] = []
    sections: Dict[str, List[Row]] = {}
    progress: Dict[str, Any] = {}
    note: str = ""
    photos: List[Photo] = []
    itp: Optional[str] = None
    hseq_rows: Dict[str, List[Any]] = {}
    team: List[Person] = []
    others: List[Person] = []
    filename: str = ""


def _photo_bytes(data: bytes) -> tuple:
    """(bytes, extension): pictures go in as PNG or JPEG, very large ones scaled down."""
    try:
        from PIL import Image
        with Image.open(io.BytesIO(data)) as im:
            im.load()
            fmt = (im.format or "").upper()
            if max(im.size) > 2400:
                im.thumbnail((2400, 2400))
            elif fmt in ("PNG", "JPEG"):
                return data, "png" if fmt == "PNG" else "jpeg"
            out = io.BytesIO()
            if im.mode in ("RGBA", "LA", "P"):
                im.save(out, "PNG", optimize=True)
                return out.getvalue(), "png"
            im.convert("RGB").save(out, "JPEG", quality=88)
            return out.getvalue(), "jpeg"
    except Exception:  # noqa: BLE001
        return data, "png"


@router.post("/api/reports/daily")
async def daily(body: DailyIn, request: Request):
    user = current_user(request)
    tpl = await _template()
    db = await get_db()
    try:
        await _ensure_table(db)
        m = re.fullmatch(r"p(\d+)", body.key or "")   # the project / card the report was filled in for (prefill's key)
        if not m:
            raise HTTPException(status_code=400, detail="請先選擇卡片或專案")
        from .tasks import _get_visible
        try:
            root = await _get_visible(db, int(m.group(1)), user)
        except HTTPException:
            raise HTTPException(status_code=404, detail="找不到卡片（或你沒有權限看到）")
        wanted = _tags()
        if not await _tagged(db, root, wanted):
            cur = await db.execute("SELECT * FROM tasks WHERE project_id = ?", (root["id"],))
            if not any([await _tagged(db, dict(r), wanted) for r in await cur.fetchall()]):
                raise HTTPException(status_code=400, detail=f"這份日報範本只用於標籤 {'、'.join('#' + t for t in wanted)} 的卡片或專案")
        photos = []
        for p in body.photos[:60]:
            cur = await db.execute("SELECT task_id, stored, mime FROM task_images WHERE id = ? AND kind = 'image'", (p.id,))
            r = await cur.fetchone()
            if not r:
                continue
            try:
                await _get_visible(db, r["task_id"], user)  # only pictures of cards the person may see
            except HTTPException:
                continue
            path = img.path(r["stored"])
            if not path or not path.is_file():
                continue
            data, ext = _photo_bytes(path.read_bytes())
            photos.append((p.caption, data, ext))
        data = {"header": body.header, "risks": body.risks,
                "sections": {k: [x.model_dump() for x in v] for k, v in body.sections.items()},
                "progress": body.progress, "note": body.note,
                "hseq": {"itp": body.itp, "rows": body.hseq_rows,
                         "team": [x.model_dump() for x in body.team], "others": [x.model_dump() for x in body.others]}}
        try:
            out = D.fill(tpl, data, photos)
        except D.TemplateError as e:
            raise HTTPException(status_code=400, detail=str(e))
        if re.fullmatch(r"p\d+", body.key or ""):         # remember what the system does not know, for the next report
            saved = {"header": {k: (body.header.get(k) or "") for k in REMEMBER}, "risks": body.risks, "itp": body.itp,
                     "titles": {p.name: p.title for p in body.team if p.name and p.title},
                     "others": [x.model_dump() for x in body.others if x.name],
                     "hseq_rows": {k: [None, None, v[2] if len(v) > 2 else None] if k in ("6", "7", "8", "9", "10") else v
                                   for k, v in body.hseq_rows.items()}}
            await db.execute("""INSERT INTO report_defaults (key, data) VALUES (?, ?)
                                ON CONFLICT(key) DO UPDATE SET data = excluded.data, updated_at = CURRENT_TIMESTAMP""",
                             (body.key, json.dumps(saved, ensure_ascii=False)))
            await db.commit()
    finally:
        await db.close()
    h = body.header
    name = body.filename.strip() or f"{h.get('date') or date.today().isoformat()}_{h.get('author') or ''}_{h.get('project_name') or '日報'}"
    name = re.sub(r'[\\/:*?"<>|\r\n]+', "_", name)[:150] + ".xlsx"
    return Response(out, media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                    headers={"Content-Disposition": "attachment; filename*=UTF-8''" + quote(name)})
