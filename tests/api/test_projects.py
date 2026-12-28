"""Many cards into a project at once: who may, what is left out and why, taking it back, and the same on a linked copy."""
import sqlite3

import pytest
from conftest import day
from test_sync import linked, until  # noqa: F401

GO = "/api/tasks/projects/assign"


def into(who, project, *cards, expect=200):
    return who.post(GO, {"cards": [{"id": c, "project_id": project} for c in cards]}, expect=expect)


def why(answer):
    return {x["id"]: x["why"] for x in answer["skipped"]}


def test_in_out_and_back(me, name):
    p, q = me.card(name + " 甲", kind="project"), me.card(name + " 乙", kind="project")
    a, b, c = me.card(name + " a"), me.card(name + " b", project_id=q), me.card(name + " c", project_id=p)
    got = into(me, p, a, b, c, q, 99999999)
    assert got["moved"] == [{"id": a, "was": None}, {"id": b, "was": q}]
    assert why(got) == {c: "same", q: "project", 99999999: "gone"}
    now = me.cards()
    assert [now[i]["project_id"] for i in (a, b, c, q)] == [p, p, p, None]
    # taken back: each to where it was, but not one that somebody has moved on since
    me.put(f"/api/tasks/{b}", {"project_id": 0})
    back = me.post(GO, {"cards": [{"id": m["id"], "project_id": m["was"], "was": p} for m in got["moved"]]})
    assert back["moved"] == [{"id": a, "was": p}] and why(back) == {b: "changed"}
    now = me.cards()
    assert [now[i]["project_id"] for i in (a, b, c)] == [None, None, p]
    assert into(me, None, c)["moved"] == [{"id": c, "was": p}] and me.cards()[c]["project_id"] is None


def test_nothing_else_of_the_card_changes(me, name):
    p = me.card(name + " 專案", kind="project")
    c = me.card(name, due_at=day(3), start_at=day(1), priority="high", tags=["甲"], description="說明")
    s = me.sub(c, "一項")
    was = me.cards()[c]
    into(me, p, c)
    now = me.cards()[c]
    same = lambda t: {k: v for k, v in t.items() if k not in ("project_id", "project_title", "updated_at", "sort_order", "pm")}
    assert same(was) == same(now) and s in me.subs(c)
    log = [i for i in me.get(f"/api/tasks/{c}/activity")["items"] if i["field"] == "project_id"]
    assert len(log) == 1


def test_only_what_one_may_edit(boss, amy, ben, name):
    """A card one can only read stays; one that cannot be seen is not told apart from one that is not there."""
    p = amy.card(name + " 專案", kind="project")
    own, hidden = amy.card(name + " 自己"), ben.card(name + " 別人")
    read = ben.card(name + " 子任務")
    boss.sub(read, "給甲", assignee="amy")
    got = into(amy, p, own, hidden, read)
    assert [m["id"] for m in got["moved"]] == [own] and why(got) == {hidden: "gone", read: "readonly"}
    assert boss.cards()[hidden]["project_id"] is None and boss.cards()[read]["project_id"] is None


def test_where_a_card_cannot_go(boss, ben, server, name):
    p, plain, c = boss.card(name + " 專案", kind="project"), boss.card(name + " 一般"), boss.card(name)
    mine = ben.card(name + " 乙的")
    into(ben, p, mine, expect=404)                         # a project one cannot see
    into(boss, plain, c, expect=400)                       # not a project
    boss.post(GO, {"cards": []}, expect=422)
    old, gone = boss.card(name + " 舊專案", kind="project"), boss.card(name + " 舊卡")
    with sqlite3.connect(server.data / "tool-table.db", timeout=20) as db:
        db.execute("UPDATE tasks SET status = 'complete', closed_at = datetime('now', '-400 days') WHERE id IN (?, ?)", (old, gone))
    into(boss, old, c, expect=403)
    assert why(into(boss, p, gone)) == {gone: "history"}
    assert boss.cards()[c]["project_id"] is None


def test_teams_is_told_once(server, boss, name):
    """Thirty cards put into a project are one message, not thirty."""
    import json
    was = boss.get("/api/system/teams")
    keep = {k: v for k, v in was.items() if k != "channels"}
    boss.put("/api/system/teams", {**keep, "channels": [{"name": "測試", "url": "https://127.0.0.1:9/hook", "enabled": True, "events": ["changes"], "scope": "all", "projects": []}]})
    try:
        p = boss.card(name + " 專案", kind="project")
        cards = [boss.card(f"{name} 第{i}張") for i in range(12)]
        path = server.data / "tool-table.db"
        with sqlite3.connect(path, timeout=20) as db:
            db.execute("DELETE FROM change_log")
        into(boss, p, *cards)
        boss.put(f"/api/tasks/{cards[0]}", {"title": f"{name} 改名"})      # also something else: a message of its own
        with sqlite3.connect(path, timeout=20) as db:
            db.execute("UPDATE change_log SET at = datetime('now', '-10 minutes')")

        def sent():
            with sqlite3.connect(path, timeout=20) as db:
                return [json.dumps(json.loads(r[0]), ensure_ascii=False) for r in db.execute("SELECT payload FROM teams_queue") if name in json.dumps(json.loads(r[0]), ensure_ascii=False)]
        got = until(lambda: len(sent()) >= 2 and sent(), "the messages", 90)
        assert len(got) == 2
        many = next(m for m in got if "11 張" in m)
        assert f"{name} 專案" in many and f"{name} 第1張" in many and "改名" not in many
    finally:
        boss.put("/api/system/teams", {**keep, "channels": []})


@pytest.mark.parametrize("away", [False, True])
def test_on_a_linked_copy(linked, name, away):  # noqa: F811
    server, copy = linked[0], linked[1]
    boss = server.user("boss")
    p = boss.card(name + " 專案", kind="project")
    cards = [boss.card(f"{name} {i}") for i in range(3)]
    copy.sync()
    here = until(lambda: (lambda l: l if len(l) == 4 and all(l) else None)([copy.find(name + " 專案")] + [copy.find(f"{name} {i}") for i in range(3)]), "the cards on the copy")
    assert here[0]["uid"] and here[0]["uid"] == boss.cards()[p]["uid"]         # by this the board keeps which project it shows: the ids differ

    def move():
        assert len(into(copy.me, here[0]["id"], *[t["id"] for t in here[1:]])["moved"]) == 3
    if away:
        with server.away():
            move()
    else:
        move()
    copy.sync()
    until(lambda: all(boss.cards()[c]["project_id"] == p for c in cards), "the cards in the project on the server", 40)
