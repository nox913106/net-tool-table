"""
系統資訊 (後台): hardware, operating system, runtime, services, system packages and Python packages.

Read fresh every time (/proc, /sys, systemctl, dpkg-query, importlib.metadata); nothing is stored.
Runs as the service account (not root): what it cannot read shows as “無法取得” instead of failing the page.
Worded in the reader's language: collect(lang) (Z(zh, en) below; one collect runs in one worker thread).
Works on the Windows standalone copy too (sections that only exist on Linux are simply shorter).
"""
import importlib.metadata as md
import os
import platform
import re
import shutil
import socket
import sqlite3
import ssl
import subprocess
import sys
import threading
import time
from datetime import datetime, timedelta
from pathlib import Path

from . import config as C

UNITS = ("tool-table", "tool-table-apply.path", "tool-table-upgrade.path", "tool-table-backup.timer", "nginx")
TOOLS = (
    ("nginx", ["nginx", "-v"]),
    (("SQLite（指令）", "SQLite (command)"), ["sqlite3", "--version"]),
    (("OpenSSL（指令）", "OpenSSL (command)"), ["openssl", "version"]),
    ("git", ["git", "--version"]),
    ("curl", ["curl", "--version"]),
    ("systemd", ["systemctl", "--version"]),
)
APT = ("python3", "python3-venv", "python3-pip", "nginx", "openssl", "curl", "ca-certificates", "iproute2", "git")
APP_DIR = Path(__file__).resolve().parent.parent
_L = threading.local()


def Z(zh, en):
    """The text in the language of the collect() running in this thread."""
    return en if getattr(_L, "en", False) else zh


def _run(cmd, timeout=8):
    exe = shutil.which(cmd[0]) or next((p for p in (f"/usr/sbin/{cmd[0]}", f"/sbin/{cmd[0]}") if os.path.exists(p)), None)
    if not exe:
        return None
    try:
        r = subprocess.run([exe, *cmd[1:]], capture_output=True, text=True, timeout=timeout)
    except (OSError, subprocess.SubprocessError):
        return None
    return (r.stdout or r.stderr).strip()


def _read(path):
    try:
        with open(path, encoding="utf-8", errors="replace") as fh:
            return fh.read().strip()
    except OSError:
        return None


def size(n):
    if n is None:
        return "—"
    for unit in ("B", "KB", "MB", "GB", "TB"):
        if abs(n) < 1024 or unit == "TB":
            return f"{n:.0f} {unit}" if unit == "B" else f"{n:.1f} {unit}"
        n /= 1024


def _duration(sec):
    d = timedelta(seconds=int(sec))
    if getattr(_L, "en", False):
        return (f"{d.days} d " if d.days else "") + f"{d.seconds // 3600} h {d.seconds % 3600 // 60} min"
    return (f"{d.days} 天 " if d.days else "") + f"{d.seconds // 3600} 小時 {d.seconds % 3600 // 60} 分"


def _safe(fn):
    try:
        return fn()
    except Exception as e:  # noqa: BLE001 — one section failing never breaks the page
        return [[Z("無法取得", "Unavailable"), f"{type(e).__name__}: {str(e)[:200]}", ""]]


