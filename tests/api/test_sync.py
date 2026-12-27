"""A server and standalone copies linked to it: both must end up with the same."""
import time

import pytest
from conftest import Server, day


def until(check, what, seconds=20):
    end = time.time() + seconds
    while time.time() < end:
        got = check()
        if got:
            return got
        time.sleep(0.2)
    raise AssertionError("never happened: " + what)


class Copy:
    """A standalone copy linked to the server as this person."""

    def __init__(self, server, who):
        self.s = Server(False)
        self.me = self.s.user()
        code = self.me.post("/api/sync/client/connect/start", {"server": server.base, "verify": False})["code"]
        server.user(who).post("/api/sync/link/approve", {"code": code})
        self.me.post("/api/sync/client/connect/poll")

    def sync(self):
        self.me.post("/api/sync/client/now")

    def find(self, title, status=None):
        return next((t for t in self.me.cards().values() if t["title"] == title and status in (None, t["status"])), None)


@pytest.fixture(scope="module")
def linked():
    """→ (a server of its own, a copy of the board's administrator, a copy of amy)"""
    server, copies = Server(True), []
    try:
        copies += [Copy(server, "boss"), Copy(server, "amy")]
        yield server, *copies
        for s in (server, *(c.s for c in copies)):
            assert "Traceback" not in s.log(), "an error was logged:\n" + s.log()[-4000:]
    finally:
        for s in (server, *(c.s for c in copies)):
            s.close()


def series(cards, first):
    """The card and the occurrences after it."""
    out = [cards[first]]
    while out[-1]["next_id"]:
        out.append(cards[out[-1]["next_id"]])
    return out


@pytest.mark.parametrize("who, owner", [("boss", "boss"), ("amy", "amy"), ("amy", "boss")])
def test_the_occurrences_made_out_of_reach_stay_in_the_project(linked, name, who, owner):
    """amy cannot see the project the card belongs to: the server still knows it. Done by her, a card stays its owner's."""
    server, copy = linked[0], linked[1 if who == "boss" else 2]
    boss = server.user("boss")
    project = boss.card(name + " 專案", kind="project")
    card = server.user(owner).card(name, status="recurring", repeat="daily", due_at=day(1))
    boss.put(f"/api/tasks/{card}", {"project_id": project, **({} if who == owner else {"assignees": [who]})})
    copy.sync()
    until(lambda: copy.find(name), "the card on the copy")
    if who == "boss":
        until(lambda: (copy.find(name) or {}).get("project_id"), "its project on the copy")
    else:
        assert copy.find(name + " 專案") is None
    with server.away():
        for _ in range(4):                               # done four times in a row
            copy.me.put(f"/api/tasks/{copy.find(name, 'recurring')['id']}", {"status": "complete"})
    copy.sync()
    until(lambda: len(series(boss.cards(), card)) == 5, "the four occurrences on the server", 40)
    got = series(boss.cards(), card)
    assert [(t["status"], t["due_at"], t["project_id"], t["owner"]["username"]) for t in got] == [
        ("recurring" if i == 4 else "complete", day(1 + i), project, owner) for i in range(5)]
    until(lambda: copy.me.get("/api/sync/client")["pending"] == 0, "everything taken")
    here = [t for t in copy.me.cards().values() if t["title"] == name]
    assert sorted((t["due_at"], t["status"]) for t in here) == [(t["due_at"], t["status"]) for t in got]
    assert len({t["project_id"] for t in here}) == 1 and bool(here[0]["project_id"]) == (who == "boss")
