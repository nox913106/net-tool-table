# IPMS 架構與技術基底

> 本文件對應 **IPMS v26.8.1**（`VERSION` = `26.8.1`，release commit `de9557d`），撰寫日期 **2026-12-18**。
> 路徑一律相對於 repo 根目錄；版本、數量都是讀程式碼與 `ls` / `grep` / `wc` 核對過的。程式改版後數字會變，以程式碼為準。

---

## 1. 這份文件怎麼用

**它是什麼**：IPMS 的「技術基底說明書」。它把這個專案用了哪些套件、目錄怎麼分、後端／前端怎麼組、兩種版本怎麼共用同一份程式、怎麼部署、發版、測試，以及哪些部分可以直接搬去下一個系統，整理成一份。

**給誰看**：

- 專案擁有者：以後開發其他系統時，用這份當起點。
- 未來的開發者或 AI session：開新系統前先讀這份，照第 12 節的檢查清單起手，就不用再從 IPMS 原始碼一個一個挖。

**怎麼拿來開新專案**：

1. 先讀第 2、3 節，確認新系統適合同一套技術（單機程序 + SQLite + 部署時不需建置的前端）。
2. 看第 11 節的對照表，決定哪些模組整包複製、哪些要改、哪些不能帶走。
3. 照第 12 節的清單逐項做。
4. 第 5～10 節是寫程式時的細節參考：遇到「登入怎麼做」「設定存哪」「怎麼發版」時查對應小節。

**和其他文件的關係**：

| 文件 | 內容 | 讀者 |
|---|---|---|
| `README.md` | 功能介紹、兩版差異表、安裝方式、專案結構（不完整）、API 入口 | 使用者、管理者 |
| `docs/INSTALL.md` | 正式環境安裝與維運 SOP：需求、一鍵安裝、憑證、升級、備份還原、解除安裝、檔案位置、安全設計、疑難排解 | 主機管理者 |
| `CHANGELOG.md` / `CHANGELOG.en.md` | 每一版改了什麼（繁中原文＋英文對照） | 所有人 |
| **`docs/ARCHITECTURE.md`（本文件）** | 技術選型、架構、模式、慣例、可重用範圍 | 開發者、AI session |

本文件不重複 INSTALL.md 的操作步驟；需要逐步指令時請看 INSTALL.md。

---

## 2. 系統總覽

IPMS 是公司內部的工作與專案管理系統：待辦看板（卡片、子任務、留言、工時、附件）、甘特圖、專案、公開進度看板、AI 助理（含專案 AI PM），加上入口網站（連結／資料夾樹）和完整的管理後台。

同一份程式碼有兩種版本，用一個環境變數 `TOOL_TABLE_AUTH` 切換：

