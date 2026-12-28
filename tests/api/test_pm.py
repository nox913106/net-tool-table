"""A project's PM and members: what a PM sees and may do on other people's cards, who is told, who may name them, and the
same on a linked copy (the rules: app/pm.py)."""
import io
import sqlite3

import pytest
from conftest import Server, day
from test_excel import export, send, table
from test_sync import Copy, linked, until  # noqa: F401

GO = "/api/tasks/projects/assign"
USERS = "/api/users"
ONLY_PLAN = "PM 對別人的卡片只能"


def people(who, project, username, role="member", expect=200, **period):
    return who.post(f"/api/tasks/projects/{project}/people", {"username": username, "role": role, **period}, expect=expect)


def notes(who, *kinds):
    return [n for n in who.get("/api/notifications") if n["kind"] in kinds]


def names(project, role="pms"):
    return sorted(p["username"] for p in project[role])


def uid(server, username):
    return server.user(username).get("/api/auth/me")["user"]["id"]


@pytest.fixture
def case(server, name):
    """ben's project with amy as its PM; ben's own card in it (with a subtask), and one outside it."""
    class Case:
        pass
    x = Case()
    x.boss, x.amy, x.ben, x.name = server.user("boss"), server.user("amy"), server.user("ben"), name
    x.project = x.ben.card(name + " 專案", kind="project")
    x.card = x.ben.card(name + " 工作", project_id=x.project, start_at=day(1), due_at=day(5))
    x.sub = x.ben.sub(x.card, "一項", due_at=day(4))
    x.other = x.ben.card(name + " 別的")
    people(x.ben, x.project, "amy", "pm")
    return x


# ------------------------------------------------------------------ seeing and changing
def test_a_pm_sees_the_projects_cards_and_only_those(case):
    x = case
    mine = x.amy.cards()
    assert {x.project, x.card} <= set(mine) and x.other not in mine
    assert not mine[x.card]["can_edit"] and mine[x.card]["can_plan"] and not mine[x.card]["mine"] and mine[x.card]["pm"]
    assert mine[x.project]["can_edit"] and mine[x.project]["mine"] and names(mine[x.project]) == ["amy", "ben"]
    x.amy.get(f"/api/tasks/{x.card}/comments")
    x.amy.post(f"/api/tasks/{x.card}/comments", {"body": "看到了"})


def test_a_pm_changes_when_and_nothing_else(case):
    x = case
    x.amy.put(f"/api/tasks/{x.card}", {"start_at": day(2), "due_at": day(9), "priority": "high"})
    t = x.ben.cards()[x.card]
    assert (t["start_at"], t["due_at"], t["priority"]) == (day(2), day(9), "high")
    for body in ({"title": "改名"}, {"description": "改寫"}, {"status": "complete"}, {"tags": ["甲"]}, {"assignees": ["amy"]},
                 {"due_at": day(3), "title": "改名"}, {"project_id": x.project}):
        assert ONLY_PLAN in x.amy.put(f"/api/tasks/{x.card}", body, expect=403)["detail"], body
    x.amy.call("DELETE", f"/api/tasks/{x.card}", 403)
    assert x.ben.cards()[x.card]["due_at"] == day(9)


def test_the_same_on_a_subtask(case):
    x = case
    x.amy.set_sub(x.card, x.sub, start_at=day(3), due_at=day(6), priority="low")
    assert x.ben.subs(x.card)[x.sub]["due_at"] == day(6)
    for f in ({"title": "改名"}, {"status": "complete"}, {"estimate_minutes": 60}, {"assignee": "amy"}, {"due_at": day(7), "status": "complete"}):
        x.amy.set_sub(x.card, x.sub, expect=403, **f)
    got = x.amy.subs(x.card)[x.sub]
    assert got["can_plan"] and not got["can_edit"] and not got["can_update"]
    x.amy.call("DELETE", f"/api/tasks/{x.card}/comments/{x.sub}", 403)


