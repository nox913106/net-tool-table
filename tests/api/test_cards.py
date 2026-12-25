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
