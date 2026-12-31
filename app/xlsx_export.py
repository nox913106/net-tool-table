"""
Board cards → a one-sheet progress report (.xlsx) for supervisors, and back.

Layout (sheet 「工作報告」)
  rows 1-3   title, who / when / scope, status summary and overall completion
  row 5      column headers (repeated on every printed page)
  rows 6…    the tree:
               (none)  主任務   card            (the head of its numbering; completion % = its subtasks + collaborators)
               A       子任務   └ subtask       (a phase; A1 its work, A1-1, A1-1.1 the next levels — app/numbering.py)
               B       協作     └ collaborator  (co-assignee / @mentioned without a subtask of their own)
             numbers restart in every card
             Excel outline grouping folds a card's children (+/- on the left).
Columns  編號 類型 項目 標籤 負責人 狀態 優先 開始 到期 里程碑 前置任務 完成% 預估(h) 實際(h) 最新進度／說明 備註 系統ID
  里程碑 (◆) can be set / cleared on import (◆／是 → set, 否 → clear, empty → unchanged); 前置任務 lists the
  predecessors by their number in this report (or 「card › item」 when not in it); on import the numbers
  set the predecessors (「…」 references to items outside the file are left as they are).
  系統ID (T12 / S45 / C7) lets the same file be imported back to update those items; rows without
  one are created. 備註 is free space for the reader and is ignored on import.
  Under each subtask its work log follows (類型 工時: date, hours, who, note; outline level 2) —
  report only, skipped on import.
Printing: A4 landscape, fit to one page wide, header row repeated, page numbers in the footer;
the 系統ID column is outside the print area.
The caller passes only cards the user may see (routes/tasks.py export_xlsx).
"""
import io
import re
from datetime import date, datetime, timedelta
from typing import Dict, List, Optional

from openpyxl import Workbook, load_workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter
from openpyxl.worksheet.datavalidation import DataValidation

from . import richtext
from .i18n import seeded_name, sys_mark, tr
from .numbering import TOKEN, child, from_path, to_path
from .period import Zone, local_day_of_stamp

STATUS_ZH = {"recurring": "週期工作", "overdue": "過期未結案", "planning": "規劃中", "new": "新建", "ongoing": "進行中", "pending": "待確認",
             "onhold": "暫緩", "complete": "完成", "canceled": "取消"}
PRIORITY = {"low": "低", "normal": "一般", "high": "高"}
KIND = {"card": "主任務", "sub": "子任務", "collab": "協作", "time": "工時"}   # 工時 = a work log row (report only)
COLLAB_DONE, COLLAB_OPEN = "完成", "未完成"
ILLEGAL = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f]")           # characters Excel refuses
STATUS_FILL = {"recurring": "CCFBF1", "overdue": "FFE4E6", "planning": "E0E7FF", "new": "F1F5F9", "ongoing": "DBEAFE", "pending": "FEF3C7",
               "onhold": "F3E8FF", "complete": "D1FAE5", "canceled": "FEE2E2"}
HEAD_FILL = PatternFill("solid", fgColor="1E3A8A")
CARD_FILL = PatternFill("solid", fgColor="EEF2FF")
THIN = Side(style="thin", color="CBD5E1")
BOX = Border(left=THIN, right=THIN, top=THIN, bottom=THIN)
SHEET = "工作報告"
HEADER_ROW = 5
# (header, width, kind)
COLUMNS = [("編號", 7, ""), ("類型", 8, ""), ("項目", 44, "wrap"), ("標籤", 14, "wrap"), ("歸屬專案", 16, "wrap"), ("負責人", 16, "wrap"), ("狀態", 11, ""), ("優先", 6, ""),
           ("開始", 16, "date"), ("到期", 16, "date"), ("里程碑", 7, ""), ("前置任務", 18, "wrap"), ("時段", 16, "wrap"), ("完成%", 8, "pct"), ("預估(h)", 8, "hours"), ("實際(h)", 8, "hours"),
           ("最新進度／說明", 52, "wrap"), ("備註", 22, "wrap"), ("系統ID", 9, "")]
COL = {c[0]: i for i, c in enumerate(COLUMNS)}
# rows are assembled without 歸屬專案 / 時段 and widened just before writing
OLD = [c[0] for c in COLUMNS if c[0] not in ("歸屬專案", "時段")]
OLD_COL = {n: i for i, n in enumerate(OLD)}
KIND_PROJECT = "專案"
PRINT_COLS = len(COLUMNS) - 1                                  # 系統ID is not printed


def _get(row, key, default=None):
    """A column of a sqlite row or a dict, or default when the row has no such column."""
    try:
        return row[key]
    except (KeyError, IndexError):
        return default


def _txt(v):
    if v is None:
        return None
    v = ILLEGAL.sub("", str(v))
    if v[:1] in ("=", "+", "-", "@"):                            # never let a cell become a formula
        v = "'" + v
    return v[:32000]


def _dt(v):
    """'YYYY-MM-DD' → date, 'YYYY-MM-DDTHH:MM' / SQLite timestamps → datetime (Excel dates)."""
    if not v:
        return None
    s = str(v).replace(" ", "T")
    try:
        if len(s) == 10:
            return datetime.strptime(s, "%Y-%m-%d").date()
        return datetime.fromisoformat(s[:19])
    except ValueError:
        return _txt(v)


def _hours(minutes):
    return round(minutes / 60, 2) if minutes else None


def _one_line(text, limit=240):
    s = " ".join((text or "").split())
    return s if len(s) <= limit else s[:limit - 1] + "…"


def _md_line(text, limit=240):
    """A description / comment (Markdown) on one line: plain text, links as "name (url)", bullets as "• "."""
    return _one_line(richtext.to_plain(text, links="name (url)", keep_lines=False), limit)


def _md(ts):
    d = _dt(ts)
    return f"{d.month}/{d.day}" if isinstance(d, (date, datetime)) else ""


def lead_and_collaborators(card: dict, subtasks: list):
    """主責 and the collaborators who count (same rule as the board): lead = creator if also an assignee,
    else the first assignee, else the creator; collaborators = other assignees and @mentioned people
    without a subtask of their own (a creator who only handed the card out is not one)."""
    assignees = card.get("assignees") or []
    owner = card.get("owner")
    lead = next((a for a in assignees if owner and a["id"] == owner["id"]), None) or (assignees[0] if assignees else owner)
    with_sub = {s["assignee_id"] for s in subtasks if s["assignee_id"]}
    seen = {lead["id"]} if lead else set()
    out = []
    for p, why in [*[(a, "共同負責") for a in assignees], *[(m, "@協作") for m in card.get("mentions") or []]]:
        if p["id"] in seen or p["id"] in with_sub:
            continue
        seen.add(p["id"])
        out.append({**p, "why": why})
    return lead, out


def _latest(comments: list, names: Dict[int, str], under: Optional[int], zone: Zone):
    """Newest comment in a thread: under=None → the card's own threads (not subtasks); else replies to that subtask.
    Its date is the reader's local day (created_at is UTC)."""
    pick = None
    roots = {c["id"]: c for c in comments if c["parent_id"] is None}
    for c in comments:
        if under is None:
            root = roots.get(c["parent_id"]) if c["parent_id"] else c
            if not root or root["is_task"]:
                continue
        elif c["parent_id"] != under:
            continue
        if not (c["body"] or "").strip():
            continue
        if pick is None or (c["created_at"] or "", c["id"]) > (pick["created_at"] or "", pick["id"]):
            pick = c
    if not pick:
        return None
    who = names.get(pick["user_id"]) if pick["user_id"] else None
    return f"{_md(local_day_of_stamp(pick['created_at'], zone))} {seeded_name(who) or tr('本機')}{tr('：')}{sys_mark(_md_line(pick['body']))}"


def _next_title(p) -> str:
    """The next milestone's title; 結案 (the project's own due date, written by the server) in the reader's language."""
    n = p["next"]
    if n.get("title") == "結案" and n.get("key") == f"t:{p.get('id')}":
        return tr("結案")
    return n["title"]


def _blocked_text(card, zone: Zone):
    b = card.get("blocked")
    if not b or card["status"] in ("complete", "canceled"):
        return None
    return tr("⛔ 卡住（{0} 起）：{1}", _md(local_day_of_stamp(b['since'], zone)), _one_line(b['reason']))


