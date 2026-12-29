"""AD 人員名冊 (app/roster.py): everybody in AD on a list of its own, and accounts made of some of them, with a level.
AD is tests/fake_ad.py here: the app talks to it as to a real one."""
import json
import sqlite3
import subprocess
import sys
import time

import pytest
import serve
from conftest import Server
from fake_ad import FakeAD, computer, entry

AD, PASSWORD = "/api/roster", "Right-password-1"
ME = {"username": "chief", "password": PASSWORD}


def staff():
    return [entry("chief", "主任甲", "工程部"), entry("ann", "員工乙", "工程部", manager="chief"), entry("bob", "員工丙", "業務部", manager="ann"),
            entry("cat", "員工丁", "業務部", manager="chief"), entry("left", "離職戊", "業務部", off=True), entry("svc-print", "列印服務", mail=""),
            entry("localadmin", "同名己", "業務部"), entry("name with space", "怪名庚", "業務部"), computer("PC-01"),
            *[entry(f"many{i}", f"人員{i}", "生產部") for i in range(1200)]]          # AD hands out at most 1000 at a time


@pytest.fixture
def ad():
    a = FakeAD(staff())
    yield a
    a.close()


@pytest.fixture
def place(ad):
    """A server that signs people in with this AD, without a service account."""
    s = Server(True)
    try:
        s.user("boss").put("/api/system/ldap", ad.settings())
        yield s
        assert "Traceback" not in s.log(), s.log()[-4000:]
    finally:
        s.close()


def sql(s, text, *values):
    db = sqlite3.connect(s.data / "tool-table.db", timeout=20)
    try:
        rows = db.execute(text, values).fetchall()
        db.commit()
        return rows
    finally:
        db.close()


def fill(s, skip=("",), who="boss", body=ME):
    """Read AD and store everybody but these departments."""
    u = s.user(who)
    return u.post(AD + "/save", {"token": u.post(AD + "/read", body)["token"], "skip": list(skip)})


def on_list(got):
    return {p["username"]: p for p in got["people"]}


def job(s):
    """What the scheduler calls every five minutes, in a process of its own."""
    subprocess.run([sys.executable, "-c", "import asyncio; from app import roster; asyncio.run(roster.run_if_due())"], cwd=serve.ROOT, env=serve.environment(s.data, True), check=True, timeout=60)


def test_reading_shows_the_departments_and_stores_nothing(place, ad):
    boss = place.user("boss")
    assert "請輸入你的 AD 帳號與密碼" in boss.post(AD + "/read", {}, 400)["detail"]
    assert "AD 帳號或密碼錯誤" in boss.post(AD + "/read", {**ME, "password": "wrong"}, 400)["detail"]
    got = boss.post(AD + "/read", ME)
    assert {d["name"]: d["count"] for d in got["departments"]} == {"工程部": 2, "業務部": 3, "生產部": 1200, "": 1}
    assert got["departments"][-1]["name"] == ""                                  # nobody's department: last, and left out at first
    assert [d["name"] for d in got["departments"] if d["skip"]] == [""]
    assert (got["count"], got["off"], got["odd"], got["more"], got["first"]) == (1206, 1, 1, False, True)
    now = boss.get(AD)
    assert now["saved"] is None and now["people"] == [] and now["ldap"] and not now["service"]
    assert ad.binds[-1] == ("chief@ipms.example.com", True)
    # the password is nowhere, and what happened is in the audit log
    assert PASSWORD not in place.log() and PASSWORD.encode() not in (place.data / "tool-table.db").read_bytes()
    log = str(boss.get("/api/system/audit"))
    assert "以 chief 的 AD 帳號讀取；讀到 1206 人" in log and "失敗（HTTP 400）" in log


def test_saving_the_chosen_departments(place):
    boss, kim = place.user("boss"), place.user("kim")
    before = boss.get("/api/users")
    token = boss.post(AD + "/read", ME)["token"]
    assert "過期" in kim.post(AD + "/save", {"token": token, "skip": []}, 409)["detail"]           # somebody else's read
    got = boss.post(AD + "/save", {"token": token, "skip": ["", "生產部"]})
    assert set(on_list(got)) == {"chief", "ann", "bob", "cat", "localadmin"}      # not: disabled, a computer, a name that cannot sign in
    assert on_list(got)["bob"] == {"username": "bob", "display_name": "員工丙", "email": "bob@example.com", "department": "業務部", "manager": "ann", "state": "", "account": None}
    assert on_list(got)["localadmin"]["account"] == {"role": "", "active": True}
    assert got["saved"]["count"] == got["saved"]["added"] == 5 and got["saved"]["skip"] == ["", "生產部"] and got["saved"]["by"] == "測試主管"
    boss.post(AD + "/save", {"token": token, "skip": []}, 409)                    # once
    # nobody of them is an account: not in the list, not waiting, not to be @-mentioned, not in the org chart
    after = boss.get("/api/users")
    assert [u["id"] for u in after["users"]] == [u["id"] for u in before["users"]]
    assert boss.get("/api/people?q=員工") == []
    assert "員工丙" not in str(boss.get("/api/org"))
    # the next read remembers what was left out
    again = boss.post(AD + "/read", ME)
    assert sorted(d["name"] for d in again["departments"] if d["skip"]) == ["", "生產部"] and not again["first"]
    assert {d["name"]: d["new"] for d in again["departments"]} == {"工程部": 0, "業務部": 0, "生產部": 1200, "": 1}


