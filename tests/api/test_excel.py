"""The Excel report goes out and comes back in. Both editions."""
import io

from conftest import day
from openpyxl import load_workbook


def send(me, data: bytes, apply=False, expect=200):
    return me.call("POST", "/api/tasks/import.xlsx", expect, files={"file": ("報告.xlsx", data)}, data={"apply": "true"} if apply else {}).json()


def export(me, card: int) -> bytes:
    return me.call("POST", "/api/tasks/export.xlsx", json={"ids": [card]}).content


def table(data: bytes):
    """(workbook, sheet, {column name: column number}, first row of the items) of the report."""
    wb = load_workbook(io.BytesIO(data))
    for ws in wb:
        for row in ws.iter_rows(min_row=1, max_row=15):
            names = {str(c.value).strip(): c.column for c in row if c.value}
            if "系統ID" in names:
                return wb, ws, names, row[0].row + 1
    raise AssertionError("no 系統ID column in the report")


def example(me, name):
    c = me.card(name, start_at=day(1), due_at=day(9))
    a = me.sub(c, name + "-甲", due_at=day(4), status="ongoing")
    me.sub(c, name + "-甲之一", parent=a)
    me.sub(c, name + "-乙", status="complete")
    return c


def test_an_unchanged_report_changes_nothing(me, name):
    counts = send(me, export(me, example(me, name)))["counts"]
    assert counts == {"unchanged": 4}


def test_an_edited_row_is_written(me, name):
    c = example(me, name)
    wb, ws, col, first = table(export(me, c))
    cell = next(x for r in ws.iter_rows(min_row=first) for x in r if name + "-乙" in str(x.value))
    cell.value = str(cell.value).replace("-乙", "-丙")
    out = io.BytesIO()
    wb.save(out)
    assert send(me, out.getvalue())["counts"] == {"unchanged": 3, "update": 1}
    assert name + "-乙" in {s["title"] for s in me.subs(c).values()}            # a preview writes nothing
    send(me, out.getvalue(), apply=True)
    assert {s["title"] for s in me.subs(c).values()} == {name + x for x in ("-甲", "-甲之一", "-丙")}


def test_rows_without_an_id_are_created(me, name):
    c = example(me, name)
    wb, ws, col, first = table(export(me, c))
    for r in range(first, ws.max_row + 1):
        ws.cell(r, col["系統ID"]).value = None
    out = io.BytesIO()
    wb.save(out)
    before = set(me.cards())
    assert send(me, out.getvalue())["counts"] == {"create": 4} and set(me.cards()) == before
    send(me, out.getvalue(), apply=True)
    new = set(me.cards()) - before
    assert len(new) == 1
    copy = new.pop()
    shape = lambda i: sorted((s["title"], s["status"], (s["due_at"] or "")[:10]) for s in me.subs(i).values())
    assert me.cards()[copy]["title"] == name and shape(copy) == shape(c)


def test_not_a_report(me):
    send(me, b"this is not a workbook", expect=400)