def _is_late(due, status, today: date) -> bool:
    if not due or status in ("complete", "canceled"):
        return False
    d = due if isinstance(due, date) and not isinstance(due, datetime) else due.date() if isinstance(due, datetime) else None
    return bool(d and d < today)


def _sheet_head(ws, title, note, cols):
    ws["A1"] = title
    ws["A1"].font = Font(bold=True, size=14, color="1E3A8A")
    ws["A2"] = note
    ws["A2"].font = Font(color="475569")
    for i, (name, width) in enumerate(cols, start=1):
        ws.column_dimensions[get_column_letter(i)].width = width
        c = ws.cell(row=4, column=i, value=name)
        c.font = Font(bold=True, color="FFFFFF")
        c.fill = HEAD_FILL
        c.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
        c.border = BOX
    ws.freeze_panes = "B5"


def _extra_sheets(wb, analysis: dict, today):
    """專案總覽 / 人員負載 / 問題清單 — computed by app.projects.analyze for the cards in this report."""
    if not analysis:
        return
    red = PatternFill("solid", fgColor="FEE2E2")
    amber = PatternFill("solid", fgColor="FEF3C7")
    projects = analysis.get("projects") or []
    if projects:
        ws = wb.create_sheet("專案總覽")
        cols = [("排序", 6), ("專案", 34), ("狀態", 10), ("完成%", 8), ("預計完成", 12), ("基準線完成", 12), ("落後（天）", 10), ("下個里程碑", 26),
                ("逾期", 7), ("卡住", 7), ("排程衝突", 9), ("跨專案前置", 10), ("時段衝突", 9), ("歸屬的一般卡", 12)]
        _sheet_head(ws, "專案總覽", f"依主管排序；以本報告範圍內的卡片計算　製表日 {today:%Y-%m-%d}", cols)
        for r, p in enumerate(projects, start=5):
            pr = p["problems"]
            vals = [p["rank"], _txt(p["title"]), STATUS_ZH.get(p["status"], p["status"]), (p["pct"] or 0) / 100,
                    _dt(p["end"]), _dt(p["base_due"]), p["slip"],
                    _txt(f"{_next_title(p)} {p['next']['due'][5:].replace('-', '/')}") if p.get("next") else None,
                    pr["overdue"], pr["blocked"], pr["conflict"], pr["xdep"], pr["window"], len(p["attached"])]
            for c, v in enumerate(vals, start=1):
                cell = ws.cell(row=r, column=c, value=v)
                cell.border = BOX
                if c == 4:
                    cell.number_format = "0%"
                if c in (5, 6) and v is not None:
                    cell.number_format = "yyyy-mm-dd"
            if (p["slip"] or 0) > 0:
                ws.cell(row=r, column=7).fill = red
            if p["problem_items"]:
                ws.cell(row=r, column=2).fill = amber
    load = analysis.get("load") or []
    if load:
        ws = wb.create_sheet("人員負載")
        w0 = date.fromisoformat(analysis["week0"])
        limit = analysis["load_hours"]
        cols = [("人員", 16)] + [((f"本週 {(w0 + timedelta(days=7 * k)):%m/%d} 週（小時）" if k == 0 else f"{(w0 + timedelta(days=7 * k)):%m/%d} 週（小時）"), 13) for k in range(6)] + [("本週項目", 9), ("本週未填預估", 12)]
        _sheet_head(ws, "人員負載", f"每週到期的未完成項目預估工時合計（跨所有專案與一般卡）；上限 {limit:g} 小時，未填預估的項目以 {analysis['default_hours']:g} 小時計　以本報告範圍計算", cols)
        for r, p in enumerate(load, start=5):
            ws.cell(row=r, column=1, value=_txt(seeded_name(p["name"]))).border = BOX
            for k, w in enumerate(p["weeks"][:6], start=2):
                cell = ws.cell(row=r, column=k, value=w["hours"])
                cell.border = BOX
                cell.number_format = "0.0"
                if w["hours"] > limit:
                    cell.fill = red
                elif w["hours"] > limit * .8:
                    cell.fill = amber
            ws.cell(row=r, column=8, value=p["weeks"][0]["count"]).border = BOX
            ws.cell(row=r, column=9, value=p["weeks"][0]["no_estimate"]).border = BOX
    problems = analysis.get("problems") or []
    if problems:
        ws = wb.create_sheet("問題清單")
        cols = [("類型", 14), ("項目", 36), ("卡片／專案", 30), ("負責", 14), ("說明", 50), ("到期", 12)]
        _sheet_head(ws, "問題清單", "逾期、卡住、排程衝突、跨專案前置延誤、時段衝突、人員超載（3 天內到期屬於正常排程，不列入）", cols)
        for r, p in enumerate(problems, start=5):
            vals = [p["type_zh"], _txt(p["title"]), _txt(p["card_title"]), _txt(p.get("who_name")), _txt(p["text"]), _dt(p["due"])]
            for c, v in enumerate(vals, start=1):
                cell = ws.cell(row=r, column=c, value=v)
                cell.border = BOX
                cell.alignment = Alignment(vertical="top", wrap_text=c in (2, 3, 5))
                if c == 6 and v is not None:
                    cell.number_format = "yyyy-mm-dd"
            if p["type"] in ("overdue", "blocked", "xdep"):
                ws.cell(row=r, column=1).font = Font(bold=True, color="DC2626")


