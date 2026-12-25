"""
時段 (a date range): which work falls in it — the server's copy of the board's 時段搜尋 (frontend/assets/js/board-period.js
rangeMatch / rangeIndex), so the 時段工作報告 export lists exactly the items the board lists.

An item — a card, or a subtask at any depth — matches when one of its dates falls in the range (both ends included,
either end may be open):
  start   its planned start            (not for a milestone)
  due     its due date                 (a milestone: 'ms')
  period  neither end is inside, but its planned start → due runs across the whole range
  started its actual start (started_at, a local date or time as typed)
  done    its completion (completed_at: a UTC time stamp, counted on the LOCAL day it falls on — the browser's
          time zone, sent with the export)
A summary item has its planned dates worked out from the items below it (rollup_dates): a subtask with dated,
not canceled subtasks, or a project card with dated, not canceled top-level subtasks. Its planned dates would only
repeat the items below, so only its own actual start / completion count. 只看未完成 (open) leaves out closed items.
The dates are compared as 'YYYY-MM-DD' text, as the board does.
"""
import re
from datetime import date, datetime, timedelta, timezone
from typing import Dict, List, Optional

CLOSED = ("complete", "canceled")
_DAY = re.compile(r"^\d{4}-\d{2}-\d{2}")
_TZ_END = re.compile(r"(Z|[+-]\d\d:?\d\d)$", re.I)


def day_of(v) -> Optional[str]:
    """'2026-12-16T09:30' → '2026-12-16'; anything that does not start with a date → None."""
    s = str(v) if v else ""
    return s[:10] if _DAY.match(s) else None


class Zone:
    """The browser's time zone: an IANA name when the server knows it (exact, daylight saving included), else the
    getTimezoneOffset() minutes (UTC − local) the page sent; nothing → the server's own local time."""

    def __init__(self, offset: Optional[int] = None, name: Optional[str] = None):
        self.tz = None
        if name:
            try:
                from zoneinfo import ZoneInfo
                self.tz = ZoneInfo(str(name)[:64])
            except Exception:  # noqa: BLE001 — an unknown name, or no time zone data on this computer
                self.tz = None
        if self.tz is None and offset is not None:
            try:
                m = max(-14 * 60, min(14 * 60, int(offset)))
                self.tz = timezone(timedelta(minutes=-m))
            except (TypeError, ValueError):
                self.tz = None

    def local(self, utc: datetime) -> datetime:
        return utc.astimezone(self.tz) if self.tz is not None else utc.astimezone()

    def today(self) -> date:
        return self.local(datetime.now(timezone.utc)).date()


def local_stamp(v, zone: Zone) -> Optional[str]:
    """A UTC time stamp (CURRENT_TIMESTAMP) → local 'YYYY-MM-DD HH:MM' (common.js utcLocalFull); a bare date stays as it is."""
    s = str(v) if v else ""
    if len(s) <= 10:
        return day_of(s)
    t = s.replace(" ", "T", 1)
    try:
        if not _TZ_END.search(t):
            t += "+00:00"
        elif t[-1] in "zZ":
            t = t[:-1] + "+00:00"
        d = datetime.fromisoformat(t)
    except ValueError:
        return day_of(s)
    return zone.local(d).strftime("%Y-%m-%d %H:%M")


def done_day(v, zone: Zone) -> Optional[str]:
    """completed_at (a UTC time stamp) → the local day it falls on (board-period.js doneDay)."""
    return day_of(local_stamp(v, zone))


def local_day_of_stamp(v, zone: Zone) -> Optional[str]:
    """A UTC time stamp (created_at) → its local day; a bare date stays as it is."""
    return done_day(v, zone)


class Range:
    def __init__(self, frm: Optional[str], to: Optional[str], open_only: bool = False):
        frm = frm if frm and _DAY.match(str(frm)) else None
        to = to if to and _DAY.match(str(to)) else None
        frm, to = (frm[:10] if frm else None), (to[:10] if to else None)
        if frm and to and to < frm:
            frm, to = to, frm
        self.frm, self.to, self.open = frm, to, bool(open_only)

    def __bool__(self):
        return bool(self.frm or self.to)

    def has(self, d: Optional[str]) -> bool:
        return bool(d) and (not self.frm or d >= self.frm) and (not self.to or d <= self.to)

    def next(self) -> Optional["Range"]:
        """The period of the same length right after this one (needs an end; an open start counts as one week)."""
        if not self.to:
            return None
        try:
            end = date.fromisoformat(self.to)
            n = (end - date.fromisoformat(self.frm)).days + 1 if self.frm else 7
            return Range((end + timedelta(days=1)).isoformat(), (end + timedelta(days=n)).isoformat())
        except (ValueError, OverflowError):            # not a real day, or past year 9999: no next period
            return None


