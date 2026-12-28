"""An account whose level is PM: every card of its departments, or of the whole company, in a project or not (app/pm.py).
Whoever runs one project only: test_pm.py."""
import hashlib
import sqlite3
import time

import pytest
from conftest import Server, day
from test_pm import GO, USERS, before_pms, names, notes, people, uid
from test_sync import Copy, until

ONLY_PLAN = "PM 對別人的卡片只能"


def level(server, who, role, scope=None, expect=200):
    """Given in 帳號管理, by an administrator; the account is signed out by it, and signs in again."""
    got = server.user("boss").put(f"{USERS}/{uid(server, who)}", {"role": role, **({} if scope is None else {"scope_departments": scope})}, expect)
    db = sqlite3.connect(server.data / "tool-table.db", timeout=20)
    db.execute("INSERT OR IGNORE INTO sessions (token_hash, user_id, created, last_seen) SELECT ?, id, ?, ? FROM users WHERE username = ?",
               (hashlib.sha256(f"tok-{who}".encode()).hexdigest(), time.time(), time.time(), who))
    db.commit()
    db.close()
    return got


@pytest.fixture(scope="module")
def place():
    """A server of its own: amy (工程部) is a PM of 業務部, eve (財務部) of the whole company."""
    s = Server(True)
    try:
        level(s, "amy", "pm", ["業務部"])
        level(s, "eve", "pm", ["*"])
        yield s
        assert "Traceback" not in s.log(), s.log()[-4000:]
    finally:
        s.close()


@pytest.fixture
def case(place, name):
    """ben (業務部) and kim (工程部), each with a card in no project."""
    class Case:
        pass
    x = Case()
    x.boss, x.amy, x.eve, x.ben, x.kim, x.name = *(place.user(u) for u in ("boss", "amy", "eve", "ben", "kim")), name
    x.card = x.ben.card(name + " 維運", start_at=day(1), due_at=day(5))
    x.sub = x.ben.sub(x.card, "一項", due_at=day(4))
    x.far = x.kim.card(name + " 工程的")
    return x


def test_the_range_decides_what_is_seen(case):
    x = case
    near, all_ = x.amy.cards(), x.eve.cards()
    assert x.card in near and x.far not in near and {x.card, x.far} <= set(all_)
    x.amy.get(f"/api/tasks/{x.far}/comments", expect=404)
    for t in (near[x.card], all_[x.card]):
        assert t["can_plan"] and t["can_move"] and t["can_comment"]
        assert not (t["can_edit"] or t["can_add"] or t["can_delete"] or t["can_assign"] or t["mine"] or t["team"])
    x.amy.post(f"/api/tasks/{x.card}/comments", {"body": "看到了"})
    me = x.eve.get("/api/auth/me")
    assert (me["board"]["view"], me["board"]["edit"], me["role_label"], me["user"].get("team")) == ("all", "own", "PM", [])
    assert x.amy.get("/api/auth/me")["board"]["depts"] == ["業務部"]


def test_when_the_work_is_done_and_nothing_else(case):
    x = case
    x.amy.put(f"/api/tasks/{x.card}", {"start_at": day(2), "due_at": day(9), "priority": "high"})
    x.amy.set_sub(x.card, x.sub, due_at=day(7))
    t = x.ben.cards()[x.card]
    assert (t["start_at"], t["due_at"], t["priority"], x.ben.subs(x.card)[x.sub]["due_at"]) == (day(2), day(9), "high", day(7))
    for body in ({"title": "改名"}, {"description": "改寫"}, {"status": "complete"}, {"tags": ["甲"]}, {"assignees": ["amy"]},
                 {"kind": "project"}, {"due_at": day(3), "title": "改名"}):
        assert ONLY_PLAN in x.amy.put(f"/api/tasks/{x.card}", body, expect=403)["detail"], body
    for f in ({"title": "改名"}, {"status": "complete"}, {"estimate_minutes": 60}, {"assignee": "amy"}):
        x.amy.set_sub(x.card, x.sub, expect=403, **f)
    x.amy.post(f"/api/tasks/{x.card}/subtasks", {"title": "多的"}, expect=403)
    x.amy.post(f"/api/tasks/{x.card}/baseline", expect=403)
    x.amy.call("DELETE", f"/api/tasks/{x.card}", 403)
    x.amy.put(f"/api/tasks/{x.far}", {"due_at": day(3)}, expect=404)
    got = x.amy.post("/api/tasks/shift", {"keys": [f"t:{x.card}", f"t:{x.far}"], "days": 1})
    assert got == {"moved": [f"t:{x.card}"], "skipped": [f"t:{x.far}"]}
    text = [n["text"] for n in notes(x.ben, "plan") if n["task_id"] == x.card]
    assert len(text) == 1 and "（PM）調整了" in text[0]
    assert "amy" in str([i for i in x.ben.get(f"/api/tasks/{x.card}/activity")["items"] if i["field"] == "due_at"])


