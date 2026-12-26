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


def test_the_vue_pages_can_be_switched_off(boss, amy):
    """One switch for everybody: each page asks for it when it starts."""
    assert amy.get("/api/profile")["vue_pages"] is True
    boss.put("/api/settings", {"values": {"vue_pages": False}})
    try:
        assert amy.get("/api/profile")["vue_pages"] is False
    finally:
        boss.put("/api/settings", {"values": {"vue_pages": True}})
    assert amy.get("/api/profile")["vue_pages"] is True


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


def test_an_ai_service(boss):
    p = boss.post("/api/ai/providers", {"values": {"name": "測試服務", "kind": "openai", "location": "onprem", "base_url": "http://127.0.0.1:9", "model": "none"}})
    assert p["blocked"] is not None and "api_key_enc" not in p
    assert [x["name"] for x in boss.get("/api/ai")["providers"]] == ["測試服務"]
    was = boss.get("/api/ai")["settings"]["enabled"]
    boss.put("/api/ai/settings", {"enabled": True})
    try:
        boss.get("/api/aipm-my")
        boss.get(f"/api/aipm/{boss.card('AI 專案', kind='project')}")
        boss.get("/api/system/status")
    finally:
        boss.put("/api/ai/settings", {"enabled": was})
    boss.call("DELETE", f"/api/ai/providers/{p['id']}")


def test_a_check_of_the_system(boss):
    assert boss.get("/api/system/status")["items"]
