"""規劃中 (planning): a status of its own, before 新建: written down, nobody has begun and nothing pushes it on."""
import io
import subprocess
import sys

import pytest
import serve
from conftest import day
from test_excel import export, send, table
from test_onhold import many, states, tree
from test_sync import linked, until  # noqa: F401

PLANNED = {"a": "planning", "a1": "planning", "b": "planning", "c": "complete", "d": "canceled"}


def test_a_card_follows_its_subtasks(me, name):
    card = me.card(name)
    a, b = me.sub(card, "甲", status="planning"), me.sub(card, "乙", status="planning")
    now = lambda: me.cards()[card]["status"]                                               # noqa: E731
    assert now() == "planning"
    me.set_sub(card, b, status="new")
    assert now() == "new"                                                                  # one of them is meant to be done
    me.set_sub(card, b, status="onhold")
    assert now() == "onhold"
    me.set_sub(card, b, status="complete")
    assert now() == "planning"                                                             # what is left of it is planned
    c = me.sub(card, "丙")
    assert (me.subs(card)[c]["status"], now()) == ("planning", "planning")
    me.set_sub(card, c, status="new")
    assert now() == "ongoing"                                                              # some done, something to do
    me.set_sub(card, c, status="canceled")
    me.set_sub(card, b, status="canceled")
    assert now() == "planning"
    me.set_sub(card, a, status="ongoing")
    assert now() == "ongoing"


def test_what_is_added_to_a_plan_is_planned_too(me, name):
    """Else writing down the steps would take the card out of 規劃中."""
    card = me.card(name, status="planning")
    a = me.sub(card, "甲")
    b = me.sub(card, "甲之一", parent=a)
    note = me.post(f"/api/tasks/{card}/comments", {"body": "由留言轉成"})
    c = max(x["id"] for x in me.get(f"/api/tasks/{card}/comments"))
    me.put(f"/api/tasks/{card}/comments/{c}/task", {"is_task": True})
    assert {i: s["status"] for i, s in me.subs(card).items()} == {a: "planning", b: "planning", c: "planning"}
    assert me.cards()[card]["status"] == "planning" and note
    other = me.card(name + " 2", status="onhold")
    d = me.sub(other, "丙")
    assert me.subs(other)[d]["status"] == "new"                                            # only there


@pytest.mark.parametrize("way", ["changed", "dropped", "many"])
def test_the_open_ones_go_along_when_asked(me, name, way):
    card = me.card(name)
    t = tree(me, card)
    was = states(me, card, t)
    if way == "changed":
        go = lambda **more: me.put(f"/api/tasks/{card}", {"status": "planning", **more})                              # noqa: E731
    elif way == "dropped":
        go = lambda **more: me.post("/api/tasks/reorder", {"status": "planning", "ids": [card], "moved": card, **more})   # noqa: E731
    else:
        go = lambda **more: many(me, "planning", card, **more)                                                        # noqa: E731
    go()
    assert me.cards()[card]["status"] == "planning" and states(me, card, t) == was
    go(below=True)
    assert me.cards()[card]["status"] == "planning" and states(me, card, t) == PLANNED


def test_a_timer_begins_it(me, name):
    card = me.card(name, status="planning")
    sub = me.sub(card, "甲")
    me.post(f"/api/tasks/{card}/comments/{sub}/timer", {"action": "start"})
    assert (me.subs(card)[sub]["status"], me.cards()[card]["status"]) == ("ongoing", "ongoing")


def test_overdue_and_back(me, name):
    card = me.card(name, status="planning", due_at=day(-2))
    sweep = lambda: me.post("/api/tasks/sweep", {"now": day(0) + "T12:00:00"})              # noqa: E731
    sweep()
    assert me.cards()[card]["status"] == "overdue"
    me.put(f"/api/tasks/{card}", {"due_at": day(9)})
    sweep()
    assert me.cards()[card]["status"] == "planning"


def test_its_start_date_does_not_begin_it(server, boss, name):
    """賈維斯 moves 新建 to 進行中 on the day; a plan waits for a person."""
    plan, new = (boss.card(f"{name} {s}", status=s, start_at=day(-1)) for s in ("planning", "new"))
    code = "import asyncio, datetime; from app import aipm; asyncio.run(aipm.autostart(datetime.datetime.now()))"
    r = subprocess.run([sys.executable, "-c", code], cwd=serve.ROOT, env=serve.environment(server.data, True), capture_output=True, text=True, encoding="utf-8")
    assert r.returncode == 0, r.stderr[-2000:]
    assert (boss.cards()[plan]["status"], boss.cards()[new]["status"]) == ("planning", "ongoing")


@pytest.mark.parametrize("word", ["規劃中", "Planning"])
def test_to_excel_and_back(me, name, word):
    card = me.card(name, status="planning")
    sub = me.sub(card, "甲")
    wb, ws, col, first = table(export(me, card))
    at = col["狀態"]
    rows = [r for r in range(first, ws.max_row + 1) if ws.cell(row=r, column=at).value]
    assert [ws.cell(row=r, column=at).value for r in rows] == ["規劃中", "規劃中"]
    assert "規劃中" in str([v.formula1 for v in ws.data_validations.dataValidation])        # to choose from
    me.put(f"/api/tasks/{card}", {"status": "new"})
    me.set_sub(card, sub, status="new")
    for r in rows:
        ws.cell(row=r, column=at).value = word                                             # as in the file of somebody who uses it in English
    out = io.BytesIO()
    wb.save(out)
    send(me, out.getvalue(), apply=True)
    assert (me.cards()[card]["status"], me.subs(card)[sub]["status"]) == ("planning", "planning")


def test_the_wall_counts_them(me, name):
    count = lambda: sum(p["counts"].get("planning", 0) for d in me.get("/api/public/dashboard")["departments"] for p in d["people"])       # noqa: E731
    was = count()
    me.card(name, status="planning")
    assert "planning" in me.get("/api/public/dashboard")["statuses"] and count() == was + 1


def test_from_a_linked_copy(linked, name):  # noqa: F811
    """Out of reach: a card planned with what is below it, and a new one with a subtask."""
    server, copy = linked[0], linked[1]
    there = server.user("boss")
    card = there.card(name)
    t = tree(there, card)
    copy.sync()
    until(lambda: copy.find(name) and len(copy.me.subs(copy.find(name)["id"])) == 5, "the card on the copy")
    here = copy.find(name)["id"]
    with server.away():
        copy.me.put(f"/api/tasks/{here}", {"status": "planning", "below": True})
        made = copy.me.card(name + " 新", status="planning")
        copy.me.sub(made, "甲")
    copy.sync()
    until(lambda: there.cards()[card]["status"] == "planning" and states(there, card, t) == PLANNED, "planned on the server")
    until(lambda: any(c["title"] == name + " 新" for c in there.cards().values()), "the new one on the server")
    new = next(c for c in there.cards().values() if c["title"] == name + " 新")
    until(lambda: [s["status"] for s in there.subs(new["id"]).values()] == ["planning"], "its subtask on the server")
    assert there.cards()[new["id"]]["status"] == "planning"
    copy.sync()
    assert copy.me.cards()[made]["status"] == "planning"
