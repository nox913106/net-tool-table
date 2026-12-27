"""People saving at the same moment."""
import sqlite3
import subprocess
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor

import serve
from conftest import day


def test_the_server_answers_while_settings_wait_to_be_saved(server, boss):
    """A settings save that has to wait for the database must not stop everybody else (it did, for 5 seconds)."""
    now = boss.get("/api/system/security")
    db = sqlite3.connect(server.data / "tool-table.db", isolation_level=None)
    db.execute("BEGIN IMMEDIATE")                                      # someone is saving
    saved = []
    t = threading.Thread(target=lambda: saved.append(server.user("boss").put("/api/system/security", now)))
    try:
        t.start()
        time.sleep(0.7)                                                # the save is waiting now
        began = time.monotonic()
        server.user().get("/api/auth/status")
        waited = time.monotonic() - began
    finally:
        db.execute("ROLLBACK")
        db.close()
    t.join(15)
    assert waited < 0.7, f"everybody waited {waited:.1f} s"
    assert saved, "the settings were not saved once the database was free"


def test_saving_waits_for_a_slow_backup(server, boss, name):
    """A backup keeps the file for reading while it copies it; to a slow disk that takes longer than the usual 5 seconds."""
    db = sqlite3.connect(server.data / "tool-table.db", isolation_level=None, check_same_thread=False)
    db.execute("BEGIN")
    db.execute("SELECT COUNT(*) FROM tasks").fetchone()
    threading.Timer(6.5, lambda: db.execute("ROLLBACK")).start()
    c = boss.card(name)
    assert boss.cards()[c]["title"] == name


def test_many_browsers_move_overdue_cards_at_once(server, boss, name):
    """Every open board does this; two at the same moment used to end in "database is locked" for one of them."""

    def browser(_):
        return server.user("boss").call("POST", "/api/tasks/sweep", json={"now": day() + "T12:00"}).status_code

    for turn in range(5):
        cards = [boss.card(f"{name}-{turn}-{i}", due_at=day(-1)) for i in range(4)]
        with ThreadPoolExecutor(12) as pool:
            assert set(pool.map(browser, range(24))) == {200}
        shown = boss.cards()
        assert {shown[c]["status"] for c in cards} == {"overdue"}


def test_a_new_connection_holds_no_transaction(tmp_path):
    """With Teams notifications on, each connection prepares a temporary table. Left inside a transaction, everything the
    request reads afterwards keeps other people's saves waiting, and its own save fails when two do it at once."""
    code = """
import asyncio
from app import database as d
async def main():
    await d.init_db()
    d.CAPTURE['on'] = True
    db = await d.get_db()
    print('in transaction:', db.in_transaction)
    cur = await db.execute('SELECT COUNT(*) FROM temp.tt_actor')
    print('prepared:', (await cur.fetchone())[0])
    await db.close()
asyncio.run(main())
"""
    r = subprocess.run([sys.executable, "-c", code], cwd=serve.ROOT, env=serve.environment(tmp_path, True), capture_output=True, text=True, encoding="utf-8")
    assert "in transaction: False" in r.stdout and "prepared: 1" in r.stdout, r.stdout + r.stderr


def test_many_people_work_on_one_card_at_once(server, boss, name):
    """Nothing is lost and nobody gets an error: subtasks, their status, comments and time, all at the same moment."""
    c = boss.card(name)
    subs = [boss.sub(c, f"{name}-{i}") for i in range(12)]

    def person(s):
        me = server.user("boss")
        me.set_sub(c, s, status="ongoing", due_at=day(3))
        me.post(f"/api/tasks/{c}/comments", {"body": "進度", "parent_id": s})
        me.post(f"/api/tasks/{c}/comments/{s}/time", {"minutes": 10, "date": day()})
        me.sub(c, "下層", parent=s)
        me.set_sub(c, s, status="complete")

    with ThreadPoolExecutor(12) as pool:
        list(pool.map(person, subs))
    kept = boss.subs(c)
    assert len(kept) == 24 and {x["status"] for x in kept.values()} == {"complete"}
    assert [kept[s]["spent_minutes"] for s in subs] == [10] * 12
    assert boss.cards()[c]["status"] == "complete"


def test_a_save_waits_for_another_one_and_leaves_no_lock_behind(server, boss, name):
    """Changing a comment while somebody else is saving: it waits its turn. It used to fail at once, and the lock it left
    behind kept everybody's saves waiting for up to 20 seconds."""
    c = boss.card(name)
    s = boss.sub(c, name)
    db = sqlite3.connect(server.data / "tool-table.db", isolation_level=None, check_same_thread=False)
    try:
        for turn in range(5):
            db.execute("BEGIN IMMEDIATE")                              # someone is saving …
            db.execute("UPDATE tasks SET updated_at = updated_at WHERE id = ?", (c,))
            done = threading.Timer(0.8, lambda: db.execute("COMMIT"))
            done.start()                                               # … and finishes in a moment
            time.sleep(0.05)
            try:
                boss.call("PUT", f"/api/tasks/{c}/comments/{s}", json={"body": f"說明 {turn}"})
            finally:
                done.join()
        began = time.monotonic()
        boss.set_sub(c, s, status="ongoing")
        assert time.monotonic() - began < 3
    finally:
        db.close()


def test_a_query_that_is_not_read_to_its_end_keeps_nothing_locked(tmp_path):
    code = """
import asyncio, sqlite3
from app import database as d
async def main():
    await d.init_db()
    db = await d.get_db()
    try:
        await look(db)
    finally:
        await db.close()
async def look(db):
    await db.executemany("INSERT INTO settings (key, value) VALUES (?, '1')", [(f'k{i}',) for i in range(200)])
    await db.commit()
    cur = await db.execute("SELECT key FROM settings WHERE key LIKE 'k%' ORDER BY rowid")
    print('first:', (await cur.fetchone())['key'])
    other = sqlite3.connect(d.DB_PATH, timeout=0)
    other.execute("DELETE FROM settings WHERE key = 'k1'")
    other.commit()
    print('two more:', [r['key'] for r in await cur.fetchmany(2)], 'left:', len(await cur.fetchall()), 'then:', await cur.fetchone())
    n = 0
    async with db.execute("SELECT key FROM settings WHERE key LIKE 'k%'") as rows:
        async for r in rows:
            n += 1
    print('one by one:', n)
    cur = await db.execute("INSERT INTO settings (key, value) VALUES ('z', '1')")
    print('written:', cur.rowcount, cur.lastrowid > 0)
asyncio.run(main())
"""
    r = subprocess.run([sys.executable, "-c", code], cwd=serve.ROOT, env=serve.environment(tmp_path, True), capture_output=True, text=True, encoding="utf-8")
    for line in ("first: k0", "two more: ['k1', 'k2'] left: 197 then: None", "one by one: 199", "written: 1 True"):
        assert line in r.stdout, r.stdout + r.stderr
