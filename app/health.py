"""
後台「系統狀態」: one health-check table (like CFXD_DailyReportDocSys).

The hardware / service checks of app/monitor.py, plus checks of the configuration (sign-in, administrators,
the secret key, background work, upgrades). Every item: group, name, level ok / warn / fail, detail, and for
anything not ok a hint (→ what to do). The last run is kept (settings key _health_last) so the page opens
instantly; 「立即檢查」 runs everything again, including the slow checks (AD, Entra, database integrity).
"""
import asyncio
import json
from datetime import datetime
from typing import List, Optional

from . import config as C
from . import sysconfig

LAST_KEY = "_health_last"

HINTS = {
    "disk": "清理舊備份或附件，或擴充磁碟；備份位置可改到另一顆磁碟或 NAS（備份還原）",
    "mem": "關掉主機上不需要的程式，或增加記憶體",
    "swap": "記憶體不足時才會用到 swap；長期偏高請增加記憶體",
    "load": "看「系統資訊 → 服務」哪個程序在忙；持續偏高請增加 CPU",
    "temp": "檢查主機散熱、風扇與機房溫度",
    "raid": "立即更換故障的磁碟並重建陣列",
    "backup": "到「備份還原」按「立即完整備份」，並確認備份位置有空間",
    "cert": "到「HTTPS 憑證」換上新的憑證（或重新產生自簽憑證）",
    "nginx": "在主機執行 sudo systemctl status nginx，或 sudo bash /opt/tool-table/scripts/tool-table.sh doctor",
    "ldap": "確認 DNS、防火牆與網域控制站；在「AD 驗證」按「測試」看詳細原因",
    "entra": "確認主機能連到 login.microsoftonline.com；在「AD 驗證」測試 Microsoft 登入",
    "db": "資料庫檢查失敗：先到「備份還原」下載最近的備份，再聯絡維護人員",
    "auth": "到「AD 驗證」啟用 AD 或 Microsoft 登入；本機管理員帳號只留作緊急使用",
    "admins": "AD 帳號登入一次後，到「帳號管理」把至少一位設為系統管理員",
    "key": "金鑰遺失時已加密的密碼（AD 服務帳號、Entra 用戶端密碼）要重新輸入",
    "teams": "到「發送與通知」按「測試」看是哪個頻道送不出去",
    "upgrade": "到「版本紀錄」看新版內容並按「升級到最新版」",
    "ai": "到「AI 接入點」看每個服務停用的原因，或按「測試」",
    "upgrade_svc": "在主機執行一次 sudo bash /opt/tool-table/scripts/tool-table.sh upgrade，之後就能在網頁升級",
}
HINTS_EN = {
    "disk": "Remove old backups or attachments, or add disk space; the backup folder can move to another disk or a NAS (Backup & restore)",
    "mem": "Close programs the server does not need, or add memory",
    "swap": "Swap is used only when memory runs short; if it stays high, add memory",
    "load": "See which process is busy under System info → Services; if the load stays high, add CPUs",
    "temp": "Check the server's cooling, its fans and the room temperature",
    "raid": "Replace the failed disk now and rebuild the array",
    "backup": "In Backup & restore press “Full backup now”, and make sure the backup folder has space",
    "cert": "Install a new certificate under HTTPS certificate (or generate a new self-signed one)",
    "nginx": "On the server run sudo systemctl status nginx, or sudo bash /opt/tool-table/scripts/tool-table.sh doctor",
    "ldap": "Check DNS, the firewall and the domain controllers; press “Test” under AD sign-in for the details",
    "entra": "Make sure the server can reach login.microsoftonline.com; test the Microsoft sign-in under AD sign-in",
    "db": "The database check failed: download the latest backup in Backup & restore first, then contact maintenance",
    "auth": "Turn on AD or Microsoft sign-in under AD sign-in; keep the local administrator account for emergencies only",
    "admins": "After an AD account has signed in once, make at least one of them a system administrator under Accounts",
    "key": "If the key is lost, the encrypted passwords (AD service account, Entra client secret) must be entered again",
    "teams": "Press “Test” under Delivery & notifications to see which channel cannot be reached",
    "upgrade": "See what is new under Versions and press “Upgrade to the latest version”",
    "ai": "See why each service is off under AI services, or press “Test”",
    "upgrade_svc": "Run sudo bash /opt/tool-table/scripts/tool-table.sh upgrade once on the server; after that you can upgrade from the web page",
}


def _it(group, key, name, level, detail):
    return {"key": key, "group": group, "name": name, "level": level, "detail": detail}


