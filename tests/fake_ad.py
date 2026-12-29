"""A small directory server that answers like Active Directory, for the tests: sign-in by name@domain or DN, and paged
searches. Only what the app asks for. It speaks the real protocol, so app/ldapauth.py is tested as it is.

    ad = FakeAD(people); ad.port; ad.people[…] can be changed while it runs; ad.close()

Like AD it hands out at most 1000 entries at a time, calls a computer a person too, and says in bit 2 of
userAccountControl that an account is disabled. The names are made up."""
import socketserver
import threading

PAGED = "1.2.840.113556.1.4.319"
MOST = 1000                                        # MaxPageSize
BASE = "DC=ipms,DC=example,DC=com"


# ---- BER, as far as LDAP needs it: (tag, children) when the tag is a constructed one, else (tag, bytes)
def _read(buf, at=0):
    """One value and where the next starts; IndexError when it is not all there yet."""
    tag, n, at = buf[at], buf[at + 1], at + 2
    if n & 0x80:
        k = n & 0x7F
        n, at = int.from_bytes(buf[at:at + k], "big"), at + k
    if at + n > len(buf):
        raise IndexError
    if not tag & 0x20:
        return (tag, buf[at:at + n]), at + n
    out, end = [], at + n
    while at < end:
        x, at = _read(buf, at)
        out.append(x)
    return (tag, out), end