def test_enabling_many_at_once(place, ad):
    boss = place.user("boss")
    unit = boss.post("/api/org/units", {"name": "業務部"})
    place.user().post("/api/auth/login", {"username": "cat", "password": PASSWORD})                # was here before: a guest
    fill(place, ["", "生產部"])
    got = boss.post(AD + "/enable", {"usernames": ["bob", "ann", "CAT", "chief", "localadmin", "nobody", "bob"], "role": "user"})
    assert [d["username"] for d in got["done"]] == ["bob", "ann", "cat", "chief"]
    assert {x["username"]: x["why"] for x in got["skipped"]} == {"localadmin": "這個帳號名稱已被本機帳號使用", "nobody": "名冊裡沒有這個人"}
    assert on_list(got)["bob"]["account"] == {"role": "user", "active": True}
    users = {u["username"]: u for u in boss.get("/api/users")["users"]}
    assert {n: users[n]["role"] for n in ("bob", "ann", "cat", "chief")} == dict.fromkeys(("bob", "ann", "cat", "chief"), "user")
    assert users["bob"]["last_login"] is None and users["bob"]["source"] == "ldap" and users["bob"]["department"] == "業務部"
    assert {n: (users[n]["manager"] or {}).get("username") for n in ("bob", "ann", "cat", "chief")} == {"bob": "ann", "ann": "chief", "cat": "chief", "chief": None}
    assert unit and users["bob"]["unit_id"] and not users["ann"]["unit_id"]        # placed where 組織架構 has a department of that name
    assert boss.get("/api/people?q=員工丙")[0]["username"] == "bob"
    log = [r for r in boss.get("/api/system/audit")["rows"] if r["action"] == "user_enable"]
    assert {r["target"]: r["detail"] for r in log} == {"bob": "權限 使用者", "ann": "權限 使用者", "cat": "權限 訪客（未開通） → 使用者", "chief": "權限 使用者"}
    # signing in for the first time: the level is there; without having been enabled one is a guest, as ever
    bob = place.user()
    bob.post("/api/auth/login", {"username": "bob", "password": PASSWORD})
    assert bob.get("/api/auth/me")["user"]["role"] == "user" and bob.card("第一張")
    other = place.user()
    other.post("/api/auth/login", {"username": "many7", "password": PASSWORD})
    assert other.get("/api/auth/me")["guest"]
    # again: nothing changes any more
    boss.put(f"/api/users/{users['ann']['id']}", {"active": False})
    got = boss.post(AD + "/enable", {"usernames": ["bob", "ann"], "role": "board_admin"})
    assert not got["done"] and [x["why"] for x in got["skipped"]] == ["已經開通了", "這個帳號在這裡已停用，請在帳號清單啟用"]


def test_what_cannot_be_asked_for(place):
    boss, amy = place.user("boss"), place.user("amy")
    fill(place)
    for role in ("guest", "superadmin", "x"):
        boss.post(AD + "/enable", {"usernames": ["bob"], "role": role}, 400)
    boss.post(AD + "/enable", {"usernames": [], "role": "user"}, 400)
    assert "一次最多開通 500 人" in boss.post(AD + "/enable", {"usernames": [f"many{i}" for i in range(501)], "role": "user"}, 400)["detail"]
    amy.get(AD, 403)
    for path in ("/read", "/save", "/enable"):
        amy.post(AD + path, {**ME, "token": "x", "usernames": ["amy"], "role": "board_admin"}, 403)
    amy.call("DELETE", AD, 403)
    began = time.time()
    got = boss.post(AD + "/enable", {"usernames": [f"many{i}" for i in range(500)], "role": "pm"})
    assert len(got["done"]) == 500 and time.time() - began < 10


