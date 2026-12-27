"""A card dropped on the board stands where it was dropped, for everyone, and nothing else about the other cards changes."""
import random
import time

import pytest
from conftest import day
from test_sync import linked, until  # noqa: F401  (linked: a server and two copies)


def column(client, status="ongoing", only=None):
    """The titles of a column as this person sees it (of the cards in `only`: the tests share one board)."""
    rows = [t for t in client.cards().values() if t["status"] == status and (only is None or t["title"] in only)]
    return [t["title"] for t in sorted(rows, key=lambda t: (t["sort_order"], t["id"]))]


def drop(client, card, before=None, status="ongoing"):
    """As the page does it: the column as this person sees it, the card before that one (None: at the end)."""
    ids = [t["id"] for t in sorted(client.cards().values(), key=lambda t: (t["sort_order"], t["id"])) if t["status"] == status and t["id"] != card]
    ids.insert(len(ids) if before is None else ids.index(before), card)
    return client.post("/api/tasks/reorder", {"status": status, "ids": ids, "moved": card})


def for_amy(boss, title, **fields):
    """A card amy may read (she has one of its subtasks), but not edit."""
    c = boss.card(title, **fields)
    boss.set_sub(c, boss.sub(c), assignee="amy", status="ongoing")
    return c


def test_a_card_goes_where_it_is_dropped(me, name):
    a, b, c, d = (me.card(name + x) for x in "ABCD")
    mine = {name + x for x in "ABCD"}
    drop(me, d, a)
    assert column(me, only=mine) == [name + x for x in "DABC"]
    drop(me, d, c)
    assert column(me, only=mine) == [name + x for x in "ABDC"]
    drop(me, a)
    assert column(me, only=mine) == [name + x for x in "BDCA"]
    e = me.card(name + "E", status="pending")
    drop(me, e, c)
    assert column(me, only=mine | {name + "E"}) == [name + x for x in "BDECA"]
    assert me.cards()[e]["status"] == "ongoing"


def test_only_the_dropped_card_changes(me, name):
    cards = {x: me.card(name + x) for x in "ABC"}
    new = me.card(name + "X", status="new")
    log = lambda c: me.get(f"/api/tasks/{c}/activity")["items"]                          # noqa: E731
    before, logged = me.cards(), {c: log(c) for c in cards.values()}
    drop(me, new, cards["B"])
    after = me.cards()
    for c in cards.values():
        assert {k: v for k, v in after[c].items() if k != "sort_order"} == {k: v for k, v in before[c].items() if k != "sort_order"}
        assert log(c) == logged[c]
    assert after[cards["A"]]["sort_order"] == before[cards["A"]]["sort_order"]             # above it: not even the number


def test_the_answer_has_the_numbers_as_they_are_kept(me, name):
    a, b = me.card(name + "A"), me.card(name + "B")
    got = dict(drop(me, b, a)["order"])
    now = me.cards()
    assert got == {i: t["sort_order"] for i, t in now.items() if t["status"] == "ongoing" and not t["history"]}
    assert got[b] < got[a]


def test_a_place_among_cards_one_may_only_read(server, name):
    """amy sees A and B but cannot edit them; H she does not see at all."""
    boss, amy = server.user("boss"), server.user("amy")
    a, _, b = for_amy(boss, name + "A"), boss.card(name + "H"), for_amy(boss, name + "B")
    x = amy.card(name + "X", status="new")
    all_of_it, hers = {name + t for t in "AHBX"}, {name + t for t in "ABX"}
    drop(amy, x, b)
    assert column(amy, only=hers) == [name + t for t in "AXB"]
    assert column(boss, only=all_of_it) == [name + t for t in "AHXB"]
    drop(amy, x, a)
    assert column(amy, only=hers) == [name + t for t in "XAB"]
    assert column(boss, only=all_of_it) == [name + t for t in "XAHB"]
    amy.post("/api/tasks/reorder", {"status": "pending", "ids": [a], "moved": a}, expect=403)
    assert boss.cards()[a]["status"] == "ongoing"
    assert {i for i, _ in drop(amy, x)["order"]} <= set(amy.cards())                         # no word about H


def test_a_recurring_card_dropped_on_complete_makes_the_next_one(me, name):
    c = me.card(name + "每週", status="recurring", repeat="weekly", due_at=day(1))
    done = me.card(name + "做完的", status="complete")
    got = drop(me, c, done, "complete")
    assert len(got["created"]) == 1
    assert column(me, "complete", {name + "每週", name + "做完的"}) == [name + "每週", name + "做完的"]
    assert column(me, "recurring", {name + "每週"}) == [name + "每週"]


