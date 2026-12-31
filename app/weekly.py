"""
每週回顧 (Weekly Review): what happened in one week and what comes next, worked out once here so the page
(frontend/assets/js/weekly.js), the mail text copied from it and the Excel file always say the same.

A week is Monday to Sunday in the browser's time zone, named by its ISO number (W51). For every person, and for
every project, these lists of items (a card, or a subtask at any depth):

  changed  existed before the week and a person changed it in the week: status, dates, assignee, blocked, hours
           logged, or it is a subtask added to a card that existed before (「新」). Net change over the week: changed
           and changed back is no change. What the system did by itself (roll-ups, the overdue sweep: auto > 0) does
           not put an item here; comments, descriptions, tags, titles … neither.
  new      cards made in the week. A new card's own subtasks are folded into it, unless they are someone else's.
           The next occurrence of a recurring card is made by the system: not 新建. 轉成卡片 is old work: changed.
  next     not closed and planned for the week after (starts, is due, or runs across it), plus 延續: unfinished work
           of this week and before (late, started without an end, or 進行中 / 待確認 without dates). Summary items
           (dates worked out from the items below) are left out: the items below are listed. Never 暫緩.
  plan     規劃中, only written down so far: made in the week, still 新建, without dates and without any progress; or
           暫緩 (and nothing below it goes on) where it would be new or next. Taken out of those two lists, so neither
           counts it. What is late, blocked, put off again and again or changed in the week stays where that is said.
  hot      要討論的, by state and not by change: late, blocked, or the due date moved later twice or more.

Whose item: a subtask is its assignee's (nobody: the card lead's); a card is its lead's, and its co-assignees' and
@mentioned people's (協作). Status and dates are those at the END of the week, rewound with the activity log
(task_activity: the first entry after it holds the value before); `now` tells when the status is another one today.
"""
import re
from datetime import date, datetime, timedelta, timezone
from typing import Dict, List, Optional

from . import richtext
from .i18n import lang, seeded_name, sys_mark, tr
from .period import CLOSED, Range, Zone, card_derived, day_of, done_day, summary_ids
from .xlsx_export import STATUS_ZH, lead_and_collaborators

DELAYS = 2                       # due date moved later this many times: 一再延期
LISTS = ("changed", "new", "next", "plan", "hot")
_NONE = "none"                   # the group of items nobody has (未指派)
# a link to an issue (…/browse/ABC-123): shown by its key
_ISSUE = re.compile(r"https?://[^\s<>()\[\]\"'`]*?/([A-Z][A-Z0-9]{1,14}-\d{1,8})(?![A-Za-z0-9])[^\s<>()\[\]\"'`]*")
KEY_FIELDS = ("status", "start_at", "due_at", "milestone", "assignee", "blocked")


# ---------------------------------------------------------------- the week
def utc_at(d: date, zone: Zone) -> str:
    """Local midnight at the start of day d → the UTC stamp the database compares with."""
    t = datetime(d.year, d.month, d.day)
    t = t.replace(tzinfo=zone.tz) if zone.tz is not None else t.astimezone()
    return t.astimezone(timezone.utc).strftime("%Y-%m-%d %H:%M:%S")


def monday(day: Optional[str], zone: Zone) -> date:
    """The Monday of the week asked for; without one, last week on Monday and Tuesday, else this week. Never a week to come."""
    today = zone.today()
    this = today - timedelta(days=today.weekday())
    if not day:
        return this - timedelta(days=7) if today.weekday() < 2 else this
    d = date.fromisoformat(day)
    return min(d - timedelta(days=d.weekday()), this)


def week_info(mon: date, zone: Zone) -> dict:
    today = zone.today()
    this = today - timedelta(days=today.weekday())
    nxt = mon + timedelta(days=7)
    return {"no": mon.isocalendar()[1], "year": mon.isocalendar()[0], "from": mon.isoformat(), "to": (mon + timedelta(days=6)).isoformat(),
            "next_no": nxt.isocalendar()[1], "next_from": nxt.isoformat(), "next_to": (nxt + timedelta(days=6)).isoformat(),
            "current": mon == this, "prev": (mon - timedelta(days=7)).isoformat()}


