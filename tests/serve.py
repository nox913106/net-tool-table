"""Starts the real app on an empty, temporary database for the tests (tests/api and tests/ui both use it).

    python tests/serve.py --port 8970 [--auth 0]

The accounts below are made up. Each is already signed in: the cookie tt_session = "tok-<username>".
The database is deleted when the server stops."""
import argparse
import hashlib
import json
import os
import shutil
import signal
import sqlite3
import subprocess
import sys
import tempfile
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ADMIN, PASSWORD = "localadmin", "Test-only-password-1"
# username: (display name, department, role, system administrator)
PEOPLE = {
    "boss": ("測試主管", "工程部", "board_admin", 1),
    "amy": ("測試甲", "工程部", "user", 0),
    "ben": ("測試乙", "業務部", "user", 0),
    "eve": ("測試丙", "財務部", "user", 0),              # takes part in nothing
    "gus": ("測試丁", "財務部", "guest", 0),
    # these two change their own language and board view, which are kept with the account: the other tests must not get them
    "kim": ("測試戊", "工程部", "board_admin", 1),
    "lee": ("測試己", "工程部", "board_admin", 1),
    "mia": ("測試庚", "法務部", "guest", 0),        # these two are changed by the tests of 帳號管理, one by each version of the page
    "ned": ("測試辛", "法務部", "guest", 0),
    "pat": ("測試壬", "工程部", "pm", 0),               # sees the departments below
}
SCOPE = {"pat": ["業務部", "財務部"]}


def environment(data: Path, auth: bool) -> dict:
    env = {k: v for k, v in os.environ.items() if not k.startswith("TOOL_TABLE_")}
    return {**env, "TOOL_TABLE_DATA_DIR": str(data), "TOOL_TABLE_AUTH": "1" if auth else "0", "TZ": "Asia/Taipei",
            "PYTHONUTF8": "1", "PYTHONUNBUFFERED": "1"}


def prepare(data: Path, auth: bool):
    """The tables, the local administrator and the test accounts (server edition)."""
    if not auth:
        return
    subprocess.run([sys.executable, "-m", "app.cli", "local-admin", "--password-stdin"], cwd=ROOT, env=environment(data, auth),
                   input=PASSWORD + "\n", text=True, encoding="utf-8", check=True, stdout=subprocess.DEVNULL)
    db = sqlite3.connect(data / "tool-table.db")
    now = time.time()
    for name, (shown, dept, role, admin) in PEOPLE.items():
        cur = db.execute("INSERT INTO users (username, source, display_name, department, email, role, sys_admin, scope_departments, active) VALUES (?, 'demo', ?, ?, ?, ?, ?, ?, 1)",
                         (name, shown, dept, f"{name}@example.com", role, admin, json.dumps(SCOPE[name]) if name in SCOPE else None))
        db.execute("INSERT INTO sessions (token_hash, user_id, created, last_seen) VALUES (?, ?, ?, ?)",
                   (hashlib.sha256(f"tok-{name}".encode()).hexdigest(), cur.lastrowid, now, now))
    # the daily jobs run at once, whatever the hour the tests run at (else only after 09:30, and what they do wrong shows only then)
    db.execute("INSERT INTO settings (key, value) VALUES ('board_overdue_remind_time', '\"00:00\"') ON CONFLICT(key) DO UPDATE SET value = excluded.value")
    db.commit()
    db.close()


def start(port: int, data: Path, auth: bool = True, log=None) -> subprocess.Popen:
    prepare(data, auth)
    return launch(port, data, auth, log)


def launch(port: int, data: Path, auth: bool = True, log=None) -> subprocess.Popen:
    """The app alone, on data that is there already."""
    # open pages keep a long request waiting: do not wait for them when stopping
    return subprocess.Popen([sys.executable, str(ROOT / "tests" / "guarded.py"), "app.main:app", "--app-dir", str(ROOT), "--host", "127.0.0.1", "--port", str(port),
                             "--timeout-graceful-shutdown", "1", "--log-level", "warning"],
                            cwd=ROOT, env=environment(data, auth), stdout=log, stderr=subprocess.STDOUT if log else None)


def stop(proc: subprocess.Popen):
    proc.terminate()
    try:
        proc.wait(5)
    except subprocess.TimeoutExpired:
        proc.kill()
        proc.wait()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", type=int, required=True)
    ap.add_argument("--auth", type=int, default=1)
    ap.add_argument("--log", help="write the server's output to this file")
    a = ap.parse_args()
    data = Path(tempfile.mkdtemp(prefix="ipms-test-"))
    signal.signal(signal.SIGTERM, lambda *_: sys.exit(0))
    proc, log = None, open(a.log, "w", encoding="utf-8") if a.log else None
    try:
        proc = start(a.port, data, bool(a.auth), log)
        proc.wait()
    except KeyboardInterrupt:
        pass
    finally:
        if proc:
            stop(proc)
        shutil.rmtree(data, ignore_errors=True)


if __name__ == "__main__":
    main()