def test_reading_again_marks_who_left(place, ad):
    boss = place.user("boss")
    fill(place)
    ad.people["bob"]["attrs"]["userAccountControl"] = "514"                      # disabled in AD
    del ad.people["cat"]                                                          # not there any more
    ad.people["ann"]["attrs"]["department"] = "研發部"                            # moved to a department that is new
    ad.people["new"] = entry("new", "新人辛", "研發部")
    got = fill(place)
    who = on_list(got)
    assert (who["bob"]["state"], who["cat"]["state"], who["ann"]["department"], who["new"]["state"]) == ("off", "gone", "研發部", "")
    assert got["saved"]["added"] == 1 and got["saved"]["count"] == 1204
    done = boss.post(AD + "/enable", {"usernames": ["bob", "cat"], "role": "user"})
    assert [x["why"] for x in done["skipped"]] == ["AD 已停用這個帳號", "AD 找不到這個人"]
    # back again; and after a month those who are not are dropped
    ad.people["bob"]["attrs"]["userAccountControl"] = "512"
    sql(place, "UPDATE directory_people SET since = ? WHERE username = 'cat'", time.time() - 31 * 86400)
    who = on_list(fill(place))
    assert who["bob"]["state"] == "" and "cat" not in who
    # a department left out from now on
    assert "ann" not in on_list(fill(place, ["", "研發部"]))


def test_ad_that_answers_nothing_or_no(place, ad):
    boss = place.user("boss")
    fill(place)
    ad.refuse = 50
    assert "AD 沒有提供人員清單" in boss.post(AD + "/read", ME, 502)["detail"]
    ad.refuse, people, ad.people = None, ad.people, {"chief": ad.people["chief"]}
    boss.put("/api/system/ldap", ad.settings(user_filter="(department=沒有這個部門)"))
    assert "AD 沒有回傳任何人員" in boss.post(AD + "/read", ME, 502)["detail"]
    ad.people = people
    assert len(boss.get(AD)["people"]) == 1205                                    # what was there stays


def test_every_day_with_a_service_account(place, ad):
    boss = place.user("boss")
    fill(place, ["", "生產部"])
    reader = {"bind_dn": ad.people["svc-print"]["dn"], "bind_password": PASSWORD, "refresh_minutes": 60}
    boss.put("/api/system/ldap", ad.settings(**reader))
    assert boss.get(AD)["service"]
    ad.people["new"], ad.people["many9999"] = entry("new", "新人辛", "研發部"), entry("many9999", "人員", "生產部")
    n = ad.searches
    job(place)
    assert ad.searches == n and "new" not in on_list(boss.get(AD))               # read today already

    def yesterday():
        info = json.loads(sql(place, "SELECT value FROM settings WHERE key = '_roster'")[0][0])
        sql(place, "UPDATE settings SET value = ? WHERE key = '_roster'", json.dumps({**info, "ts": time.time() - 25 * 3600, "tried": 0}))

    yesterday()
    job(place)
    got = boss.get(AD)
    assert "new" in on_list(got) and "many9999" not in on_list(got)               # the departments left out stay out
    assert got["saved"]["by"] == "" and got["saved"]["skip"] == ["", "生產部"] and got["saved"]["error"] is None
    # AD says no: the list stays, and it is not asked again at once
    yesterday()
    ad.refuse = 50
    job(place)
    got, n = boss.get(AD), ad.searches
    assert "AD 沒有提供人員清單" in got["saved"]["error"] and "new" in on_list(got)
    job(place)
    assert ad.searches == n
    # by hand it needs no password now
    ad.refuse = None
    assert boss.post(AD + "/read", {})["count"] == 1208
    # switched off in AD 驗證, or no list: nothing is read
    yesterday()
    boss.put("/api/system/ldap", ad.settings(**{**reader, "refresh_minutes": 0}))
    n = ad.searches
    job(place)
    boss.put("/api/system/ldap", ad.settings(**reader))
    assert ad.searches == n
    boss.call("DELETE", AD)
    job(place)
    assert ad.searches == n and boss.get(AD)["people"] == [] and boss.get(AD)["saved"] is None


def test_clearing_leaves_the_accounts(place):
    boss = place.user("boss")
    fill(place)
    boss.post(AD + "/enable", {"usernames": ["bob"], "role": "user"})
    got = boss.call("DELETE", AD).json()
    assert got["people"] == [] and got["saved"] is None
    assert any(u["username"] == "bob" and u["role"] == "user" for u in boss.get("/api/users")["users"])
    assert "移除 1205 人" in str(boss.get("/api/system/audit"))


def test_only_the_server_has_it(standalone, server):
    for method, path in (("GET", ""), ("POST", "/read"), ("DELETE", "")):
        standalone.user().call(method, AD + path, 404, **({"json": {}} if method == "POST" else {}))
    assert "尚未設定 AD 連線" in server.user("boss").post(AD + "/read", ME, 400)["detail"]
