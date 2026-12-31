"""暫緩 with what is below it (when it is asked for), and one status for many cards at once."""
import sqlite3

import pytest
from conftest import day
from test_sync import linked, until  # noqa: F401
from test_weekly import mine, older, on, week

GO = "/api/tasks/status"


def tree(who, card):
    """Four subtasks and one below the first: in work, waiting, finished, dropped."""
    a = who.sub(card, "甲")
    return {"a": a, "a1": who.sub(card, "甲之一", parent=a, status="ongoing"), "b": who.sub(card, "乙", status="pending"),
            "c": who.sub(card, "丙", status="complete"), "d": who.sub(card, "丁", status="canceled")}


def states(who, card, t):
    s = who.subs(card)
    return {k: s[i]["status"] for k, i in t.items()}


HELD = {"a": "onhold", "a1": "onhold", "b": "onhold", "c": "complete", "d": "canceled"}


@pytest.mark.parametrize("way", ["changed", "dropped"])
def test_the_open_ones_go_along_when_asked(me, name, way):
    card = me.card(name)
    t = tree(me, card)
    was = states(me, card, t)
    if way == "changed":
        send = lambda **more: me.put(f"/api/tasks/{card}", {"status": "onhold", **more})                              # noqa: E731
    else:
        send = lambda **more: me.post("/api/tasks/reorder", {"status": "onhold", "ids": [card], "moved": card, **more})   # noqa: E731
    send()
    assert me.cards()[card]["status"] == "onhold" and states(me, card, t) == was          # not asked for: the card alone
    send(below=True)                                                                      # also when the card is on hold already
    assert me.cards()[card]["status"] == "onhold" and states(me, card, t) == HELD
    assert me.subs(card)[t["c"]]["completed_at"] and not me.subs(card)[t["a"]]["completed_at"]
    log = [i for i in me.get(f"/api/tasks/{card}/activity")["items"] if i["field"] == "status" and i["new"] == "onhold"]
    assert len(log) == 4                                                                  # the card once, each of the three once


def test_only_with_on_hold(me, name):
    """Sent with another status it changes nothing below; closing takes everything along without it."""
    card = me.card(name)
    t = tree(me, card)
    me.put(f"/api/tasks/{card}", {"status": "pending", "below": True})
    assert states(me, card, t)["a"] == "ongoing"
    me.put(f"/api/tasks/{card}", {"title": name + " 改名", "below": True})
    assert states(me, card, t)["a"] == "ongoing"
    me.put(f"/api/tasks/{card}", {"status": "canceled"})
    assert set(states(me, card, t).values()) == {"canceled", "complete"}


def test_a_subtask_with_what_is_below_it(me, name):
    card = me.card(name)
    t = tree(me, card)
    me.set_sub(card, t["a"], status="onhold")
    assert (states(me, card, t)["a"], states(me, card, t)["a1"]) == ("onhold", "ongoing")
    me.set_sub(card, t["a"], status="onhold", below=True)
    now = states(me, card, t)
    assert (now["a"], now["a1"], now["b"]) == ("onhold", "onhold", "pending")
    assert me.cards()[card]["status"] == "pending"                                        # the card follows its subtasks


def test_a_running_timer_goes_on(me, name):
    """As when one subtask is put on hold by itself."""
    card = me.card(name)
    s = me.sub(card, "計時")
    me.post(f"/api/tasks/{card}/comments/{s}/timer", {"action": "start"})
    me.put(f"/api/tasks/{card}", {"status": "onhold", "below": True})
    now = me.subs(card)[s]
    assert now["status"] == "onhold" and me.cards()[card]["subtasks"]["timer"]["subtask"] == s
    me.post(f"/api/tasks/{card}/comments/{s}/timer", {"action": "stop"})