async def _config_checks(lang: str = "zh-TW", net: Optional[dict] = None) -> List[dict]:
    """net: what was read from GitHub and the host for the other language's run (read once)."""
    from .database import get_db
    from . import upgrade
    en = lang == "en"
    Z = lambda zh, e: e if en else zh
    out = []
    G = Z("設定", "Settings")
    if C.AUTH:
        L, E = sysconfig.ldap(), sysconfig.entra()
        modes = [x for x, on in ((Z("AD（LDAP）", "AD (LDAP)"), L.enabled), ("Microsoft Entra ID", E.enabled)) if on]
        out.append(_it(G, "auth", Z("登入方式", "Sign-in methods"), "ok" if modes else "warn",
                       (Z("、", ", ").join(modes) + Z("，另有本機緊急帳號", ", plus the local emergency account")) if modes
                       else Z("只有本機管理員帳號", "Local administrator account only")))
        db = await get_db()
        try:
            cur = await db.execute("SELECT COUNT(*) FROM users WHERE source IN ('ldap', 'entra') AND sys_admin = 1 AND role != 'guest' AND active = 1")
            n_ad = (await cur.fetchone())[0]
            cur = await db.execute("SELECT COUNT(*) FROM users WHERE active = 1")
            n_all = (await cur.fetchone())[0]
            cur = await db.execute("SELECT COUNT(*), SUM(CASE WHEN sent_at IS NULL AND attempts >= 3 THEN 1 ELSE 0 END) FROM teams_queue WHERE sent_at IS NULL")
            q_wait, q_fail = await cur.fetchone()
            cur = await db.execute("SELECT COUNT(*), MIN(at) FROM audit_log")
            a_n, a_first = await cur.fetchone()
        finally:
            await db.close()
        out.append(_it(G, "admins", Z("系統管理員", "System administrators"), "ok" if n_ad else "warn",
                       Z(f"AD／Microsoft 帳號 {n_ad} 位；啟用中的帳號共 {n_all} 位",
                         f"{n_ad} AD / Microsoft account{'' if n_ad == 1 else 's'}; {n_all} active account{'' if n_all == 1 else 's'} in all")))
        out.append(_it(Z("背景工作", "Background work"), "teams", Z("Teams 通知佇列", "Teams notification queue"), "warn" if q_fail else "ok",
                       Z(f"等待送出 {q_wait or 0} 則", f"Waiting to send: {q_wait or 0}")
                       + (Z(f"，其中 {q_fail} 則重試多次仍失敗", f", {q_fail} of them failed after several tries") if q_fail else "")))
    else:
        from .database import get_db
        db = await get_db()
        try:
            cur = await db.execute("SELECT COUNT(*), MIN(at) FROM audit_log")
            a_n, a_first = await cur.fetchone()
        finally:
            await db.close()
        out.append(_it(G, "auth", Z("版本型態", "Edition"), "ok", Z("單機版／開發模式（不需登入）", "Standalone / development (no sign-in)")))
    out.append(_it(G, "key", Z("加密金鑰", "Encryption key"), "ok" if sysconfig.KEY_FILE.exists() else "warn",
                   str(sysconfig.KEY_FILE) if sysconfig.KEY_FILE.exists()
                   else Z("還沒有產生（第一次儲存密碼時自動建立）", "Not created yet (created the first time a password is saved)")))
    from . import ai
    s_ai, rows = ai.settings(), await asyncio.to_thread(ai.providers)          # (they read the database: not on the event loop)
    n_ok = await asyncio.to_thread(lambda: sum(1 for p in rows if not ai.blocked_reason(p, s_ai)))
    n_cloud, n_onprem = sum(1 for p in rows if p.get('location') == 'cloud'), sum(1 for p in rows if p.get('location') == 'onprem')
    out.append(_it(Z("背景工作", "Background work"), "ai", Z("AI 接入點", "AI services"),
                   "ok" if not s_ai["enabled"] or n_ok else "warn",
                   Z(f"已啟用（{'並行' if s_ai['mode'] == 'parallel' else '備援'}）：{n_ok} / {len(rows)} 個服務可用（雲端 {n_cloud}、地端 {n_onprem}）",
                     f"On ({'parallel' if s_ai['mode'] == 'parallel' else 'fallback'}): {n_ok} / {len(rows)} service{'' if len(rows) == 1 else 's'} "
                     f"available (cloud {n_cloud}, on-premises {n_onprem})")
                   if s_ai["enabled"] else Z(f"未啟用；已設定 {len(rows)} 個服務", f"Off; {len(rows)} service{'' if len(rows) == 1 else 's'} set up")))
    from . import audit
    keep = audit.keep_days()
    out.append(_it(Z("背景工作", "Background work"), "audit", Z("稽核紀錄", "Audit log"), "ok",
                   Z(f"{a_n or 0} 筆，最早 {(a_first or '—')[:10]}；保存 {keep} 天",
                     f"{a_n or 0} row{'' if a_n == 1 else 's'}, earliest {(a_first or '—')[:10]}; kept {keep} day{'' if keep == 1 else 's'}")))
    cur = upgrade.current()
    loop = asyncio.get_running_loop()
    if C.AUTH:
        net = net if net is not None else {}
        if "head" not in net:
            net["head"] = await loop.run_in_executor(None, lambda: upgrade.remote_heads()[0])
        head = net["head"]
        V, PV = Z("版本", "Version"), Z("程式版本", "Program version")
        ver = Z(f"v{cur['version']}（{cur['commit'] or '—'}）", f"v{cur['version']} ({cur['commit'] or '—'})")
        if not head:
            out.append(_it(V, "upgrade", PV, "ok", ver + Z("；無法連線到 GitHub 檢查新版", "; cannot reach GitHub to check for a new version")))
        elif cur["commit"] and head.startswith(cur["commit"]):
            out.append(_it(V, "upgrade", PV, "ok", Z(f"v{cur['version']}（{cur['commit']}），已是最新版", f"v{cur['version']} ({cur['commit']}), up to date")))
        else:
            if "new" not in net:
                net["new"] = await loop.run_in_executor(None, upgrade.new_versions, cur["version"], head)
            new = net["new"]
            if new == []:
                out.append(_it(V, "upgrade", PV, "ok", ver + Z("；GitHub 上沒有更新的版本", "; no newer version on GitHub")))
            else:
                out.append(_it(V, "upgrade", PV, "warn",
                               ver + Z("；GitHub 上有新版", "; a new version is on GitHub")
                               + (f" {new[0]['version']}" if new else Z(f"（{head[:7]}）", f" ({head[:7]})"))))
        if "avail" not in net:
            net["avail"] = await loop.run_in_executor(None, upgrade.available)
        avail = net["avail"]
        out.append(_it(V, "upgrade_svc", Z("網頁升級服務", "Web upgrade service"), "ok" if avail else "warn",
                       Z("tool-table-upgrade.path 已啟用", "tool-table-upgrade.path is on") if avail
                       else Z("主機尚未安裝（升級一次後就會有）", "Not installed on the server yet (it comes with the first upgrade)")))
    else:
        out.append(_it(Z("版本", "Version"), "upgrade", Z("程式版本", "Program version"), "ok",
                       Z(f"v{cur['version']}；單機版從連線的伺服器自動更新", f"v{cur['version']}; the standalone copy updates itself from the server it is linked to")))
    return out


