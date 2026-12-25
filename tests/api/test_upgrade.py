"""A server upgrades to the tag "latest" (moved only when the tests pass), never to what is merely on main."""
import os
import shutil
import subprocess
import sys

import pytest

import serve

pytestmark = pytest.mark.skipif(os.name == "nt" or not shutil.which("git"), reason="needs git and bash")


def sh(cmd, cwd, ok=True, **env):
    r = subprocess.run(["bash", "-ec", cmd], cwd=cwd, capture_output=True, text=True, encoding="utf-8",
                       env={**os.environ, **{f"GIT_{who}_{k}": v for who in ("AUTHOR", "COMMITTER") for k, v in (("NAME", "t"), ("EMAIL", "t@example.com"))},
                            "HOME": str(cwd), **env})
    assert (r.returncode == 0) == ok, r.stdout + r.stderr
    return (r.stdout + r.stderr).strip()


@pytest.fixture
def repo(tmp_path):
    """source: v1 tested, v2 only on main. host: an installed server at v1."""
    sh("""git init -q -b main source; cd source; mkdir scripts; echo 'echo "installed $(cat VERSION)"' > scripts/tool-table.sh
          echo 1 > VERSION; git add .; git commit -qm 1; git tag latest; git clone -q . ../host
          echo 2 > VERSION; git commit -qam 2""", tmp_path)
    return tmp_path


def upgrade(repo, untested=0, ok=True):
    return sh(f"source {serve.ROOT}/scripts/tool-table.sh; update_source {untested}", repo, ok, TOOL_TABLE_DIR=str(repo / "host"))


def version(repo):
    return (repo / "host" / "VERSION").read_text().strip()


def test_only_tested_versions_are_installed(repo):
    assert "這次不安裝" in upgrade(repo) and version(repo) == "1"
    sh("git tag -f latest", repo / "source")
    assert "這次不安裝" not in upgrade(repo) and version(repo) == "2"
    sh("echo 3 > VERSION; git commit -qam 3; echo 4 > VERSION; git commit -qam 4; git tag -f latest HEAD~1", repo / "source")
    upgrade(repo)
    assert version(repo) == "3"


def test_a_server_ahead_of_the_tests_is_not_moved_back(repo):
    upgrade(repo, untested=1)
    assert version(repo) == "2"
    assert "已經是" in upgrade(repo) and version(repo) == "2"


def test_nothing_is_installed_without_a_tested_version(repo):
    sh("git tag -d latest", repo / "source")
    assert "--untested" in upgrade(repo, ok=False) and version(repo) == "1"
    shutil.rmtree(repo / "source")
    assert "無法連線" in upgrade(repo, ok=False) and version(repo) == "1"


@pytest.mark.skipif(not hasattr(os, "geteuid") or os.geteuid() != 0, reason="the installer asks for root")
def test_a_new_installation(repo):
    def boot(name, **env):
        return sh(f"bash {serve.ROOT}/scripts/bootstrap.sh", repo, TOOL_TABLE_REPO=str(repo / "source"), TOOL_TABLE_DIR=str(repo / name), **env)
    assert "installed 1" in boot("new") and "installed 1" in boot("new")
    assert "installed 2" in boot("branch", TOOL_TABLE_BRANCH="main")
    sh("git tag -f latest", repo / "source")
    assert "installed 2" in boot("new")


def test_what_the_page_says(repo):
    code = f"""
from pathlib import Path
from app import upgrade as u
u.APP_DIR = Path({str(repo / 'host')!r}); u.new_versions = lambda *a, **k: []
o = u.overview(True)
print(o['remote'], o['up_to_date'], bool(o['waiting']))
"""
    def page():
        r = subprocess.run([sys.executable, "-c", code], cwd=serve.ROOT, env=serve.environment(repo, True), capture_output=True, text=True, encoding="utf-8")
        assert not r.returncode, r.stderr
        return r.stdout.split()[-2:]
    assert page() == ["True", "True"]                  # newer things on main, not tested yet
    sh("git tag -f latest", repo / "source")
    assert page() == ["False", "False"]                # tested now: there is something to upgrade to
    upgrade(repo)
    assert page() == ["True", "False"]
