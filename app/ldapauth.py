"""
Active Directory / LDAP sign-in and account directory.

authenticate(username, password) → dict(username, display_name, email, department) or None
search_directory(text)          → accounts matching a name (needs the read-only service account)
lookup(username)                → one account by login name (service account)
read_everybody()                → every person's account (AD 人員名冊, app/roster.py)

Settings come from the admin UI (sysconfig.ldap()); every function also takes an explicit
config so "test connection" can try settings that are not saved yet.

Two ways to verify a password:
  * search + bind  (TOOL_TABLE_LDAP_BIND_DN set): the service account finds the user's DN,
    then a second connection binds as that DN with the typed password
  * UPN bind       (TOOL_TABLE_LDAP_DOMAIN set): bind as user@domain, then read our own entry
Empty passwords are refused before LDAP is touched (an empty simple bind is an anonymous
bind and would "succeed").
"""
import logging
import re
import ssl
from typing import List, Optional

from . import sysconfig

log = logging.getLogger("tool_table.ldap")
USERNAME_RE = re.compile(r"^[A-Za-z0-9._\-]{1,64}$")


def _cfg(cfg=None):
    return cfg or sysconfig.ldap()


def enabled(cfg=None) -> bool:
    c = _cfg(cfg)
    return bool(c.enabled and c.url and c.base_dn and (c.bind_dn or c.domain))


def directory_enabled(cfg=None) -> bool:
    c = _cfg(cfg)
    return bool(c.enabled and c.url and c.base_dn and c.bind_dn)


def normalize(username: str) -> str:
    """'CORP\\alice', 'alice@corp.local', ' Alice ' → 'alice'"""
    u = (username or "").strip()
    if "\\" in u:
        u = u.split("\\", 1)[1]
    if "@" in u:
        u = u.split("@", 1)[0]
    return u.lower()


def _server(c):
    from ldap3 import Server, Tls
    tls = None
    if c.url.lower().startswith("ldaps://") or c.starttls:
        tls = Tls(validate=ssl.CERT_REQUIRED if c.tls_verify else ssl.CERT_NONE,
                  ca_certs_data=c.ca_pem.strip() or None)
    return Server(c.url, tls=tls, connect_timeout=int(c.timeout or 6), get_info=None)


def _connect(user: Optional[str], password: Optional[str], cfg=None):
    """Bound connection, or raises."""
    from ldap3 import Connection, SIMPLE
    c = _cfg(cfg)
    conn = Connection(_server(c), user=user, password=password, authentication=SIMPLE,
                      receive_timeout=int(c.timeout or 6), raise_exceptions=False, read_only=True)
    from ldap3.core.exceptions import LDAPException
    try:
        conn.open()
        if c.starttls and not conn.start_tls():
            raise ConnectionError("StartTLS failed")
        ok = conn.bind()
    except LDAPException as e:
        raise ConnectionError(f"無法連線到 {c.url}：{e}") from e
    if not ok:
        conn.unbind()
        raise PermissionError(conn.result.get("description") or "bind failed")
    return conn


def _attrs(c):
    attrs = [c.login_attr, c.name_attr, c.dept_attr, c.mail_attr, "cn"]
    if getattr(c, "sync_manager", False) and getattr(c, "manager_attr", ""):
        attrs.append(c.manager_attr)
    return attrs


def _first(entry, attr) -> str:
    try:
        v = entry[attr].value
    except Exception:
        return ""
    if isinstance(v, list):
        v = v[0] if v else ""
    return str(v or "").strip()


def ou_of(dn: str) -> str:
    """The OU an account sits in: CN=Kevin Lo,OU=ETD - SCADA,OU=ETD,DC=corp,DC=local → ETD - SCADA."""
    try:
        from ldap3.utils.dn import parse_dn
        for attr, value, _sep in parse_dn(dn or ""):
            if attr.upper() == "OU":
                return value.replace("\\,", ",").strip()
    except Exception:
        pass
    return ""


