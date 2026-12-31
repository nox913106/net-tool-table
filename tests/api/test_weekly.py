"""每週回顧 (app/weekly.py): what is only planned yet, 規劃中, is a list of its own and counts neither as 本週新建 nor as 下週預計."""
import io
import sqlite3
from datetime import datetime, timedelta

import pytest
from conftest import TAIPEI
from openpyxl import load_workbook

TODAY = datetime.now(TAIPEI).date()
MONDAY = TODAY - timedelta(days=TODAY.weekday())           # of this week, asked for by its day: on Monday and Tuesday the page opens the one before


def on(n: int) -> str:
    """The n-th day of next week (0 = Monday)."""
    return (MONDAY + timedelta(days=7 + n)).isoformat()


@pytest.fixture(scope="module")
def owner(server):
    return server.user("lee")


def week(who) -> dict:
    return who.get(f"/api/weekly?week={MONDAY}&tz=-480&tz_name=Asia/Taipei")


def mine(who, *cards) -> dict:
    """The lists of the person asking, by title, of these cards only (the server is shared with the other tests)."""
    w = week(who)
    g = next(p for p in w["people"] if p["id"] == w["me"])
    return {k: sorted(w["items"][i]["title"] for i in g[k] if w["items"][i]["card"] in cards) for k in ("changed", "new", "next", "plan", "hold", "hot")}


def older(server, card: int):
    """Made long before this week, with nothing in its activity log."""
    db = sqlite3.connect(server.data / "tool-table.db", timeout=20)
    try:
        db.execute("UPDATE tasks SET created_at = '2025-01-06 02:00:00' WHERE id = ?", (card,))
        db.execute("UPDATE task_comments SET created_at = '2025-01-06 02:00:00' WHERE task_id = ?", (card,))
        db.execute("DELETE FROM task_activity WHERE task_id = ?", (card,))
        db.commit()
    finally:
        db.close()


NOTHING = {"changed": [], "new": [], "next": [], "plan": [], "hold": [], "hot": []}


def test_what_is_set_to_planning_is_there_and_nowhere_else(server, owner):
    """New or old, dated or not, begun or not: from the moment somebody says so until it gets another status."""
    fresh = owner.card("新想法", status="planning")
    owner.sub(fresh, "查原因")
    old = owner.card("舊的", status="ongoing")
    far = owner.card("很久以後", status="new", start_at=f"{on(90)}T01:00:00", due_at=f"{on(95)}T01:00:00")
    soon = owner.card("排在下週", status="new", start_at=f"{on(1)}T01:00:00", due_at=f"{on(3)}T01:00:00")
    for c in (old, far, soon):
        older(server, c)
        owner.put(f"/api/tasks/{c}", {"status": "planning"})
    want = {**NOTHING, "plan": sorted(["新想法", "舊的", "很久以後", "排在下週"])}
    assert mine(owner, fresh, old, far, soon) == want
    w = week(owner)
    said = {i["title"]: i["changes"] for i in w["items"].values() if i["card"] in (old, soon)}
    assert said == {"舊的": ["進行中 → 規劃中"], "排在下週": ["新建 → 規劃中"]}          # what the row says
    for c in (old, far, soon):
        older(server, c)                                                                  # and in the weeks after
    assert mine(owner, fresh, old, far, soon) == want
    owner.put(f"/api/tasks/{soon}", {"status": "new"})
    got = mine(owner, soon)
    assert (got["changed"], got["next"], got["plan"]) == (["排在下週"], ["排在下週"], [])


def test_nobody_said_planning(owner):
    """Written down this week without dates: that alone is 本週新建."""
    note = owner.card("備忘", status="new")
    owner.sub(note, "一步")
    assert mine(owner, note) == {**NOTHING, "new": ["備忘"]}


