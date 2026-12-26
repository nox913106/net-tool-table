# 自動化測試

這些測試會啟動真正的系統（空的暫存資料庫，結束就刪掉），像使用者一樣操作，再檢查結果。每次推上 GitHub 都會自動執行（`.github/workflows/tests.yml`），結果在 repo 的 Actions 頁，紅色就是有功能壞了。

| 資料夾 | 內容 | 工具 |
|---|---|---|
| `api/` | 登入、權限、卡片與子任務、結案連動、活動紀錄與 Teams 通知、同時存檔、基準線、前置任務、Excel 匯出入、後台設定、伺服器升級只裝通過測試的版本。標 `me` 的測試，伺服器版與單機版各跑一次 | pytest |
| `ui/` | 用瀏覽器實際操作看板（時段搜尋、週期卡、附件、🔔、選取匯出、拖曳）、編輯視窗（含留言）、任務視窗（兩者共用的子任務操作各測一次）、甘特圖；入口的資料夾頁；使用說明、教學影片、每週回顧（含寄信視窗）、專案總覽、我的工作與後台的帳號管理、系統狀態、稽核紀錄、系統資訊、版本紀錄、內容與組織架構（用真的滑鼠拖曳）、首頁版面、快速連結、圖示、外觀與設定、教學影片、報表範本、備份還原、AD 驗證、HTTPS 憑證、發送與通知、AI 接入點（Vue 版和舊版跑同一份測試；標成「預期會失敗」的，是只有新版才做對的情況）；主要頁面在電腦與手機寬度不超出螢幕、沒有程式錯誤、不違反 nginx 的內容安全規則 | Playwright |
| `serve.py` | 兩邊共用：建立暫存資料庫、虛構帳號並啟動系統 | |
| `guarded.py` | 測試用的伺服器：程式若在主迴圈上直接開資料庫就報錯（會讓整個系統停住） | |

API 測試在 Ubuntu 22.04、24.04 與 Debian 12、13 各跑一次，因為各自內建的 Python 與 SQLite 版本不同。

## 在自己的電腦執行

```bash
pip install -r requirements-dev.txt
python -m pytest
```

```bash
cd tests/ui
npm ci
npx playwright install chromium
npx playwright test
```

檢查 JavaScript 與 `.vue` 裡未定義的名稱與漏掉的 import（也在 `tests/ui`）：

```bash
npm run lint
```

只跑一部分：`python -m pytest -k baseline`、`npx playwright test window`。畫面測試失敗時，截圖在 `tests/ui/test-results/`。

## 寫測試的規則

- 修錯誤時，先寫一個會失敗的測試，再修到它通過。
- 日期一律從今天推算（`day(3)`），不寫死，否則過幾天就會變成逾期。
- 一天的任何時間都要能通過：每日工作的提醒時間在測試裡設成 00:00（`serve.py`），「過期未結案提醒」預設當成今天已看過（`app.js` 的 `reminded`）。
- 每個測試用自己的名稱（`name`），不依賴其他測試留下的資料。
- 語言、看板版面等偏好會跟著帳號：會改這些的測試用專屬帳號（`kim`、`lee`），不要用 `boss`。
- 等畫面或資料出現，不用固定秒數等待。偶爾失敗的測試就是問題，不要用重試蓋過去。
- 這個 repo 是公開的：只用虛構的人名、專案名與設備名，不放真實資料、匯出檔或截圖。

## 還沒有涵蓋

單機版與伺服器的同步、AD／Entra 登入、AI、真的 Windows 與 iPhone。Windows 安裝與啟動另由 `windows-portable.yml` 檢查。