def test_a_page_from_before_the_upgrade(me, name):
    """It sends the column only: all of it is numbered, as ever."""
    a, b = me.card(name + "A"), me.card(name + "B")
    me.post("/api/tasks/reorder", {"status": "ongoing", "ids": [b, a]})
    assert [me.cards()[i]["sort_order"] for i in (b, a)] == [0, 1]


@pytest.mark.parametrize("seed", [1, 2, 3])
def test_dropped_on_a_copy_out_of_reach(linked, name, seed):  # noqa: F811
    """amy's copy knows some of the cards, and she may edit some of those. Whatever she does there while the server is out of
    reach: it then has her order, everyone else's cards among themselves as they were, and nothing was refused."""
    server, _, copy = linked
    boss, rnd = server.user("boss"), random.Random(seed)
    kinds = dict(zip([name + f"{n:02}" for n in range(14)], rnd.sample(["hers"] * 5 + ["read"] * 5 + ["unseen"] * 4, 14)))
    for title, kind in kinds.items():
        if kind == "read":
            for_amy(boss, title)
        else:
            boss.card(title, **({"assignees": ["amy"]} if kind == "hers" else {}))
    hers, seen = [t for t, k in kinds.items() if k == "hers"], {t for t, k in kinds.items() if k != "unseen"}
    others = [t for t in column(boss, only=set(kinds)) if t not in hers]
    until(lambda: all(copy.find(t) for t in seen), "the copy has the cards")
    log = len(copy.me.get("/api/sync/client/log"))
    with server.away():
        for _ in range(8):
            shown = [t for t in column(copy.me, only=seen)]
            t = rnd.choice(hers)
            to = rnd.choice([*(x for x in shown if x != t), None])
            drop(copy.me, copy.find(t)["id"], to and copy.find(to)["id"])
            shown.remove(t)
            shown.insert(shown.index(to) if to else len(shown), t)
            assert column(copy.me, only=seen) == shown
        want = column(copy.me, only=seen)
        assert [t for t in want if t not in hers] == [t for t in others if t in seen]
    copy.sync()
    until(lambda: column(server.user("amy"), only=seen) == want, "the server has her order")
    assert [t for t in column(boss, only=set(kinds)) if t not in hers] == others
    time.sleep(1.5)
    copy.sync()
    assert column(copy.me, only=seen) == want
    assert [e for e in copy.me.get("/api/sync/client/log")[log:] if e["kind"] in ("refused", "conflict", "deleted")] == []
    until(lambda: [copy.find(t)["sort_order"] for t in seen] == [next(c for c in boss.cards().values() if c["title"] == t)["sort_order"] for t in seen], "both have the same numbers")


@pytest.mark.parametrize("drops", [False, True])
def test_work_done_and_opened_again_on_a_copy_is_no_drop(linked, name, drops):  # noqa: F811
    """amy finishes her subtask of R out of reach and opens it again: on her copy R is then the last of the column.
    She did not put it there, so on the server nothing moves but the card she drops (X)."""
    server, _, copy = linked
    boss, amy = server.user("boss"), server.user("amy")
    r = for_amy(boss, name + "R")
    for x in "ASBX":
        boss.card(name + x, **({} if x == "S" else {"assignees": ["amy"]}))
    everything = {name + x for x in "RASBX"}
    assert column(boss, only=everything) == [name + x for x in "RASBX"]
    until(lambda: all(copy.find(name + x) for x in "RABX"), "the copy has the cards")
    with server.away():
        here = copy.find(name + "R")["id"]
        sub = next(iter(copy.me.subs(here)))
        copy.me.set_sub(here, sub, status="complete")
        copy.me.set_sub(here, sub, status="ongoing")
        assert column(copy.me, only=everything)[-1] == name + "R"
        if drops:
            drop(copy.me, copy.find(name + "X")["id"], copy.find(name + "B")["id"])
    copy.sync()
    until(lambda: all(t["status"] == "ongoing" for t in amy.subs(r).values()) and not copy.me.get("/api/sync/client")["pending"], "all of it is sent")
    now, x = column(boss, only=everything), name + "X"
    if drops:                                            # (S, which she cannot see, may be on either side of it)
        assert [t for t in now if t != name + "S"] == [name + x for x in "RAXB"]
        assert [t for t in now if t != x] == [name + x for x in "RASB"]
    else:
        assert now == [name + x for x in "RASBX"]
    copy.sync()
    until(lambda: column(copy.me, only=everything) == [t for t in now if t != name + "S"], "the copy has the server's order")
