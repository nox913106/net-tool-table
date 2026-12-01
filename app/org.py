"""
組織架構 (org chart): departments as a tree, each with a 主管 (head), and the people in them.

    org_units    id, name, parent_id, head_id, sort_order
    org_members  unit_id, user_id, role = concurrent (兼任) | acting (代理主管), date_from, date_to, note
    users        unit_id (own department), unit_source (ad | manual), ad_department (what AD says)

From the tree the system works out, and stores on users so everything else keeps reading the same columns:
  - users.manager_id (上級, manager_source = 'org'): a member's 上級 is the head of their department;
    a head's 上級 is the head of the department above. A department without a working head (none, or
    the account is switched off) is skipped: its people go to the next head up, so the line never breaks.
    During an 代理主管 period with no head, the acting person is the head. With no head anywhere above
    (a chart still being filled in, or the top), AD's 上級 stays.
    An admin's manual choice (manager_source = 'manual', 帳號管理) is kept: an exception to the chart.
  - users.department: the department's name ("上層／名稱" when two departments share a name), so the
    dashboard, department managers and filters follow the chart. AD's own department is kept in
    ad_department and is only used to place someone the first time (a department of the same name).
People not placed in the chart keep what AD / Entra says (manager and department), as before.

Who is below whom (team.team_ids) also counts 兼任 (the department's head is their 上級 there too)
and 代理主管 (while acting, the whole department below the head).
"""
import time
from datetime import date
from typing import Dict, List, Optional, Set

ROLES = ("concurrent", "acting")
_GEN = [0]                                  # bumped on every change; the graph below is rebuilt then
_CACHE: Dict[str, object] = {"gen": -1, "at": 0.0, "graph": None}
TTL = 10.0                                  # other changes (AD sign-in) are picked up within this


def bump():
    _GEN[0] += 1


def _today() -> str:
    return date.today().isoformat()


def in_period(m: dict, today: Optional[str] = None) -> bool:
    today = today or _today()
    return (not m.get("date_from") or m["date_from"] <= today) and (not m.get("date_to") or today <= m["date_to"])


async def load(db) -> dict:
    cur = await db.execute("SELECT id, name, parent_id, head_id, sort_order FROM org_units ORDER BY sort_order, id")
    units = [dict(r) for r in await cur.fetchall()]
    cur = await db.execute("SELECT unit_id, user_id, role, date_from, date_to, note FROM org_members")
    members = [dict(r) for r in await cur.fetchall()]
    cur = await db.execute("""SELECT id, username, display_name, department, ad_department, unit_id, unit_source, manager_id,
                                     manager_source, active, role, source FROM users""")
    users = [dict(r) for r in await cur.fetchall()]
    return {"units": units, "members": members, "users": users}


class Chart:
    """The tree in memory: parents, labels, effective heads, derived 上級."""

    def __init__(self, data: dict, today: Optional[str] = None):
        self.today = today or _today()
        self.units = {u["id"]: u for u in data["units"]}
        self.users = {u["id"]: u for u in data["users"]}
        self.members = data["members"]
        self.kids: Dict[Optional[int], List[int]] = {}
        for u in sorted(self.units.values(), key=lambda x: (x["sort_order"], x["id"])):
            p = u["parent_id"] if u["parent_id"] in self.units else None
            self.kids.setdefault(p, []).append(u["id"])
        self.acting: Dict[int, List[int]] = {}
        for m in self.members:
            if m["role"] == "acting" and in_period(m, self.today) and self._on(m["user_id"]):
                self.acting.setdefault(m["unit_id"], []).append(m["user_id"])

    def _on(self, uid) -> bool:
        u = self.users.get(uid)
        return bool(u and u["active"])

    def parent(self, unit_id) -> Optional[int]:
        p = self.units[unit_id]["parent_id"]
        return p if p in self.units else None

    def ancestors(self, unit_id) -> List[int]:
        out, seen, p = [], {unit_id}, self.parent(unit_id)
        while p is not None and p not in seen:
            out.append(p)
            seen.add(p)
            p = self.parent(p)
        return out

    def subtree(self, unit_id) -> List[int]:
        out, todo = [], [unit_id]
        while todo:
            x = todo.pop()
            if x in out:
                continue
            out.append(x)
            todo.extend(self.kids.get(x, []))
        return out

    def head(self, unit_id) -> Optional[int]:
        """The working head: the 主管 when the account is on, else an 代理主管 in their period."""
        h = self.units[unit_id]["head_id"]
        if h and self._on(h):
            return h
        acting = self.acting.get(unit_id) or []
        return acting[0] if acting else None

    def leaders(self, unit_id) -> List[int]:
        """Who leads the department now: the head and any 代理主管 in their period (a vacancy: the next head up)."""
        out = []
        h = self.units[unit_id]["head_id"]
        if h and self._on(h):
            out.append(h)
        out += [a for a in self.acting.get(unit_id, []) if a not in out]
        if out:
            return out
        for a in self.ancestors(unit_id):
            h = self.head(a)
            if h:
                return [h]
        return []

    def home(self, uid) -> Optional[int]:
        """The person's own department: where they are placed, else the first one they head."""
        u = self.users.get(uid)
        if u and u["unit_id"] in self.units:
            return u["unit_id"]
        for x in self.units.values():
            if x["head_id"] == uid:
                return x["id"]
        return None

    def derived_manager(self, uid) -> Optional[int]:
        home = self.home(uid)
        if home is None:
            return None
        # a head reports to the head above the highest department they lead (處長 who also leads a 課, or
        # whose own desk is in a department below: never to someone they lead)
        led = [x for x in self.units if self.units[x]["head_id"] == uid]
        start = min([home, *led], key=lambda x: len(self.ancestors(x)))
        if start in led:
            start = self.parent(start)
            if start is None:
                return None
        for x in [start, *self.ancestors(start)]:
            h = self.head(x)
            if h and h != uid:
                return h
        return None

    def label(self, unit_id) -> str:
        """The department's name; "上層／名稱" when another department has the same name."""
        u = self.units[unit_id]
        if sum(1 for x in self.units.values() if x["name"] == u["name"]) > 1:
            p = self.parent(unit_id)
            if p is not None:
                return f"{self.units[p]['name']}／{u['name']}"
        return u["name"]

    def path(self, unit_id) -> str:
        return " › ".join(self.units[x]["name"] for x in [*reversed(self.ancestors(unit_id)), unit_id])


