"""Administration settings: each page can save back what it shows, and the change is kept."""
import pytest

PAGES = ["/api/system/security", "/api/system/backup", "/api/system/teams"]


@pytest.mark.parametrize("path", PAGES)
def test_saving_what_the_page_shows(boss, path):
    shown = boss.get(path)
    boss.put(path, shown)
    after = boss.get(path)
    assert {k: after[k] for k in shown if not k.startswith("last")} == {k: v for k, v in shown.items() if not k.startswith("last")}


def test_a_changed_setting_is_kept(boss):
    was = boss.get("/api/system/security")
    boss.put("/api/system/security", {**was, "session_hours": was["session_hours"] + 1})
    try:
        assert boss.get("/api/system/security")["session_hours"] == was["session_hours"] + 1
    finally:
        boss.put("/api/system/security", was)


def test_only_an_administrator_saves(amy, boss):
    for path in PAGES:
        amy.put(path, boss.get(path), expect=403)
    amy.put("/api/ai/settings", {"temperature": 0.5}, expect=403)


def test_ai_settings(boss):
    boss.put("/api/ai/settings", {"temperature": 0.5})
    assert boss.get("/api/ai")["settings"]["temperature"] == 0.5


def test_how_long_the_audit_log_is_kept(boss):
    boss.put("/api/system/audit/retention", {"days": 400})
    assert boss.get("/api/system/audit")["keep"] == 400


def test_a_check_of_the_system(boss):
    assert boss.get("/api/system/status")["items"]
