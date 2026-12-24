"""每週回顧 (Weekly Review): one week's items per person and per project, and the same as an Excel file.
Everyone sees the cards they may see on the board (tasks._visible_sql); the work itself is app/weekly.py."""
import asyncio
import contextvars
import re
from datetime import date, datetime, timedelta
from typing import Optional
from urllib.parse import quote

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import Response
from pydantic import BaseModel, Field, field_validator

from .. import i18n, period, weekly
from ..auth import current_user
from ..database import ACTIVITY_SINCE, get_db
from .tasks import CHAIN_GUARD, COLUMNS, _enrich, _visible_sql, deps_out, project_titles, row_dict

router = APIRouter(prefix="/api/weekly", tags=["weekly"])


def _day(v: Optional[str]) -> Optional[str]:
    if v is None or not str(v).strip():
        return None
    v = str(v).strip()
    try:
        if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", v) or not 2000 <= int(v[:4]) <= 2200:
            raise ValueError
        date.fromisoformat(v)
    except ValueError:
        raise ValueError("日期格式應為 YYYY-MM-DD")
    return v


def _chunks(ids, n=400):
    ids = list(ids)
    for i in range(0, len(ids), n):
        yield ids[i:i + n], ",".join("?" * len(ids[i:i + n]))


async def _load(db, user: dict, day: Optional[str], zone: period.Zone) -> dict:
    """Everything of the week for the cards this user sees; closed ones only when something happened to them since."""
    mon = weekly.monday(day, zone)
    t0, t1 = weekly.utc_at(mon, zone), weekly.utc_at(mon + timedelta(days=7), zone)
    where, args = _visible_sql(user)
    cur = await db.execute(f"""SELECT {COLUMNS} FROM tasks t WHERE {where} AND REPLACE(t.created_at, 'T', ' ') < ?
                               AND (t.status NOT IN ('complete', 'canceled') OR REPLACE(COALESCE(t.closed_at, t.completed_at, t.updated_at), 'T', ' ') >= ?
                                    OR EXISTS (SELECT 1 FROM task_activity a WHERE a.task_id = t.id AND a.at >= ?))
                               ORDER BY t.sort_order, t.id""", (*args, t1, t0, t0))
    cards = [row_dict(r) for r in await cur.fetchall()]
    uids = {}
    out = {"cards": [], "subtasks": {}, "comments": {}, "times": {}, "zone": zone, "mon": mon}
    rows, logs, minutes = [], {}, {}
    span = period.Range(mon.isoformat(), (mon + timedelta(days=6)).isoformat())
    for part, marks in _chunks([c["id"] for c in cards]):
        got = {c["id"]: c for c in cards if c["id"] in set(part)}
        out["cards"] += await _enrich(db, [got[i] for i in part], user)
        cur = await db.execute(f"SELECT id, uid FROM tasks WHERE id IN ({marks})", part)
        uids.update({r[0]: r[1] for r in await cur.fetchall()})
        cur = await db.execute(f"SELECT * FROM task_comments WHERE task_id IN ({marks}) ORDER BY id", part)
        rows += await cur.fetchall()
        cur = await db.execute(f"""SELECT at, task_id, kind, row_uid, field, old, new, auto FROM task_activity
                                   WHERE task_id IN ({marks}) AND kind IN ('t', 's', 'm', 'conv') ORDER BY at, id""", part)
        for r in await cur.fetchall():
            logs.setdefault(r["task_id"], []).append(dict(r))
        cur = await db.execute(f"SELECT * FROM task_time WHERE task_id IN ({marks}) AND minutes IS NOT NULL", part)
        for e in await cur.fetchall():
            if span.has(period.day_of(e["work_date"]) or period.local_day_of_stamp(e["created_at"], zone)):
                minutes[e["comment_id"]] = minutes.get(e["comment_id"], 0) + (e["minutes"] or 0)
                out["times"].setdefault(e["task_id"], []).append(e)
    for c in out["cards"]:
        c["uid"] = uids.get(c["id"])
    for c in rows:
        out["comments"].setdefault(c["task_id"], []).append(c)
        if c["is_task"] and c["parent_id"] is None:
            out["subtasks"].setdefault(c["task_id"], []).append(c)
    for lst in out["subtasks"].values():
        lst.sort(key=lambda c: (c["sort_order"] if c["sort_order"] is not None else c["id"], c["id"]))
    cur = await db.execute("SELECT id, username, display_name, department FROM users")
    out["users"] = {u["id"]: {"username": u["username"], "name": u["display_name"] or u["username"], "department": u["department"]}
                    for u in await cur.fetchall()}
    spawned = set()
    pids = {c["project_id"] for c in out["cards"] if c.get("project_id")} | {c["id"] for c in out["cards"] if c.get("kind") == "project"}
    for part, marks in _chunks([c["id"] for c in out["cards"]]):
        cur = await db.execute(f"SELECT next_id FROM tasks WHERE next_id IN ({marks})", part)
        spawned |= {r[0] for r in await cur.fetchall()}
    titles = await project_titles(db, user, pids)
    from .. import projects as pj
    # the completion % as 專案總覽 shows it (only the projects this user sees)
    seen = [c["id"] for c in out["cards"] if c.get("kind") == "project"]
    analysis = await pj.analyze(db, seen) if seen else {"projects": []}
    pct = {p["id"]: p["pct"] for p in analysis["projects"]}
    out["titles"] = titles
    out["week"] = weekly.build(out["cards"], out["subtasks"], logs, minutes, out["comments"], out["users"], spawned, titles, pct, mon, zone)
    cur = await db.execute("SELECT value FROM settings WHERE key = ?", (ACTIVITY_SINCE,))
    since = await cur.fetchone()
    # the log started after this week did: its changes are not (all) known
    out["week"]["log_since"] = period.local_day_of_stamp(since[0], zone) if since and str(since[0]).replace("T", " ") > t0 else None
    return out


