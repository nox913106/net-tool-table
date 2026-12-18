"""
Standalone copy: is this computer on the office network (lan), on a VPN (vpn), or can it not tell (unknown)?

The attachment speed 「自動」 (app/syncfiles.py) has no cap on the office network and stays at 2 MB/s over a VPN
or when it cannot tell. Two sources, the first that knows wins:

  1. The server (authoritative when IT configured it): 後台 → HTTPS 憑證 → 單機版：內網／VPN 網段. The server compares
     the address the copy comes from with those lists and says net: "lan" | "vpn" in each pull answer (no extra
     request); with no list matching it says nothing, and an older server never does.
  2. This computer, no setting needed: the local address the system would use to reach the server (a UDP socket
     connect sends no packet), then the network adapter holding that address. A VPN adapter (PPP / tunnel type, or a
     known VPN driver: FortiClient, GlobalProtect, AnyConnect, WireGuard, OpenVPN …) → vpn. Any other adapter → lan,
     but only when the server's address is a private one (10.x, 172.16–31.x, 192.168.x, fc00::/7, link-local):
     a server reached over a public address may be across the internet → unknown. Anything that fails → unknown.

Windows reads the adapters with GetAdaptersAddresses (iphlpapi, ctypes; no window, no PowerShell / ipconfig);
Linux and macOS (development) read interface addresses and go by the interface name (tun*, wg*, ppp*, utun* …).
judge() takes a plain adapter list, so it can be tested without any of that.
"""
import ipaddress
import re
import socket
import sys
import time
import urllib.parse
from typing import Optional

TTL = 60.0                         # a judgment is reused this long (the source address is still checked each time)
PPP, TUNNEL = 23, 131              # IfType of a dial-up / PPP adapter (Windows' own VPN) and of a tunnel
VPN_WORDS = re.compile(r"fortinet|forticlient|fortissl|pangp|globalprotect|anyconnect|cisco|juniper|pulse|wireguard|wintun"
                       r"|tap-windows|openvpn|sonicwall|check ?point|zscaler|vpn", re.I)
VPN_NAMES = re.compile(r"^(tun|tap|ppp|wg|utun|fortissl|vpn)", re.I)

# a server at one of these may be the office's own; anywhere else it may be across the internet (no 不限速 there)
INTERNAL = [ipaddress.ip_network(n) for n in ("10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16", "169.254.0.0/16", "fc00::/7", "fe80::/10")]
_state = {"host": None, "server_ip": None, "source": None, "local": "unknown", "why": "", "at": 0.0,
          "server": None, "server_source": None}


# ------------------------------------------------------------------ the judgment (pure: tested with made-up adapters)
def _ip(text):
    try:
        return ipaddress.ip_address(str(text).split("%", 1)[0])
    except ValueError:
        return None


def _plain(a):
    """An IPv4 address written as IPv6 (::ffff:10.1.2.3) is that IPv4 address."""
    return a.ipv4_mapped if a is not None and a.version == 6 and a.ipv4_mapped else a


def is_vpn_adapter(adapter: dict) -> bool:
    if adapter.get("iftype") in (PPP, TUNNEL):
        return True
    for k in ("description", "friendly"):
        if VPN_WORDS.search(str(adapter.get(k) or "")):
            return True
    return bool(VPN_NAMES.match(str(adapter.get("name") or "")))


def judge(server_ip, source_ip, adapters) -> tuple:
    """→ (kind, why). server_ip: the server's address; source_ip: this computer's address towards it;
    adapters: [{name, friendly, description, iftype, addresses: [ip text]}] or None (could not be read)."""
    srv, src = _plain(_ip(server_ip)), _plain(_ip(source_ip))
    if srv is None:
        return "unknown", "no server address"
    if srv.is_loopback:
        return "lan", "server on this computer"
    if src is None:
        return "unknown", "no source address"
    if not adapters:
        return "unknown", "adapters not readable"
    held = None
    for a in adapters:
        if any(_plain(_ip(x)) == src for x in a.get("addresses") or ()):
            held = a
            break
    if held is None:
        return "unknown", "source address on no adapter"
    label = held.get("friendly") or held.get("description") or held.get("name") or "?"
    if is_vpn_adapter(held):
        return "vpn", f"VPN adapter: {label}"
    if not any(srv in n for n in INTERNAL if n.version == srv.version):
        return "unknown", "server address is not private"
    return "lan", f"adapter: {label}"