def build_report(cards: List[dict], subtasks: Dict[int, list], comments: Dict[int, list], times: Dict[int, list],
                 names: Dict[int, str], author: str = "", now: Optional[datetime] = None,
                 sub_deps: Optional[Dict[int, list]] = None, analysis: Optional[dict] = None,
                 project_titles: Optional[Dict[int, str]] = None, scope_note=None, gantt: Optional[str] = None,
                 period: Optional[dict] = None, zone: Optional[Zone] = None) -> bytes:
    """cards: enriched rows (owner / assignees / mentions as dicts with id, username, name, done).
    subtasks / comments / times are keyed by card id; names maps user id → display name.
    period (時段工作報告, routes/tasks.py export_xlsx): {range, zone, keep: card id → the subtask ids listed, hits, planned,
    scope, label} — only those subtasks are written (with their usual numbers; no collaborator rows), times hold only
    the work logged in the range, and a 時段摘要 sheet (add_period_summary) comes first.
    zone: the reader's time zone for the dates of comments (default: the period's, else the server's local time)."""
    zone = zone or (period or {}).get("zone") or Zone()
    names = {k: seeded_name(v) for k, v in names.items()}           # 本機管理員 → Local administrator (English only)
    now = now or datetime.now()
    today = now.date()
    wb = Workbook()
    ws = wb.active
    ws.title = SHEET
    rows = []                                            # (level, values, status, late)
    analysis = analysis or {}
    project_titles = project_titles or {}
    win_title = {w["id"]: w["title"] + f"（{w['from'][5:].replace('-', '/')}" + (f"–{w['to'][5:].replace('-', '/')}" if w["to"] != w["from"] else "") + "）"
                 for w in analysis.get("windows") or []}
    wide = {}                                            # id(values) → (歸屬專案, 時段)
    sub_deps = sub_deps or {}
    number = {}                                          # "s:45" → (its number in its card: A, A1, A1-1 …, card id)
    pending_deps = []                                    # (row values, [{key, title, card, lag}]) filled in at the end
    MS = "◆"
    tally, done_all, total_all, late_n, blocked_n, hours_all = {}, 0, 0, 0, 0, 0

    keep = period["keep"] if period else None
    for n, t in enumerate(cards, start=1):
        subs = subtasks.get(t["id"], [])
        shown = keep.get(t["id"], set()) if keep is not None else None      # None: every subtask
        lead, collab = lead_and_collaborators(t, subs)
        top = [s for s in subs if not (s["task_parent_id"] if "task_parent_id" in s.keys() else None)]
        counted = [s for s in top if (s["status"] or "new") != "canceled"]
        done = sum(1 for s in counted if s["status"] == "complete") + sum(1 for c in collab if c.get("done"))
        total = len(counted) + len(collab)
        if t["status"] == "complete":                # a finished card is 100 %, whoever did not tick their own part
            done = total
        pct = (done / total) if total else (1.0 if t["status"] == "complete" else None)
        card_times = times.get(t["id"], [])
        est = sum(s["estimate_minutes"] or 0 for s in subs)
        spent = sum(e["minutes"] or 0 for e in card_times)
        tally[t["status"]] = tally.get(t["status"], 0) + 1
        if total:
            done_all, total_all = done_all + done, total_all + total
        else:
            done_all, total_all = done_all + (t["status"] == "complete"), total_all + (t["status"] != "canceled")
        due = _dt(t["due_at"])
        late = _is_late(due, t["status"], today) or t["status"] == "overdue"
        late_n += late
        blocked_n += bool(_blocked_text(t, zone))
        cmts = comments.get(t["id"], [])
        rows.append((0, [
            None, KIND_PROJECT if t.get("kind") == "project" else KIND["card"], _txt(t["title"]), _txt(" ".join("#" + x for x in t.get("tags") or [])) or None,
            _txt(seeded_name(lead["name"])) if lead else None, STATUS_ZH.get(t["status"], t["status"]),
            PRIORITY.get(t["priority"], t["priority"]), None if t.get("milestone") else _dt(t["start_at"]), due,
            MS if t.get("milestone") else None, None, pct, _hours(est), _hours(spent),
            _txt(_blocked_text(t, zone) or _latest(cmts, names, None, zone) or (_md_line(t["description"]) or None)), None, f"T{t['id']}"], t["status"], late))
        # the card heads its own numbering and has no number (predecessors on a card are written by its name)
        wide[id(rows[-1][1])] = (_txt(project_titles.get(t.get("project_id"))) if t.get("project_id") else None, win_title.get(t.get("win")))
        if t.get("deps"):
            pending_deps.append((rows[-1][1], t["deps"], t["id"]))
        kids = {}
        for s in subs:
            kids.setdefault(s["task_parent_id"] if "task_parent_id" in s.keys() else None, []).append(s)

        def own_minutes(sid):
            return sum(e["minutes"] or 0 for e in card_times if e["comment_id"] == sid)

        def tree_minutes(sid):
            return own_minutes(sid) + sum(tree_minutes(k["id"]) for k in kids.get(sid, []))

        def emit(s, num, level):
            """A subtask row, its work log, then its own subtasks (outline levels follow the tree)."""
            nonlocal hours_all
            st = s["status"] or "new"
            # a body that only repeats the title (as typed, or once read as Markdown) is no description
            title = (s["title"] or "").strip()
            plain = richtext.to_plain(s["body"], links="name (url)").strip()
            desc = s["body"] if plain and title not in (plain, plain.lstrip("• ").strip(), (s["body"] or "").strip()) else None
            sdue = _dt(s["due_at"])
            children = kids.get(s["id"], [])
            rows.append((level, [
                num, KIND["sub"], _txt("　" * (level - 1) + "└ " + (s["title"] or "子任務")), None,
                _txt(names.get(s["assignee_id"])) if s["assignee_id"] else None,
                STATUS_ZH.get(st, st), PRIORITY.get(s["priority"] or "normal"), None if _get(s, "milestone") else _dt(s["start_at"]), sdue,
                MS if _get(s, "milestone") else None, None,
                1.0 if st == "complete" else 0.0 if st != "canceled" else None, _hours(s["estimate_minutes"]),
                _hours(tree_minutes(s["id"]) if children else own_minutes(s["id"])),
                _txt(_latest(cmts, names, s["id"], zone) or (_md_line(desc) or None)), None, f"S{s['id']}"], st, _is_late(sdue, st, today)))
            number[f"s:{s['id']}"] = (num, t["id"])
            wide[id(rows[-1][1])] = (None, win_title.get(_get(s, "win")))
            if sub_deps.get(s["id"]):
                pending_deps.append((rows[-1][1], sub_deps[s["id"]], t["id"]))
            # the work log of this subtask: one row per entry (date, hours, who, what) — ignored on import
            logs = sorted((e for e in card_times if e["comment_id"] == s["id"]),
                          key=lambda e: (e["work_date"] or str(e["created_at"] or ""), e["id"]))
            for e in logs:
                day = _dt(e["work_date"]) if e["work_date"] else None
                label = (f"{day:%m/%d} " if day else "") + (_one_line(e["note"]) or "工時")
                rows.append((min(level + 1, 7), [
                    None, KIND["time"], _txt("　" * level + "· " + label), None, _txt(names.get(e["user_id"])) if e["user_id"] else None,
                    None, None, day, None, None, None, None, None, _hours(e["minutes"]), _txt(e["note"]) or None, None, None], None, False))
                hours_all += (e["minutes"] or 0)
            for k, kid in enumerate(children, start=1):
                if shown is None or kid["id"] in shown:
                    emit(kid, child(num, level + 1, k), level + 1)

        m = 0
        for s in kids.get(None, []):
            m += 1
            if shown is None or s["id"] in shown:
                emit(s, child("", 1, m), 1)
        for c in collab if shown is None else ():
            m += 1
            rows.append((1, [
                child("", 1, m), KIND["collab"], _txt(tr("└ 協作（{0}）", tr(c['why']))), None, _txt(seeded_name(c["name"])), COLLAB_DONE if c.get("done") else COLLAB_OPEN,
                None, None, None, None, None, 1.0 if c.get("done") else 0.0, None, None, None, None, f"C{c['id']}"],
                "complete" if c.get("done") else None, False))

    # predecessors by their number when they are in the same card (numbers restart in every card); others by name
    titles = {f"t:{t['id']}": t["title"] for t in cards}
    for values, deps, own in pending_deps:
        parts = []
        for d in deps:
            num, card_of = number.get(d["key"]) or (None, None)
            where = num if num and card_of == own else None
            if not where:
                card = titles.get(f"t:{d.get('card')}")
                where = f"「{d['title']}」" if d["key"].startswith("t:") or not card else f"「{card} › {d['title']}」"
            parts.append(where + (tr("（{0} 天）", f"{'+' if d.get('lag', 0) > 0 else ''}{d['lag']}") if d.get("lag") else ""))
        values[OLD_COL["前置任務"]] = _txt(tr("、").join(parts))
    for k, (level, values, status, late) in enumerate(rows):
        pj, wt = wide.get(id(values), (None, None))
        rows[k] = (level, values[:4] + [pj] + values[4:OLD_COL["前置任務"] + 1] + [wt] + values[OLD_COL["前置任務"] + 1:], status, late)
    # ---- report header
    last_col = get_column_letter(PRINT_COLS)
    ws["A1"] = "工作進度報告"
    ws["A1"].font = Font(bold=True, size=16, color="1E3A8A")
    from .i18n import lang
    scope_txt = f"{len(cards)} 項主任務"
    if scope_note:                                   # 依人員匯出: (who, statuses, kind)
        who, sts, kind = scope_note
        scope_txt = f"人員 {who}" + (f"（{'、'.join(sts)}）" if sts else "") + \
            {"ops": "，一般維運", "project": "，專案"}.get(kind, "") + f"，{len(cards)} 項主任務"
    if period:                                       # 時段工作報告: the range, what the board showed, and that only its work log counts
        scope_txt = "，".join(x for x in [tr("只含時段 {0}", period["label"]) + (tr("（{0}）", period["scope"]) if period["scope"] else ""),
                                         tr("只看未完成") if period["range"].open else "", tr("{0} 項主任務", len(cards)),
                                         tr("工時只計時段內")] if x)
        if lang() == "en":
            scope_txt = scope_txt.replace("，", ", ")
        ws["A1"] = tr("工作進度報告　{0}", period["label"])
    if lang() == "en":                               # the same header in English (the people's names as they are)
        if not period:
            scope_txt = tr("{0} 項主任務", len(cards))
        if scope_note:
            scope_txt = tr("人員 {0}", who) + (f" ({', '.join(tr(x) for x in sts)})" if sts else "") \
                + {"ops": ", " + tr("一般維運"), "project": ", " + tr("專案")}.get(kind, "") + ", " + scope_txt
        ws["A2"] = _txt(tr("製表人：{0}　　製表時間：{1}　　範圍：{2}", seeded_name(author) if author else "—", f"{now:%Y-%m-%d %H:%M}", scope_txt))
    else:
        ws["A2"] = _txt(f"製表人：{author or '—'}　　製表時間：{now:%Y-%m-%d %H:%M}　　範圍：{scope_txt}")
    ws["A2"].font = Font(color="475569")
    order = ["overdue", "ongoing", "pending", "onhold", "new", "planning", "recurring", "complete", "canceled"]
    parts = [f"{STATUS_ZH[k]} {tally[k]}" for k in order if tally.get(k)]
    overall = f"整體完成率 {round(done_all / total_all * 100)}%" if total_all else ""
    ws["A3"] = _txt("　".join(x for x in ["／".join(parts), overall, f"逾期 {late_n} 項" if late_n else "",
                                         f"卡住 {blocked_n} 項" if blocked_n else "",
                                         f"工時合計 {hours_all / 60:.1f} 小時" if hours_all else ""] if x))
    ws["A3"].font = Font(bold=True)
    for r in (1, 2, 3):
        ws.merge_cells(f"A{r}:{last_col}{r}")
        ws.row_dimensions[r].height = 26 if r == 1 else 18
    # ---- table
    for i, (name, width, _) in enumerate(COLUMNS, start=1):
        ws.column_dimensions[get_column_letter(i)].width = width
        cell = ws.cell(row=HEADER_ROW, column=i, value=name)
        cell.font = Font(bold=True, color="FFFFFF")
        cell.fill = HEAD_FILL if name != "系統ID" else PatternFill("solid", fgColor="94A3B8")
        cell.alignment = Alignment(horizontal="center", vertical="center")
        cell.border = BOX
    ws.row_dimensions[HEADER_ROW].height = 22
    ws.sheet_properties.outlinePr.summaryBelow = False          # the card row is above its children
    r = HEADER_ROW
    for level, values, status, late in rows:
        r += 1
        for i, v in enumerate(values, start=1):
            ws.cell(row=r, column=i, value=v)
        if level:
            ws.row_dimensions[r].outline_level = min(level, 7)      # Excel groups at most 7 levels
        for i, cell in enumerate(ws[r], start=1):
            name, _, kind = COLUMNS[i - 1]
            cell.border = BOX
            cell.alignment = Alignment(vertical="top", wrap_text=kind == "wrap",
                                       horizontal="center" if name in ("編號", "類型", "狀態", "優先", "完成%", "里程碑") else None)
            if level == 2:
                cell.font = Font(color="475569", size=10)
            if level == 0:
                cell.fill = CARD_FILL
                if name in ("編號", "項目"):
                    cell.font = Font(bold=True)
            if name == "狀態" and status in STATUS_FILL:
                cell.fill = PatternFill("solid", fgColor=STATUS_FILL[status])
            if kind == "pct" and cell.value is not None:
                cell.number_format = "0%"
            elif kind == "hours" and cell.value is not None:
                cell.number_format = "0.0#"
            elif kind == "date" and cell.value is not None and not isinstance(cell.value, str):
                cell.number_format = "yyyy-mm-dd" if type(cell.value) is date else "yyyy-mm-dd hh:mm"
            if name == "到期" and late:
                cell.font = Font(bold=True, color="DC2626")
            if name == "系統ID":
                cell.font = Font(color="94A3B8", size=9)
            if name == "里程碑" and cell.value:
                cell.font = Font(bold=True, color="1E3A8A")
    last = max(r, HEADER_ROW + 1)
    # ---- helpers for whoever edits the file before importing
    dv = DataValidation(type="list", allow_blank=True, formula1='"' + ",".join(list(STATUS_ZH.values()) + [COLLAB_OPEN]) + '"')
    dv_p = DataValidation(type="list", allow_blank=True, formula1='"低,一般,高"')
    dv_k = DataValidation(type="list", allow_blank=True, formula1='"主任務,專案,子任務,協作"')
    dv_m = DataValidation(type="list", allow_blank=True, formula1='"◆,否"')
    for d, col in ((dv, "狀態"), (dv_p, "優先"), (dv_k, "類型"), (dv_m, "里程碑")):
        letter = get_column_letter(COL[col] + 1)
        d.add(f"{letter}{HEADER_ROW + 1}:{letter}{HEADER_ROW + 1000}")
        ws.add_data_validation(d)
    ws.freeze_panes = f"D{HEADER_ROW + 1}"
    ws.auto_filter.ref = f"A{HEADER_ROW}:{get_column_letter(len(COLUMNS))}{last}"
    # ---- printing
    ws.page_setup.orientation = "landscape"
    ws.page_setup.paperSize = ws.PAPERSIZE_A4
    ws.page_setup.fitToWidth = 1
    ws.page_setup.fitToHeight = 0
    ws.sheet_properties.pageSetUpPr.fitToPage = True
    ws.print_title_rows = f"{HEADER_ROW}:{HEADER_ROW}"
    ws.print_area = f"A1:{last_col}{last}"
    ws.page_margins.left = ws.page_margins.right = 0.4
    ws.page_margins.top, ws.page_margins.bottom, ws.page_margins.footer = 0.6, 0.75, 0.3
    ws.oddFooter.center.text = "第 &P 頁，共 &N 頁"
    ws.oddFooter.right.text = f"{now:%Y-%m-%d}"
    out = io.BytesIO()
    if gantt:                                          # 甘特圖 sheet right after the report (auto | day | week | month)
        from . import gantt_export
        listed = subtasks if keep is None else {k: [x for x in v if x["id"] in keep.get(k, ())] for k, v in subtasks.items()}
        gantt_export.add_sheet(wb, gantt_export.nodes(cards, listed, names, sub_deps), today, gantt)
    _extra_sheets(wb, analysis, today)
    from . import i18n
    if i18n.lang() == "en":
        localize_workbook(wb)
    if period and period.get("weekly"):                # 每週回顧: its own first sheet
        add_weekly_sheet(wb, author, now, **period["weekly"])
    elif period:                                       # written in the reader's language itself, after the rest is translated
        add_period_summary(wb, cards, subtasks, times, names, author, now, period, project_titles)
    wb.save(out)
    return out.getvalue()