async def apply(db) -> int:
    """Write the derived 上級 and departments to users. Returns how many accounts changed."""
    ch = Chart(await load(db))
    changed = 0
    for u in ch.users.values():
        if u["source"] == "local":
            continue
        home = ch.home(u["id"])
        mid, msrc, dept = u["manager_id"], u["manager_source"], u["department"]
        if home is not None:
            if msrc != "manual":
                d = ch.derived_manager(u["id"])
                if d is not None:
                    mid, msrc = d, "org"
                elif msrc == "org":              # no head anywhere above yet: AD's 上級 again (next sign-in)
                    mid, msrc = None, None
            dept = ch.label(home)
        else:
            if msrc == "org":                    # taken out of the chart: back to AD (filled at the next sign-in)
                mid, msrc = None, None
            dept = u["ad_department"] if u["ad_department"] is not None else u["department"]
        if (mid, msrc, dept) != (u["manager_id"], u["manager_source"], u["department"]):
            await db.execute("UPDATE users SET manager_id = ?, manager_source = ?, department = ? WHERE id = ?",
                             (mid, msrc, dept, u["id"]))
            changed += 1
    bump()
    return changed


async def place_from_ad(db, uid: int, ad_department: Optional[str], now: bool = True) -> bool:
    """At sign-in / directory refresh: someone not placed by hand goes to the department with the AD department's
    name. True when they moved (with now=False the caller runs apply once at the end)."""
    cur = await db.execute("SELECT unit_id, unit_source FROM users WHERE id = ?", (uid,))
    row = await cur.fetchone()
    if not row or row["unit_source"] == "manual" or not ad_department:
        return False
    cur = await db.execute("SELECT id FROM org_units WHERE name = ?", (ad_department.strip(),))
    hits = [r[0] for r in await cur.fetchall()]
    if len(hits) == 1 and hits[0] != row["unit_id"]:
        await db.execute("UPDATE users SET unit_id = ?, unit_source = 'ad' WHERE id = ?", (hits[0], uid))
        if now:
            await apply(db)
        return True
    return False


async def place_by_name(db, unit_id: int, name: str) -> int:
    """A department just made or renamed: people not yet placed whose AD department has this name go in."""
    cur = await db.execute(
        "UPDATE users SET unit_id = ?, unit_source = 'ad' WHERE unit_id IS NULL AND source != 'local' "
        "AND COALESCE(unit_source, '') != 'manual' AND COALESCE(ad_department, department) = ? "
        "AND (SELECT COUNT(*) FROM org_units WHERE name = ?) = 1", (unit_id, name, name))
    return cur.rowcount or 0