# ---------------------------------------------------------------- reading the log
def _stamp(v) -> str:
    return str(v or "").replace("T", " ")


def _at(log: List[dict], field: str, when: str, now):
    """The value of a field at `when`: what the first entry from then on replaced, else today's value."""
    for r in log:
        if r["field"] == field and r["at"] >= when:
            return r["old"]
    return now


def _people_at(log: List[dict], when: str, now: set) -> set:
    """The card's assignees (usernames) at `when`: every entry since undone, latest first."""
    out = set(now)
    for r in reversed(log):
        if r["kind"] == "m" and r["field"] == "assignee" and r["at"] >= when:
            if r["new"]:
                out.discard(r["new"])
            if r["old"]:
                out.add(r["old"])
    return out


def _touched(log: List[dict], field: str, a: str, b: str) -> bool:
    return any(r["field"] == field and not r["auto"] and a <= r["at"] < b for r in log)


def _md(d: Optional[str], year: int) -> str:
    """12/18, or 2027/1/5 outside the week's year."""
    if not d:
        return tr("未排")
    y, m, dd = d[:10].split("-")
    return f"{int(m)}/{int(dd)}" if int(y) == year else f"{int(y)}/{int(m)}/{int(dd)}"


def issues(*texts) -> List[dict]:
    """The issue links in these texts (Markdown as stored): [{key, url}], each key once, at most six."""
    out = {}
    for t in texts:
        for m in _ISSUE.finditer(t or ""):
            out.setdefault(m.group(1), m.group(0).rstrip(".,;:!?。，、；：！？）」"))
    return [{"key": k, "url": u} for k, u in list(out.items())[:6]]


def _hours(minutes: int) -> str:
    return f"{minutes / 60:.2f}".rstrip("0").rstrip(".")


def span_text(start: Optional[str], due: Optional[str], year: int) -> str:
    if start and due and start != due:
        return f"{_md(start, year)} – {_md(due, year)}"
    return _md(due or start, year)