# ------------------------------------------------------------------ 時段工作報告: the 時段摘要 sheet
PERIOD_SHEET = "時段摘要"
PERIOD_COLS = [("日期", 11), ("編號", 9), ("項目", 40), ("卡片／路徑", 34), ("負責人", 20), ("狀態", 11), ("符合原因", 32)]
WHY_ZH = {"period": "期間重疊", "start": "開始", "due": "到期", "ms": "里程碑", "started": "實際開始", "done": "完成"}


def _ymd(d: str) -> str:
    y, m, dd = d.split("-")
    return f"{int(y)}/{int(m)}/{int(dd)}"


def range_label(rng) -> str:
    """2026/12/1～2026/12/31 (the year always shown), 2026/12/1 起, 至 2026/12/31 — in the reader's language."""
    if rng.frm and rng.to:
        return _ymd(rng.frm) if rng.frm == rng.to else tr("{0}～{1}", _ymd(rng.frm), _ymd(rng.to))
    return tr("{0} 起", _ymd(rng.frm)) if rng.frm else tr("至 {0}", _ymd(rng.to))


def sub_numbers(subs: list) -> Dict[int, str]:
    """subtask id → its number in the report (A, A1, A1-1 …), the same walk as build_report."""
    kids = {}
    for x in subs:
        kids.setdefault(_get(x, "task_parent_id"), []).append(x)
    out = {}

    def walk(parent, num, level, n=0):
        if n > 1000:
            return
        for k, x in enumerate(kids.get(parent, []), start=1):
            code = child(num, level, k)
            out[x["id"]] = code
            walk(x["id"], code, level + 1, n + 1)
    walk(None, "", 1)
    return out