def test_who_does_the_subtask_may(boss, amy, name):
    """amy only has a subtask on this card: it goes on hold with those below it, the rest of the card stays."""
    card = boss.card(name)
    t = tree(boss, card)
    boss.set_sub(card, t["a"], assignee="amy")
    amy.set_sub(card, t["a"], status="onhold", below=True)
    now = states(boss, card, t)
    assert (now["a"], now["a1"], now["b"]) == ("onhold", "onhold", "pending")
    amy.put(f"/api/tasks/{card}", {"status": "onhold", "below": True}, expect=403)
    amy.post("/api/tasks/reorder", {"status": "onhold", "ids": [card], "moved": card, "below": True}, expect=403)
    assert states(boss, card, t)["b"] == "pending"


# ------------------------------------------------------------------ many cards
def many(who, status, *cards, expect=200, **more):
    return who.post(GO, {"ids": list(cards), "status": status, **more}, expect=expect)


def why(answer):
    return {x["id"]: x["why"] for x in answer["skipped"]}


def test_many_on_hold(me, name):
    a, b, c, d = me.card(name + " a"), me.card(name + " b", status="new"), me.card(name + " c", status="onhold"), me.card(name + " d")
    t = tree(me, a)
    was = states(me, a, t)
    me.put(f"/api/tasks/{a}", {"status": "ongoing"})
    got = many(me, "onhold", b, a, c, b, 99999999)
    assert got == {"changed": [b, a], "skipped": [{"id": c, "why": "same"}, {"id": 99999999, "why": "gone"}], "subtasks": 0, "created": []}
    now = me.cards()
    assert [now[i]["status"] for i in (a, b, c, d)] == ["onhold"] * 3 + ["ongoing"] and states(me, a, t) == was
    assert now[c]["sort_order"] < now[b]["sort_order"] < now[a]["sort_order"]             # at the end of the column, in the order asked for
    # once more with what is below: the card is on hold already, its subtasks are not
    got = many(me, "onhold", a, b, below=True)
    assert got["changed"] == [a] and why(got) == {b: "same"} and got["subtasks"] == 3
    assert states(me, a, t) == HELD


def test_many_closed(me, name):
    a, b = me.card(name + " a"), me.card(name + " b", status="recurring", repeat="weekly", due_at=day(1))
    t = tree(me, a)
    got = many(me, "complete", a, b)
    now = me.cards()
    assert got["changed"] == [a, b] and got["subtasks"] == 3 and got["created"] == [now[b]["next_id"]]
    assert now[a]["completed_at"] and set(states(me, a, t).values()) == {"complete", "canceled"}
    assert now[got["created"][0]]["status"] == "recurring"
    assert many(me, "complete", b)["created"] == []                                        # not a second time
    assert many(me, "ongoing", a)["changed"] == [a] and not me.cards()[a]["completed_at"]


def test_out_of_overdue(me, name):
    """Moved out by hand it is not pulled back for the same date, as when it is changed by itself."""
    c = me.card(name, due_at=day(-2))
    sweep = lambda: me.post("/api/tasks/sweep", {"now": day(0) + "T12:00:00"})              # noqa: E731
    sweep()
    assert me.cards()[c]["status"] == "overdue"
    many(me, "onhold", c)
    sweep()
    assert me.cards()[c]["status"] == "onhold"


def test_what_is_refused(me, name):
    c = me.card(name)
    for status in ("overdue", "recurring", "nonsense"):
        many(me, status, c, expect=422)
    many(me, "onhold", expect=422)
    assert me.cards()[c]["status"] == "ongoing"


def test_only_what_one_may_change(server, boss, amy, ben, name):
    own, hidden, read, old = amy.card(name + " 自己"), ben.card(name + " 別人"), ben.card(name + " 子任務"), amy.card(name + " 舊的")
    boss.sub(read, "給甲", assignee="amy")
    with sqlite3.connect(server.data / "tool-table.db", timeout=20) as db:
        db.execute("UPDATE tasks SET status = 'complete', closed_at = datetime('now', '-400 days') WHERE id = ?", (old,))
    got = many(amy, "onhold", own, hidden, read, old, below=True)
    assert got["changed"] == [own] and why(got) == {hidden: "gone", read: "readonly", old: "history"}
    now = boss.cards()
    assert (now[hidden]["status"], now[read]["status"]) == ("ongoing", "new") and [s["status"] for s in boss.subs(read).values()] == ["new"]