def test_a_pm_adds_work_for_the_projects_people(case):
    x = case
    new = x.amy.sub(x.card, "PM 加的")
    x.amy.set_sub(x.card, new, expect=403, assignee="eve")           # not one of the project's people
    people(x.amy, x.project, "eve")
    x.amy.set_sub(x.card, new, assignee="eve", title="改過的名字", estimate_minutes=90)
    s = x.ben.subs(x.card)[new]
    assert s["assignee"]["username"] == "eve" and s["title"] == "改過的名字" and s["estimate_minutes"] == 90
    x.amy.set_sub(x.card, new, expect=403, status="complete")        # done: whoever does it says so
    x.amy.call("DELETE", f"/api/tasks/{x.card}/comments/{new}", 200)


def test_the_owner_is_told_once_per_card(case, name):
    x = case
    x.amy.put(f"/api/tasks/{x.card}", {"due_at": day(8)})
    got = [n for n in notes(x.ben, "plan") if n["task_id"] == x.card]
    assert len(got) == 1 and "到期" in got[0]["text"] and name in got[0]["text"]
    x.amy.put(f"/api/tasks/{x.card}", {"priority": "high"})
    x.amy.put(f"/api/tasks/{x.card}", {"due_at": day(10)})
    got = [n for n in notes(x.ben, "plan") if n["task_id"] == x.card]
    assert len(got) == 1 and got[0]["text"].endswith(f"到期 {int(day(10)[5:7])}/{int(day(10)[8:10])}、優先順序：高")       # all of it, as it is now
    x.amy.set_sub(x.card, x.sub, due_at=day(9))
    got = [n for n in notes(x.ben, "plan") if n["task_id"] == x.card]
    assert len(got) == 1 and "多個項目" in got[0]["text"]
    # nothing changed: nobody is told; the owner's own changes are no news to them
    x.ben.post("/api/notifications/read")
    x.amy.put(f"/api/tasks/{x.card}", {"due_at": day(10)})
    x.ben.put(f"/api/tasks/{x.card}", {"due_at": day(11)})
    assert not [n for n in notes(x.ben, "plan") if n["task_id"] == x.card and not n["read"]]
    log = [i for i in x.ben.get(f"/api/tasks/{x.card}/activity")["items"] if i["field"] == "due_at" and not i["sub"]]
    assert "amy" in str(log)


def test_a_pm_takes_a_card_out_and_cannot_pull_one_in(case, name):
    x = case
    assert x.amy.post(GO, {"cards": [{"id": x.other, "project_id": x.project}]})["skipped"][0]["why"] == "gone"
    got = x.amy.post(GO, {"cards": [{"id": x.card, "project_id": None}]})
    assert got["moved"] == [{"id": x.card, "was": x.project, "final": True}]
    assert x.card not in x.amy.cards() and x.ben.cards()[x.card]["project_id"] is None
    assert [n for n in notes(x.ben, "plan") if n["task_id"] == x.card and "移出專案" in n["text"]]
    # through the card itself, and to another project: no
    x.ben.put(f"/api/tasks/{x.card}", {"project_id": x.project})
    q = x.amy.card(name + " 另一個", kind="project")
    x.amy.put(f"/api/tasks/{x.card}", {"project_id": q}, expect=403)
    assert x.amy.post(GO, {"cards": [{"id": x.card, "project_id": q}]})["skipped"][0]["why"] == "readonly"


# ------------------------------------------------------------------ who names whom, and the period
def test_who_may_name_a_pm(case, server, name):
    x = case
    assert "PM" in people(x.amy, x.project, "eve", "pm", expect=403)["detail"]        # a PM names members, not PMs
    people(x.amy, x.project, "eve")
    assert "成員" in people(server.user("eve"), x.project, "gus", expect=403)["detail"]
    people(x.boss, x.project, "eve", "pm")
    people(x.ben, x.card, "amy", "pm", expect=400)                                   # only a project has one
    amy = uid(server, "amy")
    x.amy.call("DELETE", f"/api/tasks/projects/{x.project}/people/{amy}?role=pm", 403)
    x.ben.call("DELETE", f"/api/tasks/projects/{x.project}/people/{amy}?role=pm")
    assert x.card not in x.amy.cards() and x.project not in x.amy.cards()
    x.amy.put(f"/api/tasks/{x.card}", {"due_at": day(9)}, expect=404)