def add_period_summary(wb, cards: List[dict], subtasks: Dict[int, list], times: Dict[int, list], names: Dict[int, str],
                       author: str, now: datetime, period: dict, project_titles: Optional[Dict[int, str]] = None):
    """Sheet 1 of the 時段工作報告: title, the counts, per person, then 本期完成 / 逾期未完成 / 進行中 / 其他已結案 /
    下期預定 as small tables (date, number, item, card › path, owner, status, why). The counts are the board's:
    符合項目 = the board list 「時段內的工作」 (cards and subtasks); 下期預定 is extra, not counted in it."""
    from .i18n import lang
    rng, hits, zone = period["range"], period["hits"], period["zone"]
    today = zone.today()
    project_titles = project_titles or {}
    en = lang() == "en"
    sep = ", " if en else "、"
    order = {c["id"]: i for i, c in enumerate(cards)}
    nums, lead_of, by_ids, pos_of = {}, {}, {}, {}

    def numbers(card):
        cid = card["id"]
        if cid not in nums:
            subs = subtasks.get(cid, [])
            nums[cid] = sub_numbers(subs)
            by_ids[cid] = {x["id"]: x for x in subs}
            pos_of[cid] = {x["id"]: i for i, x in enumerate(subs)}
            lead_of[cid] = lead_and_collaborators(card, subs)[0]
        return nums[cid]

    def short(d):                                   # 12/17, or 2027/1/5 outside this year (the board's way)
        y, m, dd = d.split("-")
        return f"{int(m)}/{int(dd)}" if int(y) == today.year else _ymd(d)

    def why_text(why):
        return sep.join(tr(WHY_ZH[w["k"]]) + " " + (tr("{0}～{1}", short(w["d"]), short(w["d2"])) if w["k"] == "period" else short(w["d"]))
                        for w in why)

    def item(card, row, why, at):
        """One line of a section; row None = the card itself."""
        code = numbers(card)
        if row is None:
            lead = lead_of[card["id"]]
            owner = (lead["id"], seeded_name(lead["name"])) if lead else (None, None)
            pj = project_titles.get(card.get("project_id")) if card.get("project_id") else None
            return {"card": card, "row": None, "code": tr(KIND_PROJECT) if card.get("kind") == "project" else tr("卡片"),
                    "title": card["title"], "path": pj or "", "owner": owner, "status": card["status"] or "new",
                    "due": _get(card, "due_at"), "why": why, "at": at, "key": (order.get(card["id"], 1 << 30), 0, 0)}
        up, p, n = [], by_ids[card["id"]].get(row["task_parent_id"]), 0
        while p is not None and n < 1000:
            up.insert(0, p["title"] or tr("子任務"))
            p, n = by_ids[card["id"]].get(p["task_parent_id"]), n + 1
        aid = row["assignee_id"]
        pos = pos_of[card["id"]].get(row["id"], 0)
        return {"card": card, "row": row, "code": code.get(row["id"], ""), "title": row["title"] or tr("子任務"),
                "path": " › ".join([card["title"], *up]), "owner": (aid, names.get(aid)) if aid else (None, None),
                "status": row["status"] or "new", "due": row["due_at"], "why": why, "at": at,
                "key": (order.get(card["id"], 1 << 30), 1, pos)}

    items = []
    for c in cards:
        h = hits[c["id"]]
        if h["self"]:
            items.append(item(c, None, h["self"]["why"], h["self"]["at"]))
        for r, m in h["subs"]:
            items.append(item(c, r, m["why"], m["at"]))
    # the four groups of the matching items
    groups = {"done": [], "late": [], "open": [], "closed": []}
    for it in items:
        # completed in the range — and still complete (a reopened item is open work, as 只看未完成 has it)
        done = next((w["d"] for w in it["why"] if w["k"] == "done"), None) if it["status"] == "complete" else None
        due = (str(it["due"])[:10] if it["due"] else None)
        if done:
            it["date"], g = done, "done"
        elif it["status"] in ("complete", "canceled"):
            it["date"], g = it["at"], "closed"
        elif (due and due < today.isoformat() and (not rng.to or due <= rng.to)) or it["status"] == "overdue":
            it["date"], g = due or it["at"], "late"
        else:
            it["date"], g = it["at"], "open"
        it["group"] = g
        groups[g].append(it)
    nxt = rng.next() if period.get("planned") is not None else None
    planned = []
    for p in period.get("planned") or []:
        card_order = order.get(p["card"]["id"])
        it = item(p["card"], p["row"], p["why"], p["at"])
        it["key"] = (card_order if card_order is not None else len(order) + p["card"]["id"], *it["key"][1:])
        it["date"] = p["at"]
        planned.append(it)
    for lst in (*groups.values(), planned):
        lst.sort(key=lambda x: (x["date"] or "", x["key"]))
    # the work logged in the range (already only that, on the listed items)
    logs = [e for lst in times.values() for e in lst]
    minutes = sum(e["minutes"] or 0 for e in logs)
    n_cards = sum(1 for x in items if x["row"] is None)

    ws = wb.create_sheet(tr(PERIOD_SHEET)[:31], 0)
    wb.active = 0
    for w in wb.worksheets:                          # only this one is selected when the file opens
        w.sheet_view.tabSelected = w is ws
    last = get_column_letter(len(PERIOD_COLS))
    for i, (_, width) in enumerate(PERIOD_COLS, start=1):
        ws.column_dimensions[get_column_letter(i)].width = width
    label = range_label(rng)
    ws["A1"] = _txt(tr("工作報告 {0}", label))
    ws["A1"].font = Font(bold=True, size=16, color="1E3A8A")
    scope = period.get("scope") or ""
    scope = sep.join(x for x in [scope, tr("只看未完成") if rng.open else ""] if x) or "—"
    ws["A2"] = _txt(tr("匯出者：{0}　　匯出時間：{1}　　範圍：{2}", seeded_name(author) if author else "—", f"{now:%Y-%m-%d %H:%M}", scope))
    ws["A2"].font = Font(color="475569")
    # label + number (a 「本期完成 {0}」 text would be one more pattern i18n.translate tries on every message)
    excluded = period.get("excluded") or 0           # matching items the person left out (not in this file)
    line = [tr("符合 {0} 項（卡片 {1}、子任務 {2}）", len(items), n_cards, len(items) - n_cards),
            *([tr("已排除 {0} 項", excluded)] if excluded else []),
            f"{tr('本期完成')} {len(groups['done'])}", f"{tr('逾期未完成')} {len(groups['late'])}", f"{tr('進行中')} {len(groups['open'])}"]
    if groups["closed"]:
        line.append(f"{tr('其他已結案')} {len(groups['closed'])}")
    line.append(tr("時段內工時 {0} 小時", f"{minutes / 60:.2f}".rstrip("0").rstrip(".")))
    if nxt:
        line.append(f"{tr('下期預定')} {len(planned)}")
    ws["A3"] = _txt(("　" if not en else "   ").join(line))
    ws["A3"].font = Font(bold=True)
    for r in (1, 2, 3):
        ws.merge_cells(f"A{r}:{last}{r}")
        ws.row_dimensions[r].height = 26 if r == 1 else 18
    row = 5

    def head(cells):
        """A header row: [(text, first column, last column)]."""
        nonlocal row
        for text, a, b in cells:
            c = ws.cell(row=row, column=a, value=_txt(text))
            for k in range(a, b + 1):
                x = ws.cell(row=row, column=k)
                x.font = Font(bold=True, color="FFFFFF")
                x.fill = HEAD_FILL
                x.border = BOX
                x.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
            if b > a:
                ws.merge_cells(start_row=row, start_column=a, end_row=row, end_column=b)
            c.value = _txt(text)
        ws.row_dimensions[row].height = 20
        row += 1

    def put(cells, bold=False, fill=None):
        nonlocal row
        for v, a, b, *fmt in cells:
            c = ws.cell(row=row, column=a, value=v)
            for k in range(a, b + 1):
                x = ws.cell(row=row, column=k)
                x.border = BOX
                x.alignment = Alignment(vertical="top", wrap_text=True, horizontal=fmt[0] if fmt else None)
                if bold:
                    x.font = Font(bold=True)
                if fill:
                    x.fill = fill
            if fmt and len(fmt) > 1 and v is not None:
                c.number_format = fmt[1]
            if b > a:
                ws.merge_cells(start_row=row, start_column=a, end_row=row, end_column=b)
        row += 1

    # ---- the counts
    head([(tr("統計"), 1, 2), (tr("數量"), 3, 3), (tr("說明"), 4, 7)])
    counts = [(tr("符合項目"), len(items), tr("卡片 {0}、子任務 {1}；看板「時段內的工作」排除 {2} 項後的項目", n_cards, len(items) - n_cards, excluded)
               if excluded else tr("卡片 {0}、子任務 {1}；和看板「時段內的工作」相同", n_cards, len(items) - n_cards)),
              (tr("本期完成"), len(groups["done"]), tr("完成日落在時段內")),
              (tr("逾期未完成"), len(groups["late"]), tr("未結案，到期日已過（不晚於時段結束）")),
              (tr("進行中"), len(groups["open"]), tr("其他未結案的符合項目")),
              (tr("其他已結案"), len(groups["closed"]), tr("已完成（完成日不在時段內）或已取消")),
              (tr("工時合計(h)"), round(minutes / 60, 2), tr("時段內記錄的工時（本報表列出的項目）"))]
    if nxt:
        counts.append((tr("下期預定"), len(planned), tr("{0} 開始或到期的未結案項目（不計入符合項目）", range_label(nxt))))
    for k, (a, n, b) in enumerate(counts):
        put([(_txt(a), 1, 2), (n, 3, 3, "center", "0.0#" if k == 5 else "0"), (_txt(b), 4, 7)], bold=k == 0)
    row += 1
    # ---- per person: the owner of matching items and / or the author of work logged in the range
    ppl = {}

    def person(pid, name):
        return ppl.setdefault(pid, {"name": name, "n": 0, "done": 0, "late": 0, "min": 0})
    for it in items:
        pid, name = it["owner"]
        p = person(pid, name)
        p["n"] += 1
        p["done"] += it["group"] == "done"
        p["late"] += it["group"] == "late"
    for e in logs:
        uid = e["user_id"]
        person(uid, names.get(uid) if uid else None)["min"] += e["minutes"] or 0
    nobody = ppl.pop(None, None)
    plist = sorted(ppl.values(), key=lambda p: (-p["min"], p["name"] or ""))
    if nobody:
        nobody["name"] = tr("（未指派）")
        plist.append(nobody)
    head([(tr("人員"), 1, 2), (tr("項目數"), 3, 3), (tr("完成"), 4, 4), (tr("逾期"), 5, 5), (tr("工時(h)"), 6, 6)])
    for p in plist:
        put([(_txt(seeded_name(p["name"]) or "—"), 1, 2), (p["n"], 3, 3, "center", "0"), (p["done"], 4, 4, "center", "0"),
             (p["late"], 5, 5, "center", "0"), (round(p["min"] / 60, 2), 6, 6, "center", "0.0#")])
    put([(tr("合計"), 1, 2), (sum(p["n"] for p in plist), 3, 3, "center", "0"), (sum(p["done"] for p in plist), 4, 4, "center", "0"),
         (sum(p["late"] for p in plist), 5, 5, "center", "0"), (round(minutes / 60, 2), 6, 6, "center", "0.0#")], bold=True, fill=CARD_FILL)
    row += 1
    # ---- the sections
    red = Font(bold=True, color="DC2626")
    sections = [("本期完成", groups["done"]), ("逾期未完成", groups["late"]), ("進行中", groups["open"])]
    if groups["closed"]:
        sections.append(("其他已結案", groups["closed"]))
    if nxt:
        sections.append((tr("下期預定 {0}", range_label(nxt)), planned))
    for title, lst in sections:
        c = ws.cell(row=row, column=1, value=_txt(tr("{0}（{1}）", tr(title), len(lst))))
        c.font = Font(bold=True, size=12, color="1E3A8A")
        ws.row_dimensions[row].height = 20
        row += 1
        head([(tr(n), i, i) for i, (n, _) in enumerate(PERIOD_COLS, start=1)])
        if not lst:
            put([(tr("（無）"), 1, 7)])
            row += 1
            continue
        for it in lst:
            st = it["status"]
            d = _dt(it["date"]) if it["date"] else None
            put([(d, 1, 1, "center", "yyyy-mm-dd"), (_txt(it["code"]), 2, 2, "center"),
                 (_txt(it["title"]), 3, 3), (_txt(it["path"]) or None, 4, 4), (_txt(seeded_name(it["owner"][1])) if it["owner"][1] else None, 5, 5),
                 (tr(STATUS_ZH.get(st, st)), 6, 6, "center"), (_txt(why_text(it["why"])), 7, 7)],
                fill=CARD_FILL if it["row"] is None else None)
            r = row - 1
            if st in STATUS_FILL:
                ws.cell(row=r, column=6).fill = PatternFill("solid", fgColor=STATUS_FILL[st])
            if it.get("group") == "late":
                ws.cell(row=r, column=1).font = red
            if it["row"] is None:
                ws.cell(row=r, column=3).font = Font(bold=True)
        row += 1
    # ---- printing: A4 landscape, one page wide
    ws.page_setup.orientation = "landscape"
    ws.page_setup.paperSize = ws.PAPERSIZE_A4
    ws.page_setup.fitToWidth = 1
    ws.page_setup.fitToHeight = 0
    ws.sheet_properties.pageSetUpPr.fitToPage = True
    ws.print_area = f"A1:{last}{max(row - 1, 3)}"
    ws.page_margins.left = ws.page_margins.right = 0.4
    ws.page_margins.top, ws.page_margins.bottom, ws.page_margins.footer = 0.6, 0.75, 0.3
    ws.oddFooter.center.text = tr("第 &P 頁，共 &N 頁")
    ws.oddFooter.right.text = f"{now:%Y-%m-%d}"


