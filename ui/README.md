# 用 Vue 做的頁面

`ui/src` 是原始碼，編譯後的檔案在 `frontend/assets/vue`，兩邊都要提交。伺服器和單機版只用編譯後的檔案，不需要 Node。

目前用 Vue 做的頁面：

| 位置 | 頁面 | 編譯成 |
|---|---|---|
| `src/pages`（列在 `src/main.js`） | 入口網站：首頁、資料夾、我的最愛、最近使用、圖示篩選、搜尋結果、使用說明、教學影片、每週回顧、專案總覽、我的工作、單一專案頁、歷史區、待辦看板、我的賈維斯、AI 助理 | `pages.js` |
| `src/editor`（也列在 `src/main.js`） | 卡片編輯視窗（編輯卡片、新增卡片） | `pages.js` |
| `src/window`（也列在 `src/main.js`） | 任務視窗 | `pages.js` |
| `src/pages/links`（也列在 `src/main.js`） | 新增、修改個人連結與資料夾；拖曳網址或程式後的新增視窗 | `pages.js` |
| `src/report`（也列在 `src/main.js`） | 選取卡片時下方那一列、「匯出」、「依人員匯出」、「匯入報告」與「日報」視窗；時段搜尋在 `src/pages/board` | `pages.js` |
| `src/remind`、`src/radar`（也列在 `src/main.js`） | 通知鈴、「週期工作到期」與「過期未結案提醒」視窗；任務雷達（每一頁都在，不會自己關閉） | `pages.js` |
| `src/gantt` | 甘特圖的外框：工具列、「欄位」選單、圖例與詳情面板；看板（`Board.vue`）與單一專案頁（`project/Gantt.vue`）共用 | `pages.js` |
| `src/ai`（也列在 `src/main.js`） | 專案的賈維斯視窗、「AI 建議」視窗，以及「我的賈維斯」與「AI 助理」各區塊（`src/ai/my` 是「我的賈維斯」的） | `pages.js` |
| `src/frame`（也列在 `src/main.js`） | 入口網站的外框：頁首、側欄、搜尋面板、訪客的提示、拖曳網址時的提示 | `pages.js` |
| `src/sync`（也列在 `src/main.js`） | 單機版的同步狀態：頁首的按鈕、「伺服器同步」視窗、更新時蓋住頁面的畫面、「附件還沒下載到這台電腦」視窗 | `pages.js` |
| `src/front`（列在 `src/front.js`） | 自己一頁的網頁：登入頁（`Login.vue`、`NewPassword.vue`）、戰情室（`Wall.vue` 與 `wall/`）、連結單機版（`Link.vue`） | `front.js` |
| `src/admin`（列在 `src/admin.js`） | 後台（全部）：內容、首頁版面、快速連結、圖示、外觀與設定、系統狀態、AD 驗證、組織架構、帳號管理、報表範本、教學影片、稽核紀錄、備份還原、HTTPS 憑證、發送與通知、AI 接入點、系統資訊、版本紀錄；`src/admin/frame` 是左側選單、每一頁的標題與最上面的健康檢查提醒 | `admin.js` |

都用到的程式會自動放進 `shared.js`，Vue 本身在 `vue.js`。仍由 `frontend/assets/js` 畫的：甘特圖的長條（`gantt.js`）、頁首的時鐘與 IP（`clock.js`）。編輯器、提示、確認視窗這些到處都用的小工具在 `common.js`，新舊頁面共用。

頁面第一次就畫不出來時，`TTVue.show()` 會回傳 `false`，由原本的程式改畫舊版；切回舊版的開關在「外觀與設定」，所以這一頁壞掉時也一定要打得開。

