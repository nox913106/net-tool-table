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
    return {k: sorted(w["items"][i]["title"] for i in g[k] if w["items"][i]["card"] in cards) for k in ("changed", "new", "next", "plan", "hot")}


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


def test_put_down_this_week_and_not_begun(owner):
    """新建, without dates and without any progress: a note of what may be done. Its own subtasks are not told besides it."""
    note = owner.card("備忘", status="new")
    owner.sub(note, "查原因")
    assert mine(owner, note) == {"changed": [], "new": [], "next": [], "plan": ["備忘"], "hot": []}


@pytest.mark.parametrize("what", ["date", "status", "subtask begun", "subtask dated", "hours", "blocked"])
def test_begun_or_dated_is_no_plan(owner, what):
    card = owner.card("工作", status="ongoing" if what == "status" else "new", **({"due_at": f"{on(20)}T00:00:00"} if what == "date" else {}))
    if what.startswith("subtask") or what == "hours":
        sub = owner.sub(card, "一步")
        if what == "subtask begun":
            owner.set_sub(card, sub, status="ongoing")
        elif what == "subtask dated":
            owner.set_sub(card, sub, due_at=f"{on(20)}T00:00:00")
        else:
            owner.post(f"/api/tasks/{card}/comments/{sub}/time", {"minutes": 30, "work_date": MONDAY.isoformat()})
    if what == "blocked":
        owner.post(f"/api/tasks/{card}/blocked", {"blocked": True, "reason": "等料"})
    got = mine(owner, card)
    assert (got["new"], got["plan"]) == (["工作"], [])


def test_on_hold_is_not_planned_for_next_week(server, owner):
    card = owner.card("檢修", kind="project")
    for title, status in (("保養", "new"), ("測試", "onhold")):
        owner.sub(card, title, status=status, start_at=f"{on(1)}T01:00:00", due_at=f"{on(3)}T01:00:00")
    alone = owner.card("評估", status="onhold", start_at="2025-02-03T01:00:00", due_at=f"{on(60)}T01:00:00")
    for c in (card, alone):
        older(server, c)
    assert mine(owner, card, alone) == {"changed": [], "new": [], "next": ["保養"], "plan": ["測試", "評估"], "hot": []}
    w = week(owner)
    kinds = {i["title"]: (i["plan"], i["next"], i["status"]) for i in w["items"].values() if i["card"] in (card, alone)}
    assert kinds == {"保養": (None, "start", "new"), "測試": ("hold", None, "onhold"), "評估": ("hold", None, "onhold")}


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
    assert (got["next"], got["plan"]) == (["打包", "搬遷"], ["改建"])


def test_all_of_it_on_hold_is_one_line(server, owner):
    """Its subtasks are counted with it, except for the one somebody else has to do: that is in his or her own list."""
    amy = next(u["id"] for u in owner.get("/api/people") if u["username"] == "amy")
    card = owner.card("停辦", kind="project")
    dates = {"start_at": f"{on(1)}T01:00:00", "due_at": f"{on(3)}T01:00:00"}
    owner.sub(card, "場地", status="onhold", **dates)
    owner.sub(card, "講師", status="onhold", assignee="amy", **dates)
    older(server, card)
    assert mine(owner, card) == {"changed": [], "new": [], "next": [], "plan": ["停辦"], "hot": []}
    w = week(owner)
    lists = {g["id"]: [w["items"][k]["title"] for k in g["plan"] if w["items"][k]["card"] == card] for g in w["people"] + w["projects"] if g["id"] in (amy, card)}
    assert lists == {amy: ["講師"], card: ["停辦"]}


def test_a_card_on_hold_that_is_late_is_not_put_away(server, owner):
    """Its dates come from below, so it is late with its subtasks. The late one is talked about, only the other one is put away."""
    card = owner.card("延宕", kind="project")
    owner.sub(card, "逾期的", status="onhold", due_at="2025-03-03T00:00:00")
    owner.sub(card, "做到一半", status="onhold", start_at="2025-02-03T01:00:00")
    older(server, card)
    assert owner.cards()[card]["due_at"].startswith("2025-03-03")
    assert mine(owner, card) == {"changed": [], "new": [], "next": [], "plan": ["做到一半"], "hot": ["逾期的"]}


def test_late_or_changed_stays_where_it_is(server, owner):
    late = owner.card("過期的", status="onhold", due_at="2025-03-03T00:00:00")
    older(server, late)
    moved = owner.card("改暫緩", start_at=f"{on(0)}T01:00:00", due_at=f"{on(2)}T01:00:00")
    older(server, moved)
    owner.put(f"/api/tasks/{moved}", {"status": "onhold"})
    got = mine(owner, late, moved)
    assert got == {"changed": ["改暫緩"], "new": [], "next": [], "plan": [], "hot": ["過期的"]}


def test_nothing_older_is_dug_out(server, owner):
    """A plan of an earlier week without dates was not listed before, and is not now."""
    old, held = owner.card("舊構想", status="new"), owner.card("舊的暫緩", status="onhold")
    for c in (old, held):
        older(server, c)
    assert not any(mine(owner, old, held).values())


def test_somebody_with_plans_only_is_still_there(server, owner):
    """His or her week would otherwise be missing from the meeting, and could not be sent."""
    kim = server.user("kim")
    card = kim.card("想法", status="new")
    w = week(kim)
    assert [w["items"][k]["card"] for g in w["people"] if g["id"] == w["me"] for k in g["plan"]] == [card]
    assert card in [w["items"][k]["card"] for g in w["projects"] if g["id"] is None for k in g["plan"]]


@pytest.mark.parametrize("lang, title", [("zh-TW", "規劃中"), ("en", "Planning")])
def test_the_excel_file_has_them_in_a_list_of_their_own(owner, lang, title):
    note = owner.card(f"備忘 {lang}", status="new")
    w = week(owner)
    r = owner.call("POST", "/api/weekly/export.xlsx", json={"week": MONDAY.isoformat(), "tz": -480, "tz_name": "Asia/Taipei", "by": "person", "id": w["me"]}, headers={"X-Lang": lang})
    book = load_workbook(io.BytesIO(r.content))
    rows = [row[0].value for row in book.worksheets[0].iter_rows()]
    begin = next(i for i, v in enumerate(rows) if str(v or "").startswith(title))
    assert f"備忘 {lang}" in rows[begin:]
    assert f"備忘 {lang}" not in rows[:begin]
    assert any(f"備忘 {lang}" in str(c.value or "") for row in book.worksheets[1].iter_rows() for c in row)      # and in the work report
    assert note