def test_a_deputys_period(case, server):
    x = case
    eve = server.user("eve")
    people(x.ben, x.project, "eve", "pm", from_on=day(1), until_on=day(3))
    assert x.card not in eve.cards() and x.project not in eve.cards()                # not yet
    people(x.ben, x.project, "eve", "pm", from_on=day(-3), until_on=day(-1))
    assert x.card not in eve.cards()                                                 # over
    people(x.ben, x.project, "eve", "pm", from_on=day(-1), until_on=day(0))
    assert x.card in eve.cards()                                                     # both days included
    people(x.ben, x.project, "eve", "pm", expect=400, from_on=day(3), until_on=day(1))
    people(x.ben, x.project, "eve", "pm", expect=400, from_on="2026-13-40")


def test_a_member_sees_the_project_not_its_cards_and_puts_their_own_in(case, server, name):
    x, eve = case, server.user("eve")
    own = eve.card(name + " 伊芙的")
    people(x.amy, x.project, "eve")
    ask = [n for n in notes(eve, "invite") if n["task_id"] == x.project]
    assert len(ask) == 1 and "加入專案" in ask[0]["text"]
    seen = eve.cards()
    assert x.project in seen and x.card not in seen and not seen[x.project]["can_edit"]
    assert eve.post(GO, {"cards": [{"id": own, "project_id": x.project}]})["moved"]
    assert own in x.amy.cards() and x.amy.cards()[own]["can_plan"]
    assert [n for n in notes(x.amy, "project") if "放進專案" in n["text"] and n["task_id"] == x.project]
    me = uid(server, "eve")
    assert x.amy.post(f"/api/tasks/projects/{x.project}/invite", {"user_id": me})["success"]
    assert len([n for n in notes(eve, "invite") if n["task_id"] == x.project]) == 1  # asked again: still one line
    got = eve.call("DELETE", f"/api/tasks/projects/{x.project}/people/{me}?role=member").json()
    assert got["card"] is None and x.project not in eve.cards()
    assert own in x.amy.cards()                                                      # the card stays in it


def test_the_creator_of_a_new_project_runs_it(me, name):
    p = me.card(name, kind="project")
    q = me.card(name + " 變成專案")
    me.put(f"/api/tasks/{q}", {"kind": "project"})
    for i in (p, q):
        assert [x["username"] for x in me.cards()[i]["pms"]] in (["boss"], [])        # (a copy on its own has no accounts)
    me.put(f"/api/tasks/{q}", {"kind": "ops"})
    assert "pms" not in me.cards()[q]


def test_a_history_case_is_left_alone(case, server):
    x = case
    db = sqlite3.connect(server.data / "tool-table.db", timeout=20)
    db.execute("UPDATE tasks SET status = 'complete', closed_at = datetime('now', '-400 days') WHERE id = ?", (x.card,))
    db.commit()
    db.close()
    x.amy.put(f"/api/tasks/{x.card}", {"due_at": day(9)}, expect=403)
    assert x.amy.post(GO, {"cards": [{"id": x.card, "project_id": None}]})["skipped"][0]["why"] == "history"