`src/parts` 是各頁共用的元件：`Btn`、`PageHead`、`IconBtn`、`SearchBox`、`TextBox`（文字、數字、日期）、`TextArea`、`Toggle`（表單裡的開關）、`Choice`（下拉選單）、`Segmented`（並排的選項）、`SaveBox`（離開就儲存的文字）、`ValueBox`（輸入的文字和存的值不同時用，例如數字）、`HelpTip`（說明的驚嘆號）、`PickFile`（選檔案）、`Field`（欄位名稱與說明）、`Switch`（開關）、`Dialog`（視窗）、`PersonSearch`（搜尋同事）、`DirSync`（從 AD 更新）、`Made`（放進一個由其他程式建立、更新的元素；換成另一個元素時直接替換，捲動位置不會跳）、`Rich`（說明、留言的內文）、`Tile`（圖示）。`src/admin/parts` 是後台專用的：`Card`、`Table`、`Facts`（名稱與值）、`Level`（正常／注意／失敗）、`VersionType`、`ActionCard`（說明加按鈕）、`SysCard`（設定的方框）、`Steps`（測試或套用的結果，搭配 `steps.js` 的 `useTest`、`useApply`）、`IconField`（圖示欄位，會開 `IconPicker`）、`ColorPick`（顏色）。

連結與資料夾的頁面（`Home.vue`、`Folder.vue`、`Links.vue`、`Found.vue` 與 `pages/links/`）用的資料由 `portal.js` 讀取，和側欄、搜尋面板是同一份（`linkKit`，頁面裡叫 `site`）：

- **這份資料是普通物件，直接在原處修改**，Vue 看不出來。`portal.js` 改完會發出 `tt:links`，`useSite(props.site)` 收到就把 `turn` 加一；用到這些資料的 `computed` 開頭都要讀 `turn.value`。
- **換頁不用重新讀取**，連結變更時也不重新掛載頁面：看板區塊裡正在打的字、捲動位置才會留著。
- **開啟紀錄、啟動程式與拖曳新增**由 `portal.js` 在整份文件上處理，只看 `data-node`、`data-launch`、`data-drop-folder`，卡片上要留著這些屬性。
- **首頁的看板區塊**（`links/BoardPart.vue`）和「待辦看板」用同一個 `Kanban.vue`，加上 `small`：沒有人員列與時段，按專案卡是開編輯視窗。

外框（`src/frame`）一直都在，不屬於任何一頁：`portal.js` 用 `TTVue.place(元素, 名稱, props)` 畫進 `.topbar`、`#sidebar`，之後用傳回的 `set({ … })` 換內容。要注意：

- **狀態在 `portal.js`**：哪個資料夾展開、側欄收合、哪一項是目前的頁面。元件只畫收到的內容，按下去就呼叫收到的函式。
- **`set()` 之後畫面不是立刻更新**，要等目前這段程式跑完。
- **頁首的 `#clock`、`#netinfo` 是空的框**，由 `clock.js` 填；同步狀態由 `sync.js` 用 `TTVue.place` 放進 `.topbar-right` 的最前面。別替這幾個元素加會變動的內容。
- **同步狀態由 `sync.js` 讀取**（`st`），元件只畫它；連線、更新、下載進度隨時會變，晚到的回答由 `sync.js` 的 `put()` 擋下。
- **資料夾與連結的列要留著 `data-node`、`data-drop-folder`**：拖曳新增與開啟紀錄由 `portal.js` 在整份文件上處理。

自己一頁的網頁（`dashboard.html`、`login.html`、`link.html`）沒有 `portal.js`，由各自的 `dashboard.js`、`login.js`、`link.js` 開頭的 `await TT.vueFront?.('名稱', () => props)` 換成 Vue 版：

- **內容都放在 `<div id="front">` 裡**。`vueFront` 等 `front.js` 載入後，把原本的內容拿掉、畫 Vue 版；畫不出來時放回原本的內容，由舊程式繼續。
- **登入頁在程式載入前就能打字**：`login.js` 一開始就接手表單，再把已經輸入的帳號、密碼、游標位置與「已經按過登入」交給 `Login.vue`（`typed`）。帳號與密碼欄位不由 Vue 控制，送出時才讀：瀏覽器自動填入的密碼，在使用者操作之前程式看不到。
- 還沒登入時也要知道該用哪一版，所以 `/api/profile` 沒登入時也會回答 `vue_pages`。

後台的外框（`src/admin/frame`）由 `admin.js` 用 `TTVue.place` 畫進 `.shell`；換頁時先等 `set({ page, turn })`，再把那一頁放進 `#stage-body`。每一頁的按鈕用 `<Teleport to="#stage-actions">` 放到標題旁邊。