# ------------------------------------------------------------------ a linked copy, the weekly review
@pytest.mark.parametrize("who", ["boss", "amy"])
def test_from_a_linked_copy(linked, name, who):  # noqa: F811
    """Out of reach, one card by itself and one with others: the server has the same afterwards. amy: a card of her own."""
    server, copy = linked[0], linked[1 if who == "boss" else 2]
    there = server.user(who)
    a, b = there.card(name + " a"), there.card(name + " b")
    ta, tb = tree(there, a), tree(there, b)
    copy.sync()
    until(lambda: copy.find(name + " b") and len(copy.me.subs(copy.find(name + " b")["id"])) == 5, "the cards on the copy")
    here = {k: copy.find(f"{name} {k}")["id"] for k in "ab"}
    with server.away():
        copy.me.put(f"/api/tasks/{here['a']}", {"status": "onhold", "below": True})
        assert many(copy.me, "onhold", here["b"], below=True)["subtasks"] == 3
    copy.sync()
    until(lambda: all(there.cards()[c]["status"] == "onhold" for c in (a, b)), "both on hold on the server")
    until(lambda: states(there, a, ta) == states(there, b, tb) == HELD, "their subtasks on the server")
    copy.sync()
    assert all(copy.me.cards()[c]["status"] == "onhold" for c in here.values())


def test_who_does_a_subtask_from_a_linked_copy(linked, name):  # noqa: F811
    server, copy = linked[0], linked[2]
    boss = server.user("boss")
    card = boss.card(name)
    t = tree(boss, card)
    boss.set_sub(card, t["a"], assignee="amy")
    copy.sync()
    until(lambda: copy.find(name) and len(copy.me.subs(copy.find(name)["id"])) == 5, "the card on the copy")
    here = copy.find(name)["id"]
    a = next(i for i, s in copy.me.subs(here).items() if s["title"] == "甲")
    with server.away():
        copy.me.set_sub(here, a, status="onhold", below=True)
    copy.sync()
    until(lambda: states(boss, card, t) == {**HELD, "b": "pending"}, "the two on hold on the server")


def test_one_line_in_the_weekly_review(server, name):
    """A card put on hold with its subtasks is one line of 本週異動 that says so; somebody else's subtask is in his or her own list."""
    lee = server.user("lee")
    amy = next(u["id"] for u in lee.get("/api/people") if u["username"] == "amy")
    dates = {"start_at": f"{on(1)}T01:00:00", "due_at": f"{on(3)}T01:00:00"}
    card, alone = lee.card(name, kind="project"), lee.card(name + " 只有它")
    lee.sub(card, "場地", **dates)
    a = lee.sub(card, "講師", assignee="amy", **dates)
    lee.sub(card, "名單", parent=a, **dates)
    lee.sub(alone, "照舊", **dates)
    for c in (card, alone):
        older(server, c)
    lee.put(f"/api/tasks/{card}", {"status": "onhold", "below": True})
    lee.put(f"/api/tasks/{alone}", {"status": "onhold"})
    assert mine(lee, card, alone) == {"changed": sorted([name, name + " 只有它"]), "new": [], "next": ["照舊"], "plan": [], "hold": [], "hot": []}
    w = week(lee)
    said = {i["title"]: i["changes"] for i in w["items"].values() if i["card"] in (card, alone) and i["changed"]}
    assert said[name] == ["新建 → 暫緩（連同 3 個子任務）"] and said[name + " 只有它"] == ["新建 → 暫緩"]
    hers = next(p for p in w["people"] if p["id"] == amy)
    assert [w["items"][k]["title"] for k in hers["changed"] if w["items"][k]["card"] == card] == ["講師"]