# ------------------------------------------------------------------ 每週回顧: its first sheet
WEEKLY_COLS = {                                        # list → [(header, width)] after 項目 (all lists share the 6 columns)
    "changed": ("本週異動", ["本週異動", "目前狀態", "到期"]),
    "new": ("本週新建", ["建立", "目前狀態", "到期"]),
    "next": ("下週預計", ["原因", "目前狀態", "預計日期"]),
    "plan": ("規劃中", ["建立", "目前狀態", "預計日期"]),
    "hold": ("暫緩", ["建立", "目前狀態", "預計日期"])}


def add_weekly_sheet(wb, author: str, now: datetime, data: dict, groups: List[dict], who: str, by: str):
    """Sheet 1 of the 每週回顧 file: per person (or project) 本週異動 / 本週新建 / 下週預計 / 規劃中 / 暫緩, worded as on the page
    (app/weekly.py). Written in the reader's language, the statuses as they were at the end of the week."""
    from .i18n import lang
    en, w, items = lang() == "en", data["week"], data["items"]
    names = {g["id"]: g["name"] for g in data["people"]}
    ws = wb.create_sheet(tr("每週回顧")[:31], 0)
    wb.active = 0
    for x in wb.worksheets:                          # only this one is selected when the file opens
        x.sheet_view.tabSelected = x is ws
    widths = [40, 32, 22, 46, 14, 20]                # 項目, 所屬, 負責人, what, 狀態, 日期
    last = get_column_letter(len(widths))
    for i, width in enumerate(widths, start=1):
        ws.column_dimensions[get_column_letter(i)].width = width
    days = lambda a, b: f"{int(a[5:7])}/{int(a[8:10])} – {int(b[5:7])}/{int(b[8:10])}"      # noqa: E731
    ws["A1"] = _txt(f"{tr('每週回顧')} W{w['no']}　{who}")
    ws["A1"].font = Font(bold=True, size=16, color="1E3A8A")
    ws["A2"] = _txt(f"{days(w['from'], w['to'])}　　{tr('匯出者')}{': ' if en else '：'}{seeded_name(author) or '—'}　　{now:%Y-%m-%d %H:%M}"
                    + ("" if w["current"] else "　　" + tr("狀態為該週結束時")))
    ws["A2"].font = Font(color="475569")
    for r in (1, 2):
        ws.merge_cells(f"A{r}:{last}{r}")
        ws.row_dimensions[r].height = 26 if r == 1 else 18
    row = 4
    red = Font(bold=True, color="DC2626")
    for g in groups:
        c = ws.cell(row=row, column=1, value=_txt(g["name"] + "　　" + tr("異動 {0}・完成 {1}・新建 {2}・下週 {3}", len(g["changed"]), g["done"], len(g["new"]), len(g["next"]))))
        c.font = Font(bold=True, size=13, color="1E3A8A")
        for i in range(1, len(widths) + 1):
            ws.cell(row=row, column=i).fill = CARD_FILL
        ws.merge_cells(start_row=row, start_column=1, end_row=row, end_column=len(widths))
        ws.row_dimensions[row].height = 22
        row += 1
        for key, (title, heads) in WEEKLY_COLS.items():
            if not g[key]:
                continue
            c = ws.cell(row=row, column=1, value=_txt(tr("{0}（{1}）", tr(title) + (f" {days(w['next_from'], w['next_to'])}" if key == "next" else ""), len(g[key]))))
            c.font = Font(bold=True, size=12)
            row += 1
            for i, h in enumerate(["項目", "所屬", "負責人", *heads], start=1):
                c = ws.cell(row=row, column=i, value=tr(h))
                c.font, c.fill, c.border = Font(bold=True, color="FFFFFF"), HEAD_FILL, BOX
                c.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
            row += 1
            for k in g[key]:
                it = items[k]
                sep = "; " if en else "；"
                what = {"changed": sep.join(it["changes"]), "new": it["created"]["on"], "next": it["next_text"]}.get(key, it["created"]["on"])
                told = key == "plan" and bool(it["changes"])                     # changed in the week: that instead of when it was made
                if told:
                    what = sep.join(it["changes"])
                elif key in ("new", "plan", "hold") and it["created"]["by"] and it["created"]["by_id"] != it["lead"]:
                    what += f" ({it['created']['by']})" if en else f"（{it['created']['by']}）"
                if it["subs"] and key in ("new", "plan", "hold"):
                    what += sep + tr("含 {0} 項子任務", it["subs"])
                if key != "new" and it["hot"]:
                    what = sep.join(x for x in [what, *it["brief" if key == "changed" or told else "hot"]] if x)
                place = [it["project_title"] if it["project"] and not it["is_project"] else "", it["trail"]]
                vals = [it["title"], " › ".join(x for x in place if x), (", " if en else "、").join(names[p] for p in it["people"] if p in names),
                        what, it["status_text"] + ((" ({0})" if en else "（{0}）").format(tr("現在：{0}", it["now"])) if it["now"] else ""), it["span"] if key in ("next", "plan", "hold") else it["due_text"]]
                for i, v in enumerate(vals, start=1):
                    c = ws.cell(row=row, column=i, value=_txt(v) or None)
                    c.border = BOX
                    c.alignment = Alignment(vertical="top", wrap_text=True, horizontal="center" if i > 4 else None)
                if it["status"] in STATUS_FILL or it["status"] == "blocked":
                    ws.cell(row=row, column=5).fill = PatternFill("solid", fgColor=STATUS_FILL.get(it["status"], "FEF3C7"))
                if it["late"]:
                    ws.cell(row=row, column=6).font = red
                row += 1
            row += 1
    ws.page_setup.orientation = "landscape"
    ws.page_setup.paperSize = ws.PAPERSIZE_A4
    ws.page_setup.fitToWidth = 1
    ws.page_setup.fitToHeight = 0
    ws.sheet_properties.pageSetUpPr.fitToPage = True
    ws.print_area = f"A1:{last}{max(row - 1, 3)}"
    ws.page_margins.left = ws.page_margins.right = 0.4
    ws.page_margins.top, ws.page_margins.bottom, ws.page_margins.footer = 0.6, 0.75, 0.3
    ws.oddFooter.center.text = tr("第 &P 頁，共 &N 頁")
    ws.oddFooter.right.text = f"{now:%Y-%m-%d}"


