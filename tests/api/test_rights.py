"""Who sees and changes what (server edition)."""
import io

from openpyxl import load_workbook


def words(data: bytes) -> str:
    return "\n".join(str(v) for ws in load_workbook(io.BytesIO(data)) for r in ws.iter_rows(values_only=True) for v in r if v is not None)


def test_a_card_is_not_seen_by_others(boss, eve, name):
    c = boss.card(name)
    assert c not in eve.cards() and name not in str(eve.get("/api/tasks/search", params={"q": name}))
    eve.get(f"/api/tasks/{c}/comments", expect=404)
    eve.put(f"/api/tasks/{c}", {"title": "x"}, expect=404)
    eve.call("DELETE", f"/api/tasks/{c}", expect=404)
    assert boss.cards()[c]["title"] == name


def test_the_person_of_one_subtask(boss, ben, name):
    """Changes the status of their own item; not its planned dates, not another item, not the card."""
    c = boss.card(name)
    mine, other = boss.sub(c, "乙的", assignee="ben"), boss.sub(c, "別人的")
    assert c in ben.cards()
    ben.set_sub(c, mine, status="ongoing")
    assert boss.subs(c)[mine]["status"] == "ongoing"
    ben.set_sub(c, mine, base_due="2030-01-01", expect=403)
    ben.set_sub(c, other, status="complete", expect=403)
    ben.put(f"/api/tasks/{c}", {"title": "x"}, expect=403)
    ben.post(f"/api/tasks/{c}/baseline", expect=403)
    kept = boss.subs(c)
    assert kept[mine]["base_due"] is None and kept[other]["status"] == "new" and boss.cards()[c]["title"] == name


def test_a_project_name_is_not_told(boss, ben, name):
    """A card shared with someone who may not open its project: the project's name shows nowhere, not in Excel either."""
    secret = "機密專案-" + name
    p = boss.card(secret, kind="project")
    c = boss.card(name, project_id=p, assignees=["ben"])
    assert c in ben.cards() and p not in ben.cards()
    for path in ("/api/tasks", "/api/tasks/gantt", "/api/tasks/projects/analysis", f"/api/tasks/{c}", f"/api/tasks/{c}/activity"):
        assert secret not in ben.call("GET", path).text, path
    for fmt in ("xlsx", "gantt"):
        mine = words(ben.call("POST", "/api/tasks/export.xlsx", json={"ids": [c], "format": fmt}).content)
        assert name in mine and secret not in mine
    assert secret in words(boss.call("POST", "/api/tasks/export.xlsx", json={"ids": [c]}).content)