# ---------------------------------------------------------------- hardware
def hardware():
    rows = []
    cpu = _read("/proc/cpuinfo") or ""
    model = next((ln.split(":", 1)[1].strip() for ln in cpu.splitlines() if ln.lower().startswith(("model name", "hardware", "cpu model"))), None)
    phys = {ln.split(":", 1)[1].strip() for ln in cpu.splitlines() if ln.startswith("physical id")}
    cores = {ln.split(":", 1)[1].strip() for ln in cpu.splitlines() if ln.startswith("core id")}
    rows.append([Z("CPU 型號", "CPU model"), model or platform.processor() or "—", platform.machine()])
    rows.append([Z("CPU 數量", "CPU count"), Z(f"{os.cpu_count()} 執行緒", f"{os.cpu_count()} threads")
                 + (Z(f"、{len(phys)} 顆 × {len(cores)} 核", f", {len(phys)} × {len(cores)} cores") if phys and cores else ""), ""])
    if hasattr(os, "getloadavg"):
        rows.append([Z("系統負載", "Load"), " / ".join(f"{x:.2f}" for x in os.getloadavg()), Z("1 / 5 / 15 分鐘平均", "1 / 5 / 15-minute average")])
    mem = {}
    for ln in (_read("/proc/meminfo") or "").splitlines():
        k, _, v = ln.partition(":")
        if v.strip().endswith("kB"):
            mem[k] = int(v.split()[0]) * 1024
    if mem:
        total, avail = mem.get("MemTotal"), mem.get("MemAvailable")
        rows.append([Z("記憶體", "Memory"), Z(f"{size(total)}，可用 {size(avail)}", f"{size(total)}, {size(avail)} available"),
                     Z(f"已用 {(1 - avail / total) * 100:.0f}%", f"{(1 - avail / total) * 100:.0f}% used") if total and avail else ""])
        rows.append(["Swap", Z(f"{size(mem['SwapTotal'])}，可用 {size(mem.get('SwapFree'))}", f"{size(mem['SwapTotal'])}, {size(mem.get('SwapFree'))} free")
                     if mem.get("SwapTotal") else Z("未設定", "Not set"), ""])
    vendor, product = _read("/sys/class/dmi/id/sys_vendor"), _read("/sys/class/dmi/id/product_name")
    if vendor or product:
        bios = _read("/sys/class/dmi/id/bios_version")
        rows.append([Z("主機型號", "Machine model"), " ".join(x for x in (vendor, product) if x), f"BIOS {bios}" if bios else ""])
    virt = _run(["systemd-detect-virt"])
    if virt is not None:
        rows.append([Z("虛擬化", "Virtualization"), Z("實體機", "Physical machine") if virt == "none" else virt, ""])
    for name in sorted(os.listdir("/sys/block")) if os.path.isdir("/sys/block") else []:
        if name.startswith(("loop", "ram", "zram", "sr", "dm-")):
            continue
        sectors = _read(f"/sys/block/{name}/size")
        if not sectors or sectors == "0":
            continue
        rot = _read(f"/sys/block/{name}/queue/rotational")
        model_ = _read(f"/sys/block/{name}/device/model") or ""
        rows.append([Z(f"磁碟 {name}", f"Disk {name}"), size(int(sectors) * 512), " ".join(x for x in (model_, {"0": "SSD", "1": "HDD"}.get(rot, "")) if x)])
    return rows


def filesystems():
    """Where the program, data, attachments and backups live."""
    from . import backup, images
    from .database import DB_DIR
    paths = [(Z("程式", "Program"), APP_DIR), (Z("資料", "Data"), DB_DIR), (Z("附件", "Attachments"), images.IMAGE_DIR), (Z("圖示", "Icons"), C.ICON_DIR),
             (Z("備份", "Backups"), backup.BACKUP_DIR), (Z("根目錄", "Root"), Path(os.path.abspath(os.sep)))]
    mounts = []
    for ln in (_read("/proc/mounts") or "").splitlines():
        p = ln.split()
        if len(p) >= 3:
            mounts.append((p[1].replace("\\040", " "), p[0], p[2]))
    rows, seen = [], set()
    for label, path in paths:
        path = str(path)
        if not os.path.exists(path):
            continue
        real = os.path.realpath(path)
        mp = max((m for m in mounts if real == m[0] or real.startswith(m[0].rstrip("/") + "/")), key=lambda m: len(m[0]), default=None)
        u = shutil.disk_usage(real)
        key = mp[0] if mp else os.path.splitdrive(real)[0] or real
        rows.append({"label": label, "path": path, "mount": mp[0] if mp else "—", "device": mp[1] if mp else "—",
                     "fstype": mp[2] if mp else "—", "total": size(u.total), "free": size(u.free),
                     "used_pct": round(u.used / u.total * 100) if u.total else 0, "dup": key in seen})
        seen.add(key)
    return rows