# ------------------------------------------------------------------ English
# columns whose cells are the report's own words (not what people typed); everything else keeps its content
SYSTEM_COLS = {"類型", "狀態", "優先", "里程碑", "說明", "前置任務"}


def localize_workbook(wb):
    """The report in English: sheet names, header rows and what is above them, the system columns,
    drop-down lists and the page footer. Item names, people and notes are left as they are."""
    from .i18n import translate
    for ws in wb.worksheets:
        ws.title = translate(ws.title, "en")[:31]
        head = None
        for row in ws.iter_rows(min_row=1, max_row=min(ws.max_row, 12)):
            names = {str(c.value).strip() for c in row if c.value is not None}
            if {"項目", "類型"} <= names or {"項目", "狀態"} <= names or {"專案", "狀態"} <= names or {"人員"} & names or {"類型", "說明"} <= names:
                head = row[0].row
                break
        sys_cols = set()
        if head:
            for c in ws[head]:
                if isinstance(c.value, str) and c.value.strip() in SYSTEM_COLS:
                    sys_cols.add(c.column)
        for row in ws.iter_rows():
            for c in row:
                if not isinstance(c.value, str):
                    continue
                if (head and c.row <= head) or c.column in sys_cols or not head:
                    c.value = _en_cell(c.value)
        for dv in ws.data_validations.dataValidation:
            f = dv.formula1 or ""
            if f.startswith('"') and f.endswith('"'):
                dv.formula1 = '"' + ",".join(translate(x, "en") for x in f[1:-1].split(",")) + '"'
        if ws.oddFooter.center.text:
            ws.oddFooter.center.text = translate(ws.oddFooter.center.text, "en")


def _en_cell(v):
    """A cell the report wrote: phrases joined by wide spaces, “／” or “、” are translated one by one."""
    from .i18n import translate
    out = translate(v, "en")
    if out != v or not re.search(r"[\u3000／、]", v):
        return out
    def one(p):
        t = translate(p, "en")
        if t == p:
            m = re.fullmatch(r"(\S+) (\d+)", p)                    # “進行中 2”
            if m:
                t = f"{translate(m.group(1), 'en')} {m.group(2)}"
        return t
    v = "  ·  ".join("／".join(", ".join(one(x) for x in seg.split("、")) for seg in part.split("／")) for part in v.split("\u3000"))
    return v.replace("／", " / ")


# English report headers and values → the Chinese the importer reads
def _zh_names():
    from .i18n import _EN
    names = [c[0] for c in COLUMNS] + list(STATUS_ZH.values()) + list(PRIORITY.values()) + list(KIND.values()) + [KIND_PROJECT, COLLAB_OPEN, "否", "是"]
    return {_EN[n].strip().lower(): n for n in names if n in _EN}


# ------------------------------------------------------------------ import
STATUS_IN = {**{v: k for k, v in STATUS_ZH.items()}, **{k: k for k in STATUS_ZH},
             "on going": "ongoing", "on hold": "onhold", "未開始": "new", "已完成": "complete", "已取消": "canceled"}
PRIORITY_IN = {"低": "low", "一般": "normal", "中": "normal", "普通": "normal", "高": "high", "low": "low", "normal": "normal", "high": "high"}
ID_RE = re.compile(r"^\s*([TSC])\s*(\d+)\s*$", re.I)


class ImportError_(ValueError):
    pass


def _cell_date(v):
    """A date cell → 'YYYY-MM-DD' / 'YYYY-MM-DDTHH:MM'. Raises ValueError for text it cannot read."""
    if v is None or v == "":
        return None
    if isinstance(v, datetime):
        return v.strftime("%Y-%m-%d") if (v.hour, v.minute) == (0, 0) else v.strftime("%Y-%m-%dT%H:%M")
    if isinstance(v, date):
        return v.isoformat()
    s = str(v).strip().replace("/", "-").replace(".", "-")
    m = re.match(r"^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}):(\d{2}))?$", s)
    if not m:
        raise ValueError(f"看不懂的日期「{v}」（請用 2026-12-31 或 2026/12/31 14:00）")
    y, mo, d, hh, mm = m.groups()
    datetime(int(y), int(mo), int(d))
    return f"{int(y):04d}-{int(mo):02d}-{int(d):02d}" + (f"T{int(hh):02d}:{mm}" if hh else "")


# 前置任務: "A1、A1-2（+2 天）" — numbers of rows in the same file, optional lag in days (old "1.2" numbers too)
DEPS_RE = re.compile(TOKEN + r"(?:\s*[（(]\s*([+-]?\d+)\s*(?:天|days?)?\s*[)）])?")   # “(+2 days)” in an English report


def _key(code, card: Optional[int] = None):
    """A report number → its full path as "1.1.2" (card, then the path inside it: the key rows and predecessors are
    matched by); None when not a number. With `card` (current files) the number is read inside that card
    ("A1" in the 2nd card → "2.1.1"); without it, the old way where the number starts with the card ("A1" → "1.1")."""
    path = to_path(code)
    if not path:
        return None
    return ".".join(map(str, ((card,) + tuple(path)) if card is not None else path))


def show_key(key):
    """"1.1.2" → "A2" for messages (the number inside its card)."""
    if key and re.fullmatch(r"\d+(\.\d+)*", key):
        path = [int(x) for x in key.split(".")]
        return from_path(path) if len(path) > 1 else f"第 {path[0]} 張卡片"
    return key


def _clean_title(v) -> str:
    s = str(v or "").strip()
    s = re.sub(r"^[　\s]*└\s*", "", s)
    return s.lstrip("'")


PEOPLE_SHEETS = ("人員", "People")