後台的資料夾、連結與圖示由 `admin.js` 讀取，新舊頁面共用：Vue 頁面用 `src/admin/site.js` 的 `useSite(props.site)`，裡面的元件用 `theSite()`。整頁一起儲存的頁面用 `src/admin/settings/form.js` 的 `useSettings()` 和 `SaveBar`；設定的項目和首頁的區塊種類仍列在 `admin.js`（`SETTINGS_GROUPS`、`SECTION_INFO`），新舊頁面共用。

「每週回顧」的折疊規則、信件內容、Excel 與信件檔仍在 `frontend/assets/js/weekly.js`，新舊頁面共用（`kit`）；這些函式都拿當週的資料當參數，不讀頁面的狀態。「專案總覽」的基準線視窗與日期計算在 `projects.js`（`kit`），單一專案頁也用同一份；「我的工作」的清單（`kit.myItems`）也在那裡，側欄的數字和單一專案頁共用。甘特圖見下面「甘特圖」。歷史區的案件只讀一次（不會再變動）；看板有變動時，只重新取得專案名稱（見 `History.vue` 的 `projectOf`）。

「待辦看板」（`Board.vue` 與 `pages/board/`）的卡片仍由 `board-*.js` 讀取、儲存與通知，寫這一頁時要注意：

- **不要 import `board-*.js`**：那會多載入一份，兩份的卡片各走各的。要用的函式都在 `TTBoard.kit`；會變動的值（`tagFilter`、`selecting`、`range`…）每次用到再讀，不要先存起來。
- **卡片是直接修改的**（`moveTo`），Vue 看不出來。`kit.boards` 通知有變動時加一次 `turn`，`model.js` 再把每張卡片整理成新的純資料。
- **甘特圖與時段清單聽 `.kb` 上的 `kb:view`**，再用 `cards()` 問目前顯示哪些卡片，所以 `.kb` 從頭到尾是同一個元素，`cards()` 直接算、不等畫面更新。
- **拖曳時的樣子都是狀態**（`lifted`、`over`），不直接改元素。`dragenter` 也要接受：欄位展開後指標下的東西換了，這時立刻放開，瀏覽器只看 `dragenter` 的回答。
- **`board.js` 的 `mount()` 是舊版**，首頁和看板頁關閉試用時都用它；舊版還在的時候，改看板的外觀或規則兩邊都要改。

卡片編輯視窗（`src/editor`）疊在任何一頁上面，換頁時也要留著，所以不屬於那一頁：`board-editor.js` 的 `openEditor()` 用 `TTVue.open('editor', props)` 開它，有自己的 Vue app，關閉時整個移除。第一次就畫不出來時 `open()` 會回傳 `false`、什麼都不留下，改開舊版。寫這個視窗時要注意：

- **要用的函式都在 `kit`**（`frontend/assets/js/board-editor-kit.js`），同樣不要 import `board-*.js`。`kit.tasks`、`kit.meInfo`、`kit.tagFilter` 每次用到再讀。
- **每個欄位自己儲存**：`ed.commit(key, { 欄位: 值 })`（`card.js`）連同「改之前的值」（`if_match`）送出，被拒絕或別人先改過時，由 `FieldError.vue` 顯示在那個欄位下面。一列一個元件，按到別處就收起來（`row.js`）。
- **正在輸入的內容放在自己的元件裡**，留言、回覆、修改中的留言與記錄工時的草稿則放在 `threads.js`，重新讀取、換排序或存別的欄位都碰不到它們。
- **留言與說明的輸入框是 `common.js` 的編輯器**（`RichBox.vue`）：`text` 只是一開始的內容，之後的內容屬於輸入框本身。
- **畫面上的視窗元素**（`.kb-ed-modal`）要有 `shut` 和 `cardId`：開另一張卡片、任務視窗或刪除卡片時，其他程式靠它們先儲存、再關閉。
- **子任務的讀取、儲存與排序**在 `items.js`，編輯視窗和任務視窗共用。展開的一列（`SubFields.vue`）和任務視窗（`window/Facts.vue`）的欄位各畫各的，改欄位時兩邊都要改。

任務視窗（`src/window`）用同樣的方式開啟：`board-window.js` 的 `openNavigator()` 呼叫 `TTVue.open('window', props)`。另外要注意：

