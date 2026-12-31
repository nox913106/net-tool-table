"""What is shared of a card: its uid, which is the same on the server and in every standalone copy (its number is not)."""
from conftest import Server
from test_sync import Copy, until


def opens(client, path, expect=200):
    assert path.startswith("/#/card/~")
    return client.get("/api/tasks/link/" + path.split("~")[1], expect)


def test_a_link_opens_the_card_or_its_subtask_for_those_who_may_see_it(boss, amy, eve, name):
    c = boss.card(name, assignees=["amy"])
    s = boss.sub(c, "甲")
    card, sub = boss.get(f"/api/tasks/{c}/link"), boss.get(f"/api/tasks/{c}/link?sub={s}")
    assert (card["server"], card["sent"]) == (None, True)
    assert opens(amy, card["path"]) == {"card": c, "sub": None}
    assert opens(amy, sub["path"]) == {"card": c, "sub": s}
    for path in (card["path"], sub["path"]):
        assert "沒有權限" in opens(eve, path, 404)["detail"]
    eve.get(f"/api/tasks/{c}/link", 404)
    boss.get(f"/api/tasks/{c}/link?sub={s + 999999}", 404)
    note = boss.post(f"/api/tasks/{c}/comments", {"body": "只是留言"})["id"]
    boss.get(f"/api/tasks/{c}/link?sub={note}", 404)
    boss.get("/api/tasks/link/" + "0" * 32, 404)


def test_a_standalone_copy_shares_the_address_on_the_server():
    server = Server(True)
    alone = Server(False)
    copy = None
    try:
        me = alone.user()
        c = me.card("沒有連線的卡片")
        assert me.get(f"/api/tasks/{c}/link")["server"] is None

        copy, boss = Copy(server, "boss"), server.user("boss")
        for n in range(3):                                                 # so that the numbers are not the same on both sides
            boss.card(f"只在伺服器 {n}", assignees=["ben"])
        here = copy.me.card("在單機版新增")
        sub = copy.me.sub(here, "甲")
        until(lambda: copy.me.get(f"/api/tasks/{here}/link?sub={sub}")["sent"], "the subtask is on the server")
        for at, want in (("", "在單機版新增"), (f"?sub={sub}", "甲")):
            link = copy.me.get(f"/api/tasks/{here}/link{at}")
            assert link["server"] == server.base and link["sent"]
            there = opens(boss, link["path"])
            card = boss.get(f"/api/tasks/{there['card']}")
            assert card["title"] == "在單機版新增"
            assert (boss.subs(there["card"])[there["sub"]]["title"] if at else card["title"]) == want
            assert opens(copy.me, link["path"]) == {"card": here, "sub": sub if at else None}

        with server.away():
            late = copy.me.card("連不到伺服器時新增")
            assert copy.me.get(f"/api/tasks/{late}/link")["sent"] is False
    finally:
        for x in (alone, copy and copy.s, server):
            if x:
                x.close()