# ------------------------------------------------------------------ this computer
def _source(server_ip: str, port: int) -> Optional[str]:
    a = _ip(server_ip)
    if a is None:
        return None
    s = socket.socket(socket.AF_INET6 if a.version == 6 else socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.connect((str(a), port or 443))              # UDP: picks the route and the source address, sends nothing
        return s.getsockname()[0]
    finally:
        s.close()


def _resolve(host: str, port: int) -> Optional[str]:
    for *_, sa in socket.getaddrinfo(host, port or 443, 0, socket.SOCK_STREAM):
        return sa[0]                                  # the first address: the one urllib tries first
    return None


def _target(server: str):
    p = urllib.parse.urlparse(server or "")
    return p.hostname, p.port or (443 if p.scheme == "https" else 80)


# Windows: GetAdaptersAddresses. Kept apart and defensive: any surprise → no list → unknown.
def _win_types():
    import ctypes
    U32 = ctypes.c_uint32

    class SOCKET_ADDRESS(ctypes.Structure):
        _fields_ = [("lpSockaddr", ctypes.c_void_p), ("iSockaddrLength", ctypes.c_int)]

    class UNICAST(ctypes.Structure):
        pass
    UNICAST._fields_ = [("Length", U32), ("Flags", U32), ("Next", ctypes.POINTER(UNICAST)), ("Address", SOCKET_ADDRESS)]

    class ADAPTER(ctypes.Structure):
        pass
    ADAPTER._fields_ = [("Length", U32), ("IfIndex", U32), ("Next", ctypes.POINTER(ADAPTER)), ("AdapterName", ctypes.c_char_p),
                        ("FirstUnicastAddress", ctypes.POINTER(UNICAST)), ("FirstAnycastAddress", ctypes.c_void_p),
                        ("FirstMulticastAddress", ctypes.c_void_p), ("FirstDnsServerAddress", ctypes.c_void_p),
                        ("DnsSuffix", ctypes.c_wchar_p), ("Description", ctypes.c_wchar_p), ("FriendlyName", ctypes.c_wchar_p),
                        ("PhysicalAddress", ctypes.c_ubyte * 8), ("PhysicalAddressLength", U32), ("Flags", U32),
                        ("Mtu", U32), ("IfType", U32), ("OperStatus", ctypes.c_int)]
    return SOCKET_ADDRESS, UNICAST, ADAPTER


def _sockaddr_text(raw: bytes, inet6: int) -> Optional[str]:
    """A SOCKADDR's bytes (sockaddr_in / sockaddr_in6) → address text. inet6: AF_INET6 of the system that filled it
    (Windows: 23)."""
    if len(raw) < 8:
        return None
    family = int.from_bytes(raw[0:2], sys.byteorder)
    if family == 2:
        return str(ipaddress.IPv4Address(raw[4:8]))
    if family == inet6 and len(raw) >= 24:
        return str(ipaddress.IPv6Address(raw[8:24]))
    return None


def parse_adapters(first, inet6: int = 23, limit: int = 256) -> list:
    """Walk an IP_ADAPTER_ADDRESSES list (a ctypes pointer) into plain dicts."""
    import ctypes
    out = []
    a = first
    while a and len(out) < limit:
        ad = a.contents
        addrs, u, n = [], ad.FirstUnicastAddress, 0
        while u and n < 64:
            sa = u.contents.Address
            if sa.lpSockaddr and 0 < sa.iSockaddrLength <= 128:
                t = _sockaddr_text(ctypes.string_at(sa.lpSockaddr, sa.iSockaddrLength), inet6)
                if t:
                    addrs.append(t)
            u, n = u.contents.Next, n + 1
        out.append({"name": (ad.AdapterName or b"").decode("ascii", "replace"), "friendly": ad.FriendlyName or "",
                    "description": ad.Description or "", "iftype": int(ad.IfType), "addresses": addrs})
        a = ad.Next
    return out


def _windows_adapters() -> Optional[list]:
    import ctypes
    _, _, ADAPTER = _win_types()
    fn = ctypes.windll.iphlpapi.GetAdaptersAddresses
    fn.restype = ctypes.c_uint32
    flags = 0x2 | 0x4 | 0x8                           # skip anycast, multicast, DNS servers
    size = ctypes.c_uint32(16 * 1024)
    for _ in range(4):
        buf = ctypes.create_string_buffer(size.value)
        rc = fn(0, flags, None, buf, ctypes.byref(size))
        if rc == 0:
            return parse_adapters(ctypes.cast(buf, ctypes.POINTER(ADAPTER)))
        if rc != 111:                                 # ERROR_BUFFER_OVERFLOW: try again with the size it asked for
            return None
    return None


def _unix_adapters() -> Optional[list]:
    """Linux / macOS (development): IPv4 by ioctl SIOCGIFADDR, IPv6 from /proc (Linux)."""
    import fcntl
    import struct
    req = 0x8915 if sys.platform.startswith("linux") else 0xc0206921
    by = {}
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        for _, name in socket.if_nameindex():
            try:
                r = fcntl.ioctl(s.fileno(), req, struct.pack("256s", name.encode()[:15]))
                by.setdefault(name, []).append(socket.inet_ntoa(r[20:24]))
            except OSError:
                by.setdefault(name, [])
    finally:
        s.close()
    try:
        with open("/proc/net/if_inet6") as f:
            for line in f:
                p = line.split()
                if len(p) >= 6:
                    by.setdefault(p[5], []).append(str(ipaddress.IPv6Address(bytes.fromhex(p[0]))))
    except OSError:
        pass
    return [{"name": n, "friendly": n, "description": "", "iftype": None, "addresses": a} for n, a in by.items()]


# Windows: GetAdaptersAddresses runs in a short-lived child Python, never in this process. A ctypes mistake there
# (an access violation cannot be caught) then only ends the child, and this copy treats the network as unknown.
_CHILD = ("import importlib.util as u,json,sys\n"
          "s=u.spec_from_file_location('netkind_child',sys.argv[1]);m=u.module_from_spec(s);s.loader.exec_module(m)\n"
          "sys.stdout.write(json.dumps(m._windows_adapters()))\n")


def _windows_adapters_isolated() -> Optional[list]:
    import json
    import os
    import subprocess
    from pathlib import Path
    if getattr(sys, "frozen", False):                 # no separate interpreter to run it in: unknown
        return None
    exe = Path(sys.executable)
    console = exe.with_name("python.exe")             # pythonw.exe may have no stdout; CREATE_NO_WINDOW: no flash
    cmd = [str(console if console.is_file() else exe), "-I", "-c", _CHILD, os.path.abspath(__file__)]
    try:
        r = subprocess.run(cmd, capture_output=True, timeout=5, stdin=subprocess.DEVNULL,
                           creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
    except (OSError, subprocess.SubprocessError):
        return None
    if r.returncode != 0:
        return None
    try:
        got = json.loads(r.stdout.decode("utf-8") or "null")
    except ValueError:
        return None
    return got if isinstance(got, list) else None


def adapters() -> Optional[list]:
    try:
        return _windows_adapters_isolated() if sys.platform == "win32" else _unix_adapters()
    except Exception:  # noqa: BLE001 — no list: unknown
        return None


# ------------------------------------------------------------------ cached, per sync cycle
def _look(server: str) -> tuple:
    """(host, server ip, source ip) now; never raises."""
    try:
        host, port = _target(server)
    except ValueError:                                # (a port out of range …)
        return None, None, None
    if not host:
        return None, None, None
    try:
        ip = _resolve(host, port)
        return host, ip, _source(ip, port) if ip else None
    except Exception:  # noqa: BLE001
        return host, None, None


def check(server: str, force: bool = False) -> bool:
    """Look again when the judgment is older than TTL, the server or this computer's address towards it changed.
    Blocking (DNS, adapters): run in a worker thread. → True when the local judgment changed."""
    host, ip, src = _look(server)
    s = _state
    moved = host != s["host"] or ip != s["server_ip"] or src != s["source"]
    if moved and s["server"] is not None and (host != s["host"] or src != s["source"]):
        s["server"] = None                             # the server judged another address: until it answers again,
        s["server_source"] = "stale"                   # not lan on its word (2 MB/s until the next pull)
    if not (force or moved or time.monotonic() - s["at"] >= TTL):
        return False
    try:
        kind, why = judge(ip, src, adapters() if src else None)
    except Exception:  # noqa: BLE001
        kind, why = "unknown", "error"
    before = s["local"]
    s.update(host=host, server_ip=ip, source=src, local=kind, why=why, at=time.monotonic())
    return kind != before


def quick(server: str) -> bool:
    """Before a file part: only the source address (no DNS: the last address the server had). → True when it changed."""
    s = _state
    if not s["server_ip"]:
        return False
    host, port = _target(server)
    if host != s["host"]:
        return True
    try:
        src = _source(s["server_ip"], port)
    except Exception:  # noqa: BLE001
        src = None
    return src != s["source"]


def from_server(value):
    """The pull answer's net field ("lan" | "vpn"; missing: the server does not know)."""
    _state["server"] = value if value in ("lan", "vpn") else None
    _state["server_source"] = "server" if _state["server"] else None


def stale() -> bool:
    """The server's judgment was for another address: until its next answer this copy stays at 2 MB/s (自動)."""
    return _state["server_source"] == "stale"


def forget():
    """Disconnected / linked to another server."""
    _state.update(host=None, server_ip=None, source=None, local="unknown", why="", at=0.0, server=None, server_source=None)


def current() -> tuple:
    """→ (kind, source): source 'server' (its 網段 settings) or 'local' (this computer's adapters)."""
    if _state["server"]:
        return _state["server"], "server"
    if _state["server_source"] == "stale":
        return "unknown", "local"
    return _state["local"], "local"


def detail() -> dict:
    kind, source = current()
    return {"net": kind, "net_source": source, "net_why": _state["why"]}


# ------------------------------------------------------------------ server edition: 內網網段 / VPN 網段 (後台)
MAX_RANGES = 50


def parse_ranges(lines) -> list:
    """Lines of the admin's list → normalized entries ('10.0.0.0/8', '10.212.134.200-10.212.134.210', '2001:db8::/32').
    A single address is that address alone; '#' starts a comment. Raises ValueError((line number, text)) for the first
    line that is no address range, or (0, count) when there are too many."""
    out = []
    for n, raw in enumerate(lines if isinstance(lines, list) else str(lines or "").splitlines(), 1):
        text = str(raw).split("#", 1)[0].strip()
        if not text:
            continue
        try:
            nets = _networks(text)
        except ValueError:
            raise ValueError((n, text[:60]))
        a, b = nets[0][0], nets[-1][-1]
        entry = str(nets[0]) if len(nets) == 1 and "-" not in text else f"{a}-{b}" if a != b else str(a)
        if entry not in out:
            out.append(entry)
    if len(out) > MAX_RANGES:
        raise ValueError((0, len(out)))
    return out


def _networks(text: str) -> list:
    if "-" in text:
        lo, hi = (ipaddress.ip_address(x.strip()) for x in text.split("-", 1))
        if lo.version != hi.version or hi < lo:
            raise ValueError(text)
        return list(ipaddress.summarize_address_range(lo, hi))
    return [ipaddress.ip_network(text, strict=False)]


_parsed: dict = {}


def _nets_of(entries) -> list:
    key = tuple(entries or ())
    if key not in _parsed:
        nets = []
        for e in key:
            try:
                nets += _networks(e)
            except ValueError:
                continue
        if len(_parsed) > 8:
            _parsed.clear()
        _parsed[key] = nets
    return _parsed[key]


def server_says(client_ip, lan, vpn) -> Optional[str]:
    """The address a standalone copy comes from, against the 網段 settings: 'vpn' (VPN wins where both match), 'lan',
    or None (no list has it: the copy decides by itself)."""
    a = _plain(_ip(client_ip))
    if a is None:
        return None
    for kind, entries in (("vpn", vpn), ("lan", lan)):
        if any(a.version == n.version and a in n for n in _nets_of(entries)):
            return kind
    return None
