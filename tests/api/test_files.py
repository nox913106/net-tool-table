"""The files of the pages, as a browser gets them."""
import os
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]


def test_scripts_are_javascript_whatever_windows_says(tmp_path):
    """Some Windows computers have .js as plain text in the registry, and a browser refuses such a module (看板, Vue pages)."""
    code = ("import mimetypes; mimetypes.init(); mimetypes.add_type('text/plain', '.js'); import app.main; "
            "print(mimetypes.guess_type('/assets/js/board.js')[0])")
    r = subprocess.run([sys.executable, "-c", code], cwd=ROOT, capture_output=True, text=True, timeout=60,
                       env={**os.environ, "TOOL_TABLE_DATA_DIR": str(tmp_path), "TOOL_TABLE_AUTH": "0"})
    assert r.stdout.strip() == "text/javascript", r.stderr