# ---------------------------------------------------------------- the week's items
def build(cards: List[dict], subtasks: Dict[int, list], logs: Dict[int, list], minutes: Dict[int, int], comments: Dict[int, list],
          users: Dict[int, dict], spawned: set, titles: Dict[int, str], pct: Dict[int, int], mon: date, zone: Zone) -> dict:
    """cards: enriched rows; subtasks / comments: card id → rows; logs: card id → task_activity rows, oldest first;
    minutes: subtask id → minutes logged in the week; users: id → {username, name, department}; spawned: cards made as
    the next occurrence of a recurring one; titles / pct: project card id → title / completion %."""
    w = week_info(mon, zone)
    today = zone.today()
    t0, t1 = utc_at(mon, zone), utc_at(mon + timedelta(days=7), zone)
    asof = min(today, mon + timedelta(days=7)).isoformat()           # late = due before this day
    nxt, year = Range(w["next_from"], w["next_to"]), int(w["to"][:4])
    by_name = {u["username"]: u["name"] for u in users.values()}
    who = lambda username: seeded_name(by_name.get(username) or username) if username else tr("未指派")     # noqa: E731
    label = lambda s: tr(STATUS_ZH.get(s, s))                                                             # noqa: E731
    items, people, projects = {}, {}, {}
    sub_log = {}                             # by the subtask's uid: its entries stay with the card it was on (moved, 轉成卡片)
    for r in sorted((r for lst in logs.values() for r in lst if r["kind"] == "s" and r["row_uid"]), key=lambda r: r["at"]):
        sub_log.setdefault(r["row_uid"], []).append(r)

    def shown(status, due, blocked, day):
        """The state people see: closed as it is, then 卡住, then late as 過期未結案."""
        late = status not in CLOSED and ((bool(due) and due < day) or status == "overdue")
        return ("blocked" if blocked is not None and status not in CLOSED else "overdue" if late else status), late

    for c in cards:
        rows = subtasks.get(c["id"], [])
        own = [r for r in logs.get(c["id"], []) if r["kind"] in ("t", "m", "conv")]
        by_id = {x["id"]: x for x in rows}
        born_card = _stamp(c["created_at"])
        if born_card >= t1:
            continue                                                 # made after this week
        conv = next((r["at"] for r in own if r["kind"] == "conv" and r["field"] == "in"), None)
        if conv:                                                     # 轉成卡片 keeps the subtask's uid: its earlier life counts
            before = sub_log.get(c["uid"], [])
            own = sorted([r for r in before if r["field"] in ("status", "start_at", "due_at", "milestone")] + own, key=lambda r: r["at"])
            born_card = next((r["at"] for r in before if r["field"] == "+"), "")
        lead, collab = lead_and_collaborators(c, rows)
        pid = c["id"] if (c.get("kind") or "ops") == "project" else c.get("project_id")
        pj_title = titles.get(pid) or (c["title"] if pid == c["id"] else None)
        if pj_title is None:                                         # not theirs to open: 一般工作, as on a standalone copy
            pid = None
        auto_made = c["id"] in spawned                               # the next occurrence of a recurring card
        card_new = born_card >= t0 and not auto_made
        note_of = {}                                                 # subtask id (None: the card) → its latest comment
        subs_ids = set(by_id)
        for m in comments.get(c["id"], []):
            if m["is_task"] or not (m["body"] or "").strip():
                continue
            k = m["parent_id"] if m["parent_id"] in subs_ids else None
            if k not in note_of or (_stamp(m["created_at"]), m["id"]) > (_stamp(note_of[k]["created_at"]), note_of[k]["id"]):
                note_of[k] = m

        # ---- each item as it was at the end of the week
        state = {}
        for x in [None, *rows]:
            cur, lg = (c, own) if x is None else (x, sub_log.get(x["uid"], []))
            born = born_card if x is None else max([_stamp(x["created_at"]),
                                                    *[r["at"] for r in lg if r["field"] == "is_task" and str(r["new"]) == "1"][-1:]])
            if x is not None and born >= t1:
                continue
            if x is None:
                blk_now = (c["blocked"] or {}).get("reason", "") if c.get("blocked") else None
                ppl_now = {a["username"] for a in c["assignees"]}
                val = {"assignee": lambda when: _people_at(own, when, ppl_now), "blocked": lambda when: _at(own, "blocked", when, blk_now)}
            else:
                a_now = (users.get(x["assignee_id"]) or {}).get("username")
                val = {"assignee": lambda when, lg=lg, a_now=a_now: _at(lg, "assignee", when, a_now), "blocked": lambda when: None}
            get = lambda f, when, lg=lg, cur=cur, val=val: val[f](when) if f in val else _at(lg, f, when, cur[f])   # noqa: E731
            state[x["id"] if x is not None else None] = {
                "row": x, "log": lg, "born": born, "get": get,
                "end": {**{f: get(f, t1) for f in KEY_FIELDS}, "task_parent_id": x["task_parent_id"] if x is not None else None}}
            e = state[x["id"] if x is not None else None]["end"]
            e["status"] = e["status"] or "new"
            e["start"], e["due"] = day_of(e["start_at"]), day_of(e["due_at"])
            if str(e["milestone"] or 0) not in ("0", "False"):
                e["start"] = None
        ends = [{"id": k, **{f: s["end"][f] for f in ("status", "start_at", "due_at", "task_parent_id")}} for k, s in state.items() if k]
        spans = summary_ids(ends)
        kids_of = {}
        for q in ends:
            kids_of.setdefault(q["task_parent_id"], []).append(q)

        def below(i):                                                # every subtask under it, at any depth
            out, todo, seen = [], [i], set()
            while todo:
                q = todo.pop()
                if q not in seen:
                    seen.add(q)
                    out += kids_of.get(q, [])
                    todo += [z["id"] for z in kids_of.get(q, [])]
            return [z for z in out if z["status"] != "canceled"]
        open_kids = {r["task_parent_id"] for r in ends if r["status"] not in CLOSED}      # None: the card has open items below

        def rested(k):                                               # put on hold by a person in the week
            s = state[k]
            a = max(t0, s["born"])
            return (s["born"] < t0 or (k is None and auto_made)) and s["end"]["status"] == "onhold" \
                and (s["get"]("status", a) or "new") != "onhold" and _touched(s["log"], "status", a, t1)
        resting = {k for k in state if rested(k)}

        for k, s in state.items():
            x, e, lg = s["row"], s["end"], s["log"]
            derived = card_derived(c, ends) if x is None else k in spans
            st, late = shown(e["status"], e["due"], e["blocked"], asof)
            cur = c if x is None else x
            st_now, _ = shown(cur["status"] or "new", day_of(cur["due_at"]),
                              ((c["blocked"] or {}).get("reason", "") if c.get("blocked") else None) if x is None else None, today.isoformat())
            if x is None:
                mine = [lead["id"]] if lead else []
                mine += [p["id"] for p in collab if p["id"] not in mine]
                first = lead["id"] if lead else None
            else:
                first = x["assignee_id"] or (lead["id"] if lead else None)
                mine = [first] if first else []
            closed = e["status"] in CLOSED
            done_on = None
            if e["status"] == "complete":
                done_on = next((done_day(r["at"], zone) for r in reversed(lg) if r["field"] == "status" and r["new"] == "complete" and r["at"] < t1),
                               None) or done_day(cur["completed_at"], zone)
            under = below(k)
            old = s["born"] < t0 or (x is None and auto_made)
            added = x is not None and not old
            # ---- what a person changed in the week, start against end
            text = []
            if old:
                a = max(t0, s["born"])
                was = {f: s["get"](f, a) for f in KEY_FIELDS}
                if x is None and conv and t0 <= conv < t1:
                    text.append(tr("由子任務轉成卡片"))
                if _touched(lg, "status", a, t1) and (was["status"] or "new") != e["status"]:
                    text.append(f"{label(was['status'] or 'new')} → {label(e['status'])}" + (f"（{_md(done_on, year)}）" if done_on and lang() != "en"
                                else f" ({_md(done_on, year)})" if done_on else ""))
                    along = sum(q["id"] in resting for q in under) if k in resting else 0
                    if along:                                         # 暫緩 with what is below it: told here, once
                        text[-1] += tr("（連同 {0} 個子任務）", along)
                if _touched(lg, "blocked", a, t1) and was["blocked"] != e["blocked"]:
                    if e["blocked"] is None:
                        text.append(tr("解除卡住"))
                    else:
                        why = richtext.excerpt(e["blocked"], 60)
                        text.append(tr("標記卡住：{0}", why) if why else tr("標記卡住"))
                for f, zh in (("start_at", "開始日"), ("due_at", "到期日")):
                    b, n = day_of(was[f]), day_of(e[f])
                    if _touched(lg, f, a, t1) and b != n:
                        text.append(f"{tr(zh)} {_md(b, year)} → {_md(n, year)}")
                if _touched(lg, "assignee", a, t1) and was["assignee"] != e["assignee"]:
                    if x is None:
                        sep = ", " if lang() == "en" else "、"
                        plus, minus = e["assignee"] - was["assignee"], was["assignee"] - e["assignee"]
                        if plus:
                            text.append(tr("加入負責人 {0}", sep.join(sorted(map(who, plus)))))
                        if minus:
                            text.append(tr("移除負責人 {0}", sep.join(sorted(map(who, minus)))))
                    else:
                        text.append(f"{tr('負責人')} {who(was['assignee'])} → {who(e['assignee'])}")
            elif added:
                text.append(tr("本週新增的子任務"))
                if done_on:
                    text.append(f"{label('complete')} {_md(done_on, year)}")
            spent = minutes.get(k, 0) if x is not None else 0
            if spent:
                text.append(tr("工時 {0} 小時", _hours(spent)))
            # ---- the week after
            why = None
            if not closed and (not derived or e["status"] == "onhold"):
                a, b = e["start"], e["due"]
                if nxt.has(a):
                    why = "start"
                elif nxt.has(b):
                    why = "due"
                elif a and b and a < nxt.frm and b > nxt.to:
                    why = "span"
                elif late or (a and not b and a < nxt.frm):
                    why = "carry"
                elif e["status"] in ("ongoing", "pending") and not a and k not in open_kids:
                    why = "carry"                                     # under way without dates (its open subtasks say it otherwise)
            held = e["status"] == "onhold" and all(q["status"] in (*CLOSED, "onhold") for q in under)     # a summary's status is 暫緩 as soon as one below it is
            # ---- worth talking about
            delays = 0
            for r in lg:
                if r["field"] == "due_at" and not r["auto"] and r["at"] < t1:
                    b, n = day_of(r["old"]), day_of(r["new"])
                    delays += bool(b and n and n > b)
            hot, said = [], False
            if not closed and not (derived and e["blocked"] is None):
                if late:
                    hot.append(tr("過期 {0} 天", (date.fromisoformat(asof) - date.fromisoformat(e["due"])).days) if e["due"] and e["due"] < asof
                               else tr("過期"))
                if e["blocked"] is not None:
                    reason = richtext.excerpt(e["blocked"], 80)
                    said = any(t.startswith(tr("標記卡住")) for t in text)       # 本週異動 says it already
                    hot.append(tr("卡住：{0}", reason) if reason else tr("卡住"))
                if delays >= DELAYS:
                    hot.append(tr("已延期 {0} 次", delays))
            brief = [h for h in hot if not (e["blocked"] is not None and said and h.startswith(tr("卡住")))]
            changed = bool(text) and not (added and card_new)
            fresh = (x is None and card_new) or (added and card_new)
            # ---- 規劃中
            plan = None
            if held and not changed and not hot and not late and (fresh or why):
                plan = "hold"
            elif fresh and not hot and e["status"] == "new" and not e["start"] and not e["due"] and not any(minutes.get(q) for q in (k, *(z["id"] for z in under))) \
                    and all(q["status"] == "new" and not day_of(q["start_at"]) and not day_of(q["due_at"]) for q in under):
                plan = "new"
            if held or derived:
                why = None                                            # 暫緩: not for next week; a summary: the items below are listed
            if plan:
                fresh = False
            if not (changed or fresh or why or plan or hot):
                continue
            up, p, n = [], by_id.get(x["task_parent_id"]) if x is not None else None, 0
            while p is not None and n < 1000:
                up.insert(0, p["title"] or tr("子任務"))
                p, n = by_id.get(p["task_parent_id"]), n + 1
            trail = ([c["title"]] if x is not None and c["id"] != pid else []) + up
            m = note_of.get(k)
            u = users.get(m["user_id"]) if m else None
            owner = users.get(c["owner_id"]) if x is None else users.get(x["user_id"])
            items[f"t{c['id']}" if x is None else f"s{k}"] = {
                "card": c["id"], "sub": k, "title": (c["title"] if x is None else x["title"]) or tr("子任務"), "trail": " › ".join(trail),
                "card_title": c["title"], "theme": up[0] if up else None,          # the page folds finished work by card, told by theme
                "project": pid, "project_title": pj_title, "is_project": x is None and pid == c["id"],
                "lead": first, "people": mine, "status": st, "status_text": tr("卡住") if st == "blocked" else label(st),
                "now": (tr("卡住") if st_now == "blocked" else label(st_now)) if st_now != st and not w["current"] else None,
                "late": late, "done": e["status"] == "complete", "done_on": done_on,
                "due": e["due"], "due_text": _md(e["due"], year) if e["due"] else "", "span": span_text(e["start"], e["due"], year),
                "changed": changed, "rest": k in resting, "rest_only": k in resting and len(text) == 1, "new": fresh, "added": added, "changes": text,
                "created": {"day": done_day(s["born"], zone), "on": tr("{0} 建立", _md(done_day(s["born"], zone), year)),
                            "by": seeded_name(owner["name"]) if owner else None, "by_id": c["owner_id"] if x is None else x["user_id"]},
                "subs": len(under), "subs_done": sum(q["status"] == "complete" for q in under),
                "next": why, "next_text": {"start": tr("下週開始"), "due": tr("下週到期"), "span": tr("排程跨過下週"), "carry": tr("延續")}.get(why, ""),
                "plan": plan, "hot": hot, "brief": brief, "stuck": next((h for h in hot if h.startswith(tr("卡住"))), None), "links": issues(cur["title"], c.get("description") if x is None else x["body"], m["body"] if m else None),
                "parent": f"s{x['task_parent_id']}" if x is not None and x["task_parent_id"] else (f"t{c['id']}" if x is not None else None),
                "note": {"body": sys_mark(richtext.excerpt(m["body"], 200)), "by": seeded_name(u["name"]) if u else None,
                         "day": _md(done_day(m["created_at"], zone), year)} if m else None,
                "can_comment": bool(c.get("can_comment")), "history": bool(c.get("history")), "minutes": spent}

    # ---- the lists of each person and each project
    def group(keys: List[str]) -> dict:
        have = set(keys)
        rank = {k: i for i, k in enumerate(items)}
        place = lambda k: (items[k]["project"] is None, (items[k]["project_title"] or ""), items[k]["due"] or "9999", rank[k])   # noqa: E731

        def folded(k, *flags):               # under another such item of this list: counted there (含 N 項子任務)
            q, n = items[k]["parent"], 0
            while q and n < 1000:
                if q in have and any(items[q][f] for f in flags):
                    return True
                q, n = items[q]["parent"] if q in items else None, n + 1
            return False
        out = {"changed": [k for k in keys if items[k]["changed"] and not (items[k]["added"] and folded(k, "added"))
                           and not (items[k]["rest_only"] and folded(k, "rest"))],
               "new": [k for k in keys if items[k]["new"] and not folded(k, "new", "plan")], "next": [k for k in keys if items[k]["next"]],
               "plan": [k for k in keys if items[k]["plan"] and not folded(k, "new", "plan")], "hot": [k for k in keys if items[k]["hot"]]}
        out = {n: sorted(v, key=place) for n, v in out.items()}
        out["done"] = sum(1 for k in keys if items[k]["done"] and (items[k]["changed"] or items[k]["new"])
                          and w["from"] <= (items[k]["done_on"] or "") <= w["to"])
        return out

    for k, it in items.items():
        for p in it["people"] or [_NONE]:
            people.setdefault(p, []).append(k)
        projects.setdefault(it["project"], []).append(k)
    plist = []
    for p, keys in people.items():
        u = users.get(p)
        g = group(keys)
        if any(g[n] for n in LISTS):
            plist.append({"id": None if p == _NONE else p, "name": seeded_name(u["name"]) if u else tr("未指派"),
                          "department": (u or {}).get("department") or "", **g})
    plist.sort(key=lambda g: (g["id"] is None, g["department"], g["name"]))
    jlist = []
    for p, keys in projects.items():
        g = group(keys)
        if any(g[n] for n in LISTS):
            jlist.append({"id": p, "name": next((items[k]["project_title"] for k in keys if p), None) or tr("一般工作"), "pct": pct.get(p), **g})
    jlist.sort(key=lambda g: (g["id"] is None, g["name"]))
    return {"week": w, "items": items, "people": plist, "projects": jlist}
