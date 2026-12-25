"""The server under test (serve.py starts it instead of plain uvicorn): the same app, but opening the database directly on
the event loop is reported as an error. There it can wait for a lock whose owner needs that same loop to go on: everybody
stands still for 5 seconds and somebody gets "database is locked". Only shows now and then, hence this check on every run."""
import asyncio
import sqlite3
import sys
import traceback

import uvicorn

_connect = sqlite3.connect
_seen = set()


def connect(*args, **kw):
    try:
        asyncio.get_running_loop()
    except RuntimeError:                        # another thread (aiosqlite, run_in_executor): fine
        return _connect(*args, **kw)
    stack = traceback.extract_stack()[:-1]
    app = [f for f in stack if "/app/" in f.filename.replace("\\", "/")]
    if app and app[-1].name != "init_db" and (app[-1].filename, app[-1].lineno) not in _seen:      # init_db: nobody else is there yet
        _seen.add((app[-1].filename, app[-1].lineno))
        print("Traceback: the database was opened on the event loop\n" + "".join(traceback.format_list(app[-4:])), file=sys.stderr, flush=True)
    return _connect(*args, **kw)


sqlite3.connect = connect
uvicorn.main()