def test_planned_subtasks(server, owner):
    """Under a card that goes on they are listed by themselves; under a planned one they are counted with it."""
    going = owner.card("進行的", status="ongoing", kind="project")
    owner.sub(going, "要做的", start_at=f"{on(1)}T01:00:00", due_at=f"{on(3)}T01:00:00")
    owner.sub(going, "只是想法", status="planning", start_at=f"{on(1)}T01:00:00", due_at=f"{on(3)}T01:00:00")
    whole = owner.card("整張規劃", status="planning")
    owner.sub(whole, "甲")
    owner.sub(whole, "乙")
    for c in (going, whole):
        older(server, c)
    assert mine(owner, going, whole) == {**NOTHING, "next": ["要做的"], "plan": sorted(["只是想法", "整張規劃"])}


def test_a_plan_that_is_late_or_stuck_is_talked_about(server, owner):
    stuck = owner.card("卡住的規劃", status="planning")
    owner.post(f"/api/tasks/{stuck}/blocked", {"blocked": True, "reason": "等料"})
    late = owner.card("過期的規劃", status="ongoing")
    owner.sub(late, "早該做的", status="planning", due_at="2025-03-03T00:00:00")
    moving = owner.card("一直改期", status="planning", due_at=f"{on(20)}T00:00:00")
    for n in (30, 40, 50):
        owner.put(f"/api/tasks/{moving}", {"due_at": f"{on(n)}T00:00:00"})
    for c in (stuck, late, moving):
        older(server, c)
    got = mine(owner, stuck, late, moving)
    assert (got["hot"], got["plan"]) == (sorted(["卡住的規劃", "早該做的"]), sorted(["卡住的規劃", "過期的規劃", "一直改期"]))      # its only subtask is planned: so is the card


def test_on_hold_is_not_planned_for_next_week(server, owner):
    card = owner.card("檢修", kind="project")
    for title, status in (("保養", "new"), ("測試", "onhold")):
        owner.sub(card, title, status=status, start_at=f"{on(1)}T01:00:00", due_at=f"{on(3)}T01:00:00")
    alone = owner.card("評估", status="onhold", start_at="2025-02-03T01:00:00", due_at=f"{on(60)}T01:00:00")
    for c in (card, alone):
        older(server, c)
    assert mine(owner, card, alone) == {"changed": [], "new": [], "next": ["保養"], "plan": [], "hold": ["測試", "評估"], "hot": []}
    w = week(owner)
    kinds = {i["title"]: (i["plan"], i["hold"], i["next"], i["status"]) for i in w["items"].values() if i["card"] in (card, alone)}
    assert kinds == {"保養": (False, False, "start", "new"), "測試": (False, True, None, "onhold"), "評估": (False, True, None, "onhold")}


def test_a_card_is_on_hold_only_when_nothing_below_it_goes_on(server, owner):
    """The status of a card follows its subtasks: one of them on hold makes it 暫緩, though the others begin next week."""
    dates = {"start_at": f"{on(1)}T01:00:00", "due_at": f"{on(3)}T01:00:00"}
    going = owner.card("搬遷", **dates)
    owner.sub(going, "打包", **dates)
    owner.sub(going, "清運", status="onhold")
    still = owner.card("改建", **dates)
    done = owner.sub(still, "丈量")
    owner.set_sub(still, done, status="complete")
    owner.sub(still, "施工", status="onhold")
    for c in (going, still):
        older(server, c)
        assert owner.cards()[c]["status"] == "onhold"
    got = mine(owner, going, still)
    assert (got["next"], got["hold"]) == (["打包", "搬遷"], ["改建"])


def test_all_of_it_on_hold_is_one_line(server, owner):
    """Its subtasks are counted with it, except for the one somebody else has to do: that is in his or her own list."""
    amy = next(u["id"] for u in owner.get("/api/people") if u["username"] == "amy")
    card = owner.card("停辦", kind="project")
    dates = {"start_at": f"{on(1)}T01:00:00", "due_at": f"{on(3)}T01:00:00"}
    owner.sub(card, "場地", status="onhold", **dates)
    owner.sub(card, "講師", status="onhold", assignee="amy", **dates)
    older(server, card)
    assert mine(owner, card) == {"changed": [], "new": [], "next": [], "plan": [], "hold": ["停辦"], "hot": []}
    w = week(owner)
    lists = {g["id"]: [w["items"][k]["title"] for k in g["hold"] if w["items"][k]["card"] == card] for g in w["people"] + w["projects"] if g["id"] in (amy, card)}
    assert lists == {amy: ["講師"], card: ["停辦"]}