def test_ones_own_cards_as_before(case):
    x = case
    c = x.amy.card(x.name + " 艾咪的")
    t = x.amy.cards()[c]
    assert t["can_edit"] and t["can_add"] and t["can_move"] and t["can_delete"]
    x.amy.put(f"/api/tasks/{c}", {"title": x.name + " 改過", "assignees": ["ben"]})
    x.amy.put(f"/api/tasks/{c}", {"due_at": day(3)})
    assert not [n for n in notes(x.ben, "plan") if n["task_id"] == c]           # an editor's change, as it always was


def test_cards_go_into_a_project_without_asking(case):
    x = case
    other = x.ben.card(x.name + " 第二張")
    p = x.amy.card(x.name + " 專案", kind="project")
    got = x.amy.post(GO, {"cards": [{"id": i, "project_id": p} for i in (x.card, other, x.far)]})
    assert got["moved"] == [{"id": x.card, "was": None}, {"id": other, "was": None}] and got["skipped"] == [{"id": x.far, "why": "gone"}]
    mine = [n for n in notes(x.ben, "plan") if x.name in n["text"]]
    assert len(mine) == 1 and "你的 2 張卡片歸到專案「其他專案」" in mine[0]["text"] and x.name + " 專案" not in mine[0]["text"]     # ben may not open it
    assert mine[0]["task_id"] in (x.card, other)
    # now PM of the card's project: new work as well
    assert x.amy.cards()[x.card]["can_add"]
    x.amy.sub(x.card, "PM 加的")
    # taken back
    back = x.amy.post(GO, {"cards": [{"id": other, "project_id": None, "was": p}]})
    assert back["moved"] == [{"id": other, "was": p}] and x.ben.cards()[other]["project_id"] is None
    # and through the card itself
    x.amy.put(f"/api/tasks/{other}", {"project_id": p})
    x.amy.put(f"/api/tasks/{other}", {"project_id": 0})
    assert x.ben.cards()[other]["project_id"] is None
    text = " ".join(n["text"] for n in notes(x.ben, "plan") if n["task_id"] == other)
    assert f"把「{x.name} 第二張」歸到專案" in text and f"把「{x.name} 第二張」移出專案" in text
    x.amy.put(f"/api/tasks/{other}", {"project_id": x.card}, expect=400)          # not a project


def test_between_other_peoples_projects(case):
    """Whose card it is, and the PM of the project it leaves, are told; the name of a project to those who may open it."""
    x = case
    a, b = x.ben.card(x.name + " 甲案", kind="project"), x.kim.card(x.name + " 乙案", kind="project")
    x.ben.put(f"/api/tasks/{x.card}", {"project_id": a})
    x.eve.post(GO, {"cards": [{"id": x.card, "project_id": b}]})
    assert x.boss.cards()[x.card]["project_id"] == b
    assert [n for n in notes(x.kim, "project") if n["task_id"] == b and "放進專案" in n["text"]]
    assert [n for n in notes(x.ben, "project") if n["task_id"] == a and "移出專案「" + x.name + " 甲案」" in n["text"]]
    assert "其他專案" in next(n["text"] for n in notes(x.ben, "plan") if n["task_id"] == x.card)
    x.amy.put(f"/api/tasks/{b}", {"due_at": day(9)}, expect=404)
    # somebody else's project: its schedule only
    assert ONLY_PLAN in x.eve.put(f"/api/tasks/{b}", {"title": "改名"}, expect=403)["detail"]
    x.eve.put(f"/api/tasks/{b}", {"priority": "high"})
    t = x.eve.cards()[b]
    assert not t["can_edit"] and not t["can_pm"] and not t["can_member"] and t["can_plan"]
    people(x.eve, b, "eve", "pm", expect=403)
    x.eve.post("/api/tasks/projects/order", {"ids": [b, a]}, expect=403)


