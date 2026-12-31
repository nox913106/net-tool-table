"""What tells an open page of the administration that its data has changed (app/live.py, GET /api/system/live)."""
import hashlib
import sqlite3
import threading
import time

import pytest


def now(c) -> dict:
    return c.get("/api/system/live")["topics"]


def changed(c, was: dict) -> set:
    is_ = now(c)
    return {k for k in {*was, *is_} if was.get(k) != is_.get(k)}


def waiting(c, seen: str):
    """Asks as an open page does. → a list that gets the answer, and the thread that waits for it."""
    out = []
    t = threading.Thread(target=lambda: out.append(c.get("/api/system/live?seen=" + seen)), daemon=True)
    t.start()
    return out, t


@pytest.fixture
def boss2(server):
    return server.user("boss")


def test_an_open_page_is_told_at_once(boss, boss2):
    seen = boss.get("/api/system/live")["v"]
    got, t = waiting(boss2, seen)
    time.sleep(1)
    assert not got, "answered although nothing has changed"
    start = time.monotonic()
    boss.post("/api/org/units", {"name": "即時部門一", "parent_id": None})
    t.join(10)
    assert got and time.monotonic() - start < 2
    assert got[0]["v"] != seen


CASES = [
    ("org", lambda c: c.post("/api/org/units", {"name": "即時部門二", "parent_id": None})),
    ("auth_links", lambda c: c.post("/api/auth-links", {"name": "即時連結", "url": "https://example.com", "region": ""})),
    ("nodes", lambda c: c.post("/api/nodes", {"name": "即時資料夾", "node_type": "folder"})),
    ("settings", lambda c: c.put("/api/settings", {"values": {"home_message": f"公告 {time.time()}"}})),
    ("_sys_security", lambda c: c.put("/api/system/security", {**c.get("/api/system/security"), "lock_minutes": 17})),
    ("_ai", lambda c: c.put("/api/ai/settings", {"temperature": 0.4})),
]


@pytest.mark.parametrize("topic,change", CASES, ids=[t for t, _ in CASES])
def test_each_kind_has_its_own_number(boss, topic, change):
    was = now(boss)
    change(boss)
    got = changed(boss, was)
    assert topic in got
    assert got <= {topic, "audit"}, "a page of something else would read its data again for nothing"


def test_a_change_of_a_card_is_no_news_for_the_administration(boss):
    was = now(boss)
    card = boss.card("即時測試的卡片")
    boss.put(f"/api/tasks/{card}", {"title": "改過的卡片"})
    assert changed(boss, was) == set()


def test_an_audit_row_reaches_a_page_that_waits(boss, boss2):
    """The row is written after the request has woken the pages: it wakes them itself."""
    before = boss.get("/api/system/live")
    boss.put("/api/system/audit/retention", {"days": 400})
    start, seen, topics = time.monotonic(), before["v"], before["topics"]
    while topics.get("audit") == before["topics"].get("audit"):
        assert time.monotonic() - start < 3, "the audit row was not told in time"
        d = boss2.get("/api/system/live?seen=" + seen)
        seen, topics = d["v"], d["topics"]


def test_changes_made_past_the_server(server, boss):
    """A command on the host or a scheduled job writes to the files or the database itself."""
    was = now(boss)
    (server.data / "backups").mkdir(exist_ok=True)
    (server.data / "backups" / "note.txt").write_text("x")
    db = sqlite3.connect(server.data / "tool-table.db", timeout=20)
    try:
        # each way a row is written: the conflict clause of the statement must not reach into the trigger
        for sql in ("INSERT OR IGNORE INTO settings (key, value) VALUES ('_live_test', '1')",
                    "INSERT OR REPLACE INTO settings (key, value) VALUES ('_live_test', '2')",
                    "INSERT OR REPLACE INTO settings (key, value) VALUES ('_live_test', '3')",
                    "INSERT INTO settings (key, value) VALUES ('_live_test', '4') ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                    "DELETE FROM settings WHERE key = '_live_test'"):
            n = db.execute("SELECT n FROM live_topics WHERE topic = '_live_test'").fetchone()
            db.execute(sql)
            assert db.execute("SELECT n FROM live_topics WHERE topic = '_live_test'").fetchone()[0] == (n[0] if n else 0) + 1, sql
        db.commit()
        n = db.execute("SELECT n FROM live_topics WHERE topic = '_live_test'").fetchone()[0]
        db.execute("INSERT INTO settings (key, value) VALUES ('_live_test', '4')")
        db.execute("UPDATE settings SET value = '4' WHERE key = '_live_test'")
        assert db.execute("SELECT n FROM live_topics WHERE topic = '_live_test'").fetchone()[0] == n + 1, "written again as it was: no change"
        db.execute("DELETE FROM settings WHERE key = '_live_test'")
        db.commit()
    finally:
        db.close()
    assert changed(boss, was) == {"backups", "_live_test"}


def test_only_for_administrators(server, amy, boss):
    amy.get("/api/system/live", expect=403)
    server.user("gus").get("/api/system/live", expect=403)
    server.user().get("/api/system/live", expect=401)
    assert all(isinstance(v, str) for v in now(boss).values())


def test_a_page_left_open_does_not_keep_the_session_alive(server, boss):
    db = sqlite3.connect(server.data / "tool-table.db", timeout=20)
    key, long_ago = hashlib.sha256(b"tok-lee").hexdigest(), time.time() - 1000
    seen = lambda: db.execute("SELECT last_seen FROM sessions WHERE token_hash = ?", (key,)).fetchone()[0]
    try:
        db.execute("UPDATE sessions SET last_seen = ? WHERE token_hash = ?", (long_ago, key))
        db.commit()
        lee = server.user("lee")
        lee.get("/api/system/live")
        assert seen() == pytest.approx(long_ago)
        lee.get("/api/system/security", headers={"X-Unattended": "1"})             # read again by itself: something has changed, but nobody is there
        assert seen() == pytest.approx(long_ago)
        lee.get("/api/system/security")
        assert seen() > long_ago + 900
    finally:
        db.close()


def test_the_standalone_edition_has_it_too(standalone):
    me = standalone.user()
    was = now(me)
    me.post("/api/nodes", {"name": "單機資料夾", "node_type": "folder"})
    assert "nodes" in changed(me, was)


def test_a_restored_database_tells_everything(server, boss):
    """Another file in the place of the database: its numbers may by chance be the same."""
    was = now(boss)
    b = boss.post("/api/system/backups", {"kind": "full"})
    assert changed(boss, was) >= {"backups"}
    was = now(boss)
    boss.post(f"/api/system/backups/{b['name']}/restore")
    assert "db" in changed(boss, was)
    was = now(boss)
    boss.post("/api/org/units", {"name": "還原後的部門", "parent_id": None})
    assert "org" in changed(boss, was), "still told after a restore"