def parse_people(data: bytes) -> List[dict]:
    """The optional 人員 sheet of an import file (a test machine's demo staff): 帳號 姓名 部門 上級.
    [{row, username, name, department, manager, errors}]; [] when the file has no such sheet."""
    try:
        wb = load_workbook(io.BytesIO(data), data_only=True, read_only=True)
    except Exception:
        return []
    name = next((n for n in wb.sheetnames if n in PEOPLE_SHEETS), None)
    if not name:
        wb.close()
        return []
    rows = list(wb[name].iter_rows(values_only=True, max_row=600))
    wb.close()
    alias = {"帳號": "帳號", "account": "帳號", "username": "帳號", "姓名": "姓名", "name": "姓名",
             "部門": "部門", "department": "部門", "上級": "上級", "manager": "上級"}
    head, cols = None, {}
    for i, r in enumerate(rows[:20]):
        names = [alias.get(str(c).strip().lower(), alias.get(str(c).strip(), "")) if c is not None else "" for c in r]
        if "帳號" in names and "部門" in names:
            head, cols = i, {n: j for j, n in enumerate(names) if n}
            break
    if head is None:
        return []
    get = lambda r, k: (str(r[cols[k]]).strip() if k in cols and cols[k] < len(r) and r[cols[k]] is not None else "")
    out = []
    for i, r in enumerate(rows[head + 1:], start=head + 2):
        user = get(r, "帳號").lower()
        if not user and not get(r, "姓名"):
            continue
        item = {"row": i, "username": user, "name": get(r, "姓名") or user, "department": get(r, "部門")[:100],
                "manager": get(r, "上級").lower() or None, "errors": []}
        if not re.fullmatch(r"[a-z0-9][a-z0-9._-]{0,63}", user):
            item["errors"].append(f"帳號「{user}」只能用英數字、點、底線與連字號")
        out.append(item)
    return out


def _report_sheet(wb):
    """The 工作報告 sheet (or its English name); else the first sheet that is not a 時段摘要 (a 時段工作報告 starts with one)."""
    from .i18n import _EN
    for name in (SHEET, _EN.get(SHEET)):
        if name and name in wb.sheetnames:
            return wb[name]
    skip = {PERIOD_SHEET, _EN.get(PERIOD_SHEET)}
    return next((w for w in wb.worksheets if w.title not in skip), wb.worksheets[0])


def parse(data: bytes) -> List[dict]:
    """Read a report back: [{row, kind: card|sub|collab, id, title, person, status, priority, start_at, due_at,
    estimate_minutes, errors: [...]}]. Raises ImportError_ when the file is not a report at all."""
    try:
        wb = load_workbook(io.BytesIO(data), data_only=True, read_only=True)
    except Exception:
        raise ImportError_("這不是 Excel 檔（.xlsx），或檔案已損毀")
    ws = _report_sheet(wb)
    head, cols = None, {}
    rows = list(ws.iter_rows(values_only=True, max_row=5000))
    back = _zh_names()                                     # a report exported in English reads the same
    rows = [tuple(back.get(c.strip().lower(), c) if isinstance(c, str) else c for c in r) for r in rows]
    for i, r in enumerate(rows[:30]):
        names = [str(c).strip() if c is not None else "" for c in r]
        if "項目" in names and ("類型" in names or "編號" in names):
            head, cols = i, {n: j for j, n in enumerate(names) if n}
            break
    if head is None:
        raise ImportError_("找不到表頭（需要「項目」與「類型」或「編號」欄）。請用看板匯出的報告格式")
    get = lambda r, name: r[cols[name]] if name in cols and cols[name] < len(r) else None
    out = []
    card_no, old_style = 0, False          # numbers restart in every card; files from before have numbered cards
    for i, r in enumerate(rows[head + 1:], start=head + 2):
        title = _clean_title(get(r, "項目"))
        sid = str(get(r, "系統ID") or "").strip()
        kind_txt = str(get(r, "類型") or "").strip()
        num = str(get(r, "編號") or "").strip()
        if not title and not sid and not kind_txt:
            continue
        if kind_txt == KIND["time"]:                    # work log rows are a report, not something to import
            continue
        item = {"row": i, "errors": [], "title": title}
        m = ID_RE.match(sid) if sid else None
        if sid and not m:
            item["errors"].append(f"系統ID「{sid}」格式不對（應為 T12／S45／C7，新項目請留空）")
        prefix = m.group(1).upper() if m else None
        item["id"] = int(m.group(2)) if m else None
        if kind_txt in (KIND_PROJECT, "主任務", "卡片"):
            item["card_kind"] = "project" if kind_txt == KIND_PROJECT else "ops"
        kind = {"主任務": "card", "卡片": "card", KIND_PROJECT: "card", "子任務": "sub", "協作": "collab"}.get(kind_txt) \
            or {"T": "card", "S": "sub", "C": "collab"}.get(prefix) \
            or (("sub" if "." in (_key(num) or "") else "card") if old_style else ("sub" if num else "card"))
        if prefix and {"T": "card", "S": "sub", "C": "collab"}[prefix] != kind:
            item["errors"].append(f"類型「{kind_txt}」和系統ID「{sid}」不一致")
        item["kind"] = kind
        if kind == "card":
            card_no += 1
            old_style = bool(num) and len(to_path(num) or ()) == 1      # the card row numbered "A": the old numbering
            key = _key(num) if old_style else str(card_no)
        else:
            key = _key(num) if old_style else _key(num, card_no)
        conv = (lambda code: _key(code)) if old_style else (lambda code, c=card_no: _key(code, c))
        item["depth"] = key.count(".") if key else 1          # A → 1, A1 → 2 (a subtask's subtask), A1-1 → 3 …
        item["num"] = key
        deps_raw = str(get(r, "前置任務") or "").strip()
        if deps_raw and kind != "collab":
            inside = re.sub(r"「[^」]*」(?:\s*[（(][^)）]*[)）])?", " ", deps_raw)
            item["deps"] = [(conv(m.group(1)), int(m.group(2) or 0)) for m in DEPS_RE.finditer(inside) if conv(m.group(1))]
            item["deps_other"] = "「" in deps_raw              # refers to items outside this file: kept as they are
        person = str(get(r, "負責人") or "").strip()
        item["person"] = person or None
        if kind == "card" and "標籤" in cols:                  # "#a #b", "a、b" or "a, b"
            raw = str(get(r, "標籤") or "")
            raw = raw.replace("＃", "#")
            if "#" in raw:                                  # "#TY Metro #b": a tag may hold spaces, each starts with #
                parts = [y for x in re.split(r"(?:^|\s)#", raw) for y in re.split(r"[,，、;；]+", x)]
                item["tags"] = ["#" + y.strip().lstrip("#") for y in parts if y.strip().strip("#")]
            else:
                item["tags"] = [x for x in re.split(r"[\s,，、;；]+", raw) if x.strip("#")]
        st = str(get(r, "狀態") or "").strip()
        if kind == "collab":
            item["done"] = None if not st else st in (COLLAB_DONE, "complete", "已完成")
        elif st:
            key = STATUS_IN.get(st) or STATUS_IN.get(st.lower()) or STATUS_IN.get(re.sub(r"[（(].*$", "", st).strip().lower())
            if not key:
                item["errors"].append(f"狀態「{st}」不認得（可用：{'、'.join(STATUS_ZH.values())}）")
            item["status"] = key
        ms = str(get(r, "里程碑") or "").strip()
        if ms and kind != "collab":
            if ms in ("◆", "♦", "是", "Y", "y", "V", "v", "✓", "✔", "1", "TRUE", "True", "true"):
                item["milestone"] = True
            elif ms in ("否", "N", "n", "X", "x", "✗", "0", "FALSE", "False", "false", "－", "-"):
                item["milestone"] = False
            else:
                item["errors"].append(f"里程碑「{ms}」看不懂（填 ◆ 或「是」設為里程碑，「否」取消，空白不變）")
        pr = str(get(r, "優先") or "").strip()
        if pr and kind != "collab":
            item["priority"] = PRIORITY_IN.get(pr) or PRIORITY_IN.get(pr.lower())
            if not item["priority"]:
                item["errors"].append(f"優先「{pr}」不認得（低／一般／高）")
        for col, key in (("開始", "start_at"), ("到期", "due_at")):
            try:
                v = _cell_date(get(r, col))
                if v:
                    item[key] = v
            except ValueError as e:
                item["errors"].append(str(e))
        est = get(r, "預估(h)")
        if kind == "sub" and est not in (None, ""):
            try:
                item["estimate_minutes"] = max(0, round(float(est) * 60))
            except (TypeError, ValueError):
                item["errors"].append(f"預估工時「{est}」不是數字")
        if kind != "collab" and not title:
            item["errors"].append("項目（名稱）是空的")
        out.append(item)
        if len(out) > 2000:
            raise ImportError_("一次最多匯入 2000 列")
    wb.close()
    return out