def test_a_history_case_is_left_alone(case, place):
    x = case
    x.ben.put(f"/api/tasks/{x.card}", {"status": "complete"})
    db = sqlite3.connect(place.data / "tool-table.db", timeout=20)
    db.execute("UPDATE tasks SET closed_at = datetime('now', '-30 days') WHERE id = ?", (x.card,))
    db.commit()
    db.close()
    p = x.eve.card(x.name + " 專案", kind="project")
    assert x.eve.post(GO, {"cards": [{"id": x.card, "project_id": p}]})["skipped"][0]["why"] == "history"
    x.eve.put(f"/api/tasks/{x.card}", {"due_at": day(9)}, expect=403)
    x.eve.put(f"/api/tasks/{x.card}", {"project_id": p}, expect=403)


def test_given_and_taken_in_the_accounts(name):
    s = Server(True)
    try:
        ben, boss = s.user("ben"), s.user("boss")
        c, far = s.user("amy").card(name + " 甲"), s.user("eve").card(name + " 丙")
        assert next(r for r in boss.get(USERS)["roles"] if r["key"] == "pm")["label"] == "PM"
        assert not {c, far} & set(ben.cards())
        level(s, "ben", "pm")                                                     # his own department to begin with
        assert ben.get("/api/auth/me")["board"]["depts"] == ["業務部"] and not {c, far} & set(ben.cards())
        level(s, "ben", "pm", ["工程部"])
        assert c in ben.cards() and far not in ben.cards()
        level(s, "ben", "pm", ["工程部", "*"])
        assert {c, far} <= set(ben.cards())
        assert next(u for u in boss.get(USERS)["users"] if u["username"] == "ben")["scope_departments"] == ["*"]
        assert "PM 範圍 全公司" in str(boss.get("/api/system/audit"))
        # another level does not keep the whole company, nor may it have it
        level(s, "ben", "dept_admin")
        assert ben.get("/api/auth/me")["board"]["depts"] == ["業務部"] and not {c, far} & set(ben.cards())
        level(s, "ben", "dept_viewer", ["*"], expect=400)
        level(s, "ben", "user")
        assert not {c, far} & set(ben.cards())
        # with 系統管理 on top, and somebody's supervisor: as with every other level
        level(s, "ben", "pm", ["*"])
        assert boss.put(f"{USERS}/{uid(s, 'ben')}", {"sys_admin": True})["sys_admin"]
        assert "Traceback" not in s.log(), s.log()[-3000:]
    finally:
        s.close()


# ------------------------------------------------------------------ the projects from before there were PMs
def test_a_project_with_nothing_hidden_in_it_waits_for_nobody(name):
    """Its creator sees every card in it anyway: they name the PM at once. Unless an administrator has said no."""
    s = Server(True)
    try:
        ben, amy, boss = (s.user(u) for u in ("ben", "amy", "boss"))
        a, b, d = (ben.card(name + t, kind="project") for t in (" 甲", " 乙", " 丁"))
        ben.card(name + " 自己的", project_id=a)
        hidden = amy.card(name + " 艾咪的")
        boss.post(GO, {"cards": [{"id": hidden, "project_id": b}]})
        with s.away():
            before_pms(s)
        cards = ben.cards()
        assert [(cards[i]["can_pm"], cards[i]["pm_wait"]) for i in (a, b, d)] == [(True, None), (False, "ask"), (True, None)]
        assert "看不到的卡片" in people(ben, b, "ben", "pm", expect=403)["detail"]
        assert names(people(ben, a, "amy", "pm")) == ["amy"]
        assert {r["id"] for r in boss.get("/api/tasks/projects/waiting")} == {b, d}
        boss.post("/api/tasks/projects/waiting", {"yes": [], "no": [d]})
        assert (ben.cards()[d]["can_pm"], ben.cards()[d]["pm_wait"]) == (False, "no")
        assert "先不設 PM" in people(ben, d, "ben", "pm", expect=403)["detail"]
        # a PM of the whole company sees it all
        level(s, "ben", "pm", ["*"])
        assert ben.cards()[b]["can_pm"] and names(people(ben, b, "ben", "pm")) == ["ben"]
        assert "Traceback" not in s.log(), s.log()[-3000:]
    finally:
        s.close()