def _dept(entry, c) -> str:
    src = getattr(c, "dept_source", "attr") or "attr"
    attr = _first(entry, c.dept_attr)
    if src == "ou":
        return ou_of(entry.entry_dn)
    if src == "attr_ou":
        return attr or ou_of(entry.entry_dn)
    return attr


def _account(entry, c) -> dict:
    login = _first(entry, c.login_attr).lower()
    return {
        "username": login,
        "display_name": _first(entry, c.name_attr) or _first(entry, "cn") or login,
        "email": _first(entry, c.mail_attr),
        "department": _dept(entry, c),
        "ou": ou_of(entry.entry_dn),
        "dn": entry.entry_dn,
        "manager_dn": _first(entry, c.manager_attr) if getattr(c, "sync_manager", False) and getattr(c, "manager_attr", "") else "",
    }


def _user_filter(extra: str, c) -> str:
    return f"(&(objectClass=person){extra}{c.user_filter or ''})"


def _find(conn, username: str, c):
    from ldap3.utils.conv import escape_filter_chars
    flt = _user_filter(f"({c.login_attr}={escape_filter_chars(username)})", c)
    conn.search(c.base_dn, flt, attributes=_attrs(c), size_limit=2)
    return conn.entries[0] if len(conn.entries) == 1 else None


def authenticate(username: str, password: str, cfg=None) -> Optional[dict]:
    """Verify an AD / LDAP password. None = wrong user / password / not allowed."""
    c = _cfg(cfg)
    user = normalize(username)
    if not enabled(c) or not USERNAME_RE.match(user) or not password:
        return None
    try:
        if c.bind_dn:
            svc = _connect(c.bind_dn, c.bind_password, c)
            try:
                entry = _find(svc, user, c)
            finally:
                svc.unbind()
            if entry is None:
                return None
            info = _account(entry, c)
            try:
                _connect(info["dn"], password, c).unbind()
            except PermissionError:
                return None
            return info
        # Active Directory: bind with the user principal name, then read our own entry
        # (a full name@suffix typed in is used as it is: an account in another UPN suffix of the forest)
        raw = (username or "").strip()
        upn = raw if "@" in raw and USERNAME_RE.match(raw.split("@", 1)[0].lower()) else f"{user}@{c.domain}"
        try:
            conn = _connect(upn, password, c)
        except PermissionError:
            return None
        try:
            entry = _find(conn, user, c)
            return _account(entry, c) if entry is not None else None   # outside the allowed filter
        finally:
            conn.unbind()
    except PermissionError as e:                 # service account rejected
        log.error("LDAP service account bind failed: %s", e)
        raise ConnectionError("AD 服務帳號登入失敗：請檢查服務帳號 DN 與密碼") from e
    except ConnectionError:
        raise
    except Exception as e:                       # network / TLS / server errors
        log.error("LDAP error: %s", e)
        raise ConnectionError(f"無法連線到 AD：{e}") from e


def search_directory(text: str, limit: int = 15, cfg=None, raise_errors: bool = False) -> List[dict]:
    """Accounts whose login, name or mail contains `text` (service account required)."""
    c = _cfg(cfg)
    if not directory_enabled(c):
        return []
    from ldap3.utils.conv import escape_filter_chars
    t = escape_filter_chars((text or "").strip())
    if len(t) < 1:
        return []
    flt = _user_filter(f"(|({c.login_attr}=*{t}*)({c.name_attr}=*{t}*)({c.mail_attr}=*{t}*))", c)
    try:
        conn = _connect(c.bind_dn, c.bind_password, c)
        try:
            conn.search(c.base_dn, flt, attributes=_attrs(c), size_limit=limit)
            return [_account(e, c) for e in conn.entries if _first(e, c.login_attr)]
        finally:
            conn.unbind()
    except Exception as e:
        log.warning("LDAP directory search failed: %s", e)
        if raise_errors:
            raise ConnectionError(str(e)) from e
        return []


