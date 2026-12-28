"""
Roles (server edition).

  superadmin    本機最高管理員      local break-glass account (installer): the admin panel + every board
  board_admin   看板總管理者 (RW)   every board, full rights (create / edit / delete / assign)
  board_viewer  看板總管理者 (RO)   every board in detail, read only; may comment
  dept_admin    部門看板管理者 (RW) boards of the managed departments, full rights
  dept_viewer   部門看板管理者 (RO) boards of the managed departments in detail, read only; may comment
  pm            PM                  every card of the chosen departments, or of the whole company, in projects or not:
                                    reads and comments, changes when the work is done and which project it belongs to
                                    (app/pm.py); nobody's supervisor. (Whoever runs one project only needs no level for
                                    it: they are named on the project.)
  user          使用者              own / assigned / @mentioned cards
  guest         訪客（未開通）      a new AD / Entra ID account: may sign in and see the public links, nothing
                                    else, until an administrator gives it a level (使用者 or above)

系統管理 (sys_admin) is not a level but an extra identity on top of one: any level except guest may
also be given it. It grants the admin panel only (settings, accounts, audit log, status, backups …) —
no board rights of its own: what such a person sees and may do on the board comes from their level.
So a 使用者 + 系統管理 runs the system but on the board sees just their own cards.

Read-only roles still work on their *own* cards like any user. A card belongs to the
departments of its creator and its assignees (AD "department"). Department managers and PMs look after
their own AD department unless the admin ticks other departments (scope_departments; for a PM also ["*"]:
the whole company).
"""
import json
from typing import List

ROLES = ("superadmin", "board_admin", "board_viewer", "dept_admin", "dept_viewer", "pm", "user", "guest")
ASSIGNABLE = ROLES[1:]
LABELS = {
    "superadmin": "本機最高管理員", "sysadmin": "系統管理", "board_admin": "看板總管理者（RW）",
    "board_viewer": "看板總管理者（RO）", "dept_admin": "部門看板管理者（RW）", "dept_viewer": "部門看板管理者（RO）",
    "pm": "PM", "user": "使用者", "guest": "訪客（未開通）",
}
NEW_ACCOUNT_ROLE = "guest"           # what an AD / Entra ID account gets the first time it is seen


def is_guest(user: dict) -> bool:
    return bool(user) and user.get("role") == "guest" and user.get("id") is not None
DEPT_ROLES = ("dept_admin", "dept_viewer", "pm")          # an account of these looks after departments (scope_departments)
EVERYWHERE = "*"                                          # in a PM's scope_departments: the whole company


SYS_ADMIN_LABEL = "系統管理"


def is_sysadmin(user: dict) -> bool:
    """May use the admin panel (portal content, settings, accounts, system): the local admin, or an account
    given 系統管理 (sys_admin) on top of its level — never a guest."""
    if user.get("role") == "superadmin" or user.get("id") is None or bool(user.get("local_admin")):
        return True
    return bool(user.get("sys_admin")) and user.get("role") not in ("guest", None)


def label(user: dict) -> str:
    """“使用者＋系統管理”: the level, plus 系統管理 when given."""
    base = LABELS.get(user.get("role"), user.get("role") or "")
    return base + ("＋" + SYS_ADMIN_LABEL if user.get("sys_admin") and user.get("role") not in ("superadmin", "guest") else "")


def scope_departments(user: dict) -> List[str]:
    raw = user.get("scope_departments")
    if isinstance(raw, str):
        try:
            raw = json.loads(raw)
        except ValueError:
            raw = None
    if isinstance(user.get("scope_expanded"), list):     # with the departments under them (auth.full_user, app/org.py)
        return user["scope_expanded"]
    depts = [d for d in (raw or []) if isinstance(d, str) and d.strip() and (d != EVERYWHERE or user.get("role") == "pm")]
    return depts or ([user["department"]] if user.get("department") else [])


def board_access(user: dict) -> dict:
    """{'view': all|dept|own, 'edit': all|dept|own, 'plan': all|dept|None, 'depts': [...], 'team': [...], 'team_view': bool,
    'team_edit': bool}. plan: the cards whose schedule and project a PM may change (app/pm.py).
    team = everyone below this person in the reporting line (app/team.py); on top of the role, a
    supervisor sees (team_view) and, with board_supervisor = rw, edits (team_edit) their team's cards."""
    role = user.get("role")
    if user.get("id") is None or role in ("superadmin", "board_admin"):
        acc = {"view": "all", "edit": "all", "depts": []}
    elif role == "board_viewer":
        acc = {"view": "all", "edit": "own", "depts": []}
    elif role == "dept_admin":
        acc = {"view": "dept", "edit": "dept", "depts": scope_departments(user)}
    elif role == "dept_viewer":
        acc = {"view": "dept", "edit": "own", "depts": scope_departments(user)}
    elif role == "pm":
        depts = scope_departments(user)
        reach = "all" if EVERYWHERE in depts else "dept"
        acc = {"view": reach, "edit": "own", "plan": reach, "depts": [] if reach == "all" else depts}
    else:
        acc = {"view": "own", "edit": "own", "depts": []}
    acc.setdefault("plan", None)
    mode = user.get("supervisor", "rw")
    team = [i for i in (user.get("team") or []) if isinstance(i, int)]
    acc["team"] = team if mode != "off" else []
    acc["team_view"] = bool(acc["team"])
    acc["team_edit"] = bool(acc["team"]) and mode == "rw"
    return acc
