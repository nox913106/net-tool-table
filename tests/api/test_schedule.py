"""Gantt fields: predecessors, planned dates (baseline). Both editions."""
from conftest import day


def test_predecessors(me, name):
    c = me.card(name)
    a, b = me.sub(c, "先做", due_at=day(2)), me.sub(c, "後做")
    me.set_sub(c, b, deps=[{"key": f"s:{a}", "lag": 3}])
    d = me.subs(c)[b]["deps"]
    assert [(x["key"], x["lag"]) for x in d] == [(f"s:{a}", 3)]
    assert {r["id"]: r["deps"] for r in me.get("/api/tasks/gantt")}[b]


def test_baseline_of_the_whole_card(me, name):
    c = me.card(name, start_at=day(1), due_at=day(9))
    s = me.sub(c, start_at=day(2), due_at=day(4))
    me.post(f"/api/tasks/{c}/baseline")
    me.set_sub(c, s, due_at=day(8))                                # the plan moves, the baseline stays
    sub, card = me.subs(c)[s], me.cards()[c]
    assert (sub["base_start"][:10], sub["base_due"][:10], sub["due_at"][:10]) == (day(2), day(4), day(8))
    assert card["base_start"][:10] == day(1)
    me.post(f"/api/tasks/{c}/baseline", {"clear": True})
    assert me.subs(c)[s]["base_due"] is None and me.cards()[c]["base_due"] is None


def test_baseline_of_one_item(me, name):
    c = me.card(name, start_at=day(1), due_at=day(9))
    a, b = me.sub(c, "甲", due_at=day(4)), me.sub(c, "乙", due_at=day(5))
    me.set_sub(c, a, base_start=day(1), base_due=day(3))
    me.post(f"/api/tasks/{c}/baseline", {"base_start": day(2), "base_due": day(7)})
    subs = me.subs(c)
    assert subs[a]["base_due"][:10] == day(3) and subs[b]["base_due"] is None and me.cards()[c]["base_due"][:10] == day(7)


def test_baseline_start_after_end_is_refused(me, name):
    c = me.card(name)
    s = me.sub(c)
    me.set_sub(c, s, base_start=day(5), base_due=day(2), expect=400)
    me.post(f"/api/tasks/{c}/baseline", {"base_start": day(5), "base_due": day(2)}, expect=400)


def test_what_the_toggle_list_shows_of_a_subtask(me, name):
    """展開清單 shows these under a card without opening it: the description, how many comments and files, and who added it."""
    c = me.card(name)
    a, b = me.sub(c, "甲"), me.sub(c, "乙")
    me.put(f"/api/tasks/{c}/comments/{a}", {"body": "先問 **三家**\n再決定" + "。" * 400})
    me.post(f"/api/tasks/{c}/comments", {"body": "回覆", "parent_id": a})
    me.call("POST", f"/api/tasks/{c}/images", data={"target": "comment", "comment_id": a}, files={"file": ("說明.txt", b"text", "text/plain")})
    rows = {x["id"]: x for x in me.get("/api/tasks/gantt?detail=1") if x["card"] == c}
    assert rows[a]["text"].startswith("先問") and len(rows[a]["text"]) <= 301
    assert (rows[a]["comments"], rows[a]["files"]) == (1, 1)
    assert (rows[b]["text"], rows[b]["comments"]) == (None, 0)          # no description: its title is not said twice
    assert rows[a]["uid"] and rows[a]["uid"] != rows[b]["uid"]
    assert "text" not in me.get("/api/tasks/gantt")[0]                  # the other pages do not wait for it
