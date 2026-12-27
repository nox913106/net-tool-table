"""Cards and subtasks, in both editions (the fixture "me")."""
import pytest
from conftest import day


def test_card_is_kept(me, name):
    c = me.card(name, description="說明", due_at=day(5), priority="high", tags=["測試標籤"])
    t = me.cards()[c]
    assert (t["title"], t["description"], t["due_at"][:10], t["priority"], t["tags"]) == (name, "說明", day(5), "high", ["測試標籤"])
    me.put(f"/api/tasks/{c}", {"title": name + "-改"})
    t = me.cards()[c]
    assert t["title"] == name + "-改" and t["description"] == "說明"          # only what was sent changes
    me.call("DELETE", f"/api/tasks/{c}")
    assert c not in me.cards()


def test_subtasks_below_subtasks(me, name):
    c = me.card(name)
    a = me.sub(c, "第一層")
    b = me.sub(c, "第二層", parent=a, due_at=day(2))
    kept = me.get(f"/api/tasks/{c}/comments")
    assert {x["id"]: x["task_parent_id"] for x in kept if x.get("task")} == {a: None, b: a}
    assert me.subs(c)[b]["due_at"][:10] == day(2)


@pytest.mark.parametrize("end", ["complete", "canceled"])
def test_closing_a_card_closes_every_open_level(me, name, end):
    c = me.card(name)
    top = me.sub(c, "未開始")
    deep = me.sub(c, "更下層", parent=me.sub(c, "下層", parent=top, status="ongoing"), status="pending")
    done, off = me.sub(c, "先完成的", status="complete"), me.sub(c, "先取消的", status="canceled")
    me.put(f"/api/tasks/{c}", {"status": end})
    subs = me.subs(c)
    assert me.cards()[c]["status"] == end
    assert subs[done]["status"] == "complete" and subs[off]["status"] == "canceled"      # already closed: left as they were
    assert {subs[i]["status"] for i in subs if i not in (done, off)} == {end}, "an open subtask stayed open"
    assert subs[deep]["status"] == end


def test_closing_a_subtask_closes_what_is_below(me, name):
    c = me.card(name)
    a, other = me.sub(c, "甲"), me.sub(c, "乙")
    low = me.sub(c, "甲的下層", parent=a)
    me.set_sub(c, a, status="complete")
    subs = me.subs(c)
    assert subs[low]["status"] == "complete" and subs[other]["status"] == "new"


def test_nothing_reopens_below_a_canceled_one(me, name):
    c = me.card(name)
    a = me.sub(c, "上層")
    low = me.sub(c, "下層", parent=a)
    me.set_sub(c, a, status="canceled")
    me.set_sub(c, low, status="ongoing")
    assert me.subs(c)[low]["status"] == "canceled"
    me.set_sub(c, a, status="ongoing")                              # the upper one first, then it may
    me.set_sub(c, low, status="ongoing")
    assert me.subs(c)[low]["status"] == "ongoing"


def test_comments(me, name):
    c = me.card(name)
    s = me.sub(c)
    i = me.post(f"/api/tasks/{c}/comments", {"body": "第一則"})["id"]
    me.post(f"/api/tasks/{c}/comments", {"body": "回覆", "parent_id": s})
    me.put(f"/api/tasks/{c}/comments/{i}", {"body": "改過"})
    kept = {x["id"]: x for x in me.get(f"/api/tasks/{c}/comments")}
    assert kept[i]["body"] == "改過" and [r["body"] for r in kept[s]["replies"]] == ["回覆"]
    me.call("DELETE", f"/api/tasks/{c}/comments/{i}")
    assert i not in {x["id"] for x in me.get(f"/api/tasks/{c}/comments")}


def test_an_older_value_never_overwrites(me, name):
    """Two people edit the same field: the second one is told, nothing is lost."""
    c = me.card(name)
    me.put(f"/api/tasks/{c}", {"title": name + "-1"})
    me.put(f"/api/tasks/{c}", {"title": name + "-2", "if_match": {"title": name}}, expect=409)
    assert me.cards()[c]["title"] == name + "-1"


def test_time_is_added_up(me, name):
    c = me.card(name)
    s = me.sub(c)
    for m in (30, 45):
        me.post(f"/api/tasks/{c}/comments/{s}/time", {"minutes": m, "date": day()})
    assert me.subs(c)[s]["spent_minutes"] == 75


def _next(me, card):
    """The occurrence made when this recurring card was closed."""
    return me.cards()[me.cards()[card]["next_id"]]


def test_the_next_occurrence_stays_in_the_project(me, name):
    project = me.card(name, kind="project")
    card = me.card(name + " 每週", status="recurring", repeat="weekly", due_at=day(1), project_id=project)
    me.put(f"/api/tasks/{card}", {"status": "complete"})
    nxt = _next(me, card)
    assert (nxt["status"], nxt["due_at"], nxt["project_id"]) == ("recurring", day(8), project)
    # … also when its last subtask closes it
    sub = me.sub(nxt["id"], "檢查")
    me.set_sub(nxt["id"], sub, status="complete")
    third = _next(me, nxt["id"])
    assert (third["due_at"], third["project_id"]) == (day(15), project)
    # taken out of the project: so are the ones after it
    me.put(f"/api/tasks/{third['id']}", {"project_id": 0})
    me.put(f"/api/tasks/{third['id']}", {"status": "complete"})
    assert _next(me, third["id"])["project_id"] is None


def test_a_closed_project_gets_no_new_occurrence(me, name):
    project = me.card(name, kind="project")
    card = me.card(name + " 每週", status="recurring", repeat="weekly", due_at=day(1), project_id=project)
    me.put(f"/api/tasks/{project}", {"status": "complete"})
    me.put(f"/api/tasks/{card}", {"status": "complete"})
    assert _next(me, card)["project_id"] is None
    assert me.cards()[card]["project_id"] == project


def test_a_series_does_not_move_the_project(me, name):
    """The next occurrences are in the project, but it is not further from done, nor later, with each of them."""
    project = me.card(name, kind="project", due_at=day(10))
    me.post(f"/api/tasks/{project}/baseline", {})
    me.sub(project, "做完的", status="complete", due_at=day(10))
    me.sub(project, "還沒做", due_at=day(9))
    card = me.card(name + " 每月", status="recurring", repeat="monthly", due_at=day(5), project_id=project)
    me.sub(card, "檢查")

    def health():
        p = next(p for p in me.get("/api/tasks/projects/analysis")["projects"] if p["id"] == project)
        return p["pct"], p["slip"], len(p["attached"])
    assert health() == (33, 0, 1)
    for n in (2, 3):
        me.put(f"/api/tasks/{card}", {"status": "complete"})
        card = _next(me, card)["id"]
        assert health() == (67, 0, n)