def search_mailbook(text: str, limit: int = 12, cfg=None) -> List[dict]:
    """Addresses for a mail: people, mail groups and contacts whose name, account or address contains `text`
    (service account required; only read). → {name, email, department, kind: user | group | contact}"""
    c = _cfg(cfg)
    if not directory_enabled(c):
        return []
    from ldap3.utils.conv import escape_filter_chars
    t = escape_filter_chars((text or "").strip())
    if not t:
        return []
    flt = (f"(&({c.mail_attr}=*)(|({c.name_attr}=*{t}*)(cn=*{t}*)({c.login_attr}=*{t}*)({c.mail_attr}=*{t}*))"
           f"(|(&(objectClass=person){c.user_filter or ''})(objectClass=group)(objectClass=contact)))")
    try:
        conn = _connect(c.bind_dn, c.bind_password, c)
        try:
            conn.search(c.base_dn, flt, attributes=[*_attrs(c), "objectClass"], size_limit=limit)
            out = []
            for e in conn.entries:
                a = _account(e, c)
                classes = {str(x).lower() for x in e.entry_attributes_as_dict.get("objectClass") or []}
                kind = "group" if "group" in classes else "contact" if "contact" in classes else "user"
                if a["email"]:
                    out.append({"name": a["display_name"] or a["email"], "email": a["email"], "department": a["department"] if kind == "user" else "", "kind": kind})
            return out
        finally:
            conn.unbind()
    except Exception as e:
        log.warning("LDAP address search failed: %s", e)
        return []


def lookup(username: str, cfg=None) -> Optional[dict]:
    c = _cfg(cfg)
    if not directory_enabled(c) or not USERNAME_RE.match(normalize(username)):
        return None
    try:
        conn = _connect(c.bind_dn, c.bind_password, c)
        try:
            entry = _find(conn, normalize(username), c)
            return _account(entry, c) if entry is not None else None
        finally:
            conn.unbind()
    except Exception as e:
        log.warning("LDAP lookup failed: %s", e)
        return None


def bind_name(username: str, cfg=None) -> str:
    """How a person's own account binds without a service account: name@UPN suffix (as at sign-in)."""
    c = _cfg(cfg)
    raw = (username or "").strip()
    if "\\" in raw or ("@" in raw and USERNAME_RE.match(raw.split("@", 1)[0].lower())):
        return raw
    return f"{normalize(raw)}@{c.domain}" if c.domain else raw


def lookup_many(usernames: List[str], cfg=None, bind: Optional[tuple] = None) -> Optional[dict]:
    """login → account for many accounts at once (one connection). None when AD cannot be reached.
    Also maps the DNs it saw to logins under the key "__dn__" (for the manager attribute).
    bind = (account, password): read with a person's own account instead of the service account (not kept);
    a wrong password raises PermissionError."""
    c = _cfg(cfg)
    if not (enabled(c) if bind else directory_enabled(c)):
        return None
    from ldap3.utils.conv import escape_filter_chars
    names = [normalize(u) for u in usernames if u and USERNAME_RE.match(normalize(u))]
    out: dict = {"__dn__": {}}
    try:
        conn = _connect(bind_name(bind[0], c), bind[1], c) if bind else _connect(c.bind_dn, c.bind_password, c)
        try:
            for i in range(0, len(names), 40):
                part = names[i:i + 40]
                flt = _user_filter("(|" + "".join(f"({c.login_attr}={escape_filter_chars(n)})" for n in part) + ")", c)
                conn.search(c.base_dn, flt, attributes=_attrs(c), size_limit=len(part) * 2)
                for e in conn.entries:
                    a = _account(e, c)
                    if a["username"]:
                        out[a["username"]] = a
                        out["__dn__"][a["dn"].lower()] = a["username"]
            wanted = {a["manager_dn"] for k, a in out.items() if k != "__dn__" and a.get("manager_dn")}
            from ldap3 import BASE
            for dn in wanted - set(out["__dn__"]):
                if dn.lower() in out["__dn__"]:
                    continue
                conn.search(dn, "(objectClass=*)", search_scope=BASE, attributes=[c.login_attr])
                if conn.entries:
                    out["__dn__"][dn.lower()] = _first(conn.entries[0], c.login_attr).lower()
        finally:
            conn.unbind()
    except PermissionError:
        if bind:
            raise
        log.warning("LDAP directory refresh: service account rejected")
        return None
    except Exception as e:
        log.warning("LDAP directory refresh failed: %s", e)
        return None
    return out