# ------------------------------------------------------------------ a linked copy
def test_the_same_on_a_copy(place, name):
    ben, kim = place.user("ben"), place.user("kim")
    c, out = ben.card(name + " 維運", due_at=day(5)), ben.card(name + " 放錯", due_at=day(5))
    kim.card(name + " 工程的")
    s = ben.sub(c, name + " 一項", due_at=day(4))
    theirs = ben.card(name + " 別人的專案", kind="project")
    ben.put(f"/api/tasks/{out}", {"project_id": theirs})
    copy = Copy(place, "amy")
    try:
        copy.sync()
        here = until(lambda: copy.find(name + " 維運"), "the card reaches the PM's copy")
        assert here["can_plan"] and here["can_move"] and not here["can_edit"] and not here["can_add"] and not copy.find(name + " 工程的")
        sub = next(iter(copy.me.subs(here["id"])))
        with place.away():
            p = copy.me.card(name + " 專案", kind="project")
            copy.me.put(f"/api/tasks/{here['id']}", {"due_at": day(9), "priority": "high"})
            copy.me.set_sub(here["id"], sub, due_at=day(8))
            copy.me.put(f"/api/tasks/{here['id']}", {"title": "改名"}, expect=403)
            copy.me.post(f"/api/tasks/{here['id']}/subtasks", {"title": "多的"}, expect=403)
            moved = copy.me.post(GO, {"cards": [{"id": copy.find(name + t)["id"], "project_id": p} for t in (" 維運", " 放錯")]})
            assert len(moved["moved"]) == 2 and not moved["skipped"]
        copy.sync()
        real = until(lambda: next((t for t in place.user("boss").cards().values() if t["title"] == name + " 專案"), None), "the project arrives")
        until(lambda: {ben.cards()[i]["project_id"] for i in (c, out)} == {real["id"]}, "the cards are in it")
        t = ben.cards()[c]
        assert (t["due_at"], t["priority"], t["title"], ben.subs(c)[s]["due_at"]) == (day(9), "high", name + " 維運", day(8))
        text = " ".join(n["text"] for n in until(lambda: [n for n in notes(ben, "plan") if name in n["text"]], "ben is told"))
        assert "（PM）調整了" in text and "你的 2 張卡片歸到專案「其他專案」" in text
        until(lambda: copy.me.get("/api/sync/client")["pending"] == 0, "everything taken")
        copy.sync()
        kinds = [("移" if "歸到專案" in n["text"] else "程", n["task_id"]) for n in notes(ben, "plan") if name in n["text"]]
        assert sorted(k for k, _ in kinds) == ["移", "程"], kinds                    # each told once
        assert [n["text"] for n in notes(ben, "project") if name in n["text"]] and "2 張" not in str([n["text"] for n in notes(ben, "project") if name in n["text"]])
        assert {i["field"] for i in ben.get(f"/api/tasks/{c}/activity")["items"]} >= {"due_at", "project_id"}
        # what a changed program would send
        db = sqlite3.connect(copy.s.data / "tool-table.db", timeout=20)
        db.execute("UPDATE tasks SET title = 'x', status = 'complete' WHERE id = ?", (here["id"],))
        db.commit()
        db.close()
        copy.sync()
        until(lambda: copy.find(name + " 維運"), "the copy is put right")
        assert ben.cards()[c]["title"] == name + " 維運" and ben.cards()[c]["status"] != "complete"
        # no PM any more: the cards leave the copy; the level comes back for the tests after this one
        level(place, "amy", "user")
        copy.sync()
        until(lambda: not copy.find(name + " 別人的專案"), "the cards of a former PM leave the copy")
        assert "Traceback" not in copy.s.log(), copy.s.log()[-3000:]
    finally:
        level(place, "amy", "pm", ["業務部"])
        copy.s.close()