def test_the_persons_supervisor_is_told_who_gave_them_work(case, server, name):
    x, eve = case, server.user("eve")
    admin = x.boss
    ids = {u["username"]: u["id"] for u in admin.get(USERS)["users"]}
    admin.put(f"{USERS}/{ids['eve']}", {"manager": "kim"})
    try:
        people(x.amy, x.project, "eve")
        kim = server.user("kim")
        assert [n for n in notes(kim, "invite") if n["task_id"] == x.project and "也可以" in n["text"]]
        s = x.amy.sub(x.card, name + " 給伊芙")
        x.amy.set_sub(x.card, s, assignee="eve")
        assert [n for n in notes(eve, "assigned") if name + " 給伊芙" in n["text"]]
        assert [n for n in notes(kim, "project") if name + " 給伊芙" in n["text"]]
    finally:
        admin.put(f"{USERS}/{ids['eve']}", {"manager": ""})


def test_a_supervisor_below_whom_somebody_is_asked_sees_the_project(case, server):
    """… to put their cards in; what is in it is none of their business."""
    x, ben = case, server.user("ben")
    ids = {u["username"]: u["id"] for u in x.boss.get(USERS)["users"]}
    q = x.amy.card(x.name + " 艾咪的", kind="project")
    inside = x.amy.card(x.name + " 裡面的", project_id=q)
    x.boss.put(f"{USERS}/{ids['eve']}", {"manager": "ben"})
    try:
        assert q not in ben.cards()
        people(x.amy, q, "eve")
        assert q in ben.cards() and inside not in ben.cards()
        hers = server.user("eve").card(x.name + " 伊芙的")
        assert ben.post(GO, {"cards": [{"id": hers, "project_id": q}]})["moved"]
        assert hers in x.amy.cards()
    finally:
        x.boss.put(f"{USERS}/{ids['eve']}", {"manager": ""})


# ------------------------------------------------------------------ the projects from before
def before_pms(server):
    """The database as an older version left it: nobody runs a project, no periods."""
    db = sqlite3.connect(server.data / "tool-table.db")
    for (t,) in db.execute("SELECT name FROM sqlite_master WHERE type = 'trigger'").fetchall():
        db.execute(f"DROP TRIGGER {t}")
    db.execute("DELETE FROM task_members WHERE role IN ('pm', 'member')")
    db.execute("ALTER TABLE task_members DROP COLUMN from_on")
    db.execute("ALTER TABLE task_members DROP COLUMN until_on")
    db.execute("DROP TABLE project_pm_ask")
    db.commit()
    db.close()


def test_existing_projects_wait_for_the_administrator(name):
    server = Server(True)
    try:
        boss, amy, ben = (server.user(u) for u in ("boss", "amy", "ben"))
        a, b = ben.card(name + " 甲", kind="project"), ben.card(name + " 乙", kind="project")
        done = ben.card(name + " 做完的", kind="project", status="complete")
        inside = amy.card(name + " 艾咪的")
        boss.post(GO, {"cards": [{"id": inside, "project_id": a}]})
        with server.away():
            before_pms(server)
        assert inside not in ben.cards() and ben.cards()[a]["pms"] == [] and not ben.cards()[a]["can_pm"]
        assert "確認" in people(ben, a, "ben", "pm", expect=403)["detail"]
        amy.get("/api/tasks/projects/waiting", expect=403)
        amy.post("/api/tasks/projects/waiting", {"yes": [a]}, expect=403)
        rows = {r["id"]: r for r in boss.get("/api/tasks/projects/waiting")}
        assert set(rows) == {a, b} and done not in rows
        assert (rows[a]["cards"], rows[a]["new"], rows[a]["able"], rows[a]["owner"]["username"]) == (1, 1, True, "ben")
        assert boss.post("/api/tasks/projects/waiting", {"yes": [a], "no": [b]}) == {"yes": 1, "no": 1}
        assert inside in ben.cards() and [p["username"] for p in ben.cards()[a]["pms"]] == ["ben"]
        assert notes(ben, "project") and boss.get("/api/tasks/projects/waiting") == []
        people(ben, b, "amy", "pm", expect=403)
        people(boss, b, "amy", "pm")                                          # an administrator may still name one …
        people(ben, b, "ben", "pm")                                           # … and then it is a project like any other
        with server.away():
            pass
        assert boss.get("/api/tasks/projects/waiting") == []                  # not asked again at the next start
        assert "Traceback" not in server.log()
    finally:
        server.close()


