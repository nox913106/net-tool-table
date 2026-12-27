"""賈維斯 (/api/aipm). No AI service answers here."""


def test_a_note_sent_again_is_one_comment(boss):
    """The note is kept as a comment before the AI is asked. When the AI does not answer, the page is told so, and sends it again without the comment."""
    card = boss.card("賈維斯專案", kind="project")
    note = {"text": "報價收到了", "card": card, "record": True}
    detail = boss.post(f"/api/aipm/{card}/chat", note, expect=400)["detail"]
    assert detail["recorded"] is True and detail["msg"]
    again = boss.post(f"/api/aipm/{card}/chat", {**note, "record": False}, expect=400)["detail"]
    assert again == detail["msg"]
    assert [c["body"] for c in boss.get(f"/api/tasks/{card}/comments")] == ["報價收到了"]
