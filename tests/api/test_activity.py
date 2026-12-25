"""活動紀錄 and what Teams channels are told. Both are written by triggers, which an older SQLite may refuse without anybody
noticing: tests.yml runs this on the oldest system we support as well."""
import sqlite3

from conftest import day


def test_the_activity_log_says_who_did_what(me, name):
    c = me.card(name, due_at=day(5))
    s = me.sub(c, "第一步")
    me.set_sub(c, s, status="ongoing")
    me.set_sub(c, s, due_at=day(3))
    me.post(f"/api/tasks/{c}/comments", {"body": "進度說明"})
    me.put(f"/api/tasks/{c}", {"title": name + " 改名"})
    got = {(i["kind"], i["field"]) for i in me.get(f"/api/tasks/{c}/activity")["items"]}
    assert {("s", "status"), ("s", "due_at"), ("t", "title")} <= got, got
    assert any(k == "s" and f == "+" for k, f in got) and any(k == "c" for k, _ in got), got


def test_changes_are_collected_for_teams(server, boss, name):
    was = boss.get("/api/system/teams")
    keep = {k: v for k, v in was.items() if k != "channels"}
    boss.put("/api/system/teams", {**keep, "channels": [{"name": "測試", "url": "https://127.0.0.1:9/hook", "enabled": True, "events": ["changes"], "scope": "all", "projects": []}]})
    try:
        c = boss.card(name)
        s = boss.sub(c, "第一步")
        boss.set_sub(c, s, status="ongoing")
        with sqlite3.connect(server.data / "tool-table.db") as db:
            got = set(db.execute("SELECT tbl, field FROM change_log WHERE card_id = ?", (c,)))
        assert {("t", "+"), ("s", "+"), ("s", "status")} <= got, got
    finally:
        boss.put("/api/system/teams", {**keep, "channels": []})
