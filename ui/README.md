# 用 Vue 做的頁面

`ui/src` 是原始碼，編譯後的檔案在 `frontend/assets/vue`，兩邊都要提交。伺服器和單機版只用編譯後的檔案，不需要 Node。

目前有兩頁：`Help.vue`（使用說明）、`Tutorials.vue`（教學影片）。其他頁面仍是 `frontend/assets/js` 裡的程式。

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

- **共用的東西從 `src/tt.js` import**（`api`、`store`、`_t`、`Icon`），不要直接用全域變數，打錯字才檢查得出來。
- **文字一律用 `_t('中文')`**，英文加在 `frontend/assets/i18n/en.json`。`python3 scripts/i18n.py check` 會找出沒包 `_t` 的中文。
- **樣式沿用現有的 CSS class**，不在 `.vue` 裡寫 `<style>`。
- **隱藏用 `:hidden`**，不用 `v-show`：現有的 CSS 認的是 `[hidden]`。
- **輸入框用 `SearchBox` 的寫法**（`:value` 加 `@input`），不要直接用 `v-model`：它會等輸入法選完字才更新。
- **離開頁面時要停的事**（計時、輪詢）放在 `onBeforeUnmount`。`portal.js` 的 `route()` 每次換頁都會呼叫 `TTVue.leave()`。
- 不能用需要在瀏覽器裡編譯的寫法（字串 template）：nginx 的內容安全規則會擋下。

## 換一個舊頁面

1. 先在 `tests/ui` 補這一頁的測試，用 `for (const vue of [true, false])` 讓新舊兩版跑同一份，確認舊版通過。
2. 在 `src/pages` 寫新版，加進 `main.js` 的 `PAGES`。
3. 舊檔案的 `render()` 開頭加上 `if (window.TTVue && TTProfile.vuePages) { TTVue.show(…); return; }`。後台「外觀與設定 → 使用 Vue 新版頁面」關閉時，就會用舊版。
4. 新版穩定一個版本之後，刪掉舊的程式和測試裡的舊版那一輪。