@router.get("")
async def get_week(request: Request, week: Optional[str] = None, tz: Optional[int] = None, tz_name: Optional[str] = None):
    """The week holding the day `week` (none: last week on Monday and Tuesday, else this week)."""
    user = current_user(request)
    try:
        day = _day(week)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    db = await get_db()
    try:
        out = (await _load(db, user, day, period.Zone(tz, tz_name)))["week"]
        me = user.get("id")
        out["me"] = me
        # the mail's CC: my direct 上級 (users.manager_id; else the nearest one 組織架構 gives)
        out["manager"] = None
        if me is not None:
            from ..team import chain_up
            up = await chain_up(db, me)
            if up:
                cur = await db.execute("SELECT display_name, username, email FROM users WHERE id = ? AND active = 1", (up[0],))
                m = await cur.fetchone()
                out["manager"] = {"name": m["display_name"] or m["username"], "email": m["email"]} if m else None
        return out
    finally:
        await db.close()


@router.get("/mailbook")
async def mailbook(request: Request, q: str = ""):
    """The mail dialog's address search: accounts here, then AD / Entra (people, mail groups, AD contacts; only read)."""
    return await find_mail(current_user(request), q)


async def find_mail(user: dict, q: str) -> list:
    """→ [{name, email, department, kind}], at most 12, each address once: names that start with the text first."""
    import logging
    from .. import config as C, entra, ldapauth, syncclient
    text = (q or "").strip()[:80]
    if len(text) < (2 if text.isascii() else 1):
        return []
    like = "%" + re.sub(r"([\\%_])", r"\\\1", text.lower()) + "%"
    db = await get_db()
    try:
        cur = await db.execute("""SELECT display_name, username, email, department FROM users WHERE active = 1 AND email LIKE '%_@_%'
                                  AND (lower(username) LIKE ?1 ESCAPE '\\' OR lower(display_name) LIKE ?1 ESCAPE '\\' OR lower(email) LIKE ?1 ESCAPE '\\')
                                  ORDER BY display_name LIMIT 12""", (like,))
        found = [{"name": r[0] or r[1], "email": r[2], "department": r[3] or "", "kind": "user"} for r in await cur.fetchall()]
    finally:
        await db.close()
    if not C.AUTH:                                   # a linked standalone copy: the server's address book while online
        found += await syncclient.remote_mailbook(text)
    loop = asyncio.get_running_loop()
    ask = []
    if ldapauth.directory_enabled():
        ask.append(loop.run_in_executor(None, ldapauth.search_mailbook, text))
    if C.AUTH and entra.directory_enabled():
        ask.append(loop.run_in_executor(None, lambda: [{"name": a["display_name"], "email": a["email"], "department": a["department"], "kind": "user"}
                                                       for a in entra.search_directory(text, 12)]))
        ask.append(loop.run_in_executor(None, lambda: [{**g, "department": "", "kind": "group"} for g in entra.search_groups(text)]))
    for got in await asyncio.gather(*ask, return_exceptions=True):
        if isinstance(got, BaseException):
            logging.getLogger("tool_table.weekly").warning("address search failed: %s", got)
        else:
            found += got
    out, seen = [], set()
    for p in found:
        mail = str(p.get("email") or "").strip()
        if "@" in mail and mail.lower() not in seen:
            seen.add(mail.lower())
            out.append({"name": str(p.get("name") or mail), "email": mail, "department": str(p.get("department") or ""), "kind": p.get("kind") or "user"})
    t = text.lower()
    out.sort(key=lambda p: not (p["email"].lower().startswith(t) or p["name"].lower().startswith(t)))
    return out[:12]