- **狀態都在 `nav.js`**：右邊的內容每換一個項目就重新建立（`:key`），所以換過去再換回來要留著的東西（草稿、送出中的留言、上傳中的檔案、哪一個輸入框開著）都放在這裡，並記下屬於哪個項目。
- **等到回應才做的事要先確認對象還在**：使用者可能已經換到別的項目，或在別的輸入框打字。移動焦點用 `focusOn(k, { late: true })`，關閉表單用 `endTime(form, saved)`。
- **焦點靠 `data-k` 找**：同一個 `data-k` 在視窗裡只出現一次。
- **排程區塊是 `board-schedule.js` 畫的**（`Made.vue`）；資料變了就重做，使用者正在裡面操作時等他離開。

「展開清單」（`pages/board/Toggles.vue` 與 `pages/board/toggles/`）是看板頁的一種版面：

- **每一行都是算出來的**：`lines.js` 把卡片（`model.js`，和看板同一份篩選）與子任務（`GET /api/tasks/gantt?detail=1`，只有這一頁要說明與留言數）排成一份平的清單，`Row.vue` 只負責畫。權限也在那裡逐行決定（`can`），規則和卡片視窗、任務視窗相同，伺服器會再檢查一次。
- **改了先顯示，再依序送出**：`put()` 每一行一個佇列，帶 `if_match`；被拒絕時退回原值並顯示原因。
- **展開了哪些**存在帳號設定 `board-list-open`（`level`＝展開到哪裡，`keys`＝和它相反的行，最多 400 個），分組方式在 `board-list-by`。有時段時另外記，不存。
- **打到一半的字**放在 `Board.vue` 的 `typed`，切到別的版面再回來也還在。
- 每一組先畫 300 行，其他按「再顯示一些」。版面依清單本身的寬度切換（`@container tg`），不看整個螢幕。

甘特圖（`src/gantt`）只有外框是 Vue。表格的列、長條與箭頭由 `gantt.js` 的 `TTGantt.chart({ well, tip, … })` 畫進兩個空的框，拖曳也在那裡：

- **別在 `well`、`tip` 兩個框加任何會變動的屬性或內容**：裡面的東西 Vue 不知道。
- **狀態、儲存與讀取都在 `chart()` 傳回的物件**（`state`、`set()`、`change()`、`textOf()`…），舊版外框（`gantt.js` 的 `mount()`）也用同一份，規則只寫一次。它畫完或換了項目時呼叫 `painted`、`chosen`，`Gantt.vue` 就加一次 `turn` 重新取值。
- **詳情面板每個項目重新建立一次**（`:key`）；還沒儲存的說明放在 `drafts`，換過去再換回來還在。儲存被拒絕時，欄位要自己改回伺服器上的值（`Day.vue` 的 `reset`）。

## 改完要做的事

需要 Node 22。第一次先安裝：

```bash
cd ui && npm ci
```

每次修改後編譯，再把 `frontend/assets/vue` 一起提交：

```bash
npm run build
```

忘了編譯，GitHub 的「Texts」測試會失敗。開發時可以用 `npm run watch`：存檔就自動編譯，而且 Vue 會在瀏覽器主控台提醒寫錯的地方。這樣編譯出來的檔案比較大，提交前要再跑一次 `npm run build`。

## 規則