def test_the_administrator_answers_from_a_linked_copy(name):
    """The question is the server's: read and answered there, whatever the copy itself holds; not for anybody else's copy."""
    server, copies, wait = Server(True), [], "/api/tasks/projects/waiting"
    try:
        ben, amy = server.user("ben"), server.user("amy")
        a, b = ben.card(name + " 甲", kind="project"), ben.card(name + " 乙", kind="project")
        inside = amy.card(name + " 艾咪的", project_id=None)
        server.user("boss").post(GO, {"cards": [{"id": inside, "project_id": a}]})
        with server.away():
            before_pms(server)
        copies += [Copy(server, "boss"), Copy(server, "amy")]
        boss, other = copies
        boss.sync()
        here = [until(lambda t=t: boss.find(name + t), "the project on the copy")["id"] for t in (" 甲", " 乙")]
        rows = {r["id"]: r for r in boss.me.get(wait)}
        assert set(rows) == set(here) and (rows[here[0]]["cards"], rows[here[0]]["new"]) == (1, 1)
        other.me.get(wait, expect=403)
        other.me.post(wait, {"yes": here}, expect=403)
        with server.away():
            assert "要連上伺服器" in boss.me.get(wait, expect=503)["detail"]
            boss.me.post(wait, {"yes": here}, expect=503)
        assert boss.me.post(wait, {"yes": here[:1], "no": here[1:]}) == {"yes": 1, "no": 1}
        assert boss.me.get(wait) == [] == server.user("boss").get(wait)
        cards = ben.cards()
        assert names(cards[a]) == ["ben"] and cards[b]["pms"] == [] and inside in cards
        boss.sync()
        until(lambda: names(boss.find(name + " 甲")) == ["ben"], "the PM on the copy")
        for x in (server, *(c.s for c in copies)):
            assert "Traceback" not in x.log(), x.log()[-3000:]
    finally:
        for x in (server, *(c.s for c in copies)):
            x.close()


def test_a_pm_moves_what_follows_and_reads_a_file_in(case, server):
    """順延後續項目 and the Excel import go by the same rules."""
    x = case
    got = x.amy.post("/api/tasks/shift", {"keys": [f"t:{x.other}", f"s:{x.sub}"], "days": 2})
    assert got == {"moved": [f"s:{x.sub}"], "skipped": [f"t:{x.other}"]}
    assert x.ben.subs(x.card)[x.sub]["due_at"] == day(6)
    wb, ws, col, first = table(export(x.amy, x.card))
    cells = [c for r in ws.iter_rows(min_row=first) for c in r]
    due = next(c for c in cells if c.row == first and str(c.value or "").startswith(day(5)[:10]) or c.row == first and hasattr(c.value, "date") and c.value.date().isoformat() == day(5))
    due.value = day(8)
    out = io.BytesIO()
    wb.save(out)
    assert send(x.amy, out.getvalue())["counts"] == {"unchanged": 1, "update": 1}
    send(x.amy, out.getvalue(), apply=True)
    assert x.ben.cards()[x.card]["due_at"] == day(8)
    title = next(c for c in cells if x.name + " 工作" in str(c.value))
    title.value = str(title.value).replace("工作", "改名")
    out = io.BytesIO()
    wb.save(out)
    assert send(x.amy, out.getvalue())["counts"].get("update") is None
    send(x.amy, out.getvalue(), apply=True)
    assert x.ben.cards()[x.card]["title"] == x.name + " 工作"


