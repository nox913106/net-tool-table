"""Signing in and out, and what a request without rights gets."""
import requests
import serve


def test_wrong_then_right_password_then_out(server):
    c = server.user()
    c.post("/api/auth/login", {"username": serve.ADMIN, "password": "wrong-password-1"}, expect=401)
    c.get("/api/tasks", expect=401)
    c.post("/api/auth/login", {"username": serve.ADMIN, "password": serve.PASSWORD})
    assert c.get("/api/auth/me")["user"]["username"] == serve.ADMIN
    c.get("/api/tasks")
    c.post("/api/auth/logout")
    c.get("/api/tasks", expect=401)


def test_not_signed_in(server):
    c = server.user()
    for path in ("/api/tasks", "/api/tasks/gantt", "/api/users", "/api/system/backups"):
        c.get(path, expect=401)


def test_a_change_needs_the_header(server):
    """Without X-Tool-Table another website could send it for the person."""
    r = requests.post(server.base + "/api/tasks", json={"title": "x"}, cookies={"tt_session": "tok-boss"}, timeout=10,
                      proxies={"http": None})
    assert r.status_code == 403


def test_administration_is_for_administrators(server, amy, boss):
    boss.get("/api/users")
    for path in ("/api/users", "/api/system/backups"):
        amy.get(path, expect=403)


def test_a_guest_cannot_add_cards(server):
    server.user("gus").post("/api/tasks", {"title": "x"}, expect=403)
