"""Mistakes a look at the source finds, without running it."""
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]


def test_no_undefined_names():
    """A name that was never imported only fails when that line runs, perhaps months later."""
    r = subprocess.run([sys.executable, "-m", "pyflakes", "app", "portable", "scripts"], cwd=ROOT, capture_output=True, text=True, encoding="utf-8")
    assert not r.stderr, r.stderr
    found = [x for x in r.stdout.splitlines() if "undefined name" in x or "syntax" in x.lower()]
    assert not found, "\n".join(found)