# ------------------------------------------------------------------ who is below whom
async def graph(db) -> dict:
    """uid → the people they lead directly (上級 line, 兼任, 代理主管), and active flags. Cached briefly."""
    now = time.monotonic()
    if _CACHE["gen"] == _GEN[0] and now - float(_CACHE["at"]) < TTL and _CACHE["graph"] is not None:
        return _CACHE["graph"]  # type: ignore[return-value]
    data = await load(db)
    ch = Chart(data)
    down: Dict[int, Set[int]] = {}
    for u in ch.users.values():
        if u["manager_id"]:
            down.setdefault(u["manager_id"], set()).add(u["id"])
    if ch.units:
        for m in ch.members:
            if m["role"] == "concurrent" and m["unit_id"] in ch.units and in_period(m, ch.today):
                for lead in ch.leaders(m["unit_id"]):
                    if lead != m["user_id"]:
                        down.setdefault(lead, set()).add(m["user_id"])
        by_unit: Dict[int, Set[int]] = {}
        for u in ch.users.values():
            if u["unit_id"] in ch.units:
                by_unit.setdefault(u["unit_id"], set()).add(u["id"])
        for unit_id, acts in ch.acting.items():
            if unit_id not in ch.units:
                continue
            below: Set[int] = set()
            for x in ch.subtree(unit_id):
                below |= by_unit.get(x, set())
                if ch.units[x]["head_id"]:
                    below.add(ch.units[x]["head_id"])
                below |= {m["user_id"] for m in ch.members if m["unit_id"] == x and m["role"] == "concurrent" and in_period(m, ch.today)}
            below.discard(ch.units[unit_id]["head_id"])     # standing in for the head, not above them
            for a in acts:
                down.setdefault(a, set()).update(below - {a})
    g = {"down": down, "active": {u["id"]: bool(u["active"]) for u in ch.users.values()},
         "manager": {u["id"]: u["manager_id"] for u in ch.users.values()}}
    _CACHE.update(gen=_GEN[0], at=now, graph=g)
    return g


def below(g: dict, uid) -> List[int]:
    """Everyone below uid, any number of levels; a switched-off account is passed through, not listed."""
    out: List[int] = []
    seen = {uid}
    todo = list(g["down"].get(uid, ()))
    while todo:
        x = todo.pop(0)
        if x in seen:
            continue
        seen.add(x)
        if g["active"].get(x):
            out.append(x)
        todo.extend(g["down"].get(x, ()))
    return out


def above(g: dict, uid) -> List[int]:
    """uid's 上級, theirs, … nearest first (兼任 and 代理 heads too)."""
    up: Dict[int, Set[int]] = {}
    for boss, people in g["down"].items():
        for p in people:
            up.setdefault(p, set()).add(boss)
    out: List[int] = []
    seen = {uid}
    level = [uid]
    while level:
        nxt = []
        first = [g["manager"].get(x) for x in level]
        for x in level:
            cands = sorted(up.get(x, ()), key=lambda b: (b not in first, b))
            for b in cands:
                if b not in seen:
                    seen.add(b)
                    out.append(b)
                    nxt.append(b)
        level = nxt
    return out


async def expand_departments(db, names: List[str]) -> List[str]:
    """A department manager of 「現場部」 also manages the departments under it."""
    if not names:
        return names
    ch = Chart(await load(db))
    if not ch.units:
        return names
    out = list(names)
    for uid in ch.units:
        if ch.label(uid) in names or ch.units[uid]["name"] in names:
            for x in ch.subtree(uid):
                lab = ch.label(x)
                if lab not in out:
                    out.append(lab)
    return out


async def labels(db) -> List[str]:
    ch = Chart(await load(db))
    return [ch.label(u) for u in ch.units]


# ------------------------------------------------------------------ the admin page
async def state(db) -> dict:
    data = await load(db)
    ch = Chart(data)
    today = ch.today
    people = []
    for u in sorted(ch.users.values(), key=lambda x: (x["display_name"] or x["username"]).lower()):
        if u["source"] == "local" or u["role"] == "guest" and not u["unit_id"]:
            continue
        people.append({"id": u["id"], "username": u["username"], "name": u["display_name"] or u["username"],
                       "active": bool(u["active"]), "unit_id": u["unit_id"] if u["unit_id"] in ch.units else None,
                       "unit_source": u["unit_source"], "ad_department": u["ad_department"],
                       "manager_id": u["manager_id"], "manager_source": u["manager_source"], "role": u["role"]})
    units = [{**u, "label": ch.label(u["id"]), "path": ch.path(u["id"]), "parent_id": ch.parent(u["id"]),
              "working_head": ch.head(u["id"])} for u in ch.units.values()]
    members = [{**m, "now": in_period(m, today)} for m in data["members"] if m["unit_id"] in ch.units]
    return {"units": units, "members": members, "people": people, "today": today}