# ------------------------------------------------------------------ a linked copy
def test_the_same_on_a_copy(linked, name):
    server, _, copy = linked
    ben, amy, boss = server.user("ben"), server.user("amy"), server.user("boss")
    p = ben.card(name + " 專案", kind="project")
    c = ben.card(name + " 工作", project_id=p, due_at=day(5))
    s = ben.sub(c, name + " 一項", due_at=day(4))
    out = ben.card(name + " 移出", project_id=p)
    people(ben, p, "amy", "pm")
    copy.sync()
    here = until(lambda: copy.find(name + " 工作"), "the project's card reaches the PM's copy")
    proj = copy.find(name + " 專案")
    assert here["can_plan"] and not here["can_edit"] and names(proj) == ["amy", "ben"]
    assert not proj["can_pm"] and proj["can_member"]
    sub = next(k for k, v in copy.me.subs(here["id"]).items() if v["title"] == name + " 一項")
    copy.me.put(f"/api/tasks/{here['id']}", {"title": "改名"}, expect=403)
    with server.away():
        copy.me.put(f"/api/tasks/{here['id']}", {"due_at": day(9), "priority": "high"})
        copy.me.set_sub(here["id"], sub, due_at=day(8))
        new = copy.me.sub(here["id"], name + " 新的")
        copy.me.set_sub(here["id"], new, due_at=day(7), title=name + " 新的二")
        copy.me.set_sub(here["id"], sub, expect=403, status="complete")
        gone = copy.find(name + " 移出")
        assert copy.me.post(GO, {"cards": [{"id": gone["id"], "project_id": None}]})["moved"]
    until(lambda: ben.cards()[c]["due_at"] == day(9) and ben.cards()[out]["project_id"] is None, "the PM's changes arrive")
    copy.sync()
    t = ben.cards()[c]
    assert (t["due_at"], t["priority"], t["title"]) == (day(9), "high", name + " 工作")
    subs = ben.subs(c)
    assert subs[s]["due_at"] == day(8) and any(v["title"] == name + " 新的二" and v["due_at"] == day(7) for v in subs.values())
    text = " ".join(n["text"] for n in until(lambda: notes(ben, "plan"), "ben is told"))
    assert "移出專案" in text and "調整了" in text
    until(lambda: not copy.find(name + " 移出"), "a card taken out leaves the PM's copy")
    until(lambda: copy.me.get("/api/sync/client")["pending"] == 0, "everything taken")
    assert boss.cards()[c]["due_at"] == day(9)
    # members named on the copy; no longer PM: the project's cards leave it
    people(copy.me, proj["id"], "eve", expect=200)
    until(lambda: [x["username"] for x in ben.cards()[p]["members"]] == ["eve"], "the member arrives")
    until(lambda: [n for n in notes(server.user("eve"), "invite")], "the member is asked")
    ben.call("DELETE", f"/api/tasks/projects/{p}/people/{uid(server, 'amy')}?role=pm")
    copy.sync()
    until(lambda: not copy.find(name + " 工作"), "the cards leave the copy of a former PM")


def test_one_notice_a_card_between_copies(linked, name):
    """Changes that arrive one by one from the PM's copy, and the notice on the owner's."""
    server, boss, amy = linked
    p = server.user("boss").card(name + " 專案", kind="project")
    c = server.user("amy").card(name + " 工作", due_at=day(3))
    server.user("boss").post(GO, {"cards": [{"id": c, "project_id": p}]})
    boss.sync()
    here = until(lambda: boss.find(name + " 工作"), "the card on the PM's copy")["id"]
    mine = lambda who: [n["text"] for n in notes(who, "plan") if name + " 工作" in n["text"]]
    for i, body in enumerate(({"priority": "high"}, {"due_at": day(6)}, {"due_at": day(8)})):
        boss.me.put(f"/api/tasks/{here}", body)
        boss.sync()
        until(lambda: boss.me.get("/api/sync/client")["pending"] == 0, "taken")
        amy.sync()
        until(lambda: len(mine(amy.me)) == 1 and ("高" in mine(amy.me)[0]) and (i < 1 or f"/{int(day(6 + 2 * (i - 1))[8:10])}、" in mine(amy.me)[0]), "one notice on the owner's copy, saying all of it")
        assert mine(amy.me) == mine(server.user("amy"))


