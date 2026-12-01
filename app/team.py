"""
Reporting lines (上級 / 下級).

users.manager_id points at a person's 上級 — read from AD's "manager" attribute when they sign in
(sysconfig.Ldap.sync_manager), or set by an admin in 帳號管理 (manager_source = 'manual', which AD
then leaves alone). A supervisor's team is everyone below them, any number of levels down.
Depending on the board_supervisor setting the team's cards are theirs to edit (rw), to view and
comment on (ro), or not shared (off) — see roles.board_access and routes/tasks._scope_sql.
"""
from typing import Dict, List, Optional

MAX_DEPTH = 15


async def team_ids(db, uid) -> List[int]:
    """Everyone below uid (direct and indirect reports, 兼任 people of the departments they lead, and the
    department below while they are 代理主管), uid itself excluded. A switched-off account in between is passed
    through: the people under a manager who left stay with the manager above (app/org.py)."""
    if uid is None:
        return []
    from . import org
    return org.below(await org.graph(db), uid)


async def chain_up(db, uid) -> List[int]:
    """uid's 上級, their 上級, … (nearest first)."""
    if uid is None:
        return []
    from . import org
    return org.above(await org.graph(db), uid)


async def would_cycle(db, uid: int, manager_id: Optional[int]) -> bool:
    """Setting uid's 上級 to manager_id would put uid above itself."""
    if manager_id is None:
        return False
    return manager_id == uid or manager_id in await team_ids(db, uid)


async def relations(db, uid) -> Dict[int, str]:
    """user id → 上級 / 下級 / 同級 as seen from uid (for the @ list)."""
    if uid is None:
        return {}
    rel: Dict[int, str] = {}
    up = await chain_up(db, uid)
    for i in up:
        rel[i] = "上級"
    for i in await team_ids(db, uid):
        rel.setdefault(i, "下級")
    if up:
        cur = await db.execute("SELECT id FROM users WHERE manager_id = ? AND id != ? AND active = 1", (up[0], uid))
        for r in await cur.fetchall():
            rel.setdefault(r[0], "同級")
    return rel