| | 伺服器版（Linux） | 單機版（Windows） |
|---|---|---|
| 執行方式 | nginx → uvicorn（systemd，單一 worker）→ SQLite | 內嵌官方 Python + launcher 啟動 uvicorn，Chrome/Edge app 視窗 |
| 登入 | 需要：AD/LDAP、Microsoft Entra ID、本機緊急帳號 | 不需要（本機隱含最高權限） |
| 資料 | `/var/lib/tool-table` | 安裝資料夾旁的 `data\`（不可寫時改用 `%LOCALAPPDATA%`） |
| 與對方的關係 | 資料的權威來源 | 可離線使用，連結伺服器帳號後雙向同步、自動更新 |

```
                       ┌──────────────────────── Linux 伺服器 ────────────────────────┐
  瀏覽器 / PWA  ──HTTPS──▶ nginx (TLS、CSP、限速、body 上限)                          │
                       │     │ proxy 127.0.0.1:APP_PORT                               │
                       │     ▼                                                        │
                       │  uvicorn (1 worker) ─▶ FastAPI app/main.py                   │
                       │     │  middleware: i18n → auth.gate → audit → harden         │
                       │     │  routers: app/routes/*.py                              │
                       │     │  背景：asyncio _scheduler（每 60 秒）、_teams_loop     │
                       │     ▼                                                        │
                       │  SQLite  <data>/tool-table.db  檔案：attachments/ icons/     │
                       │          .secret.key（AES-GCM 金鑰）  backups/ templates/    │
                       │                                                              │
                       │  root 動作：要求檔 + path unit → scripts/tool-table.sh       │
                       └───────▲──────────────────────────────▲───────────────────────┘
                               │ /api/sync/* (Bearer 裝置 token) │ LDAP(S) / OIDC / Graph
                               │ pull / push / wait / blob       │ 只讀，不寫入目錄
  ┌──── Windows 單機版 ─────┐   │                          ┌──────┴───────────────┐
  │ launcher.py → uvicorn   │───┘                          │ AD / LDAP、Entra ID  │
  │ 同一份 app/ + frontend/ │                              │ （只讀）             │
  │ SQLite（同一個 schema） │                              └──────────────────────┘
  └─────────────────────────┘
  外送：Teams Workflow webhook、AI 服務（雲端或地端）、GitHub（版本檢查）
```

---

## 3. 技術選型與主要套件

### 3.1 Python 套件（`requirements.txt`，共 11 個）

大多只有下限（`>=`），只有兩個精確釘版。注意：不同時間建置可能拿到不同版本；`app/version.py` 的 deps 指紋只看 `requirements.txt` 的文字。

| 套件 | 版本 | 用途 | 主要使用處 | 為什麼選它 |
|---|---|---|---|---|
| fastapi | `>=0.104.0` | Web 框架：APIRouter、Depends、HTTPException、UploadFile/Form、StaticFiles | `app/main.py`、`app/auth.py`、`app/apidocs.py`、所有 `app/routes/*.py` | async、pydantic 驗證、自動 OpenAPI |
| uvicorn[standard] | `>=0.24.0` | ASGI 伺服器 | 伺服器：`deploy/systemd/tool-table.service` 的 CLI；開發：`run.sh`/`run.bat`；單機：`portable/launcher.py` 以 `uvicorn.Config/Server` 程式化啟動 | 標準、可內嵌 |
| aiosqlite | `>=0.19.0` | async SQLite 連線（子類別 `_Db`） | `app/database.py`、`app/routes/nodes.py` | 不需要資料庫伺服器 |
| python-multipart | `>=0.0.6` | FastAPI 處理 `Form`/`UploadFile` 必需（不直接 import） | 附件、圖示、備份上傳、Excel 匯入、報表範本、TLS 上傳 | FastAPI 依賴 |
| pillow | `>=10.0` | 圖片解碼、縮放、格式轉換 | `app/favicon.py`、`app/localapps.py`、`app/dailyreport.py`、`app/routes/reports.py`（皆延遲 import） | 事實標準 |
| icoextract | `>=0.1.4` | 從 Windows .exe 取圖示 | `app/localapps.py`（單機版「本機程式」） | 純 Python |
| pefile | `>=2023.2.7` | 讀 .exe 的 PE 資源 | `app/localapps.py` | 純 Python |
| ldap3 | `==2.9.1` | AD/LDAP 登入與目錄查詢（`read_only=True`） | `app/ldapauth.py` | 純 Python，跨平台 |
| cryptography | `>=41` | AES-256-GCM 加密密鑰；x509 憑證解析 | `app/sysconfig.py`、`app/routes/system.py`、`app/monitor.py` | 標準加密庫 |
| openpyxl | `>=3.1` | Excel 匯出／匯入、甘特工作表 | `app/xlsx_export.py`、`app/gantt_export.py`、`scripts/make_sample_project.py` | 不需 Office |
| anthropic | `==2.4.0` | Claude API（AI 服務的一種協定） | `app/ai.py`（延遲 import） | 官方 SDK |

**沒有用的東西（刻意）**：沒有 ORM、沒有 Alembic、沒有 HTTP client 套件（requests/httpx）。所有對外 HTTP（Entra/Graph、Teams、OpenAI 相容／Gemini／Bedrock／Azure 呼叫、GitHub、同步用戶端）都用標準庫 `urllib.request`。

**透過依賴或標準庫使用**：pydantic v2（`BaseModel`、`Field`、`field_validator`，見 `app/models.py`）、starlette、`sqlite3`（執行緒中的同步存取）、`hashlib.scrypt`（本機密碼）、`zipfile`/`xml`（XML 層級填 Excel、MSPDI）、`zoneinfo`、`ctypes`（Windows DPAPI）。

### 3.2 前端（部署時不需要建置）

**Vue 試用中：**入口網站的所有頁面與視窗、側欄、頁首、搜尋面板、同步狀態、登入頁、戰情室與整個後台（含左側選單）都改用 Vue 3（`ui/src`，見 [ui/README.md](../ui/README.md)），編譯後的檔案提交在 `frontend/assets/vue/`，所以伺服器與單機版仍不需要 Node。舊版保留一版，由設定 `vue_pages`（後台「外觀與設定」）切換，單機版跟著伺服器。仍由 `frontend/assets/js` 畫的只有甘特圖的長條、頁首的時鐘與 IP。

讀取與儲存資料、換頁、拖曳新增等共用程式，以及舊版的頁面，是純 vanilla JS + CSS：沒有框架、沒有 bundler、沒有 transpile。頁面用 `<script defer>` 依固定順序載入，每個模組是一個 IIFE，對外通常只暴露一個全域變數（`TT`、`TTProfile`、`TTBoard`…；`i18n.js` 例外，另外提供 `_t`、`_tc`、`TT_LANG`）。沒有 ES modules、沒有 `eval`、沒有 inline script，所以嚴格 CSP 可以成立。

第三方套件「一次性」打包，輸出物提交進 repo，伺服器與單機版都不需要 Node：

| 第三方（`frontend/assets/vendor/`） | 版本 | 授權 | 用途 | 來源 |
|---|---|---|---|---|
| `swagger-ui/` | swagger-ui-dist 5.34.1 | Apache-2.0（附 LICENSE、NOTICE） | `/docs` API 文件頁（離線、符合 CSP） | 直接 vendored |
| `../vue/vue.js` | vue 3.5.48 | MIT（附 THIRD-PARTY-LICENSES.txt） | Vue 頁面的執行環境（不含瀏覽器端編譯器，符合 CSP） | `ui/` 以 vite 8.4.6 打包，和 `pages.js`、`admin.js`、`shared.js`（我們的頁面）分開 |
| `tiptap/` | tiptap 3.35.1 | MIT（附 THIRD-PARTY-LICENSES.txt） | 富文字編輯器，全域 `TTRich`，存 Markdown | `scripts/build-editor/` 以 esbuild 0.25.12 打包 |

`scripts/build-editor/package.json` 所有 devDependencies 都精確釘版（`@tiptap/core`、`pm`、`starter-kit`、`extension-link`、`extension-hard-break`、`extension-mention`、`extensions`、`markdown`、`suggestion` 皆 3.35.1；esbuild 0.25.12），有 `package-lock.json`，需 Node 18+，指令 `npm ci && npm run build`。

字型（`frontend/assets/fonts/`，自帶 woff2，App 內不用 Google Fonts）：

| 字型 | 字重 | 授權檔 |
|---|---|---|
| Chakra Petch | 500/600/700 | `OFL-ChakraPetch.txt` |
| JetBrains Mono | 400/500/700 | `OFL-JetBrainsMono.txt` |
| Orbitron | 700/900（只用在 HUD 時鐘） | `OFL-Orbitron.txt` |
| Roboto Mono Bold | 700 | `LICENSE-RobotoMono.txt`（這一版為 Apache-2.0，不是 OFL） |

內文用系統 CJK 字型（"Noto Sans TC", "Microsoft JhengHei", "PingFang TC", system-ui）。UI 圖示是 `common.js` 內約 70 個 inline SVG 線條圖示（24×24、`stroke=currentColor`），用 `TT.svg(name)` 取得，沒有 icon font。

### 3.3 系統元件

| 元件 | 版本／設定 | 說明 |
|---|---|---|
| Python | 伺服器：發行版 `python3` + venv `/opt/tool-table/.venv`；單機：內嵌 3.12.10（`portable/build_portable.py` `PY_VER`）；CI：3.12 | README 寫 3.10+；`run.bat` 提示的 3.8+ 已過時 |
| 作業系統 | Debian 12/13、Ubuntu 22.04/24.04/26.04（`scripts/tool-table.sh` `check_os`；其他 apt 系統只警告）；Windows 10 以上 x64 | |
| nginx | 發行版套件 | TLS 終端、安全標頭、CSP、限速、body 上限（`deploy/nginx/`） |
| systemd | service + path + timer units（`deploy/systemd/`，7 個檔） | 沙箱化服務、root 動作、備份排程 |
| SQLite | 單一檔 `<DATA_DIR>/tool-table.db`（開發 `./data/`、正式 `/var/lib/tool-table/`），`PRAGMA foreign_keys=ON` | 沒開 WAL；等鎖最多 20 秒（`get_db()`、`sysconfig`；`app/ai.py`、`app/monitor.py` 用 10 秒） |
| OpenSSL | 自簽憑證與 PEM 驗證 | `scripts/generate-self-signed-cert.sh` |

### 3.4 Windows 封裝工具

| 工具 | 用途 |
|---|---|
| python.org embeddable Python 3.12.10 | 官方 PSF 簽章，避免自製 exe 被防毒誤刪 |
| pip `--only-binary=:all: --platform win_amd64` | 從任何平台交叉安裝 wheel 到 `stage/python/Lib/site-packages` |
| Inno Setup 6（`portable/ToolTable.iss`、`portable/ChineseTraditional.isl`） | 免系統管理員權限的安裝程式 |
| GitHub Actions `windows-latest` | 建置、驗簽章、smoke test、發佈 Release |

### 3.5 開發與測試工具

| 工具 | 在 repo 裡？ | 用途 |
|---|---|---|
| `run.sh` / `run.bat` | 有 | 建 `venv/`、裝套件、`uvicorn --reload` 於 127.0.0.1:8080 |
| `scripts/i18n.py` | 有 | `check`（翻譯缺漏、佔位符一致）、`build`（en.json → en.js） |
| `scripts/tool-table.sh doctor` | 有 | 主機健檢 |
| `.github/workflows/windows-portable.yml` | 有 | Windows 建置的 smoke test 與安裝測試 |
| `tests/`（pytest、Playwright）＋ `.github/workflows/tests.yml` | 有 | 每次 push 自動執行，見 `tests/README.md` |
| 同步一致性 harness | **只有一部分**：`tests/api/test_sync.py`（離線時結案的週期卡），其他在 repo 外臨時執行 | 改到同步時的獨立驗證 |
| lint／formatter（ruff/eslint） | **沒有**（只檢查未定義的名稱、漏掉的 import 與語法：pyflakes、`tests/ui` 的 `npm run lint`） | 缺口，見第 10.6 節 |

---

## 4. 目錄結構

```
.
├── .gitignore / .gitattributes
├── VERSION                    目前版號（26.8.1，不含 v）
├── CHANGELOG.md / .en.md      版本表（繁中原文／英文對照）
├── README.md                  功能、兩版差異、安裝、API
├── requirements.txt           Python 套件（11 個）
├── run.sh / run.bat           本機開發啟動（預設單機／開發模式）
├── app/                       後端（FastAPI）
│   ├── main.py                App 建立、middleware、頁面路由、lifespan、背景排程
│   ├── config.py              所有 TOOL_TABLE_* 環境變數
│   ├── database.py            get_db / init_db、建表與增量遷移、trigger、活動紀錄
│   ├── models.py              共用 pydantic 模型與驗證
│   ├── auth.py                session、CSRF 標頭、限速、scrypt、路徑閘門 gate
│   ├── roles.py               角色等級、sys_admin 旗標、board_access
│   ├── sysconfig.py           系統設定 dataclass + AES-GCM 密鑰
│   ├── ldapauth.py / entra.py AD/LDAP 與 Entra ID 登入（只讀）
│   ├── dirsync.py             定期重讀目錄帳號
│   ├── roster.py              AD 人員名冊（還不是帳號的人）與批次開通
│   ├── org.py / team.py       組織架構、上下級
│   ├── audit.py               稽核紀錄
│   ├── health.py / monitor.py / sysinfo.py   系統狀態、監控告警、系統資訊
│   ├── backup.py              完整／增量備份、還原
│   ├── upgrade.py / version.py   版本表、網頁升級、build 指紋、更新包
│   ├── teams.py               Teams webhook 通知佇列
│   ├── ai.py                  多 AI 服務路由（5 種協定）
│   ├── i18n.py + i18n_en.json 伺服器端英文翻譯
│   ├── apidocs.py             OpenAPI 補強（中文摘要、分組）
│   ├── images.py / favicon.py 附件內容檢查、網站圖示抓取
│   ├── cli.py                 python -m app.cli（緊急帳號、備份、LDAP 測試）
│   ├── demo.py                示範資料
│   ├── sync.py / syncclient.py / syncfiles.py   同步引擎、單機版用戶端、附件傳輸
│   ├── localapps.py / presence.py   單機版：本機程式、視窗關閉即結束
│   ├── node_access.py         入口節點可見範圍
│   ├── projects.py period.py weekly.py numbering.py richtext.py   IPMS 看板領域邏輯
│   ├── xlsx_export.py gantt_export.py dailyreport.py    匯出（IPMS 專屬）
│   ├── ai_assist.py aipm.py aipm_my.py                  AI 助理、AI PM（IPMS 專屬）
│   └── routes/                API 路由（16 個模組，見 5.4）
├── ui/                        用 Vue 做的頁面的原始碼（編譯到 frontend/assets/vue）
├── frontend/                  前端（部署時不需建置）
│   ├── index.html             入口網站 SPA（看板、甘特、專案、說明…）
│   ├── admin.html             管理後台
│   ├── login.html             登入頁
│   ├── dashboard.html         公開進度看板（免登入）
│   ├── link.html              核准單機版連結
│   ├── apidocs.html           Swagger UI
│   ├── sw.js                  Service worker（CACHE 版號）
│   └── assets/
│       ├── js/                各模組（common.js、admin.js、board.js 與 board-*.js…）
│       ├── css/               base / tactical / portal / admin / dashboard / login / apidocs
│       ├── i18n/en.json, en.js   前端英文字典（原始／產生物）
│       ├── vendor/            swagger-ui、tiptap
│       ├── vue/               ui/ 的編譯結果，不要手改
│       ├── fonts/             自帶字型與 OFL 授權
│       └── app/               PWA 圖示、登入頁 logo
├── resource/icon/             內建圖示（安裝時複製到資料目錄）
├── deploy/
│   ├── nginx/                 tool-table.conf（範本）、-headers.conf、-proxy.conf
│   ├── systemd/               tool-table.service、-apply.path/.service、-upgrade.path/.service、-backup.timer/.service
│   └── tool-table.env.example 主機環境變數範本
├── scripts/
│   ├── bootstrap.sh           curl | sudo bash 一行安裝
│   ├── tool-table.sh          伺服器唯一部署入口（883 行）
│   ├── generate-self-signed-cert.sh
│   ├── i18n.py                翻譯檢查與產生
│   ├── make_sample_project.py 範例專案 Excel
│   └── build-editor/          Tiptap 一次性打包
├── portable/                  Windows 單機版封裝
│   ├── build_portable.py      建置腳本（只在 Windows 跑）
│   ├── launcher.py            單機版啟動器
│   ├── ToolTable.iss + ChineseTraditional.isl   Inno Setup
│   ├── README.txt RELEASE_NOTES.md tooltable.ico
├── docs/                      INSTALL.md、ARCHITECTURE.md、images/（README 截圖）、samples/（範例 xlsx）
├── site/                      介紹網站（單檔 index.html + img/）
└── .github/workflows/         pages.yml（介紹網站）、windows-portable.yml（Windows 建置與發佈）
```

---

## 5. 後端架構

### 5.1 啟動流程（`app/main.py`）

1. `FastAPI(title="IPMS API", version=VERSION, lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=...)`，VERSION 讀自根目錄 `VERSION`。
2. `apidocs.install(app, VERSION)` 補強 OpenAPI（中文摘要、tag 分組排序、英文版本、securitySchemes）。FastAPI 自帶的 docs/redoc 關閉，改由 `frontend/apidocs.html` 提供，離線可用。
3. `include_router` 掛上 18 個 router（16 個模組，其中 `nodes` 與 `tasks` 各兩個）。
4. 註冊 middleware、static mount（`/resource/icon`、`/assets`）、14 個 app 層級路由（頁面 `/`、`/login`、`/admin`、`/dashboard`、`/link`、`/docs`（API 文件開啟時才註冊）、`/admin.html` 轉址、manifest、sw.js、favicon、`/api/health`、`/api/time`、`/api/whoami`、`/api/public/branding`）。
5. `lifespan`：
   - `init_db()`（建表與遷移）。
   - 一次性資料遷移（例：`_migr_rollup_v1` 標記鍵防重跑；舊站名改新站名），包在 try/except 裡，「絕不擋住啟動」。
   - 啟動 `_scheduler()`；伺服器版另啟 `_teams_loop()`；單機版另啟 `syncclient.startup()` 與 `presence.watch()`。
   - 關閉時取消這些 task。

### 5.2 設定與資料目錄（`app/config.py`）

所有設定都是 `TOOL_TABLE_` 開頭的環境變數，大部分集中在 `app/config.py`、在 import 時讀取（所以 launcher 必須在 import app 前設好）；少數由個別模組自己讀（見附錄 13.3）。開發時什麼都不用設：資料在 `./data`、圖示在 `./resource/icon`。

| 變數 | 預設 | 說明 |
|---|---|---|
| `TOOL_TABLE_DATA_DIR` | `<root>/data`（正式 `/var/lib/tool-table`） | DB、`.secret.key`、attachments/、templates/（報表範本）、backups/、requests/、upgrade_request/ |
| `TOOL_TABLE_ICON_DIR` | `<root>/resource/icon` | 圖示目錄 |
| `TOOL_TABLE_AUTH` | false | **版本開關**：true = 伺服器版，false = 單機／開發 |
| `TOOL_TABLE_API_DOCS` | `admin` | `admin` / `on` / `off` |
| `TOOL_TABLE_SESSION_HOURS` / `_SESSION_MAX_DAYS` | 12 / 7 | 閒置逾時（滑動）／絕對上限（後台設定優先） |
| `TOOL_TABLE_LOCAL_ADMIN` | `localadmin` | 本機緊急帳號名稱 |
| `TOOL_TABLE_LOCAL_APPS` | — | 只有單機版 launcher 會開；「共用伺服器絕不開啟」 |
| `TOOL_TABLE_SELF_UPDATE_DIR`、`_EXIT_WHEN_CLOSED` | — | 單機版自我更新與視窗結束（由 launcher 設） |
| `TOOL_TABLE_CLIENT_INSTALLER_URL` | — | 伺服器端：單機版需要重裝時給的完整安裝程式網址 |
| `TOOL_TABLE_LDAP_*` | — | 舊式 AD 預設值，後台儲存的值優先 |

設計原則（寫在 `deploy/tool-table.env.example`）：AD、登入安全、HTTPS 憑證、連線埠、備份都在後台設定，env 檔不需要手動編輯。完整清單見附錄 13.3。

### 5.3 資料庫、遷移與資料表（`app/database.py`）

**連線**：`get_db()` 回傳 aiosqlite 的子類別 `_Db`，`row_factory = aiosqlite.Row`、`PRAGMA foreign_keys = ON`，並註冊 SQL 函式 `md_plain(text)`（富文字轉純文字，供搜尋）。每個請求或工作自己開一條連線：

```python
db = await get_db()
try:
    ...
finally:
    await db.close()
```

沒有連線池。在執行緒裡跑的程式（sysconfig、ai、backup、cli、monitor）直接用同步 `sqlite3.connect(DB_PATH)`。

**並行**：沒有開 WAL、一般連線等鎖最多 20 秒（`get_db()`、`sysconfig._write`；其他用 Python 預設的 5 秒），靠「單一 uvicorn worker + 短交易」。需要樂觀鎖的寫入用 `BEGIN IMMEDIATE`（`app/routes/tasks.py` 的 `_hold()`）後比對 `if_match`，不符回 409。

**寫入的三條規則**（違反時會出現 `database is locked`，`tests/api/test_locking.py` 會抓）：① async 程式裡存設定一律 `await sysconfig.off_loop(sysconfig.save_…, …)`，不直接呼叫：同步寫入等鎖時會卡住 event loop，而握著鎖的請求正好需要它才能 commit，整台伺服器會停 5 秒。② 交易裡先讀再寫時，用 `BEGIN IMMEDIATE` 開始（`activity()`、`_hold()` 已處理），否則兩個請求同時升級成寫入，其中一個會立刻失敗。③ async 程式裡不直接開資料庫（`sqlite3.connect`），讀取也一樣；用 `get_db()` 或 `asyncio.to_thread`。測試時由 `tests/guarded.py` 檢查。`get_db()` 的查詢一執行就把結果讀完（`_Rows`），不會留著讀取鎖：只讀第一筆就放著的查詢會讓同一請求的存檔立刻失敗，鎖還會留到請求結束之後。內部設定在啟動時一次讀進記憶體（`sysconfig.load`），之後 `_read` 不碰資料庫。

**觸發器要在最舊的 SQLite 上能用**：觸發器內的 INSERT／UPDATE／DELETE 不能寫 `main.` 或 `temp.` 前綴（實測 3.45.1 到 3.50.1 都拒絕，3.53.1 可以）。`tests.yml` 在 Ubuntu 22.04／24.04 與 Debian 12／13 各跑一次。

**遷移**（沒有 migration 框架、沒有版本表）：

- 啟動時 `init_db()` 冪等執行：`CREATE TABLE IF NOT EXISTS`。
- 增量欄位：`PRAGMA table_info(t)` 檢查，缺的欄位 `ALTER TABLE ADD COLUMN`（欄位清單放在 tuple 常數如 `GANTT_COLS`、`PROJECT_COLS`）。
- 放寬欄位限制（SQLite 不能直接拿掉 `NOT NULL`）：看 `PRAGMA table_info` 決定要不要重建，建新表 → 複製 → 換名 → 重建索引，包在同一個 SAVEPOINT（例：`aipm_my.personal_user_optional`）；`init_db` 與 `backup.restore` 都要呼叫。
- 一次性資料轉換：以 `settings` 的 `_migr_*` 標記鍵防重跑（例：`_migr_board_section`、`_migr_richtext`、`_migr_rollup_v1`）。
- 模組自己管自己的表：`audit.ensure`、`ai.ensure`、`aipm.ensure`、`aipm_my.ensure`、`sync.install` 由 `init_db` 呼叫；`report_defaults` 由 `app/routes/reports.py` 用到時才建立。

**Trigger**：

- 永久：`tasks_closed_at*`、`tt_started_*`、`tasks_unblock_closed`、同步擷取 trigger（`sync.install`）。
- 每條連線的 TEMP trigger：活動紀錄（第一次寫入時才裝，唯讀連線零成本）、Teams 變更擷取。操作者經 contextvars（`ACTOR`、`FRESH`、`SYSTEM`）寫進 TEMP 表 `tt_actor` / `tt_auto` / `tt_new`。

**資料表**：38 張永久表 + 3 張 TEMP 表（`tt_actor`、`tt_auto`、`tt_new`）。

| 類別 | 資料表 | 可重用？ |
|---|---|---|
| 系統基礎 | `settings`、`users`、`sessions`、`audit_log`、`profile`、`notifications` | 可重用 |
| 組織 | `org_units`、`org_members` | 可重用 |
| 通知 | `teams_queue`、`change_log` | 可重用（change_log 欄位偏看板） |
| AI | `ai_providers`、`ai_usage` | 可重用 |
| 入口網站 | `nodes`、`auth_links` | 有入口網站需求才用 |
| 同步基礎 | `sync_state`、`sync_ctx`、`sync_clock`、`sync_tomb`、`sync_devices`、`sync_blobs`、`sync_log`、`sync_sent_blobs` | 可重用（設計） |
| 儀表板 | `dash_snap` | IPMS 專屬 |
| 看板 | `tasks`、`task_comments`、`task_members`、`task_watch`、`task_time`、`task_images`、`task_activity` | IPMS 專屬 |
| AI PM／助理 | `aipm_messages`、`aipm_items`、`aipm_runs`、`aipm_personal`、`aipm_uploads`、`aipm_meetings`、`aipm_closures` | IPMS 專屬 |
| 報表 | `report_defaults` | IPMS 專屬 |

欄位摘要見附錄 13.2。

### 5.4 路由模組（`app/routes/`）

共 223 個 decorated endpoint，加上 `app/main.py` 的 14 個 = 237 個。

| 模組 | prefix | 端點數 | 內容 | 歸類 |
|---|---|---|---|---|
| `tasks.py`（4358 行） | `/api/tasks`、`/api/notifications` | 43 | 看板 CRUD、留言／子任務、工時、附件、甘特、Excel/MSPDI、活動紀錄 | IPMS |
| `system.py` | `/api/system` | 39 | AD、Entra、Teams、監控、安全、備份、TLS、網路、apply、示範資料、狀態、稽核、系統資訊、版本、升級 | 可重用 |
| `sync.py`（2055 行） | `/api/sync` | 29 | 版本／更新包、長輪詢、連結、裝置、push/pull、blob、單機版本機控制 `/client/*` | 設計可重用 |
| `ai.py` | `/api/ai` | 15 | AI 設定、服務 CRUD／測試、playground、用量、ask 與看板相關建議 | 前半可重用 |
| `nodes.py` | `/api/nodes`、`/api/my/nodes` | 15 | 入口網站樹、個人區 | 入口網站 |
| `auth.py` | （無） | 14 | `/api/auth/*`、`/api/users`、`/api/people` | 可重用 |
| `aipm.py` | `/api/aipm` | 10 | 專案 AI PM | IPMS |
| `org.py` | `/api/org` | 10 | 組織架構 | 可重用 |
| `reports.py` | （無） | 10 | 日報範本與產生 | IPMS／公司專屬 |
| `tutorials.py` | （無） | 10 | 教學影片：清單、播放（Range）、上傳、單機版下載 | 可重用 |
| `aipm_my.py` | `/api/aipm-my` | 9 | 個人 AI 助理 | IPMS |
| `auth_links.py` | `/api/auth-links` | 7 | 快速連結 | 入口網站 |
| `local.py` | `/api` | 7 | 單機版本機程式（`/api/local/*`、`/api/launch/{id}`）與網站圖示抓取 `/api/icons/fetch` | Windows 工具可重用 |
| `settings.py` | `/api` | 6 | 設定讀寫／預設／重設、JSON 匯出入 | 可重用 |
| `search.py` | `/api` | 5 | 搜尋、圖示管理 | 入口網站 |
| `profile.py` | （無） | 3 | 個人偏好 | 可重用 |
| `dashboard.py` | （無） | 1 | `/api/public/dashboard` | IPMS |

### 5.5 請求流程與 middleware

Starlette 中「最後註冊的 middleware 最外層」。註冊順序是 `harden_icons` → `audit_trail` → `auth.gate` → `i18n.middleware`，所以實際流程：

```
請求 ─▶ i18n.middleware   設定語言 contextvar；英文時回程翻譯 JSON 的伺服器欄位
     ─▶ auth.gate         CSRF 標頭、登入、must_change_password、訪客白名單、管理員路徑
     ─▶ audit_trail       handler 跑完後依 audit.ROUTES 記稽核（含 HTTP 結果）
     ─▶ harden_icons      頁面與 /assets/ 加 Cache-Control: no-cache；
                          /resource/icon/ 加 sandbox CSP + nosniff；
                          非 GET 的 /api/ 呼叫後 sync.poke() 喚醒長輪詢
     ─▶ router handler    Depends(current_user / require_admin / history_guard)
                          handler 內物件層級權限（board_access、SQL scope）
```

### 5.6 登入、session、CSRF、限速（`app/auth.py`、`app/routes/auth.py`）

| 項目 | 做法 |
|---|---|
| Session | `secrets.token_urlsafe(32)` 放 cookie `tt_session`（HttpOnly、SameSite=Lax、https 時 Secure、path /）；資料庫只存 SHA-256。閒置逾時（滑動，`last_seen` 最多每 5 分鐘更新）+ 絕對上限。新登入時清除過期 session。 |
| 裝置 token | 只在 `/api/sync/*` 接受 `Authorization: Bearer`；資料庫存雜湊；閒置 90 天刪除 |
| CSRF | 所有非 GET/HEAD/OPTIONS 的 `/api/` 請求必須帶 `X-Tool-Table: 1`；兩版都強制、最先檢查；缺少回 403「缺少 X-Tool-Table 標頭」。自訂標頭會觸發 CORS preflight，而伺服器從不放行，所以別的網站無法呼叫。SameSite=Lax 是第二道。 |
| 限速 | 記憶體內 `defaultdict(deque)`，分 `ip:` 與 `user:` 鍵；預設每帳號 8 次、每 IP 20 次、15 分鐘內（後台「登入安全」可改）→ 429。重啟歸零、單 process。nginx 另有限速區。 |
| 本機密碼 | `hashlib.scrypt` n=2^14、r=8、p=1、16 bytes salt，存成 `scrypt$n$r$p$salt$digest`，常數時間比對 |
| 緊急帳號 | 角色 `superadmin`、來源 `local`；`python -m app.cli local-admin`（`--reset`、`--password-stdin`）；安裝時密碼寫入 `/etc/tool-table/` 下 root 專用檔；`must_change_password` 強制改密碼 |
| 首次登入 | AD/Entra 新帳號角色為 `guest`（`roles.NEW_ACCOUNT_ROLE`），等管理員開通 |
| 重新導向 | `_safe_next()` 防開放式重新導向；前端 `login.js` 也清理 `next` |
| 稽核 | 登入成功、失敗、登出都寫 `audit_log` |

**AD/LDAP（`app/ldapauth.py`）**：ldap3、唯讀連線；兩種模式（唯讀服務帳號 search+bind，或 UPN 直接 bind）；空密碼在送 LDAP 前就拒絕（防匿名 bind）；LDAPS/StartTLS，CA PEM 在後台貼上；屬性可設定；群組限制用 `user_filter`；每個函式都接受明確設定，所以「測試」可以用尚未儲存的值。只支援單一伺服器 URL。

**Entra ID（`app/entra.py`）**：瀏覽器 OIDC authorization code + PKCE；記憶體內 PENDING 狀態 10 分鐘；檢查 issuer、audience、tenant、nonce、到期；可限群組；用使用者自己的 token 讀 Graph（User.Read），選用 User.Read.All 做目錄搜尋。

**目錄同步（`app/dirsync.py`）**：定期重讀已知帳號資料，只讀，不停用帳號。

**AD 人員名冊（`app/roster.py`、`app/routes/roster.py`）**：`ldapauth.read_everybody` 分頁讀取所有人員（每頁 500、最多 20,000），排除電腦與已停用的帳號；讀到的內容先留在記憶體（30 分鐘），管理員選好部門才寫進 `directory_people`。名冊裡的人不是 `users`，所以不影響 @ 名單、組織架構與訪客清單；按「開通」才建立帳號，每個人各記一筆稽核。沒有服務帳號時用操作者自己的帳密 bind，不儲存；有的話背景工作每 24 小時更新，失敗後隔 1 小時再試。AD 已停用或找不到的人標示後保留 30 天。測試用 `tests/fake_ad.py`（說真的 LDAP 協定的小伺服器）。

### 5.7 權限模型（`app/roles.py` + `app/auth.py` gate）

| 角色 | 標籤 | 權限 |
|---|---|---|
| `superadmin` | 本機最高管理員 | 緊急帳號，全部 |
| `board_admin` | 看板總管理者 | 全部卡片讀寫 |
| `board_viewer` | 看板總管理者（唯讀） | 全部卡片唯讀，可留言 |
| `dept_admin` | 部門看板管理者 | `scope_departments`（含子部門）讀寫 |
| `dept_viewer` | 部門看板管理者（唯讀） | 部門唯讀 |
| `pm` | PM | `scope_departments`（含子部門；`["*"]` = 全公司）唯讀，可留言；別人的卡片只能改時程欄位（`pm.PLAN`）與歸屬的專案，負責人會收到通知（`board_access()["plan"]`、`app/pm.py`） |
| `user` | 使用者 | 自己、被指派、被 @ 的卡片 |
| `guest` | 訪客（未開通） | 白名單內的少數 API |

- `sys_admin` **不是等級而是旗標**（「系統管理」），可加在任何非訪客等級上，只給後台權限、不給看板權限。`is_sysadmin(user)` 是唯一判斷點。
- 上下級：`team`（`users.manager_id` 底下所有人）配合設定 `board_supervisor`（rw/ro/off）。
- 物件狀態權限：關閉超過 `board_history_hours`（預設 72）的「歷史案件」對所有人唯讀，由 `history_guard` dependency 強制。

權限分三層套用：

1. **路徑閘門**（`auth.gate`）：`PUBLIC_EXACT` / `PUBLIC_PREFIX` 白名單；未登入 API 回 401、頁面 303 到 `/login?next=`；訪客白名單 `GUEST_API` / `GUEST_READ`；非管理員擋 `ADMIN_PAGES`、`ADMIN_ANY_METHOD`、`ADMIN_WRITE`。
2. **Dependencies**：`Depends(require_admin)`（403「需要管理員權限」）、`Depends(current_user)`（401「請先登入」）、`Depends(history_guard)`。
3. **Handler 內物件層級**：`roles.board_access(user)` 回傳 view/edit 範圍，`app/routes/tasks.py` 的 `_scope_sql` 等組 WHERE 子句；入口節點用 `app/node_access.py hidden_ids()`。

### 5.8 設定與密鑰加密（`app/routes/settings.py`、`app/sysconfig.py`）

**公開設定**（站名、外觀、導覽、首頁、看板…）：

- `DEFAULT_SETTINGS` dict 同時是每個鍵的說明文件；`ENUMS` 列允許值；`validate_setting(key, value)` 驗證。
- `read_settings(db)` = 預設值合併資料庫 JSON（未知鍵忽略）；`write_settings` 用 `ON CONFLICT(key) DO UPDATE`。
- `/api/settings/reset` 只刪非 `_` 開頭的鍵。

**系統設定**（私密，不會經 `/api/settings` 回傳或匯出）：

- dataclass `Ldap`、`Entra`、`Teams`、`Security`、`Backup`，存成 `_sys_*` 鍵的 JSON。
- `_merge(cls, stored, env_defaults)`：後台值優先，env 當舊安裝的預設。process 內 `_cache` + `invalidate()`。
- 有密鑰的 `Ldap`、`Entra` 有 `public()`：去掉 `*_enc` 欄位，改給 `*_set: bool`；Teams 的 webhook URL 存在各頻道的 `url_enc`，由 `app/teams.py` 處理。
- 儲存模式 `save_ldap(values, password)`、`save_entra(values, secret)`：密鑰為 None = 保留、"" = 清除；`save_teams/save_security/save_backup(values)` 只合併已知欄位。

**密鑰加密**：AES-256-GCM（`cryptography` 的 `AESGCM`），12 bytes nonce，`purpose` 字串當 associated data（例："ldap-bind"、"entra-secret"），存成 `v1:` + base64。金鑰是 `<data>/.secret.key` 的 32 random bytes，第一次使用時以 `O_EXCL`、0600 建立，會包進備份。解密失敗回 ""（視為未設定；AI 服務會顯示「金鑰無法解密」而停用）。加密對象（括號內是 purpose）：LDAP bind 密碼（`ldap-bind`）、Entra client secret（`entra-secret`）、Teams webhook URL（`teams-url`）、AI API key（`ai-key`）。

**`settings` 表的鍵命名**：`_` 開頭 = 私密系統設定；`_migr_*` = 一次性遷移標記；其他 = 公開設定。

### 5.9 伺服器端 i18n（`app/i18n.py`、`app/i18n_en.json`）

- 伺服器字串一律寫繁中；`app/i18n_en.json` 是扁平的「中文 → 英文」字典（HEAD 有 1021 筆），佔位符 `{0}`、複數 `{0|day|days}`。
- 語言：`X-Lang` 標頭 → `tt_lang` cookie；背景工作用帳號語言。存在 contextvar `LANG`。
- middleware 在英文時緩衝 `/api/*` 的 JSON 回應，只翻譯伺服器產生的欄位（`detail`、`msg`、`message`、`label`、`error`…，加上各路徑的 `PATH_FIELDS`），**絕不翻譯使用者內容**。
- `tr(zh, *args)`：程式自己組輸出時用（Excel、Teams）。`carry(fn)`：把語言帶進 executor 執行緒。`answer_lang()`：在 AI system prompt 加語言指示。
- 健康檢查與系統資訊用 inline 的 `Z(zh, en)`；稽核 LABELS 是 (zh, en) tuple。

### 5.10 稽核紀錄（`app/audit.py`）

- `ROUTES` dict：(method, route template) → 動作代碼（HEAD 有 54 條路由；`LABELS` 有 58 個動作代碼，含登入、清除等不經 ROUTES 的動作，每個是 (中文, 英文)）。
- middleware 在 handler 之後記錄，`ok = status < 400`，失敗附「失敗（HTTP n）」；handler 可用 `request.state.audit_target` / `audit_detail` 補充。
- `log()` 自己開連線、絕不拋例外。
- 保存天數 180–3650（預設 366），存在 `_audit` 設定；每日 `purge_if_due()`，清除動作本身也記錄。
- 查詢：日期範圍 ≤ 365 天（預設 7 天）、offset 分頁；CSV 匯出 `/api/system/audit.csv`。
- 還原備份時保留比備份新的稽核列；稽核不同步。

### 5.11 背景工作（`app/main.py` `_scheduler`）

不是獨立服務，是 process 內的 asyncio task，每 60 秒一輪，以 `tick` 計數分派。每項工作獨立 try/except（多數記到 logger `tool_table`，備份、每日專案通知、圖片清理失敗時直接略過）；`SYSTEM` contextvar 為 True，變更歸屬「系統」。

| 頻率 | 工作 | 版本 |
|---|---|---|
| 每分鐘 | `backup.run_scheduled`（executor）、`projects.run_daily_if_due` | 兩版 |
| 每分鐘 | `monitor.tick` | 伺服器 |
| 每 5 分鐘（`tick % 5 == 3`） | `dirsync`（依 AD 驗證設定的間隔）、`roster`（有服務帳號時每 24 小時） | 伺服器 |
| 每 10 分鐘（`tick % 10 == 3`） | `aipm.start_tick`（AI PM 審視與巡檢） | 伺服器 |
| 每小時（`tick % 60` = 5 / 7 / 9 / 11） | 孤兒圖片清理／儀表板 snapshot／稽核清除檢查／健康檢查 | 兩版 |
| 每 10 秒（`_teams_loop`） | `teams.flush()`，每 3 輪 `teams.digest()` | 伺服器 |

單一 worker 是刻意的：SQLite + process 內狀態（限速、Entra PENDING、連結代碼、長輪詢 Event）。需要 root 的主機動作走 systemd path unit（第 8.4 節）。

### 5.12 備份與還原（`app/backup.py`）

- 完整（`tool-table-YYYYmmdd-HHMMSS-full.tar.gz`）與增量（`-inc`）封存。
- 內容：SQLite 線上備份（`src.backup(dst)`）、`.secret.key`、icons/、attachments/、templates/（報表範本 .xlsx）、tutorials/（index.json 與字幕；`.mp4` 不放進封存，只在備份資料夾的 `videos/` 存一份，manifest 記 `"in": "videos"`，同一顆磁碟用硬連結，還原時缺影片不會失敗）、`manifest.json`（每個檔的大小、mtime、sha256、在哪個封存、DB checksum、DB ↔ 檔案參照檢查 `check_refs`）、`meta.json`。
- 依鏈清除：保留天數到期，但保留後續增量需要的完整備份；增量可組合成單一封存供下載。
- `restore()`：先做安全備份、重跑富文字遷移、保留較新的稽核列、解壓時檢查 tar 成員。
- 預設排程（`_sys_backup`）：完整每週日 03:30、增量每 6 小時、保留 14 天。
- 主機層另有 `tool-table.sh backup/restore` 與 `tool-table-backup.timer`（第 8.5 節）。

### 5.13 健康檢查、監控、系統資訊

| 模組 | 內容 |
|---|---|
| `app/health.py` | 一張表：每項 {key, group, name, level, detail}，level 為 ok / warn / fail（3 級），`HINTS` / `HINTS_EN` 附修法；結果（中英兩份）存在 `_health_last`；每小時自動、`POST /api/system/status/check` 立即檢查，兩者都跑完整項目（含 AD、Entra 連通與 DB quick check 等慢項目） |
| `app/monitor.py` | 每分鐘：磁碟、記憶體、負載、溫度、RAID、重開機、備份新舊、HTTPS 憑證到期、nginx；每 10 分鐘 AD/Entra 連通；每小時 DB quick check；告警、提醒、恢復都送 Teams |
| `app/sysinfo.py` | 即時讀取硬體、OS、執行環境、服務、dpkg、Python 套件（`importlib.metadata`），非 root 也能跑，可下載 JSON |

`/api/health` 公開回 `{status, version}`，供 nginx、launcher、doctor、CI 探測。

**後台即時更新（`app/live.py`，v26.52.0 起）**：後台的資料很多不經過看板的同步（帳號、組織、稽核、設定、備份檔、憑證），所以另有一組編號。

- **資料庫**：trigger 替每一類資料（`users`、`org`、`nodes`、`auth_links`、`ai`、`audit`、`settings`，以及每個 `_` 開頭的內部設定各一類，例如 `_sys_backup`）在 `live_topics` 加一；內容沒變的寫入不算。直接改資料庫的指令與排程也算在內。
- **檔案**：圖示、備份、教學影片、報表範本、憑證、升級狀態看檔案的時間與大小；備份放在網路磁碟而沒有回應時，最多等 2 秒就沿用上次的結果。
- **還原備份**：整個資料庫換掉，編號可能剛好相同，所以另有 `db`（資料庫檔案本身），它一變頁面就全部重讀。
- **`GET /api/system/live?seen=`**（只有系統管理）：有變就立刻回答，沒變最多等 25 秒。經過本服務的變更由 `sync.poke()` 立刻叫醒，其他的 5 秒內。這個請求**不會延長登入時間**；超過一分鐘沒有人動過頁面時，頁面自己重讀的請求帶 `X-Unattended`，也不會延長，所以開著不用的後台頁面照樣會依「閒置登出」登出。
- **頁面**：`ui/src/admin/live.js` 的 `useLive(類別, 重新讀取)`；正在填的欄位由 `ui/src/draft.js` 的 `follow()` 保留。

### 5.14 升級與版本（`app/upgrade.py`、`app/version.py`）

- `upgrade.py`：解析 `CHANGELOG.md` / `.en.md` 表格（regex `ROW`，TYPES = X 核心架構、Y 功能、Z 修正、— 初版）；`git ls-remote` 取遠端 HEAD（快取 60 秒）；從 raw.githubusercontent.com 以 commit 釘住讀新版 changelog（快取 300 秒）；`request()` 原子寫入要求檔；`status()` 讀 root 寫的狀態；`available()` 在單機版回 False。
- `version.py`：檔案內容指紋 build（sha256 前 16 碼）與 deps（requirements.txt 前 12 碼），決定單機版自我更新或需重裝；`package()` 打更新包 zip。詳見第 7.5 節。
- 頁尾版號：`/api/public/branding` 回 version 與 commit（`git rev-parse --short=7 HEAD`，單機版沒有 .git 所以為空）。

### 5.15 通知

- **站內通知**：`notifications` 表（kind：assigned、mention、comment、subtask、project、card，以及 AI PM 的 aipm、aipm_my、aipm_close），`/api/notifications` 列出與標已讀；會同步到單機版（AI PM 的三種除外）。
- **Teams**（`app/teams.py`）：Teams Workflow「收到 webhook 時張貼到頻道」URL（不需 Entra app）、Adaptive Cards；每個頻道可選事件（changes / project / system / health）與範圍；URL 加密存放；`teams_queue` 最多重試 3 次；變更彙整在安靜 `quiet_seconds`（60）秒後送出。
- **沒有 e-mail**：沒有 Graph sendMail 或 SMTP 實作。

### 5.16 AI 服務（`app/ai.py`）

- 五種呼叫協定：`openai`（OpenAI 相容，含 Ollama、LM Studio、vLLM、llama.cpp、LocalAI、各種 gateway）、`azure_openai`、`anthropic`（SDK）、`gemini`、`bedrock`（除 anthropic 外都用 urllib）。
- `PRESETS` 依廠商分組：cloud_token、cloud_monthly、onprem。
- 全域設定 `_ai`：enabled、allow_cloud（未允許前雲端服務不可用）、mode（fallback 依序備援 / parallel 並行比較）、timeout 120、max_output_tokens 16000、temperature 0.2、images_to_cloud、system_prompt。
- `blocked_reason()`：停用、未允許雲端、金鑰無法解密、缺 model/deployment/base_url、預算用盡、月 token 額度用盡。
- `call()` 絕不拋例外，每次呼叫寫 `ai_usage`（token、成本、延遲、成功與否、用途、使用者）；去掉 `<think>` 區塊；圖片只送標記 vision 的服務，雲端還要 images_to_cloud。
- 路由以 `_run()` 在 executor 執行並 `i18n.carry`。
- 上層（IPMS 專屬）：`app/ai_assist.py`（報告、建議、專案草稿，只用提問者看得到的資料）、`app/aipm.py`（專案 AI PM：提案需專案負責人或看板管理者核准才套用，可復原）、`app/aipm_my.py`（個人助理）。

### 5.17 匯入匯出與附件

- JSON 入口網站匯出入：`/api/export`、`/api/import`（可重用模式）。
- Excel：`app/xlsx_export.py`（單一工作表進度報表，以「系統ID」欄可再匯入）、`app/gantt_export.py`（甘特工作表；MS Project XML MSPDI）。IPMS 專屬。
- `app/dailyreport.py`：在 XML 層級填公司 .xlsx 範本、保留原始位元組。**公司專屬，範本內容不可重用或公開。**
- 附件（`app/images.py`）：存 `<data>/attachments/<random>.<ext>`；用 magic bytes 判斷內容（PNG/JPEG/GIF/WebP、PDF、OLE2、OOXML、UTF-8/UTF-16/Big5 文字；不接受 SVG）；圖片 10 MB、檔案 25 MB、每卡 30 個、每則留言 10 個；只經 `/api/tasks/{id}/images/{aid}` 在可見性檢查後送出，帶 nosniff 與 sandbox CSP。
- 網站圖示（`app/favicon.py`）：先讀 head link、再 `/favicon.ico`，只有公開主機才問公開 favicon 服務，**內部主機名稱絕不送給第三方**。

### 5.18 API 文件

`/docs` 是自帶的 Swagger UI 頁（`frontend/apidocs.html` + `frontend/assets/js/apidocs.js`，後者替 "Try it out" 加上 `X-Tool-Table` 標頭）。`/openapi.json` 由 `app/apidocs.py` 補強。`TOOL_TABLE_API_DOCS=admin`（預設）時伺服器版只有管理員看得到，單機版因不登入等同公開。

### 5.19 反覆出現的程式模式

| 模式 | 做法 |
|---|---|
| 錯誤 | `raise HTTPException(status, detail="繁中句子")` → `{"detail": "..."}`；英文由 i18n middleware 處理。409 衝突才用結構化 `{"msg", "field", "current"}` |
| 狀態碼 | 400 驗證／業務、401 未登入、403 權限／訪客／歷史／CSRF、404、409 if_match 衝突、429 限速、503 目錄連不上；422 用 pydantic 預設 |
| 驗證 | pydantic v2 `Field(min_length/max_length/pattern)` + `@field_validator` 丟中文 ValueError；regex 常數（`DATE_RE`）；URL scheme 封鎖 `unsafe_url/check_url`（javascript:、data:、vbscript:） |
| 樂觀鎖 | 請求帶 `if_match {欄位: 看到的值}` → `BEGIN IMMEDIATE` → 比對 → 409 |
| 分頁 | offset（稽核）、keyset（`before` + `limit`，活動紀錄）、簡單 `limit` 上限；沒有通用 paginator |
| 時間 | `CURRENT_TIMESTAMP`（UTC）記建立／更新，顯示時一律轉當地時間（前端 `TT.utcLocalFull／utcLocalShort／utcLocalDay`，伺服器 `period.local_stamp／local_day_of_stamp`）；稽核與 AI 用量用伺服器本地時間；看板日期是瀏覽器決定的本地字串 `YYYY-MM-DD[THH:MM]`，伺服器不猜時區，需要「今天」的端點由前端傳入；同步時鐘是 UTC 毫秒加偏移 |
| ID | 本地 `INTEGER AUTOINCREMENT` + 要同步的表另有 `uid`（`lower(hex(randomblob(16)))`）與唯一索引 `ux_<table>_uid` |
| 刪除 | 多為硬刪除 + FK CASCADE / SET NULL；同步刪除用墓碑；只有語意需要時才軟刪（`users.active`、`nodes.is_active`） |
| 不能拖垮主動作 | 稽核、Teams 擷取、活動 trigger、啟動遷移都包 try/except |
| 阻塞工作 | LDAP、AI HTTP、備份、圖片清理用 `loop.run_in_executor(None, ...)` |
| 文件化 | 每個模組開頭的 docstring 是長篇設計說明（目的、資料模型、規則） |

---

## 6. 前端架構

### 6.1 頁面與載入順序

除了 `apidocs.html`（只載 Swagger UI 與 `apidocs.js`，不載 `common.js`），每頁的 `<head>` 相同：`lang="zh-Hant-TW"`、`data-theme="dark"`、`data-bg="aurora"`、`viewport-fit=cover`、`color-scheme "dark light"`，以及 `.backdrop > .grid-lines`。

- Script：`profile.js` → `i18n/en.js` → `i18n.js` →（入口網站另載 `vendor/tiptap/tiptap.min.js`）→ `common.js` → 頁面模組。
- CSS：`base.css` → 頁面 css → `tactical.css`（最後，覆蓋外觀）。

| 頁面 | 內容 | 頁面模組 |
|---|---|---|
| `frontend/index.html` | 入口網站 SPA：topbar、側欄、`main#view`、命令面板 | portal、board、gantt、projects、radar、help*、ai*、dailyreport、sync、clock |
| `frontend/admin.html` | 後台：`aside.rail` + `main#stage` | admin、admin-org |
| `frontend/login.html` | 左側介紹、右側登入卡 | login |
| `frontend/dashboard.html` | 公開進度看板（免登入、自動更新、TV 模式） | dashboard |
| `frontend/link.html` | 核准單機版連結（共用 login.css） | link |
| `frontend/apidocs.html` | Swagger UI | apidocs |

`/manifest.webmanifest` 由伺服器依設定產生（PWA：standalone、192/512/maskable 圖示、搜尋與後台捷徑）。頁面與 `/assets/*` 都帶 `Cache-Control: no-cache`，資產不加 `?v=`。

### 6.2 JS 模組

| 模組 | 全域 | 作用 | 歸類 |
|---|---|---|---|
| `profile.js` | `TTProfile` | 開頁時同步 XHR `GET /api/profile`；偏好存伺服器不存 localStorage；寫入 400 ms debounce、pagehide 時 keepalive 送出；單機版每 20 秒 presence 心跳 | 可重用 |
| `i18n.js` | `_t`、`_tc`、`TTI18n` | 前端翻譯（6.7） | 可重用 |
| `common.js` | `TT` | api、el、esc、svg、toast、store、外觀／主題、PWA、me/userMenu/avatar/langButton、confirmDanger、topModal、richInput…；註冊 service worker | 可重用 |
| `clock.js` | `TTClock` | 伺服器校時時鐘、ISO 週、netinfo | 選用 |
| `help.js` + `help-zh.js` / `help-en.js` | `TTHelp` | 說明頁（6.8） | 架構可重用 |
| `../vue/pages.js`、`admin.js`、`front.js`（登入頁、戰情室、連結單機版）、`shared.js`（原始碼 `ui/src`） | `TTVue` | 用 Vue 做的頁面：`show(view, 名稱, props)`、`leave()`；`route()` 每次換頁先呼叫 `leave()`。`open(名稱, props)` 開一個疊在頁面上、換頁也留著的視窗（卡片編輯視窗、任務視窗、賈維斯、「AI 建議」、選取卡片的那一列、匯出與匯入、通知鈴、提醒、日報、任務雷達、搜尋面板）。`place(元素, 名稱, props)` 把一直都在的東西（側欄、頁首、同步狀態、訪客的提示、拖曳網址時的提示；後台的選單與頁首）畫進頁面上的一個元素，之後用傳回的 `set({ … })` 換內容。甘特圖的外框也是（`ui/src/gantt`），長條由 `gantt.js` 的 `TTGantt.chart()` 畫 | 可重用 |
| `login.js`、`link.js`、`apidocs.js` | — | 登入、連結核准、API 文件 | 可重用 |
| `admin.js`、`admin-org.js` | `TTOrg` | 後台（6.10）、組織圖 | 可重用 |
| `sync.js` | `TTSync` | 長輪詢即時更新；單機版同步狀態與衝突處理 | 設計可重用 |
| `portal.js` | `TTPortal` | 入口網站外殼與路由；側欄、頁首、搜尋面板的內容（畫面由 `ui/src/frame` 畫，關閉 Vue 時由它自己畫） | 外殼可重用 |
| `board.js` + `board-*.js`（ES modules，見下方）、`gantt.js`、`projects.js`、`weekly.js`、`radar.js`、`aiassist.js`、`aipm.js`、`aipm-my.js`、`dailyreport.js`、`dashboard.js` | `TTBoard` 等 | 看板領域功能 | IPMS 專屬 |

**看板（`board.js`）是唯一拆成多個檔案的模組**，用瀏覽器原生的 ES modules，不需要編譯：

- `board.js` 是入口（`<script type="module">`，和其他 `defer` 腳本依同一順序執行），對外仍只有 `window.TTBoard`。
- 「待辦看板」頁面和首頁的看板區塊有 Vue 版（`ui/src/pages/Board.vue`、`ui/src/pages/links/BoardPart.vue`，共用 `board/Kanban.vue`），用 `TTBoard.kit` 取得同一份資料與函式；`board.js` 的 `mount()` 是舊版。
- 編輯視窗與任務視窗也有 Vue 版（`ui/src/editor`、`ui/src/window`）。入口仍是 `board-editor.js` 的 `openEditor()` 與 `board-window.js` 的 `openNavigator()`：先試 Vue 版（`TTVue.open('editor', …)`、`TTVue.open('window', …)`），關閉試用或畫不出來時才用 `board-editor*.js`、`board-window*.js`。Vue 版要用的函式列在 `board-editor-kit.js`，兩版共用的名稱、欄位值與活動紀錄的句子在 `board-editor-text.js`。
- `board-core.js` 放固定清單與共用狀態（`tasks`、`settings`、`meInfo`…），**不 import 任何看板檔**，所以其他檔案載入時就能用它。
- `board-schedule.js`（排程區塊）、`board-subtask.js`（子任務欄位與計時）、`board-controls.js`（選單、移動、轉卡片、刪除）由編輯視窗和任務視窗共用：改一處，兩邊一起變。例外：子任務欄位在 Vue 版是另外畫的（`ui/src/editor/SubFields.vue`、`ui/src/window/Facts.vue`），只有儲存的程式（`subtaskSaver`）共用。
- 編輯視窗（`board-editor*.js`）與任務視窗（`board-window*.js`）各由一個主檔加幾個部分組成。主檔建立一個共用物件（編輯視窗是 `dlg`、其中的留言與子任務是 `th`、任務視窗是 `nav`），依序呼叫各部分；每個部分在結尾用 `Object.assign` 交出別人要用的東西。
  - 會變動的狀態一律寫 `dlg.x`，**不要解構成區域變數**，否則拿到的是舊值。開頭 `const { … } = dlg` 只放不會變的函式與元素。
  - 較後面的部分才提供的函式，寫 `dlg.fn()`，等到執行時才讀。
- 其他檔案可以互相 import，但只能在函式執行時使用對方；載入當下只能用 `board-core.js` 的東西，否則會因為循環引用而出錯。
- import 進來的變數只能讀。要改別的檔案的狀態，呼叫它提供的 `putXxx()`。
- 新增檔案時，`index.html` 的 `modulepreload` 與 `sw.js` 的 `SHELL` 都要加（`tests/ui/files.spec.js` 會檢查）。

模組之間用全域溝通（`window.TTAI?.on`、`TTBoard.find(...)`）和自訂 DOM 事件（`tt:theme`、`tt:perf`）。

### 6.3 開機流程與狀態

1. `profile.js` 同步載入偏好（prefs、site_lang、account、presence）。
2. `en.js` 定義 `window.TT_I18N_EN`；`i18n.js` 決定語言，英文時用 TreeWalker 改寫靜態 HTML 文字與 title/placeholder/aria-label/alt。
3. `common.js` 定義 `TT`。
4. 頁面模組在 `DOMContentLoaded` 開機。入口網站：`TT.me()` → `/api/settings` → 套語言、外觀、品牌 → 並行載入資料 → 建畫面 → `hashchange` + `route()`。

`TT.me()` 有記憶化：`GET /api/auth/me` → `{user, auth, is_admin, needs_ad_admin, board}`；`must_change_password` 時導到 `/login?change=1`；呼叫失敗（單機版）退成隱含的本機 superadmin。

狀態：每個模組在 closure 裡放一個 `state` 物件，重繪就用 `TT.el()` 重建 DOM。沒有 virtual DOM、沒有 store 套件。

### 6.4 路由

手寫 hash 路由（regex if/else）。

- 入口網站（`portal.js route()`）：`#/`、`#/f/<id>`、`#/search/<q>`、`#/favorites`、`#/recent`、`#/board`、`#/mine`、`#/projects`、`#/project/<id>`、`#/history`、`#/help[/<id>]`、`#/aipm…`、`#/ai…`、`#/card/<id>[/s/<子任務>]`、`#/card/~<uid>`。每次換頁：關手機選單、捲到頂、重跑 `.enter` 動畫。
- **卡片的網址**（`TT.cardAt`，`common.js`）：編輯視窗或任務視窗開著時，網址是那張卡片或子任務的（`pushState`），關閉後回到頁面的網址；重新整理會在原來的頁面上再打開它，「上一頁」就是關閉（有沒送出的內容時先問）。後面的頁面不重畫，所以**要知道目前在哪一頁，用 `TT.cardAt.page()`，不要讀 `location.hash`**。`#/card/~<uid>` 是單機版複製出來的：各份的卡片編號不同，`uid` 相同，由 `GET /api/tasks/link/{uid}` 換成這裡的編號。
- 後台（`admin.js route()`）：`#<panel>`，有 ALIAS（`system → status`）；`auth:true` 的面板在無登入的伺服器（單機版）隱藏；有未儲存變更時先問「放棄未儲存的變更？」，並設 `beforeunload`。
- 快捷鍵：Ctrl/Cmd+K 或 `/` 開命令面板、Ctrl+B 收合側欄。

### 6.5 API helper（`TT.api`）

```js
TT.api(path, { method, body, form })
```

- 一律帶 `X-Tool-Table: 1` 與 `X-Lang: <lang>`。
- 送 JSON（上傳用 FormData），回應解析為 JSON、失敗退回文字。
- 401（`/api/auth/*` 與 `/login` 以外）→ 導到 `/login?next=<path+hash>`。
- 錯誤丟 `Error`，message 取自 FastAPI `detail`（字串、`[{msg}]`、或 409 的 `{msg, field, current}`），並設 `err.status`、`err.detail`。
- 同源、cookie session。

### 6.6 Service worker 與快取版號（`frontend/sw.js`）

- `const CACHE = 'tool-table-v118'`，每次有前端改動的發版加 1。
- `SHELL` 預先快取頁面、CSS、JS 清單——**新增 JS 檔時要加進去**。
- install：`addAll`（錯誤忽略）+ `skipWaiting`；activate：刪除其他名稱的快取 + `clients.claim`。
- fetch：只處理同源、非 `/api/` 的 GET；network-first，離線才用快取，導覽退回快取的 `/` 或 `/admin`。**API 永不快取。**
- 伺服器送 `/sw.js` 帶 `Service-Worker-Allowed: /` 與 no-cache；只在 `isSecureContext` 時註冊（自簽憑證不受信任時安靜失敗）。
- 升級後：後台「版本紀錄」輪詢到版本改變就 reload；單機版 sync.js 輪詢到 build 改變、`registration.update()` 後 reload。

### 6.7 前端 i18n

- 原文是繁中，所有可見字串包成 `_t('中文 {0}', a)`；英文查 `window.TT_I18N_EN`，缺的退回中文並記到 `TTI18n.missing`。
- 複數只寫在英文值：`'{0} {0|card|cards}'`。
- `_tc(ctx, key)`：同一中文詞有多種英文意思時，查 `'ctx|中文'`。
- 語言順序：帳號選擇 → 管理員設定的網站預設（zh-TW / en / auto 跟隨瀏覽器）→ zh-TW。`TT.langButton()` 是「中⇄EN」切換，PUT `/api/auth/lang`。
- 字典：`frontend/assets/i18n/en.json` 是原始（HEAD 有 2720 筆），`en.js` 是產生物。
- `python3 scripts/i18n.py check`：掃描 `frontend/assets/js/*.js`（`i18n.js` 除外）與 `ui/src` 的 `_t('…')`、`_tc('ctx','…')`，列出缺翻譯與佔位符不符，有問題 exit 1。**`_t` 的參數必須是字串常值**，掃描器才看得到。不會報告未使用的鍵。
- `python3 scripts/i18n.py build`：en.json → en.js。

### 6.8 說明頁

- `help-zh.js`（`window.TT_HELP_ZH`）與 `help-en.js`（`window.TT_HELP_EN`）：章節陣列 `{id, icon, title, intro, items:[{h, b}]}`，各 21 章。
- `Help.vue`（或舊版 `help.js`）以 `<details>` 呈現：搜尋、目錄深連結 `#/help/<id>`、全部展開／收合。
- 兩種語言是完整的兩份，不經 `_t`；功能改了要同時更新兩份。
- 情境說明：`TT.helpTip(text)` 顯示「!」泡泡。

### 6.9 主題與 design tokens

- `base.css`：原始 design system。`:root` tokens：`--accent` 系列（color-mix）、`--font`、`--mono`、圓角 `--r-sm/--r/--r-lg/--r-xl`、`--t-fast`/`--t`、`--sidebar-w`、`--header-h`。主題 tokens 在 `[data-theme=dark|light]`：`--bg`、`--surface*`、`--border*`、`--text*`、`--shadow*`、`--danger`、`--success`、`--warning`。元件：`.glass`、`.btn*`、`.icon-btn`、`.input/.select/.textarea`、`.field`、`.switch`、`.segmented`、`.tile`、`.modal*`、`.toast`。
- `tactical.css`：最後載入，是 MF-TOPOMON 戰術 HUD 皮膚（公司 tactical-hud-ui 標準）。
  - 深色「STEALTH OBSIDIAN」（底 `#0B0E11`、accent `#10B981`）、淺色「NATO TACTICAL CHALK」（底 `#ECEEE9`、accent `#2B4C3F`）。
  - 新 tokens：`--surface-raised`、`--reticle`、`--grid-line`、`--on-accent`、`--ok-bg`/`--warn-bg`/`--crit-bg`、`--hud`（Chakra Petch）。
  - 所有圓角 0、關閉 backdrop-filter；32 px 座標格線；9 px 準星角框；HUD 時鐘。
  - **只有一組深／淺配色**，不是 skill 描述的 6 組。
- `<html>` 上的執行期屬性（`common.js applyAppearance`）：`data-theme`（auto/light/dark）、`data-bg`（aurora/gradient/plain）、`data-density`（comfortable/compact）、`data-perf`（low = 無動畫與模糊）、`--accent`（管理員自訂）。
- CSS class 前綴：`kb-` 看板、`g-`/`gantt-`、`pj-`、`radar-`、`ai-`/`aipm-`、`sync-`、`dash-`、`adm-`/`rail-`/`stage-` 後台、`org-`、`rt-` 富文字、`tt-` 共用。

### 6.10 元件與對話框

- 所有 DOM 用 `TT.el(tag, attrs, ...children)` 建；文字預設走 textContent，HTML 字串必須先 `TT.esc`。
- 對話框結構：`.modal > .modal-card[role=dialog][aria-modal=true] > .modal-head / .modal-body / .modal-foot`；Esc 與點背景關閉。
- **`TT.confirmDanger({title, lines, ok, type})`** 是標準刪除確認：`role=alertdialog`、焦點先在「取消」、Enter 不會刪除、可要求輸入指定字才啟用紅色按鈕、Tab 鎖在對話框內、忽略 IME 組字時的 Enter/Esc、防連點、關閉後焦點回原處。
- `TT.topModal()` 讓按鍵只給最上層對話框；`toast(msg, isError)` 2.4 秒（錯誤 4.5 秒）。
- 後台：`modal()`、`confirmDialog()`、`saveBar(onSave, onRevert)`（浮動「有尚未儲存的變更」）、`field()`、`switchCtl()`、`segmented()`、`colorPicker()`。
- 富文字：`TT.richInput(textarea)` 包 Tiptap，存 Markdown，沒動過的文字原樣交回。

### 6.11 響應式與手機規則

主要斷點（max-width）：1100、900（入口網站側欄變抽屜）、820（後台 rail 變頂部列、表格變堆疊列）、720（編輯對話框全螢幕）、640（單欄）、480（topbar 精簡）。

從實戰（CHANGELOG v26.5.1–v26.5.4 的手機修正）學到、必須保留的規則：

- flex/grid 子元素加 `min-width: 0`；長文字 `overflow-wrap: anywhere`；欄位用 `minmax(0, 1fr)`。
- 寬表格在框內捲動（`.adm-scroll`），不讓整頁變寬。
- `.modal` 用 `grid-template-columns: minmax(0,1fr)`，卡片永遠不超過螢幕；`.modal-foot` flex-wrap。
- 重要輸入框 `font-size: 16px`（避免 iOS 放大）；`env(safe-area-inset-*)`；抽屜與對話框用 `100dvh`。
- `@media (hover: none)` 把 hover 才出現的控制項常駐；拖曳把手 `touch-action: none`。

無障礙：`:focus-visible` 用 accent 外框；`prefers-reduced-motion` 關掉動畫與掃描線；圖示 `aria-hidden`、純圖示按鈕有 `title` + `aria-label`。缺口：沒有 skip link。

### 6.12 後台結構（`admin.js` PANELS）

| 群組 | 面板（hash） | 歸類 |
|---|---|---|
| 入口網站 | content 內容、home 首頁版面、quick 快速連結、icons 圖示、settings 外觀與設定 | 入口網站（settings 架構可重用） |
| 系統設定 | status 系統狀態、auth AD 驗證 [auth]、org 組織架構 [auth]、users 帳號管理 [auth]、reports 報表範本 [auth]、audit 稽核紀錄、backup 備份還原、tls HTTPS 憑證、delivery 發送與通知 [auth]、ai AI 接入點、sysinfo 系統資訊、versions 版本紀錄 | 除 reports 外皆可重用 |

`[auth]` 面板在無登入的伺服器（單機版）隱藏。每個面板頂端有健康失敗橫幅（`healthBanner` → `/api/system/status`）。沒有 AD 管理員時顯示 `needs_ad_admin` 橫幅。

### 6.13 登入頁流程（`login.js`）

- 畫面由 `ui/src/front/Login.vue` 畫，關閉 Vue 新版頁面或載入失敗時由 `login.js` 畫；兩版的流程相同，已經輸入的內容會帶過去。
- 從 `/#/card/12` 這類連結進來時，伺服器轉到登入頁的網址沒有 `#` 後面的部分，但瀏覽器會留在網址列；兩版都把它接回 `next`，登入後直接到那一頁。
- `next` 以 `/admin` 開頭時為後台模式：標題「後台登入」、管理員標籤、警語、AD／本機切換（未設定 AD 時只有本機）。
- `GET /api/public/branding` 套外觀、建頁尾「名稱 · vX.Y.Z · ©」。
- `GET /api/auth/status`：未啟用登入或已登入就直接前往 `next`；AD 帳號自動補「@後綴」；Entra 啟用時顯示「以 Microsoft 帳號登入」。
- 表單由 `login.js` 一開始就接手（按鈕在那之前停用、表單為 `method="post"`），瀏覽器不會自己送出，密碼不會進網址；載入中按下的登入會等準備好再送。
- `POST /api/auth/login`；需要改密碼時同一張卡片內進行（12 字元以上）。

---

## 7. 兩種版本與同步

### 7.1 版本開關

只有一個開關 `TOOL_TABLE_AUTH`（`app/config.py`，預設 False）。`scripts/tool-table.sh install` 寫入 `TOOL_TABLE_AUTH=true`（已明確設成 false 的保留），`upgrade` 會替舊安裝補上。程式中以 `C.AUTH`、`LOCAL_APPS`、`SELF_UPDATE_DIR` 分支，兩版的資料庫 schema 完全相同。

### 7.2 兩版差異（依程式碼）

| 面向 | 伺服器版 | 單機版 |
|---|---|---|
| 身分 | cookie session；`/api/sync/*` 另收裝置 token | `request.state.user` = 已連結帳號或 ANON（本機 superadmin） |
| CSRF 標頭 | 強制 | 強制（相同） |
| 背景工作 | 共同項目 + monitor、dirsync、`_teams_loop` | 共同項目 + `syncclient.startup()`、`presence.watch()` |
| `/api/sync/*` | 伺服器端點（`_server_only()`；單機版回 404） | `/api/sync/client/*`（`_client_only()`；伺服器回 404） |
| 長輪詢 `/api/sync/wait`；後台的 `/api/system/live` | 有 | 有 |
| 公用節點 | 管理員維護、`visible_to` 生效 | 連結後唯讀 |
| 本機程式（`app/localapps.py`） | 無 | 有，四道檢查：LOCAL_APPS、loopback 來源、loopback Host（防 DNS rebinding）、X-Tool-Table |
| 賈維斯（`aipm*.py`、`aipm*.js`，v26.17.0 起） | 有 | 無：router 不註冊、背景檢視（含開始日自動開工）不跑、首頁不載入 `aipm*.js`（Vue 版也由它們開啟；`window.TTAIPM` 不存在 = 所有入口與說明都不出現）、`aipm*` 通知不同步也不列出 |
| 網頁升級 | 有 | 無（改由自我更新） |
| 後台 `[auth]` 面板 | 顯示 | 隱藏 |

使用者面的對照表在 `README.md`「伺服器版與單機版的差異」。

### 7.3 同步協定（設計層級）

> 同步程式（`app/sync.py`、`app/syncclient.py`、`app/syncfiles.py`、`app/netkind.py`、`app/routes/sync.py`、`frontend/assets/js/sync.js`）這裡只寫設計，細節以程式碼開頭的 docstring 為準。附件在背景分段續傳並限速（v26.8.1）；「自動」速度在內網不限速、VPN 或無法判斷時最高 2 MB/s，判斷依伺服器後台設定的內網／VPN 網段，沒設定時看單機版連到伺服器所用的網卡（`app/netkind.py`，v26.8.2）。

```
 單機版（syncclient）                                   伺服器（routes/sync.py）
 ───────────────────                                   ───────────────────────
 本機寫入 ─▶ trigger 寫 sync_clock (dirty) / sync_tomb
      │
 每一輪（序列化）：版本檢查 → pull → push → profile → 附件排程
      │  POST /api/sync/pull {since}  ───────────────▶  依 seq 給「這個帳號看得到」的變更
      │  ◀───────────── rows, tombs, seq(cursor), users, settings, notes
      │  merge（本機比對，衝突寫 sync_log）
      │  POST /api/sync/push {rows, tombs} ──────────▶  _Guard 用看板 API 同一套權限檢查
      │  ◀───────────── applied / 被拒列的伺服器版本 / force   伺服器重算推導值
      │
 GET /api/sync/wait?since=N（長輪詢，最多 25 秒） ◀──── sync.poke()（任何非 GET 的 /api/ 呼叫後）
```

設計要點：

- **uid**：每個同步列有全域 uid；成員／關注列的 uid 由「卡片 uid + username + role」推導，兩邊各自建立的同一筆會視為同一列。
- **TABLES**：每張同步表宣告同步欄位、`refs`（傳輸時轉 uid）、`people`（轉 username）、`insert_only` 等。同步：`tasks`、`task_comments`、`task_members`、`task_watch`、`task_time`、`task_images`、`task_activity`（只新增）、`nodes`；profile 與 notifications 走自己的路徑。
- **擷取靠 SQLite trigger**：AFTER INSERT/UPDATE/DELETE 寫 `sync_clock`（每欄位：ts = UTC 毫秒 + 校時偏移、dev、seq、dirty、base_ts/base_dev）與 `sync_tomb`，只記真的改變的欄位。好處：路由、背景工作、Excel 匯入都不用改。套用遠端變更時 `sync_ctx` 有一列，trigger 略過。
- **合併**：逐欄位 last-writer-wins，時間相同比 device id；改不同欄位不算衝突；刪除蓋過之前的修改，刪除後的修改讓資料列復活；`base_*` 用來分辨真衝突。
- **衝突**：兩邊都改同一欄時套用較晚的，並在 `sync_log` 留下 mine 與 theirs，使用者在單機版選 `keep: mine|theirs`（`POST /api/sync/client/resolve`）。
- **權限**：伺服器的 `_Guard` 對每一列套用與看板 API 相同的權限規則；推導值（roll-up）由伺服器重算；pull 與 push 回應都只含這個帳號看得到的資料。
- **裝置連結**：帳密連結（`POST /api/sync/link`，受登入限速）或瀏覽器核准（8 碼代碼，`/link?code=`，密碼不經過單機版，10 分鐘有效）。token 只發一次、伺服器只存雜湊、閒置 90 天失效；單機版以 Windows DPAPI 保護（`dpapi:` 前綴），資料夾複製到別台電腦就無法使用。訪客不能連結。
- **附件**：不在同步輪裡傳。上傳要先於資料列（否則 deferred）；下載支援單一 byte range、ETag/If-Range、X-Blob-SHA256，單機版背景佇列一次一檔、分段續傳、存檔前核對大小與 SHA-256，並有速度上限與退避。

### 7.4 自我更新

- `app/version.py` 兩端算法相同：build = `app/`、`frontend/`、`resource/icon/` 加上 `portable/launcher.py`、`requirements.txt`、`VERSION`、`CHANGELOG.md` 的內容指紋（CRLF 正規化、排序、sha256 前 16 碼）；deps = requirements.txt 指紋。`CHANGELOG.en.md` 放進更新包但刻意不計入 build（舊版用自己的清單驗證，新增計入檔案會讓舊版全部拒絕更新）。
- 伺服器：`GET /api/sync/version`（公開）、`GET /api/sync/package`（需裝置 token 或登入，每個 build 只打包一次、記憶體快取）。
- 單機版：每輪同步前檢查（最多每 300 秒）。build 相同照常同步；deps 不同 → 提示執行完整安裝程式；從原始碼執行 → 手動；否則下載、核對 sha256、檢查 zip slip、解到 `app.new`、驗證 build、交給 launcher 以 `os.replace` 互換（防毒鎖檔時重試，失敗換回）並在同一 port 重啟。
- **版本不同一律不同步**（強制更新；伺服器降版時單機版也跟著降）。

### 7.5 規則：伺服器版與單機版不能有功能差異

這是專案擁有者定的規則：除了「本質上只屬於某一版」的部分（登入與帳號管理、主機監控、網頁升級、本機程式啟動、賈維斯），功能必須兩版都有。目前維持一致的做法：

- **同一份程式碼、同一個 schema**：只有一個開關，沒有分支或兩套檔案；新功能寫一次就兩版都有。
- **同一份前端**：`portable/build_portable.py` 用 `shutil.copytree` 複製整個 `frontend/`；前端在執行期判斷版本（`TT.me()`、`auth` 旗標、`TT.localStatus()`）。
- **同步帶上規則**：pull 回應帶看板設定（`BOARD_SETTINGS`）、人員、上級／團隊／部門範圍、通知，單機版的權限與畫面與伺服器一致。
- **build 指紋強制同版**：版本不同不同步，兩端永遠跑同一份程式。
- **驗證時兩版都測**：每版的獨立驗證都在兩種版本上跑（10.5）；CI 在 Windows 建置上 smoke test，並確認原始碼的 build 等於封裝內的 build。
- 新增「只有一版有」的程式分支時，要在 README 的差異表寫清楚原因。

---

## 8. 部署與維運

細節操作見 `docs/INSTALL.md`；這裡寫架構與可重用模式。

### 8.1 安裝流程

```
curl …/scripts/bootstrap.sh | sudo bash [-s -- 選項]
  └─ 需要 root；沒有 git 就 apt 安裝；clone 或 fast-forward 到 /opt/tool-table（無法快轉時 reset --hard）
     └─ exec scripts/tool-table.sh install [--https-port 443] [--http-port 80|0] [--app-port 8080] [--fqdn …]
```

`tool-table.sh install` 依序：`check_os` → 參數（命令列 > 既有 env > 預設，三個 port 不得重複）→ apt 安裝 python3、venv、pip、nginx、openssl、curl、ca-certificates、iproute2 → 檢查 port 占用 → 建 system 使用者 `tooltable` 與目錄權限 → 複製內建圖示 → 寫 env → venv + `pip install -r` + root `compileall` → 建緊急帳號（密碼寫到 `/etc/tool-table/initial-admin.txt`，0600 root）→ 自簽憑證 → 安裝 path unit 與 `.helper` 標記 → enable 服務與 timer、渲染 nginx → 開防火牆（ufw/firewalld 有啟用時）→ 等 `/api/health` → 印摘要。

其他子指令：`upgrade [--no-pull]`、`web-upgrade`、`uninstall [--purge] [--yes]`、`backup [--quiet]`、`restore <file>`、`renew-cert`、`doctor`、`apply-request`、`reset-admin`、`users`、`ldap-check`、`ldap-test <帳號>`、`help`。

### 8.2 nginx（`deploy/nginx/`）

- `tool-table.conf` 是範本，佔位符 `__HTTPS_PORT__`、`__HTTP_PORT__`、`__APP_PORT__`、`__SERVER_NAME__`、`__HTTPS_SUFFIX__`，由 `render_nginx` 渲染（無 IPv6 時移除 `[::]`，最後 `nginx -t`）。
- 上游 `127.0.0.1:APP_PORT`、keepalive 16。HTTP 301 到 HTTPS；`error_page 497` 處理對 HTTPS 埠送 http://。
- TLS 1.2/1.3、ECDHE AEAD、session tickets off、`server_tokens off`。
- 限速：`tool_table_write`（只計 POST/PUT/DELETE，每 IP 120 r/m）、`tool_table_login`（每 IP 10 r/m，用在 `/api/auth/login`、`/api/sync/link`）。
- body 上限：預設 6m；`/api/sync/` 50m；附件 26m；備份上傳 510m（`proxy_request_buffering off`）。
- `/api/sync/wait` 關 `proxy_buffering`（長輪詢）。
- 頁面 CSP：`default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self' https://ipinfo.io; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'`（ipinfo.io 只給選用的公開 IP 標籤）。
- `tool-table-headers.conf`：HSTS、nosniff、X-Frame-Options DENY、Referrer-Policy、Permissions-Policy、COOP、CORP（全部 `always`）。
- `tool-table-proxy.conf`：HTTP/1.1、X-Forwarded-*、timeout。
- **nginx 陷阱**：location 只要有自己的 `add_header` 就不繼承上層，header snippet 必須在那個 location 再 include 一次。

### 8.3 systemd 服務（`deploy/systemd/tool-table.service`）

- User/Group `tooltable`、WorkingDirectory `/opt/tool-table`、EnvironmentFile `/etc/tool-table/tool-table.env`。
- `uvicorn app.main:app --host 127.0.0.1 --port ${TOOL_TABLE_APP_PORT} --workers 1 --proxy-headers --forwarded-allow-ips 127.0.0.1 --no-server-header --timeout-graceful-shutdown 5 --log-level warning`。
- 沙箱：NoNewPrivileges、PrivateTmp、PrivateDevices、`ProtectSystem=strict`（只開 `ReadWritePaths=/var/lib/tool-table`）、ProtectHome、ProtectKernel*、ProtectProc=invisible、RestrictAddressFamilies、RestrictNamespaces、`SystemCallFilter=@system-service`（排除 @privileged @resources @obsolete @debug）、空的 CapabilityBoundingSet、UMask 0027。
- 記錄進 journal（SyslogIdentifier `tool-table`），Restart=on-failure。

### 8.4 root 動作：要求檔 + path unit（核心可重用模式）

服務本身沒有 root，但後台要能換憑證、改連線埠、升級。做法：

```
 app（tooltable 使用者）                       root（systemd）
 ──────────────────────                       ───────────────
 寫 request.json.tmp ─ os.replace ─▶ request.json
                                     tool-table-apply.path   (PathExists=…/requests/request.json)
                                     tool-table-upgrade.path (PathExists=…/upgrade_request/request.json)
                                        └─▶ oneshot service → tool-table.sh apply-request / web-upgrade
                                              1. 必須是一般檔、非 symlink；flock 一次一個
                                              2. JSON 解析成固定、驗證過的欄位（絕不 eval）
                                              3. 刪除要求檔（upgrade 一開始就刪，內容不用）
                                              4. 執行；失敗就還原
                                              5. 寫 result.json / status.json
 GET /api/system/apply/{id} 或 upgrade status ◀── 讀結果
```

- **apply**（`tool-table-apply.*`）：type 只接受 `tls_upload`、`tls_selfsigned`、`network`；id 必須符合 `[A-Za-z0-9-]{1,40}`；tls_upload 用 openssl 驗 PEM、私鑰不能有密碼、比對公鑰確認成對、檢查未過期、先備份到 `tls/previous/`、`nginx -t` 失敗就換回；network 檢查 port 衝突、換 env、重新渲染 nginx，失敗整組還原。app 端以 `requests/.helper`（root 擁有）判斷有無 helper，沒有回 409（單機版或開發模式）。
- **upgrade**（`tool-table-upgrade.*`，TimeoutStartSec 1800）：只看要求檔「存在」，內容不用；來源永遠是已安裝的 git remote。狀態與記錄由 root 寫到 `/var/lib/tool-table-upgrade/`（服務帳號可讀不可寫）。第一次必須在主機上用指令升級一次，path unit 才會裝好。

### 8.5 HTTPS 憑證

- 安裝時 `scripts/generate-self-signed-cert.sh`：ECDSA P-384、sha384、1825 天；SAN 含 CN、localhost、FQDN、短名、127.0.0.1、::1 與本機 IP；私鑰 0600；已存在不覆蓋（`--force` 才覆蓋）。
- 正式憑證在後台「HTTPS 憑證」上傳（fullchain + 私鑰），走 8.4 的 apply 流程；`monitor` 監看到期並通知。

### 8.6 備份

兩層：

- **app 層**：`_scheduler` 每分鐘呼叫 `backup.run_scheduled`，依後台排程做完整／增量（5.12），不需要 cron。
- **主機層**：`tool-table-backup.timer`（每天 02:37、RandomizedDelaySec 10m、Persistent）→ `tool-table-backup.service`（Nice 10、IO idle）→ `tool-table.sh backup --quiet`：同一套程式產生備份、複製到 `TOOL_TABLE_BACKUP_DIR`、另做 `-host.tar.gz`（`/etc/tool-table` 與 nginx 站台設定）、清除過期；`app.cli backup` 回結束碼 3 表示備份完成但檢查有問題，腳本只印警告。

### 8.7 網頁升級

後台「版本紀錄」列出 GitHub 上比目前新的版本 → 系統管理員按升級 → 寫要求檔（記入稽核）→ root `web-upgrade`（呼叫 `tool-table.sh upgrade`）：快轉到標籤 `latest`（最新一個通過自動測試與 Windows 建置的 commit，`update_source`）→ exec 新版腳本 → 升級前備份 → 套件 → units → env 遷移 → 內建圖示 → nginx → 重啟 → 健康檢查。前端輪詢到版本改變後 reload。

### 8.8 健檢

- **`tool-table.sh doctor`**（主機）：每項附「→ 修法」。檢查 env、venv、服務、port 只綁 127.0.0.1、`/api/health`、`nginx -t`、HTTPS、HTTP→HTTPS、497 轉址、憑證 30 天內到期、DB 擁有者、備份 timer 與最近一次備份、本機管理員、AD 管理員、`ldap-check`、兩個 path unit。
- **後台「系統狀態」**（app/health.py）：同類項目的網頁版，每小時自動。

---

## 9. 安全原則

| 原則 | 做法（在哪） |
|---|---|
| Cookie | `tt_session`：HttpOnly、SameSite=Lax、https 時 Secure；只存雜湊（`app/auth.py`） |
| CSRF | 寫入類 API 必帶 `X-Tool-Table: 1`，兩版都強制（`app/auth.py gate`、`TT.api`） |
| 限速 | app：每帳號／每 IP 失敗次數 → 429；nginx：寫入 120 r/m、登入 10 r/m |
| 密碼 | 本機帳號 scrypt；AD/Entra 密碼不落地、不記錄；空密碼不送 LDAP |
| 密鑰 | AES-256-GCM + `.secret.key`（0600、O_EXCL）；API 只回 `*_set: bool`（`app/sysconfig.py`） |
| AD / Entra **只讀** | ldap3 `read_only=True`；Entra 只讀 Graph；dirsync 不停用帳號。**禁止寫入 AD**（不建立、不修改、不停用目錄帳號），新系統也必須遵守 |
| 最小權限 | 服務非 root、systemd 沙箱、只綁 loopback；root 動作只能經 8.4 的固定格式要求檔 |
| 開放式重新導向 | `_safe_next()`、`login.js` 清理 `next` |
| 上傳 | magic bytes 判斷、拒絕 SVG 附件、大小與數量上限、sandbox CSP + nosniff |
| 內容安全 | 嚴格 CSP（無 inline script、無 eval）；URL scheme 封鎖；HTML 一律 `TT.esc` |
| 內部資訊外洩 | 網站圖示抓取不把內部主機送給第三方；AI 雲端服務需明確允許，圖片另需允許 |
| 本機程式 | 只在單機版、四道檢查（7.2） |
| 再次確認身分 | **目前沒有**：危險操作用 `confirmDanger`（可要求輸入確認字），但不要求重新輸入密碼。公司標準 `admin-identity-reconfirm` 要求有，新系統應補上 |

**公開 repo 衛生**（這個 repo 是公開的）：

- 絕不提交：密鑰、`.secret.key`、env 檔、憑證私鑰、公司範本（例如日報 .xlsx 範本）、真實測試資料、含真實資料的截圖、客戶資料、內部主機名稱、真實 IP、個人姓名與 e-mail。
- 範例資料用 `app/demo.py` 產生的虛構資料。
- 文件與程式註解不寫內部系統名稱、帳號、網域。
- 品牌素材（登入頁 logo）在新系統要換掉。

---

## 10. 開發與發版慣例

### 10.1 版號

格式 `vX.Y.Z`，寫在根目錄 `VERSION`（不含 v）。

| 位數 | 何時進版 | 進版後 |
|---|---|---|
| X | 核心架構與大型功能的變動、新增、刪除 | Y、Z 歸零 |
| Y | 現有功能的變動、新增、刪除 | Z 歸零 |
| Z | 現有功能的錯誤、漏洞、故障修正 | — |

- `—` 只用在起算的 v1.0.0。
- 只改文件、介紹網站或 CI 的 commit 不進版、不列入表格。

### 10.2 CHANGELOG

- `CHANGELOG.md`（繁中原文）與 `CHANGELOG.en.md`（英文對照），開頭是上面的規則表，下面是版本表，最新在上：

```
| 版本 | 日期 | commit | 類型 | 內容 |
|---|---|---|---|---|
| v26.8.1 | 2026-12-17 | （本版） | Z | … |
| v26.8.0 | 2026-12-15 | 34ef3b0 | Y | … |
```

  英文表頭為 `| Version | Date | commit | Type | Content |`。目前兩邊各 161 列版本（X 25、Y 102、Z 33，加上初版 —）。
- 目前版本的 commit 欄寫「（本版）」，下次發版時才填入上一版 release commit 的 7 碼 hash。後台遇到「（本版）」改顯示執行中的 commit。
- `app/upgrade.py` 用 regex 解析表格，英文介面以版號從 `.en.md` 取文字。**表格格式不能隨意改。**

### 10.3 commit 流程

看 git log 的實際做法：

1. 一或多個 `vX.Y.Z: <功能>` commit：程式、`help-zh.js`/`help-en.js`、`en.json` + `en.js`、`app/i18n_en.json`。
2. 一或多個 `vX.Y.Z: verifier fixes — …`：獨立驗證後的修正。
3. 最後一個 release commit，訊息與 CHANGELOG 摘要相同，**只改四個檔**：`VERSION`、`CHANGELOG.md`、`CHANGELOG.en.md`、`frontend/sw.js`（例：`de9557d`、`34ef3b0`）。

### 10.4 每次改功能的檢查項目

- [ ] 前端有改 → `frontend/sw.js` 的 `CACHE` 加 1；新增 JS/CSS 檔 → 加進 `SHELL`。
- [ ] 新增或改動可見字串 → 更新 `frontend/assets/i18n/en.json`，執行 `python3 scripts/i18n.py build` 與 `check`（必須 0 缺漏、0 佔位符不符）。
- [ ] 新增伺服器訊息 → 更新 `app/i18n_en.json`。
- [ ] 功能改變 → 同時更新 `help-zh.js` 與 `help-en.js`。
- [ ] 新增後台動作 → 加進 `app/audit.py` 的 `ROUTES` 與 LABELS（中英）。
- [ ] 新增設定鍵 → `DEFAULT_SETTINGS` + `ENUMS`/`validate_setting`；私密的放 `sysconfig` 並加密。
- [ ] 新增欄位 → `init_db` 的增量 `ALTER`；一次性資料轉換用 `_migr_*` 標記。
- [ ] 兩版都能用（7.5）；只有一版有的要寫進 README 差異表。
- [ ] 更新 `VERSION` 與兩份 CHANGELOG。

### 10.5 測試做法

`tests/` 是會留下來的回歸測試（說明與規則在 `tests/README.md`），每次 push 由 `tests.yml` 執行：API 測試（伺服器版與單機版）與瀏覽器測試。**修錯誤時先加一個會失敗的測試**。

還沒有涵蓋的部分（大部分的同步、深淺色與英文的完整畫面等）仍在 repo 外臨時驗證：

- **Playwright UI 檢查**：寬度 1440 / 1024 / 390 / 360；繁中與英文；淺色與深色；伺服器版與單機版。重點看：沒有水平捲動、對話框不超出螢幕、按鈕不溢出、文字不被切掉。
- **API 測試**：權限（每個角色的允許／拒絕）、CSRF 標頭、錯誤訊息與英文翻譯。
- **兩版同步一致性**：單機版與伺服器在離線、衝突、刪除、附件等情境下結果一致。
- 驗證者找到的問題以 `verifier fixes` commit 修正，再驗證一次。

repo 內可重跑的檢查：

| 檢查 | 指令／位置 |
|---|---|
| 回歸測試 | `python -m pytest`；`cd tests/ui && npx playwright test` |
| 翻譯 | `python3 scripts/i18n.py check` |
| Windows 建置 smoke test 與安裝測試 | `.github/workflows/windows-portable.yml`（約 20 個 URL、上傳檢查、Excel 往返、本機程式、403 檢查、靜默安裝／解除安裝保留 data） |
| 主機健檢 | `sudo scripts/tool-table.sh doctor` |
| 執行期健康 | 後台系統狀態 / `app/health.py` |
| 備份一致性 | `app/backup.py check_refs` |
| 測試資料 | 後台「示範資料」（`app/demo.py`）、`scripts/make_sample_project.py` |

### 10.6 已知缺口（新系統建議補上）

- 回歸測試還沒涵蓋：單機版同步（只有 `test_sync.py` 的離線週期卡）、AD／Entra 登入、真的 AI 服務（畫面測試用固定的回答）、真的 Windows 與 iPhone。測試失敗會擋下 GitHub 上的 Windows 版發佈（`windows-portable.yml` 的 `publish` 要等 `tests` 與 `build` 都通過）；標籤 `latest` 也只在這時移動，伺服器安裝與升級都跟著它而不是 main，已安裝的單機版又跟著伺服器更新，所以都不會拿到沒通過測試的版本（例外：`upgrade --untested`、`TOOL_TABLE_BRANCH`）。
- 沒有 lint／formatter 設定。
- SQLite 沒開 WAL（一般連線等鎖最多 20 秒）。
- 限速、Entra PENDING、連結代碼在記憶體內（單 worker 前提）。
- 健康檢查 3 級（公司標準為 6 級）。
- 危險操作沒有再次確認身分。
- 沒有 e-mail 通知（Graph sendMail）。
- LDAP 只支援單一伺服器 URL（公司標準要多台 DC 切換）。
- `requirements.txt` 大多只有下限，建置結果不可完全重現。
- `README.md` 的專案結構樹不完整（以本文件第 4 節為準）。

### 10.7 本機開發

```bash
./run.sh                      # 建 venv/、裝套件、uvicorn --reload @ 127.0.0.1:8080（單機／開發模式）
TOOL_TABLE_AUTH=1 python -m app.cli local-admin    # 測試登入功能前建立本機管理員
TOOL_TABLE_AUTH=1 ./run.sh
python3 scripts/i18n.py check
```

`run.bat` 同等（會 `chcp 65001`）。`app/cli.py` 子指令：`local-admin [--reset | --password-stdin]`、`users`、`ldap-check`、`ldap-test`、`backup`、`backup-export`、`restore`。

---

## 11. 可重用 vs IPMS 專屬

### 11.1 對照表

| 模組 | 歸類 | 說明 |
|---|---|---|
| `app/config.py` | 可直接用（改前綴） | `TOOL_TABLE_` → 新系統前綴 |
| `app/main.py` 骨架 | 小改 | lifespan、scheduler、middleware 疊法、頁面路由、health/time/whoami、manifest、sw.js；移除看板工作 |
| `app/database.py` 模式 | 小改 | `get_db`、`init_db`、增量 ALTER、`_migr_*`、模組 `ensure()`；表定義換掉 |
| `app/auth.py` | 可直接用 | session、CSRF、限速、scrypt、gate（改白名單） |
| `app/roles.py` | 小改 | 結構（等級 + sys_admin 旗標 + 集中判斷）保留，`board_access` 換成新系統的物件權限 |
| `app/sysconfig.py` | 可直接用 | dataclass 設定 + AES-GCM |
| `app/ldapauth.py`、`app/entra.py`、`app/dirsync.py` | 可直接用 | 只讀目錄 |
| `app/org.py`、`app/team.py`、`admin-org.js` | 可直接用 | 組織架構、上下級、代理主管 |
| `app/audit.py` | 小改 | 換 `ROUTES` 與 LABELS |
| `app/health.py`、`app/monitor.py`、`app/sysinfo.py` | 小改 | 換檢查項目；建議升級為 6 級 |
| `app/backup.py` | 可直接用 | 完整／增量、manifest、還原 |
| `app/upgrade.py`、`app/version.py` | 小改 | 換 repo 與 build 清單 |
| `app/teams.py` | 小改 | 換事件種類 |
| `app/ai.py` | 可直接用 | 多服務路由、預算、用量 |
| `app/i18n.py`、`scripts/i18n.py` | 可直接用 | 字典內容換掉 |
| `app/apidocs.py`、`frontend/apidocs.html`、vendor/swagger-ui | 小改 | 換 tag 分組 |
| `app/images.py`、`app/favicon.py` | 可直接用 | |
| `app/cli.py`、`app/demo.py` 模式 | 小改 | |
| `app/routes/system.py`、`auth.py`、`org.py`、`profile.py`、`settings.py`、`ai.py`（前半） | 小改 | 後台與帳號 API |
| `app/sync.py`、`syncclient.py`、`syncfiles.py`、`routes/sync.py` | 設計可重用，內容要改 | uid、逐欄位 clock、trigger、墓碑、LWW + 衝突、cursor、長輪詢、裝置 token、續傳 blob；`TABLES`、`_Guard`、`_recompute` 是 IPMS 專屬 |
| `app/localapps.py`、`app/presence.py` | Windows 工具可重用 | 本機程式、視窗關閉即結束 |
| `frontend/assets/js/profile.js`、`i18n.js`、`common.js` 核心 | 可直接用 | |
| `frontend/sw.js` | 可直接用 | 換 CACHE 名稱與 SHELL |
| `base.css`、`tactical.css` | 可直接用 | tactical-hud-ui 皮膚 |
| `login.html`、`login.js`、`login.css` | 小改 | 換文案、logo、重點 |
| `admin.html`、`admin.js` 外殼與系統面板 | 小改 | 移除入口網站面板與 reports |
| `help.js` | 可直接用 | 內容換掉 |
| `clock.js`、`dashboard.html` 外殼 | 選用 | |
| `scripts/build-editor/` | 模式可重用 | 一次性打包 ESM → IIFE、釘版、授權檔 |
| `deploy/`、`scripts/tool-table.sh`、`bootstrap.sh`、`generate-self-signed-cert.sh` | 小改 | 改名稱、路徑、使用者 |
| `portable/` | 小改 | 改名稱、AppId（新 GUID）、圖示 |
| `.github/workflows/` | 小改 | 換 smoke test 的 URL |
| `CHANGELOG` 格式、`VERSION` | 可直接用 | 從 v1.0.0 起算 |
| `nodes`、`auth_links`、`search`、portal.js | 有入口網站需求才用 | 連結庫 |
| `app/routes/tasks.py`、`board.js`、`board-*.js`、`gantt.js`、`projects.js`、`radar.js`、`app/projects.py`、`period.py`、`numbering.py`、`richtext.py`、`xlsx_export.py`、`gantt_export.py` | IPMS 專屬 | 看板領域 |
| `app/ai_assist.py`、`aipm.py`、`aipm_my.py`、`aiassist.js`、`aipm*.js` | IPMS 專屬 | 概念（提案需核准、可復原）可借鏡 |
| `app/dailyreport.py`、`app/routes/reports.py`、`dailyreport.js`、後台 reports | **公司專屬，不可帶走** | 範本內容不得重用或公開 |
| `app/routes/dashboard.py`、`dashboard.js` | IPMS 專屬 | TV／輪播模式可借鏡 |
| help 內容、`site/` 內容 | IPMS 專屬 | |

### 11.2 對應的公司標準 skill

| skill | IPMS 對應 | 差距 |
|---|---|---|
| `admin-backend-standard`（19 個後台模組） | 後台「系統設定」群組、`app/routes/system.py` | 缺 admin-identity-reconfirm（再次確認身分）；健康檢查 3 級而非 6 級；通知沒有 Graph 寄信；LDAP 單一 DC；`/admin` 與前台共用同一個 session、以 `is_sysadmin` 把關（登入頁的後台模式有 AD／本機切換，但不是獨立的後台 session）；背景工作在 process 內而非獨立 maint worker。代理權限以組織圖「代理主管」實作 |
| `login-page` | `frontend/login.html`、`login.js`、`login.css` | 新系統應直接用 skill 附的標準樣板 |
| `tactical-hud-ui` | `frontend/assets/css/tactical.css` | 只實作一組深／淺配色（skill 有 6 組） |
| `windows-tool-packaging` | `portable/`、`windows-portable.yml` | — |

新系統的後台應以 `admin-backend-standard` 為準（只能多不能少），IPMS 的實作是參考範例，不是上限。

---

## 12. 新專案起手檢查清單

依序執行：

1. **確認適用**：單一組織內部使用、單機程序 + SQLite 撐得住（同時寫入量不大）、需要 AD/Entra 登入。不適用（高並行、多節點）時，只取前端、部署與慣例部分。
2. **建 repo（公開時先想好衛生）**：`.gitignore` 先排除 `data/`、`venv/`、`.venv/`、`__pycache__/`、`node_modules/`、`portable/cache/`、`portable/output/`、env 檔、憑證。
3. **命名**：決定系統代號、環境變數前綴、服務使用者、安裝路徑（`/opt/<name>`、`/var/lib/<name>`、`/etc/<name>`）、cookie 名稱、CSRF 標頭名稱、sw.js CACHE 名稱。
4. **複製骨架**：`app/` 的 config、main、database、auth、roles、sysconfig、audit、i18n、apidocs、cli，以及 `app/routes/` 的 auth、settings、profile、system；`requirements.txt`；`run.sh`/`run.bat`。全域取代前綴與名稱。
5. **定義權限**：沿用角色等級 + `sys_admin` 旗標，在 `roles.py` 寫新系統的物件權限函式；gate 的白名單改成新系統路徑。
6. **定義資料表**：在 `init_db` 寫 `CREATE TABLE IF NOT EXISTS`；之後的欄位都用增量 ALTER。要同步的表從第一天就加 `uid` 與唯一索引。
7. **前端骨架**：`profile.js`、`i18n.js`、`common.js`、`base.css`、`tactical.css`、`sw.js`、`login.*`、`admin.*`、`help.js`、`apidocs.*`、`vendor/swagger-ui`、`fonts/`（補 Roboto Mono 授權或移除）。換 logo 與 PWA 圖示。
8. **後台 19 模組**：依 `admin-backend-standard` 建齊，從 IPMS 搬可重用的面板，並補上 IPMS 的缺口（再次確認身分、6 級健康檢查、Graph 寄信、多 DC）。
9. **登入**：AD/LDAP（只讀）、Entra（選用）、本機緊急帳號；新帳號預設訪客；登入頁照 `login-page` skill。
10. **部署**：複製 `deploy/` 與 `scripts/`，改名稱與路徑；保留 systemd 沙箱、loopback 綁定、要求檔 + path unit、nginx 安全標頭與 CSP、限速。
11. **兩種版本（需要時）**：保留 `*_AUTH` 開關；從第一天開始兩版都測；需要離線才導入同步引擎（換 `TABLES` 與 guard）。
12. **Windows 封裝（需要時）**：複製 `portable/` 與 workflow，換名稱、**產生新的 Inno AppId GUID**、圖示；保留「無自製 exe、驗簽章、smoke test、data 保留」。
13. **發版機制**：`VERSION` = `1.0.0`、雙語 CHANGELOG 表格（同樣格式，`app/upgrade.py` 才解析得到）、release commit 只動 VERSION / CHANGELOG×2 / sw.js。
14. **i18n**：從第一行字串就用 `_t('中文')`；建 `en.json`；把 `scripts/i18n.py check` 加進習慣（最好加進 CI）。
15. **測試**：從一開始就提交可重跑的測試——pytest（權限矩陣、CSRF、遷移冪等）與 Playwright（1440/1024/390/360、中英、深淺、兩版）——並加 CI job。
16. **文件**：README（功能、兩版差異）、`docs/INSTALL.md`（SOP）、`docs/ARCHITECTURE.md`（本文件的新系統版）、help 中英兩份。
17. **SQLite 調整**：評估開 WAL，並明確設定 busy_timeout。
18. **釘版**：考慮產生 lock 檔或把 `requirements.txt` 改精確版本，讓建置可重現。

---

## 13. 附錄

### 13.1 API 群組摘要

| 群組 | 路徑 | 權限 |
|---|---|---|
| 公開 | `/api/health`、`/api/public/branding`、`/api/public/dashboard`、`/api/auth/status`、`/api/sync/version`、`/api/sync/link`、`/api/sync/link/start`、`/api/sync/link/poll`（帳密或代碼連結；核准 `/link/approve` 要登入）、`GET /api/profile`（未登入回空） | 免登入（`auth.PUBLIC_EXACT`）；`/api/time`、`/api/whoami` 要登入，訪客可用 |
| 登入 | `/api/auth/login`、`/logout`、`/me`、`/password`、`/lang`、`/entra/start`、`/entra/callback` | — |
| 帳號 | `/api/users*`、`/api/people` | 管理員（people 為登入者） |
| 個人 | `/api/profile`、`/api/notifications` | 登入者 |
| 設定 | `/api/settings*`、`/api/export`、`/api/import` | `GET /api/settings`：登入者（訪客可讀）；寫入、`/defaults`、`/reset`、匯出入：管理員 |
| 系統 | `/api/system/*`（39） | 管理員（router 層級） |
| 組織 | `/api/org/*` | 管理員（各端點 `Depends(require_admin)`） |
| AI | `/api/ai/*` | 設定：管理員；使用：非訪客 |
| 看板 | `/api/tasks/*`、`/api/notifications`（共 43） | 物件層級權限 |
| AI PM／助理 | `/api/aipm/*`、`/api/aipm-my/*` | 物件層級 |
| 入口網站 | `/api/nodes/*`、`/api/my/nodes/*`、`/api/auth-links/*`、`/api/search`、`/api/icons*` | 讀：登入者；寫：管理員（個人區為本人） |
| 同步 | `/api/sync/*`（29） | 裝置 token 或登入；`/client/*` 只在單機版 |
| 本機 | `/api/local/*`、`/api/launch/{id}` | 只在單機版（四道檢查）；伺服器上 `/api/local` 另被 gate 限管理員 |

完整清單：開啟 `/docs`（Swagger UI）或 `/openapi.json`。

### 13.2 資料表摘要（可重用部分）

| 表 | 主要欄位 |
|---|---|
| `settings` | key → JSON text；`_` 開頭私密、`_migr_*` 遷移標記 |
| `users` | username UNIQUE、source（local/ldap/entra/demo）、display_name、email、department、role、sys_admin、password_hash（只有 local）、active、must_change_password、lang、scope_departments、manager_id、unit_id、last_login |
| `directory_people` | AD 人員名冊：username（主鍵）、display_name、email、department、manager、state（空／off 已停用／gone 找不到）、since；不參與單機版同步，單機版沒有這個功能 |
| `sessions` | token_hash PK、user_id、created、last_seen、ip、user_agent |
| `audit_log` | at（本地時間）、actor_id、actor、action、target、detail、ip、ok |
| `org_units` / `org_members` | 部門樹（parent_id、head_id、sort_order）／兼任與代理（date_from、date_to） |
| `profile` | user_id、key、value、at（ms，LWW）、dirty；user_id 0 = 單機版本身 |
| `notifications` | kind、read、uid、synced |
| `teams_queue` | channel、kind、payload、attempts、sent_at、result |
| `ai_providers` / `ai_usage` | 服務設定（kind、model、priority、價格、預算、額度、api_key_enc）／每次呼叫（token、成本、延遲、成功、用途、使用者） |
| `sync_*` | 見 7.3 |

### 13.3 環境變數摘要

| 變數 | 讀取者 | 說明 |
|---|---|---|
| `TOOL_TABLE_DATA_DIR`、`_ICON_DIR` | app | 資料與圖示目錄 |
| `TOOL_TABLE_AUTH` | app | 版本開關 |
| `TOOL_TABLE_API_DOCS` | app | admin / on / off |
| `TOOL_TABLE_SESSION_HOURS`、`_SESSION_MAX_DAYS`、`_LOCAL_ADMIN` | app | 登入工作階段、緊急帳號名稱 |
| `TOOL_TABLE_LDAP_URL`、`_DOMAIN`、`_BASE_DN`、`_BIND_DN`、`_BIND_PASSWORD`、`_USER_FILTER`、`_LOGIN_ATTR`、`_NAME_ATTR`、`_DEPT_ATTR`、`_MAIL_ATTR`、`_STARTTLS`、`_TLS_VERIFY`、`_CA_FILE`、`_TIMEOUT` | app | 舊式 AD 預設（後台優先） |
| `TOOL_TABLE_LOCAL_APPS`、`_SELF_UPDATE_DIR`、`_EXIT_WHEN_CLOSED`、`_UPDATE_FAILED` | app（單機版，由 launcher 設） | 本機程式、自我更新、視窗結束 |
| `TOOL_TABLE_CLIENT_INSTALLER_URL` | app（伺服器） | 單機版完整安裝程式網址 |
| `TOOL_TABLE_APP_BACKUP_DIR`、`_TLS_CERT`、`_UPGRADE_STATE` | app | 路徑覆寫 |
| `TOOL_TABLE_ENTRA_LOGIN_URL`、`_ENTRA_GRAPH_URL` | app | 端點覆寫（測試用） |
| `TOOL_TABLE_APP_PORT`、`_HTTPS_PORT`、`_HTTP_PORT`、`_FQDN`、`_BACKUP_DIR`、`_BACKUP_KEEP_DAYS` | tool-table.sh、nginx 渲染、systemd | 主機部署 |
| `TOOL_TABLE_REPO`、`_BRANCH`、`_DIR` | bootstrap.sh | 安裝來源 |
| `TOOL_TABLE_ENABLE_DOCS` | （已不讀取） | 舊的 API 文件開關，已由 `_API_DOCS` 取代；`tool-table.sh` 會從 env 檔刪掉，`portable/launcher.py` 仍會設但沒有作用 |

範本：`deploy/tool-table.env.example`，安裝後在 `/etc/tool-table/tool-table.env`（0640 root:tooltable）。

### 13.4 主要設定鍵（`settings` 表的私密鍵）

| 鍵 | 內容 |
|---|---|
| `_sys_ldap` | AD/LDAP 設定（bind 密碼加密） |
| `_sys_entra` | Entra ID 設定（client secret 加密） |
| `_sys_teams` | Teams 頻道與監控門檻（webhook URL 加密） |
| `_sys_security` | session 時數、鎖定次數與分鐘 |
| `_sys_backup` | 備份排程與保留 |
| `_ai` | AI 全域設定 |
| `_audit` | 稽核保存天數 |
| `_health_last` | 最近一次健康檢查結果 |
| `_demo_data` | 示範資料狀態 |
| `_migr_*` | 一次性遷移標記 |

公開設定鍵的完整清單與說明在 `app/routes/settings.py` 的 `DEFAULT_SETTINGS`。

### 13.5 名詞表

| 名詞 | 意思 |
|---|---|
| 伺服器版 | Linux + nginx + systemd，`TOOL_TABLE_AUTH=true` |
| 單機版 | Windows 內嵌 Python，可離線，`TOOL_TABLE_AUTH` 未設 |
| 連結 | 單機版綁定伺服器帳號、取得裝置 token |
| 卡片 | 看板上的一項工作（`tasks`） |
| 子任務 | `task_comments` 中 `is_task=1` 的列 |
| 週期工作 | 依重複規則自動產生的卡片 |
| 歷史案件 | 關閉超過 `board_history_hours`（預設 72 小時）的卡片，全員唯讀 |
| roll-up | 由子任務推導卡片日期與狀態 |
| 公用區／個人區 | 入口網站中管理員維護的連結樹／每人自己的連結 |
| 系統管理（sys_admin） | 加在角色上的旗標，只給後台權限 |
| 緊急帳號 | 本機 `superadmin`，AD 失效時使用 |
| 賈維斯 | 專案 AI PM 的名稱（`app/aipm.py`） |
| 巡檢 | AI PM 的每日檢查 |
| 示範資料 | `app/demo.py` 產生的虛構人員、部門、專案 |
| 要求檔 | app 寫給 root path unit 的 `request.json` |
| build | `app/version.py` 算出的程式內容指紋 |
| 墓碑 | 同步用的刪除記號（`sync_tomb`） |
| MF-TOPOMON | 公司戰術 HUD 美術風格（`tactical.css`） |