def test_a_copy_cannot_take_more_than_the_page_offers(linked, name):
    """What a changed program would send: the server says no."""
    server, _, copy = linked
    ben = server.user("ben")
    p = ben.card(name + " 專案", kind="project")
    c = ben.card(name + " 工作", project_id=p, due_at=day(5))
    s = ben.sub(c, name + " 一項")
    people(ben, p, "amy", "pm")
    copy.sync()
    here = until(lambda: copy.find(name + " 工作"), "the card reaches the copy")
    db = sqlite3.connect(copy.s.data / "tool-table.db", timeout=20)
    db.execute("UPDATE tasks SET title = 'x', status = 'complete' WHERE id = ?", (here["id"],))
    db.execute("UPDATE task_comments SET status = 'complete' WHERE task_id = ?", (here["id"],))
    db.execute("UPDATE task_members SET until_on = '2030-01-01' WHERE role = 'pm' AND user_id != (SELECT owner_id FROM tasks WHERE id = ?)", (here["id"],))
    db.commit()
    db.close()
    copy.sync()
    until(lambda: copy.find(name + " 工作"), "the copy is put right")
    t = ben.cards()[c]
    assert (t["title"], t["status"]) == (name + " 工作", "new") or t["title"] == name + " 工作" and t["status"] != "complete"
    assert ben.subs(c)[s]["status"] != "complete"
    assert all(x["until"] is None for x in ben.cards()[p]["pms"])


def test_a_card_that_reached_the_copy_before_its_project_is_put_into_it(linked, name):
    """amy sees a card, later the project it has been in all the time: it belongs to it on her copy too."""
    server, _, copy = linked
    ben = server.user("ben")
    p = ben.card(name + " 專案", kind="project")
    c = ben.card(name + " 工作", project_id=p)
    s = ben.sub(c, name + " 一項")
    server.user("boss").put(f"/api/tasks/{c}/comments/{s}/task", {"assignee": "amy"})
    copy.sync()
    until(lambda: copy.find(name + " 工作"), "the card reaches the copy")
    assert not copy.find(name + " 專案")
    people(ben, p, "amy", "pm")
    copy.sync()
    got = until(lambda: copy.find(name + " 專案"), "the project reaches the copy")
    until(lambda: copy.find(name + " 工作")["project_id"] == got["id"], "the card is in its project")
    assert copy.find(name + " 工作")["can_plan"] and copy.me.get("/api/sync/client")["pending"] == 0


def test_a_waiting_project_is_not_answered_by_making_it_anew(linked, name):
    """Its creator turns it into an ordinary card and back, on the page of a copy: still no cards they could not see."""
    server, _, copy = linked
    amy, ben, boss = (server.user(u) for u in ("amy", "ben", "boss"))
    p = amy.card(name + " 專案", kind="project")
    c = ben.card(name + " 工作")
    boss.post(GO, {"cards": [{"id": c, "project_id": p}]})
    db = sqlite3.connect(server.data / "tool-table.db", timeout=20)            # as a project from before there were PMs
    db.execute("DELETE FROM task_members WHERE task_id = ? AND role = 'pm'", (p,))
    db.execute("INSERT INTO project_pm_ask (task_id) VALUES (?)", (p,))
    db.commit()
    db.close()
    assert c not in amy.cards()
    copy.sync()
    here = until(lambda: copy.find(name + " 專案"), "the project on the copy")["id"]
    for kind in ("ops", "project"):
        copy.me.put(f"/api/tasks/{here}", {"kind": kind})
        copy.sync()
        until(lambda: copy.me.get("/api/sync/client")["pending"] == 0, "taken")
        until(lambda: (boss.cards()[p]["kind"] or "ops") == kind, "the server has it")
    assert c not in amy.cards() and boss.cards()[p]["pms"] == []