# ---------------------------------------------------------------- operating system
def operating_system():
    rows = []
    osr = {}
    for ln in (_read("/etc/os-release") or "").splitlines():
        k, _, v = ln.partition("=")
        osr[k] = v.strip('"')
    rows.append([Z("作業系統", "Operating system"), osr.get("PRETTY_NAME") or platform.platform(), osr.get("VERSION_CODENAME", "")])
    rows.append([Z("核心", "Kernel"), platform.release(), platform.version()[:80]])
    rows.append([Z("主機名稱", "Host name"), socket.gethostname(), socket.getfqdn() if socket.getfqdn() != socket.gethostname() else ""])
    up = _read("/proc/uptime")
    if up:
        sec = float(up.split()[0])
        rows.append([Z("開機時間", "Boot time"), (datetime.now() - timedelta(seconds=sec)).strftime("%Y-%m-%d %H:%M"), Z(f"已運作 {_duration(sec)}", f"Up {_duration(sec)}")])
    tz = _read("/etc/timezone") or (os.path.realpath("/etc/localtime").split("zoneinfo/")[-1] if os.path.exists("/etc/localtime") else "")
    rows.append([Z("時區", "Time zone"), tz or time.tzname[0], datetime.now().astimezone().strftime("UTC%z")])
    sync = _run(["timedatectl", "show", "-p", "NTPSynchronized", "--value"])
    if sync:
        ntp = _run(["timedatectl", "show-timesync", "-p", "ServerName", "--value"])
        rows.append([Z("時間同步", "Time sync"), Z("已同步", "Synced") if sync == "yes" else Z("未同步", "Not synced"), Z(f"時間伺服器 {ntp}", f"Time server {ntp}") if ntp else ""])
    rows.append([Z("語系", "Locale"), os.environ.get("LANG") or "—", ""])
    return rows


# ---------------------------------------------------------------- runtime
def runtime():
    from . import upgrade
    from .database import DB_PATH
    v = upgrade.current()
    rows = [[Z("程式版本", "Program version"), f"v{v['version']}" + (Z(f"（{v['commit']}）", f" ({v['commit']})") if v.get("commit") else ""), str(APP_DIR)]]
    rows.append([Z("版本型態", "Edition"), Z("伺服器版（需要登入）", "Server edition (sign-in required)") if C.AUTH
                 else Z("單機版 / 開發模式（不需登入）", "Standalone / development (no sign-in)"), ""])
    rows.append(["Python", f"{platform.python_implementation()} {platform.python_version()}", sys.executable])
    venv = sys.prefix != getattr(sys, "base_prefix", sys.prefix)
    rows.append([Z("虛擬環境", "Virtual environment"), sys.prefix if venv else Z("未使用", "Not used"), Z(f"基底 {sys.base_prefix}", f"Base {sys.base_prefix}") if venv else ""])
    try:
        import pwd
        user = pwd.getpwuid(os.geteuid()).pw_name
    except (ImportError, KeyError, AttributeError):
        user = os.environ.get("USERNAME") or "—"
    rows.append([Z("服務程序", "Service process"), Z(f"PID {os.getpid()}，帳號 {user}", f"PID {os.getpid()}, account {user}"), "uvicorn"])
    rows.append([Z("OpenSSL（Python）", "OpenSSL (Python)"), ssl.OPENSSL_VERSION, ""])
    rows.append([Z("SQLite 函式庫", "SQLite library"), sqlite3.sqlite_version, Z("Python 內建 sqlite3 模組連結的版本", "The version Python's built-in sqlite3 module is linked with")])
    try:
        con = sqlite3.connect(f"file:{DB_PATH}?mode=ro", uri=True)
        mode = con.execute("PRAGMA journal_mode").fetchone()[0]
        pages, psize = con.execute("PRAGMA page_count").fetchone()[0], con.execute("PRAGMA page_size").fetchone()[0]
        con.close()
        total = sum(os.path.getsize(f) for f in (str(DB_PATH), str(DB_PATH) + "-wal") if os.path.exists(f))
        rows.append([Z("資料庫", "Database"), Z(f"SQLite，{size(total)}", f"SQLite, {size(total)}"),
                     Z(f"{DB_PATH}；journal {mode}；{pages} 頁 × {psize} B", f"{DB_PATH}; journal {mode}; {pages} pages × {psize} B")])
    except sqlite3.Error as e:
        rows.append([Z("資料庫", "Database"), Z("無法取得", "Unavailable"), str(e)])
    for label, cmd in TOOLS:
        out = _run(cmd)
        line = (out or "").splitlines()[0] if out else None
        rows.append([Z(*label) if isinstance(label, tuple) else label, re.sub(r"^nginx version: ", "", line) if line else Z("未安裝或無法執行", "Not installed or cannot run"), ""])
    return rows