def test_a_card_on_hold_that_is_late_is_not_put_away(server, owner):
    """Its dates come from below, so it is late with its subtasks. The late one is talked about, only the other one is put away."""
    card = owner.card("延宕", kind="project")
    owner.sub(card, "逾期的", status="onhold", due_at="2025-03-03T00:00:00")
    owner.sub(card, "做到一半", status="onhold", start_at="2025-02-03T01:00:00")
    older(server, card)
    assert owner.cards()[card]["due_at"].startswith("2025-03-03")
    assert mine(owner, card) == {"changed": [], "new": [], "next": [], "plan": [], "hold": ["做到一半"], "hot": ["逾期的"]}


def test_late_or_changed_stays_where_it_is(server, owner):
    late = owner.card("過期的", status="onhold", due_at="2025-03-03T00:00:00")
    older(server, late)
    moved = owner.card("改暫緩", start_at=f"{on(0)}T01:00:00", due_at=f"{on(2)}T01:00:00")
    older(server, moved)
    owner.put(f"/api/tasks/{moved}", {"status": "onhold"})
    got = mine(owner, late, moved)
    assert got == {"changed": ["改暫緩"], "new": [], "next": [], "plan": [], "hold": [], "hot": ["過期的"]}


def test_nothing_older_is_dug_out(server, owner):
    """A plan of an earlier week without dates was not listed before, and is not now."""
    old, held = owner.card("舊構想", status="new"), owner.card("舊的暫緩", status="onhold")
    for c in (old, held):
        older(server, c)
    assert not any(mine(owner, old, held).values())


def test_somebody_with_plans_only_is_still_there(server, owner):
    """His or her week would otherwise be missing from the meeting, and could not be sent."""
    kim = server.user("kim")
    card = kim.card("想法", status="planning")
    w = week(kim)
    assert [w["items"][k]["card"] for g in w["people"] if g["id"] == w["me"] for k in g["plan"]] == [card]
    assert card in [w["items"][k]["card"] for g in w["projects"] if g["id"] is None for k in g["plan"]]


@pytest.mark.parametrize("lang, plan, hold, said", [("zh-TW", "規劃中（", "暫緩（", "新建 → 規劃中"), ("en", "Planning (", "On hold (", "New → Planning")])
def test_the_excel_file_has_them_in_lists_of_their_own(server, owner, lang, plan, hold, said):
    note, held = owner.card(f"備忘 {lang}", status="new"), owner.card(f"先停 {lang}", status="onhold")
    older(server, note)
    owner.put(f"/api/tasks/{note}", {"status": "planning"})
    w = week(owner)
    r = owner.call("POST", "/api/weekly/export.xlsx", json={"week": MONDAY.isoformat(), "tz": -480, "tz_name": "Asia/Taipei", "by": "person", "id": w["me"]}, headers={"X-Lang": lang})
    book = load_workbook(io.BytesIO(r.content))
    rows = [[c.value for c in row] for row in book.worksheets[0].iter_rows()]
    first = [str(r[0] or "") for r in rows]
    a, b = (next(i for i, v in enumerate(first) if v.startswith(t)) for t in (plan, hold))
    assert a < first.index(f"備忘 {lang}") < b < first.index(f"先停 {lang}")
    assert rows[first.index(f"備忘 {lang}")][3] == said
    assert any(f"備忘 {lang}" in str(c.value or "") for row in book.worksheets[1].iter_rows() for c in row)      # and in the work report
    assert held