def _tlv(tag, *parts) -> bytes:
    body = b"".join(parts)
    n = len(body)
    size = bytes([n]) if n < 128 else (lambda b: bytes([0x80 | len(b)]) + b)(n.to_bytes((n.bit_length() + 7) // 8, "big"))
    return bytes([tag]) + size + body


def _text(s, tag=4) -> bytes:
    return _tlv(tag, s if isinstance(s, bytes) else s.encode())


def _number(n, tag=2) -> bytes:
    return _tlv(tag, n.to_bytes(n.bit_length() // 8 + 1, "big"))


def entry(login, name, dept="", ou="Staff", manager="", off=False, mail=None, **more) -> dict:
    """One account as AD stores it. manager: the login of 上級."""
    return {"login": login, "dn": f"CN={name},OU={ou},{BASE}", "manager_login": manager, "attrs": {
        "objectClass": ["top", "person", "organizationalPerson", "user"], "sAMAccountName": login, "displayName": name, "cn": name,
        **({"department": dept} if dept else {}), "mail": f"{login}@example.com" if mail is None else mail, "userAccountControl": str(514 if off else 512), **more}}


def computer(name) -> dict:
    e = entry(name + "$", name, ou="Computers", mail="")
    e["attrs"]["objectClass"] = [*e["attrs"]["objectClass"], "computer"]
    return e


def _values(e, attr):
    for k, v in e["attrs"].items():
        if k.lower() == attr.lower():
            return [str(x) for x in (v if isinstance(v, list) else [v]) if x != ""]
    return []


def _matches(flt, e) -> bool:
    kind, x = flt[0] & 0x1F, flt[1]                                     # the number of the choice in RFC 4511's Filter
    if kind == 0:
        return all(_matches(f, e) for f in x)
    if kind == 1:
        return any(_matches(f, e) for f in x)
    if kind == 2:
        return not _matches(x[0], e)
    if kind == 7:                                                       # (attribute=*)
        return x.lower() == b"objectclass" or bool(_values(e, x.decode()))
    values = [v.lower() for v in _values(e, x[0][1].decode())]
    if kind == 3:                                                       # (attribute=value)
        return x[1][1].decode().lower() in values
    if kind == 4:                                                       # (attribute=a*b*c)
        for v in values:
            at, ok = 0, True
            for tag, part in x[1][1]:
                part = part.decode().lower()
                i = v.find(part, at)
                ok = ok and i >= 0 and (tag != 0x80 or i == 0) and (tag != 0x82 or v.endswith(part))
                at = i + len(part)
            if ok:
                return True
        return False
    raise ValueError(f"filter {kind}")


class FakeAD:
    def __init__(self, people, password="Right-password-1", domain="ipms.example.com"):
        self.people, self.password, self.domain = {p["login"]: p for p in people}, password, domain
        self.binds, self.searches, self.refuse = [], 0, None           # refuse: a result code for every search
        ad = self

        class Handler(socketserver.BaseRequestHandler):
            def handle(self):
                buf, self.bound = b"", False
                while True:
                    try:
                        msg, end = _read(buf)
                    except IndexError:
                        try:
                            more = self.request.recv(65536)
                        except OSError:
                            return
                        if not more:
                            return
                        buf += more
                        continue
                    buf = buf[end:]
                    if not ad._answer(self, msg[1]):
                        return

        class Server(socketserver.ThreadingTCPServer):
            allow_reuse_address, daemon_threads = True, True

        self.server = Server(("127.0.0.1", 0), Handler)
        self.port = self.server.server_address[1]
        threading.Thread(target=self.server.serve_forever, daemon=True).start()

    def close(self):
        self.server.shutdown()
        self.server.server_close()

    def settings(self, **more) -> dict:
        """What 後台「AD 驗證」 is given to use this server (without a service account)."""
        return {"enabled": True, "url": f"ldap://127.0.0.1:{self.port}", "base_dn": BASE, "domain": self.domain, "timeout": 5, "refresh_minutes": 0, **more}

    # ---- answers
    def _answer(self, conn, msg) -> bool:
        op, body = msg[1]
        if op == 0x60:                                                  # bind
            who = body[1][1].decode()
            ok = body[2][1].decode() == self.password and self._knows(who)
            self.binds.append((who, ok))
            conn.bound = ok
            self._send(conn, msg, 0x61, _number(0 if ok else 49, 10), _text(""), _text(""))
            return True
        if op == 0x63:
            self.searches += 1
            self._search(conn, msg, [x[1] for x in body[:6]], body[6], [x[1].decode() for x in body[7][1]])
            return True
        return False                                                    # unbind, or something this does not know

    def _knows(self, who: str) -> bool:
        on = [p for p in self.people.values() if _values(p, "userAccountControl") == ["512"]]
        return who.lower() in {f"{p['login']}@{self.domain}".lower() for p in on} | {p["dn"].lower() for p in on}

    def _search(self, conn, msg, head, flt, want):
        base, scope, size = head[0].decode().lower(), int.from_bytes(head[1], "big"), int.from_bytes(head[3], "big")
        code, found, controls = 0, [], b""
        if self.refuse or not conn.bound:
            code = self.refuse or 1                                     # AD: operationsError without a bind
        else:
            found = [p for p in list(self.people.values()) if (p["dn"].lower() == base if scope == 0 else p["dn"].lower().endswith(base)) and _matches(flt, p)]
        for control in msg[2][1] if len(msg) > 2 else []:
            if control[1][0][1].decode() == PAGED:
                (_, (asked, cookie)), _ = _read(control[1][-1][1])
                start, page = int(cookie[1] or b"0"), min(int.from_bytes(asked[1], "big") or MOST, MOST)
                rest = str(start + page) if len(found) > start + page else ""
                found = found[start:start + page]
                controls = _tlv(0xA0, _tlv(0x30, _text(PAGED), _text(_tlv(0x30, _number(0), _text(rest)))))
        most = min(size or MOST, MOST)
        if len(found) > most:
            found, code = found[:most], 4                               # sizeLimitExceeded
        for p in found:
            boss, attrs = self.people.get(p["manager_login"]), []
            for name in want:
                values = ([boss["dn"]] if boss else []) if name.lower() == "manager" else _values(p, name)
                if values:
                    attrs.append(_tlv(0x30, _text(name), _tlv(0x31, *[_text(v) for v in values])))
            self._send(conn, msg, 0x64, _text(p["dn"]), _tlv(0x30, *attrs))
        self._send(conn, msg, 0x65, _number(code, 10), _text(""), _text(""), controls=controls)

    @staticmethod
    def _send(conn, msg, op, *parts, controls=b""):
        conn.request.sendall(_tlv(0x30, _tlv(2, msg[0][1]), _tlv(op, *parts), controls))
