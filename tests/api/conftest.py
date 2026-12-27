import shutil
import socket
import sys
import tempfile
import time
import uuid
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest
import requests

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import serve  # noqa: E402

TAIPEI = timezone(timedelta(hours=8))


def day(n: int = 0) -> str:
    """The date n days from today (never a fixed date: it would be overdue one day)."""
    return (datetime.now(TAIPEI) + timedelta(days=n)).strftime("%Y-%m-%d")


class Client:
    """One person calling the API. Every call checks the status it expects (200 unless told otherwise)."""

    def __init__(self, base: str, who=None):
        self.base, self.s = base, requests.Session()
        self.s.trust_env = False                          # 127.0.0.1 never goes through a proxy
        self.s.headers["X-Tool-Table"] = "1"
        if who:
            self.s.cookies.set("tt_session", f"tok-{who}")

    def call(self, method: str, path: str, expect: int = 200, **kw):
        r = self.s.request(method, self.base + path, timeout=30, **kw)
        assert r.status_code == expect, f"{method} {path} → {r.status_code}, expected {expect}: {r.text[:300]}"
        return r

    def get(self, path, expect=200, **kw):
        return self.call("GET", path, expect, **kw).json()

    def post(self, path, body=None, expect=200, **kw):
        return self.call("POST", path, expect, json=body if body is not None else {}, **kw).json()

    def put(self, path, body, expect=200):
        return self.call("PUT", path, expect, json=body).json()

    # ---- the board, in words
    def card(self, title="卡片", **fields) -> int:
        return self.post("/api/tasks", {"title": title, "status": "ongoing", **fields})["id"]

    def sub(self, card: int, title="子任務", parent=None, **fields) -> int:
        i = self.post(f"/api/tasks/{card}/subtasks", {"title": title, **({"parent": parent} if parent else {})})["id"]
        if fields:
            self.set_sub(card, i, **fields)
        return i

    def set_sub(self, card: int, sub: int, expect=200, **fields):
        return self.put(f"/api/tasks/{card}/comments/{sub}/task", fields, expect)

    def subs(self, card: int) -> dict:
        """{subtask id: its task fields} at every level."""
        return {c["id"]: c["task"] for c in self.get(f"/api/tasks/{card}/comments") if c.get("task")}

    def cards(self) -> dict:
        return {t["id"]: t for t in self.get("/api/tasks")}


class Server:
    def __init__(self, auth: bool):
        self.auth, self.data = auth, Path(tempfile.mkdtemp(prefix="ipms-test-"))
        with socket.socket() as s:
            s.bind(("127.0.0.1", 0))
            self.port = s.getsockname()[1]
        self.base, self.logfile = f"http://127.0.0.1:{self.port}", open(self.data / "server.log", "w+", encoding="utf-8")
        self.proc = serve.start(self.port, self.data, auth, self.logfile)
        self._ready()

    def _ready(self):
        for _ in range(150):
            try:
                if requests.Session().get(self.base + "/api/auth/status", timeout=2, proxies={"http": None}).ok:
                    return
            except requests.RequestException:
                pass
            if self.proc.poll() is not None:
                break
            time.sleep(0.2)
        log = self.log()
        self.close()
        raise RuntimeError("the app did not start:\n" + log[-3000:])

    @contextmanager
    def away(self):
        """Out of reach for a while, as without the VPN: what a copy changes meanwhile arrives in one push."""
        serve.stop(self.proc)
        try:
            yield
        finally:
            self.proc = serve.launch(self.port, self.data, self.auth, self.logfile)
            self._ready()

    def log(self) -> str:
        return (self.data / "server.log").read_text(encoding="utf-8", errors="replace")

    def close(self):
        serve.stop(self.proc)
        self.logfile.close()
        shutil.rmtree(self.data, ignore_errors=True)

    def user(self, who=None) -> Client:
        return Client(self.base, who)


def _run(auth):
    s = Server(auth)
    try:
        yield s
        assert "Traceback" not in s.log(), "the server logged an error:\n" + s.log()[-4000:]
    finally:
        s.close()


@pytest.fixture(scope="session")
def server():
    yield from _run(True)


@pytest.fixture(scope="session")
def standalone():
    yield from _run(False)


@pytest.fixture(params=["server", "standalone"])
def me(request):
    """The person who made the cards, in both editions: what this fixture tests must work the same in each."""
    s = request.getfixturevalue(request.param)
    return s.user("boss" if s.auth else None)


@pytest.fixture
def boss(server):
    return server.user("boss")


@pytest.fixture
def amy(server):
    return server.user("amy")


@pytest.fixture
def ben(server):
    return server.user("ben")


@pytest.fixture
def eve(server):
    return server.user("eve")


@pytest.fixture
def name():
    """A title no other test uses."""
    return "測試-" + uuid.uuid4().hex[:8]