- **共用的東西從 `src/tt.js` import**（`api`、`store`、`toast`、`_t`、`Icon`、`Avatar`…），不要直接用全域變數，打錯字才檢查得出來。
- **文字一律用 `_t('中文')`**，英文加在 `frontend/assets/i18n/en.json`。`python3 scripts/i18n.py check` 會找出沒包 `_t` 的中文。
- **樣式沿用現有的 CSS class**，不在 `.vue` 裡寫 `<style>`。
- **隱藏用 `:hidden`**，不用 `v-show`：現有的 CSS 認的是 `[hidden]`。
- **輸入框用 `TextBox` 或 `SearchBox`**，不要在 `<input>` 上直接用 `v-model`：它會等輸入法選完字才更新。
- **輸入框和會一直更新的東西不要放在同一個元件**（例如上傳進度）：每次重畫都會把輸入框寫回原值。一列一個元件，正在打的字放在自己的 `ref`（見 `SaveBox.vue`、`TutorialRow.vue`）。
- **表單和伺服器的資料要分開**：表單是自己的 `reactive`，儲存後用 `draft.js` 的 `settle` 把沒再改過的欄位換成伺服器存的值；存檔期間又打的字會留著。密碼類欄位伺服器不會送回來，沒輸入就送 `null`（不變）。
- **按了確認、等伺服器回答的動作**，回答到的時候頁面可能已經換了或重新讀過：接著要做的事先檢查（見 `Versions.vue` 的 `upgrade()`）。
- **做完要通知上一層的事，不要用 `emit`**：等伺服器回答時元件可能已經收掉（視窗關了，或狀態先變了），這時 `emit` 不會送到，上一層就不會重新讀取。改成宣告成 props 的函式（`onSaved: Function`，外面照樣寫 `@saved`），見 `QuickEdit.vue`、`sync/Connect.vue`。
- **離開頁面時要停的事**（計時、輪詢）放在 `onBeforeUnmount`。`portal.js` 和 `admin.js` 的 `route()` 每次換頁都會呼叫 `TTVue.leave()`。等伺服器回答的程式也一樣：回答到的時候，頁面可能已經換了。
- **後台的頁面要自己更新**：`setup` 裡呼叫 `useLive('users', load)`（`src/admin/live.js`；類別列在 `app/live.py`）。`load` 隨時會被叫，所以要用 `turn` 擋掉晚到的舊回答，並用 `draft.js` 的 `follow()` 保留還沒儲存的欄位：`take(新的值)` 只換沒動過的欄位，儲存後呼叫 `saved(送出的, 伺服器回答的)`。拖曳中不會叫。
- **重新讀取資料時只換資料**，不要重新掛載頁面，也不要重排畫面上的列：使用者可能正在打字。
- **立即儲存的欄位**照 `Users.vue` 的 `save()`：先顯示新的值，同一筆資料的變更排隊送出，被拒絕就拿掉，畫面自然回到真正的值。
- **元件裡有 `<Teleport>` 時**，外面給的 `class` 不會自動套上，要自己寫 `v-bind="$attrs"`（見 `PersonSearch.vue`）。
- **失去焦點才整理的內容**（例如把打好的信箱變成標籤）如果會改變版面，用 `TTBoard.afterPress()` 等按下的動作結束再做，否則要按的按鈕會先移開（見 `MailTo.vue`）。
- **勾選框的值沒有變時** Vue 不會改畫面：按下後由程式決定仍是勾選的，要自己設回 `e.target.checked`（見 `projects/Picker.vue`）。
- **會換順序的列**：被移動的列會失去焦點，在 `onBeforeUpdate`／`onUpdated` 放回去（見 `projects/List.vue`）；換到另一組的列是重新建立的，要用 `data-key` 找回來（`src/focus.js`，見 `Mine.vue`）。
- **拖曳中不要重畫被拖的東西**：瀏覽器會忘記這次拖曳。新資料先等著，放下後再換（見 `project/Board.vue` 的 `shown`）。
- **用 `focusout` 收起東西時**要先看是誰失去焦點：Vue 換掉剛按下的按鈕，也會觸發它（見 `UserRow.vue`）。
- 不能用需要在瀏覽器裡編譯的寫法（字串 template）：nginx 的內容安全規則會擋下。

## 換一個舊頁面

1. 先在 `tests/ui` 補這一頁的測試，用 `for (const vue of [true, false])` 讓新舊兩版跑同一份，確認舊版通過。舊版本來就會出錯的測試，開頭呼叫 `onlyVue(vue, 原因)`：平常略過舊版，用 `IPMS_TEST_OLDER=1 npx playwright test …` 確認它在舊版真的會失敗。
2. 在 `src/pages`（或 `src/admin`）寫新版，加進 `main.js`（或 `src/admin.js`）。
3. 入口網站的頁面：舊檔案的 `render()` 開頭加上 `if (TTProfile.vuePages && window.TTVue?.has?.('名稱') && TTVue.show(…) !== false) return;`（`has`：升級時瀏覽器可能還留著舊的 `pages.js`，裡面沒有這一頁，這時要畫舊版）。後台的頁面：加進 `frontend/assets/js/admin.js` 的 `VUE_PAGES`，後面列出它要從那裡拿的函式（例如 `confirmDialog`），沒宣告成 props 的不要給。後台「外觀與設定 → 使用 Vue 新版頁面」關閉時，就會用舊版。
4. 新版穩定一個版本之後，刪掉舊的程式和測試裡的舊版那一輪。