PAGE, MOST = 500, 20000                   # AD answers at most 1000 at a time; more people than MOST are not read
PAGED = "1.2.840.113556.1.4.319"


def _switched_off(entry) -> bool:
    """Disabled in AD: bit 2 of userAccountControl (other directories have no such attribute)."""
    try:
        return bool(int(_first(entry, "userAccountControl") or 0) & 2)
    except ValueError:
        return False


def read_everybody(cfg=None, bind: Optional[tuple] = None) -> dict:
    """Every person's account within the base DN and the allowed filter, page by page. Only read.
    → {people: [account + {off: disabled in AD, manager: login}], more: there are more than MOST, odd: accounts whose
    name cannot sign in here}. bind: as with lookup_many. A refused account raises PermissionError, anything else ConnectionError."""
    c = _cfg(cfg)
    if not (enabled(c) if bind else directory_enabled(c)):
        raise ConnectionError("尚未設定 AD 連線")
    # in AD a computer is a person too; contacts have no account name
    computers = "(!(objectClass=computer))" if c.login_attr.lower() == "samaccountname" else ""
    flt = _user_filter(f"({c.login_attr}=*){computers}", c)
    people, by_dn, odd, more, cookie = [], {}, 0, False, None
    conn = _connect(bind_name(bind[0], c), bind[1], c) if bind else _connect(c.bind_dn, c.bind_password, c)
    try:
        while True:
            conn.search(c.base_dn, flt, attributes=[*_attrs(c), "userAccountControl"], paged_size=PAGE, paged_cookie=cookie)
            res = conn.result or {}
            for e in conn.entries:
                a = _account(e, c)
                if a["username"]:
                    by_dn[a["dn"].lower()] = a["username"]
                if not USERNAME_RE.match(a["username"]):
                    odd += 1
                    continue
                people.append({**a, "off": _switched_off(e)})
            if res.get("result") == 4:                    # a server that hands out only so many
                more = True
                break
            if res.get("result") != 0:
                raise ConnectionError(f"AD 沒有提供人員清單：{res.get('description') or res.get('message') or '—'}")
            cookie = (((res.get("controls") or {}).get(PAGED) or {}).get("value") or {}).get("cookie")
            if not cookie:
                break
            if len(people) >= MOST:
                more = True
                break
    except ConnectionError:
        raise
    except Exception as e:                                # network / time-out / protocol
        log.warning("LDAP: reading everybody failed: %s", e)
        raise ConnectionError(f"無法連線到 AD：{e}") from e
    finally:
        conn.unbind()
    for a in people:
        a["manager"] = by_dn.get(a["manager_dn"].lower(), "") if a["manager_dn"] else ""
    return {"people": people, "more": more, "odd": odd}


def login_of_dn(dn: str, cfg=None) -> Optional[str]:
    """Login name of the account at `dn` (used for AD's manager attribute; needs the service account)."""
    c = _cfg(cfg)
    if not dn or not directory_enabled(c):
        return None
    from ldap3 import BASE
    try:
        conn = _connect(c.bind_dn, c.bind_password, c)
        try:
            conn.search(dn, "(objectClass=*)", search_scope=BASE, attributes=[c.login_attr])
            return _first(conn.entries[0], c.login_attr).lower() if conn.entries else None
        finally:
            conn.unbind()
    except Exception as e:
        log.warning("LDAP manager lookup failed for %s: %s", dn, e)
        return None