def _get(x, k):
    try:
        return x[k]
    except (KeyError, IndexError):
        return None


def match(x, derived: bool, rng: Range, zone: Zone) -> Optional[dict]:
    """Why item x is in the range: {why: [{k, d, d2?}], at} (earliest first) or None (board-period.js rangeMatch)."""
    why = []
    if not derived:
        e = day_of(_get(x, "due_at"))
        if _get(x, "milestone"):
            if rng.has(e):
                why.append({"k": "ms", "d": e})
        else:
            s = day_of(_get(x, "start_at"))
            if rng.has(s):
                why.append({"k": "start", "d": s})
            if rng.has(e):
                why.append({"k": "due", "d": e})
            if s and e and s < e and not rng.has(s) and not rng.has(e) and (not rng.to or s <= rng.to) and (not rng.frm or e >= rng.frm):
                why.append({"k": "period", "d": s, "d2": e})
    sa, dn = day_of(_get(x, "started_at")), done_day(_get(x, "completed_at"), zone)
    if rng.has(sa):
        why.append({"k": "started", "d": sa})
    if rng.has(dn):
        why.append({"k": "done", "d": dn})
    if not why:
        return None
    day_in = lambda w: rng.frm if w["k"] == "period" else w["d"]     # noqa: E731 — a period counts from the range's first day
    why.sort(key=lambda w: day_in(w) or "")                          # stable, as the board's sort
    return {"why": why, "at": day_in(why[0])}


def _status(x) -> str:
    return _get(x, "status") or "new"


def _parent(r):
    return _get(r, "task_parent_id")


def _dated(r) -> bool:
    return _status(r) != "canceled" and bool(_get(r, "start_at") or _get(r, "due_at"))


def summary_ids(rows: list) -> set:
    """Subtasks whose planned dates are rolled up from dated, not canceled subtasks below them."""
    return {_parent(r) for r in rows if _parent(r) and _dated(r)}


def card_derived(card, rows: list) -> bool:
    """A project card whose planned dates come from its dated top-level subtasks."""
    return (_get(card, "kind") or "ops") == "project" and any(not _parent(r) and _dated(r) for r in rows)


def index(cards: List[dict], subtasks: Dict[int, list], rng: Range, zone: Zone) -> Dict[int, dict]:
    """card id → {self: match | None, subs: [(row, match)]} for the cards that match themselves or through a subtask
    (board-period.js rangeIndex). subtasks: card id → every subtask row of the card (all levels)."""
    live = lambda x: not rng.open or _status(x) not in CLOSED          # noqa: E731
    out = {}
    for t in cards:
        rows = subtasks.get(t["id"], [])
        spans = summary_ids(rows)
        own = match(t, card_derived(t, rows), rng, zone)
        if own and not live(t):
            own = None
        subs = []
        for r in rows:
            m = live(r) and match(r, r["id"] in spans, rng, zone)
            if m:
                subs.append((r, m))
        if own or subs:
            out[t["id"]] = {"self": own, "subs": subs}
    return out


def planned(cards: List[dict], subtasks: Dict[int, list], nxt: Range) -> List[dict]:
    """下期預定: not closed items (summary items' rolled-up dates left out) whose start or due falls in nxt.
    [{card, row (None for the card), why: [{k, d}], at}]"""
    out = []

    def one(t, x, derived):
        if derived or _status(x) in CLOSED:
            return
        why = []
        e = day_of(_get(x, "due_at"))
        if _get(x, "milestone"):
            if nxt.has(e):
                why.append({"k": "ms", "d": e})
        else:
            s = day_of(_get(x, "start_at"))
            if nxt.has(s):
                why.append({"k": "start", "d": s})
            if nxt.has(e):
                why.append({"k": "due", "d": e})
        if why:
            why.sort(key=lambda w: w["d"])
            out.append({"card": t, "row": None if x is t else x, "why": why, "at": why[0]["d"]})

    for t in cards:
        rows = subtasks.get(t["id"], [])
        spans = summary_ids(rows)
        one(t, t, card_derived(t, rows))
        for r in rows:
            one(t, r, r["id"] in spans)
    return out