# ---------------------------------------------------------------- services
def services():
    props = "LoadState,ActiveState,SubState,UnitFileState,MainPID,ActiveEnterTimestamp,MemoryCurrent,NRestarts"
    rows = []
    for unit in UNITS:
        out = _run(["systemctl", "show", unit, "-p", props])
        p = dict(ln.split("=", 1) for ln in (out or "").splitlines() if "=" in ln)
        if not p.get("ActiveState"):
            return []                                   # not run by systemd (standalone copy, container, dev)
        mem, since = p.get("MemoryCurrent", ""), p.get("ActiveEnterTimestamp", "")
        rows.append({"unit": unit, "ok": p.get("ActiveState") == "active", "installed": p.get("LoadState") != "not-found",
                     "state": Z(f"{p.get('ActiveState', '?')}（{p.get('SubState', '?')}）", f"{p.get('ActiveState', '?')} ({p.get('SubState', '?')})")
                     if p.get("LoadState") != "not-found" else Z("未安裝", "Not installed"),
                     "enabled": p.get("UnitFileState", ""), "pid": p.get("MainPID") if p.get("MainPID") not in (None, "0") else "",
                     "since": since.split(" ", 1)[1] if " " in since else since,
                     "memory": size(int(mem)) if mem.isdigit() else "", "restarts": p.get("NRestarts", "")})
    return rows


# ---------------------------------------------------------------- packages
def system_packages():
    out = _run(["dpkg-query", "-W", "-f", "${Package}\t${Version}\t${db:Status-Abbrev}\t${binary:Summary}\n"], timeout=20)
    if out is None:
        return None, 0
    allpk = {}
    for ln in out.splitlines():
        p = ln.split("\t")
        if len(p) >= 3 and p[2].startswith("ii"):
            allpk[p[0].split(":")[0]] = (p[1], p[3] if len(p) > 3 else "")
    rows = [{"name": n, "version": allpk[n][0] if n in allpk else Z("未安裝", "Not installed"), "summary": allpk.get(n, ("", ""))[1], "installed": n in allpk}
            for n in APT + ("systemd-timesyncd", "libsqlite3-0", "libssl3", "libssl3t64") if n in allpk or n in APT]
    return rows, len(allpk)


def _norm(name):
    return re.sub(r"[-_.]+", "-", name).lower()


def python_packages():
    req = {}
    for ln in (_read(APP_DIR / "requirements.txt") or "").splitlines():
        m = re.match(r"^\s*([A-Za-z0-9_.\-\[\]]+)\s*(==|>=|~=|<=|>|<)?\s*([^\s;#]*)", ln)
        if m and m.group(1) and not ln.lstrip().startswith("#"):
            req[_norm(m.group(1).split("[")[0])] = (m.group(2) or "", m.group(3) or "")
    rows, seen = [], set()
    for dist in md.distributions():
        name = dist.metadata.get("Name") or "?"
        key = _norm(name)
        if key in seen:
            continue
        seen.add(key)
        op, want = req.get(key, ("", ""))
        rows.append({"name": name, "version": dist.version, "summary": (dist.metadata.get("Summary") or "")[:120],
                     "direct": key in req, "required": f"{op}{want}" if want else ("✓" if key in req else None),
                     "mismatch": bool(op == "==" and want and want != dist.version)})
    for key, (op, want) in req.items():
        if key not in seen:
            rows.append({"name": key, "version": Z("未安裝", "Not installed"), "summary": "", "direct": True, "required": f"{op}{want}" or "✓", "mismatch": True})
    rows.sort(key=lambda r: (not r["direct"], r["name"].lower()))
    return rows


def all_system_packages():
    out = _run(["dpkg-query", "-W", "-f", "${Package}\t${Version}\t${db:Status-Abbrev}\n"], timeout=20) or ""
    return sorted((p[0], p[1]) for p in (ln.split("\t") for ln in out.splitlines()) if len(p) >= 3 and p[2].startswith("ii"))


def collect(lang: str = "zh-TW"):
    _L.en = lang == "en"
    t0 = time.monotonic()
    try:
        pk, n_all = system_packages()
    except Exception:  # noqa: BLE001
        pk, n_all = None, 0
    info = {"generated": datetime.now().strftime("%Y-%m-%d %H:%M:%S"), "hardware": _safe(hardware), "filesystems": _safe(filesystems),
            "os": _safe(operating_system), "runtime": _safe(runtime), "services": _safe(services),
            "system_packages": pk, "system_packages_total": n_all, "python_packages": _safe(python_packages)}
    info["elapsed"] = f"{time.monotonic() - t0:.2f}"
    return info