class WeeklyExportIn(BaseModel):
    week: Optional[str] = None
    tz: Optional[int] = None
    tz_name: Optional[str] = Field(None, max_length=64)
    by: str = "person"                     # person | project
    id: Optional[int] = None               # whose (which project's) week; None with all = false: 未指派 / 一般工作
    all: bool = False                      # everyone I see

    @field_validator("week")
    @classmethod
    def v_week(cls, v):
        return _day(v)


@router.post("/export.xlsx")
async def export_week(body: WeeklyExportIn, request: Request):
    """The three lists (sheet 每週回顧) and the usual 工作報告 of the same items (it can be imported back)."""
    from .. import xlsx_export
    user = current_user(request)
    zone = period.Zone(body.tz, body.tz_name)
    db = await get_db()
    try:
        got = await _load(db, user, body.week, zone)
        data = got["week"]
        groups = data["projects"] if body.by == "project" else data["people"]
        if not body.all:
            groups = [g for g in groups if g["id"] == body.id]
        if not groups:
            raise HTTPException(status_code=404, detail="這一週沒有可以匯出的項目")
        items = data["items"]
        used = {k for g in groups for n in ("changed", "new", "next", "hot") for k in g[n]}
        keep = {}
        for k in used:                                     # the listed subtasks and the ones above them
            it = items[k]
            ids = keep.setdefault(it["card"], set())
            by_id = {x["id"]: x for x in got["subtasks"].get(it["card"], [])} if it["sub"] else {}
            cid, n = it["sub"], 0
            while cid and cid not in ids and n <= CHAIN_GUARD:
                ids.add(cid)
                cid, n = (by_id[cid]["task_parent_id"] if cid in by_id else None), n + 1
        cards = [c for c in got["cards"] if c["id"] in keep]
        subs = {c["id"]: got["subtasks"].get(c["id"], []) for c in cards}
        every = [x for lst in subs.values() for x in lst]
        dep_map = await deps_out(db, [x["deps"] for x in every])
    finally:
        await db.close()
    names = {i: u["name"] for i, u in got["users"].items()}
    if i18n.lang() == "en":
        cards = i18n.seeded_names(cards)
    times = {c["id"]: [e for e in got["times"].get(c["id"], []) if e["comment_id"] in keep[c["id"]]] for c in cards}
    w = data["week"]
    rng = period.Range(w["from"], w["to"])
    author = i18n.seeded_name(user.get("display_name")) or user.get("username") or ""
    who = groups[0]["name"] if len(groups) == 1 else i18n.tr("全部")
    per = {"range": rng, "zone": zone, "keep": keep, "label": f"W{w['no']} {xlsx_export.range_label(rng)}", "scope": who,
           "weekly": {"data": data, "groups": groups, "who": who, "by": body.by}}
    ctx = contextvars.copy_context()                       # the worker thread keeps the request's language
    raw = await asyncio.get_running_loop().run_in_executor(
        None, lambda: ctx.run(xlsx_export.build_report, cards, subs, got["comments"], times, names, author,
                              sub_deps={x["id"]: dep_map[x["deps"]] for x in every if x["deps"] and dep_map.get(x["deps"])},
                              project_titles=got["titles"], period=per))
    safe = re.sub(r'[\\/:*?"<>|\s]+', "_", who)[:40]
    name = f"Weekly-Output-{w['year']}-W{w['no']:02d}-{safe}.xlsx"
    return Response(raw, media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", headers={
        "Content-Disposition": f"attachment; filename=\"weekly-{w['year']}-W{w['no']:02d}.xlsx\"; filename*=UTF-8''{quote(name)}",
        "Cache-Control": "no-store",
    })