async def run(manual: bool = False) -> dict:
    """Run every check; the result is kept in both languages (items, items_en) so either opens instantly."""
    from . import monitor, i18n
    loop = asyncio.get_running_loop()
    try:
        items = await loop.run_in_executor(None, lambda: monitor.checks(sysconfig.teams(), True, True, "zh-TW"))
        try:                                    # the same checks worded in English; the slow ones are not run twice
            fast_en = {x["key"]: x for x in await loop.run_in_executor(None, lambda: monitor.checks(sysconfig.teams(), False, False, "en"))}
        except Exception:  # noqa: BLE001
            fast_en = {}
        items_en = [{**fast_en[x["key"]], "level": x["level"]} if x["key"] in fast_en
                    else {**x, **{k: i18n.seeded_name(i18n.translate(x[k], "en"), "en") for k in ("group", "name", "detail")}} for x in items]
    except Exception as e:  # noqa: BLE001 — e.g. a standalone copy on Windows without /proc
        items = [_it("系統", "monitor", "硬體與服務檢查", "warn", f"無法執行：{e}")]
        items_en = [_it("System", "monitor", "Hardware and service checks", "warn", f"Cannot run: {e}")]
    net = {}
    items = [dict(x) for x in items] + await _config_checks("zh-TW", net)
    items_en = [dict(x) for x in items_en] + await _config_checks("en", net)
    for zh, en in zip(items, items_en):
        if zh["level"] != "ok":
            base = zh["key"].split(":")[0]
            zh["hint"] = HINTS.get(base, "")
            en["hint"] = HINTS_EN.get(base, "")
    res = {"at": datetime.now().strftime("%Y-%m-%d %H:%M"), "manual": manual, "items": items, "items_en": items_en,
           "counts": {k: sum(1 for x in items if x["level"] == k) for k in ("ok", "warn", "fail")}}
    await sysconfig.off_loop(sysconfig._write, LAST_KEY, res)
    return res


def localized(res: dict, lang: str) -> dict:
    """The kept result in one language (the page reads items)."""
    out = {k: v for k, v in res.items() if k != "items_en"}
    if lang == "en" and res.get("items_en") and len(res["items_en"]) == len(res.get("items") or []):
        from . import i18n                      # (a text the dictionary learnt after the check ran is translated now)
        out["items"] = [{**x, **{k: i18n.seeded_name(i18n.translate(x[k], "en"), "en") for k in ("group", "name", "detail")
                                 if isinstance(x.get(k), str)}} for x in res["items_en"]]
    return out


async def last(lang: str = "zh-TW") -> dict:
    res = sysconfig._read(LAST_KEY)
    if not res.get("items") or (lang == "en" and not res.get("items_en")):    # a result kept before both languages were
        res = await run(False)
    return localized(res, lang)
