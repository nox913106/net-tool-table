/* The bar of selected cards, and the dialogs for reports: the format, by person, and a report that comes back.
   Made with Vue (ui/src/report/) and before it (board-export.js). With real data: board.spec.js; the period: period.spec.js. */
const { test, expect, day, fits, bothVersions, chineseInput, VUE_DIALOG } = require('./app');
const { CARDS, card, openCards } = require('./cards');

const XLSX = { raw: { status: 200, headers: { 'Content-Type': 'application/octet-stream', 'Content-Disposition': "attachment; filename*=UTF-8''report.xlsx" }, body: 'PK' } };
const EXPORT = 'POST /api/tasks/export', IMPORT = 'POST /api/tasks/import.xlsx';
const later = () => { let now; const promise = new Promise(r => { now = r; }); return { promise, now }; };

bothVersions(vue => {
  const open = (page, o = {}) => openCards(page, { vue, ...o, on: { [EXPORT]: () => XLSX, ...o.on } });
  const bar = page => page.locator('.kb-selbar');
  const item = (page, title) => page.locator('.kb-card', { has: page.locator('.kb-card-title', { hasText: title }) });
  const tick = (page, title) => item(page, title).locator('.kb-select input').check();
  const select = async (page, ...titles) => { await page.evaluate(() => TTBoard.setSelecting(true)); for (const t of titles) await tick(page, t); };
  const press = (page, name) => bar(page).getByRole('button', { name }).click();
  const toast = (page, text) => page.locator('.toast', { hasText: text });
  const sent = (s, what) => s.sent.filter(([w]) => w === what).map(([, b]) => b);
  const ask = page => page.getByRole('dialog', { name: '匯出', exact: true });
  const people = page => page.getByRole('dialog', { name: '依人員匯出' });
  const back = page => page.getByRole('dialog', { name: '匯入報告' });
  /** drawn by the version that is tested */
  const mine = (page, n = 1) => expect(page.locator(VUE_DIALOG)).toHaveCount(vue ? n : 0);

  // ------------------------------------------------------------------ the bar
  test('the bar: how many, all that is shown, none, and its end', async ({ page }) => {
    await open(page);
    await page.locator('.board-tools').getByRole('button', { name: '選取／匯出' }).click();
    await expect(bar(page)).toBeVisible();
    await mine(page);
    const n = bar(page).locator('.kb-selbar-count');
    await expect(n).toHaveText('已選 0 張');
    await tick(page, '換機櫃');
    await expect(n).toHaveText('已選 1 張');
    await press(page, '全選目前顯示的');
    await expect(n).toHaveText('已選 7 張');
    await press(page, '清除選取');
    await expect(n).toHaveText('已選 0 張');
    await expect(page.locator('.kb-card.is-selected')).toHaveCount(0);
    await expect(bar(page).locator('.kb-selbar-rg')).toBeHidden();                       // no period
    await press(page, '結束選取');
    await expect(bar(page)).toHaveCount(0);
    await page.evaluate(() => TTBoard.setSelecting(true));
    await page.keyboard.press('Escape');
    await expect(bar(page)).toHaveCount(0);
    await page.evaluate(() => { TTBoard.setSelecting(true); location.hash = '#/favorites'; });
    await expect(bar(page)).toHaveCount(0);                                              // ends with the page
  });

  test('nothing selected: said; the cards selected are deleted after a question', async ({ page }) => {
    const s = await open(page, { cards: [...CARDS, card(8, '別人的', 'new', { can_delete: false })], on: { 'DELETE /api/tasks/1': (b, x) => { x.cards = x.cards.filter(c => c.id !== 1); return { ok: true }; } } });
    await select(page);
    await press(page, /匯出報告/);
    await expect(toast(page, '先勾選要匯出的卡片')).toBeVisible();
    await expect(ask(page)).toHaveCount(0);
    await tick(page, '別人的');
    await press(page, '刪除');
    await expect(toast(page, '選取的卡片你都沒有刪除權限')).toBeVisible();
    await tick(page, '換機櫃');
    await press(page, '刪除');
    const sure = page.locator('.tt-danger');
    await expect(sure).toContainText('刪除選取的 1 張卡片？');
    await expect(sure).toContainText('另外 1 張沒有刪除權限，會略過。');
    await sure.locator('input').fill('刪除');
    await sure.locator('.tt-danger-go').click();
    await expect(toast(page, '已刪除 1 張卡片')).toBeVisible();
    await expect(item(page, '換機櫃')).toHaveCount(0);
    await expect(bar(page).locator('.kb-selbar-count')).toHaveText('已選 1 張');
    expect(sent(s, 'DELETE /api/tasks/1')).toHaveLength(1);
  });

  test('on a phone the bar is one row that moves sideways', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 780 });
    await open(page, { lang: 'en' });
    await page.evaluate(() => TTBoard.setSelecting(true));
    const box = await bar(page).boundingBox();
    expect([box.x >= 0, box.x + box.width <= 390, box.height < 70]).toEqual([true, true, true]);
    const buttons = bar(page).locator('button:visible');
    await buttons.first().focus();
    for (let i = await buttons.count(); i > 1; i--) {
      await page.keyboard.press('Tab');
      expect(await page.evaluate(() => { const x = document.activeElement, b = x.getBoundingClientRect(); return [!!x.closest('.kb-selbar'), b.left >= 0, b.right <= innerWidth]; }), `button ${i}`).toEqual([true, true, true]);
    }
  });

  // ------------------------------------------------------------------ the format
  test('the format: chosen, remembered, sent', async ({ page }) => {
    const s = await open(page);
    await select(page, '換機櫃', '寫月報');
    await press(page, /匯出報告/);
    await mine(page, 2);                                                                // and the bar
    await expect(ask(page).locator('h3')).toHaveText('匯出 2 張卡片');
    await expect(ask(page).getByRole('button', { name: '匯出' })).toBeFocused();
    await expect(ask(page).locator('.kb-exp-range')).toHaveCount(0);
    await expect(ask(page).getByRole('radio', { name: /工作進度報告（Excel）/ })).toBeChecked();
    await expect(ask(page).getByLabel('甘特圖刻度')).toHaveCount(0);
    await ask(page).getByRole('radio', { name: /報告＋甘特圖/ }).check();
    await ask(page).getByLabel('甘特圖刻度').selectOption('week');
    await expect.poll(() => [s.kept['export-format'], s.kept['export-scale']]).toEqual(['gantt', 'week']);
    await ask(page).getByRole('button', { name: '匯出' }).click();
    await expect(toast(page, '已匯出：report.xlsx')).toBeVisible();
    await expect(ask(page)).toHaveCount(0);
    expect(sent(s, EXPORT)[0]).toMatchObject({ ids: [1, 3], format: 'gantt', scale: 'week' });
    expect('range' in sent(s, EXPORT)[0]).toBe(false);
    await press(page, /匯出報告/);
    await expect(ask(page).getByRole('radio', { name: /報告＋甘特圖/ })).toBeChecked();
    await expect(ask(page).getByLabel('甘特圖刻度')).toHaveValue('week');
    await page.keyboard.press('Escape');
    await expect(ask(page)).toHaveCount(0);
    await expect(bar(page)).toBeVisible();                                                // the Esc was for the dialog
  });

  test('a report that fails: the reason, and the choices are still there', async ({ page }) => {
    let fail = true;
    const s = await open(page, { on: { [EXPORT]: () => (fail ? { refuse: '伺服器忙碌' } : XLSX) } });
    await select(page, '換機櫃');
    await press(page, /匯出報告/);
    await ask(page).getByRole('radio', { name: /MS Project/ }).check();
    await ask(page).getByRole('button', { name: '匯出' }).click();
    await expect(toast(page, '匯出失敗：伺服器忙碌')).toBeVisible();
    await expect(ask(page).getByRole('button', { name: '匯出' })).toBeEnabled();
    fail = false;
    await ask(page).getByRole('button', { name: '匯出' }).click();
    await expect(ask(page)).toHaveCount(0);
    expect(sent(s, EXPORT).map(b => b.format)).toEqual(['mspdi', 'mspdi']);
  });

  test('while there is a period: only what falls in it, or the whole report', async ({ page }) => {
    const s = await open(page, { prefs: { 'export-format': 'mspdi' } });
    await select(page, '寫月報', '換機櫃');
    await page.evaluate(([a, b]) => TTBoard.setRange({ from: a, to: b }), [day(1), day(5)]);
    await press(page, /匯出報告/);
    const only = ask(page).locator('.kb-exp-range input');
    await expect(only).toBeChecked();
    await expect(ask(page).locator('.kb-exp-range')).toContainText('只列這段時間符合的 1 項和它們的上層');
    await expect(ask(page).getByRole('radio', { name: /MS Project/ })).toBeDisabled();
    await expect(ask(page).getByRole('radio', { name: /工作進度報告（Excel）/ })).toBeChecked();
    await expect(ask(page)).toContainText('時段工作報告只有 Excel 格式');
    await ask(page).getByRole('button', { name: '匯出' }).click();
    await expect.poll(() => sent(s, EXPORT)).toHaveLength(1);
    expect(sent(s, EXPORT)[0]).toMatchObject({ ids: [3, 1], format: 'xlsx', range: { from: day(1), to: day(5), open: false }, scope_text: '已選 2 張卡片' });
    await press(page, /匯出報告/);
    await only.uncheck();
    await expect(ask(page).getByRole('radio', { name: /MS Project/ })).toBeChecked();
    await ask(page).getByRole('button', { name: '匯出' }).click();
    await expect.poll(() => sent(s, EXPORT)).toHaveLength(2);
    expect(sent(s, EXPORT)[1].format).toBe('mspdi');
    expect('range' in sent(s, EXPORT)[1]).toBe(false);
  });

  test('a period, and the cards selected are the ones left out', async ({ page }) => {
    const s = await open(page);
    await page.evaluate(([a, b]) => TTBoard.setRange({ from: a, to: b }), [day(1), day(5)]);
    await select(page, '寫月報');
    await page.locator('.kb-rg-li', { hasText: '規劃' }).locator('.kb-rg-inc input').uncheck();
    await page.getByLabel('時段工作報告：勾選的卡片').selectOption('exclude');
    await press(page, /匯出報告/);
    await expect(ask(page).locator('h3')).toHaveText('匯出看板顯示的卡片（不含已選的 1 張）');
    await expect(ask(page).locator('.kb-exp-mode')).toHaveText('依多選列的「排除勾選的」：匯出看板目前顯示的卡片，不含已選的 1 張');
    await expect(ask(page).locator('.kb-exp-range')).toContainText('「時段內的工作」取消勾選的 1 項不匯出');
    await expect(ask(page).locator('.kb-exp-modenote')).toBeHidden();
    await ask(page).locator('.kb-exp-range input').uncheck();
    await expect(ask(page).locator('h3')).toHaveText('匯出 1 張卡片');
    await expect(ask(page).locator('.kb-exp-modenote')).toHaveText('沒勾「只含時段」時是一般報告：匯出已選的 1 張卡片（「排除勾選的」只用於時段工作報告）');
    await ask(page).locator('.kb-exp-range input').check();
    await ask(page).getByRole('button', { name: '匯出' }).click();
    await expect.poll(() => sent(s, EXPORT)).toHaveLength(1);
    expect(sent(s, EXPORT)[0].ids).toHaveLength(7);
    expect(sent(s, EXPORT)[0].exclude).toEqual({ cards: [3], items: [41] });
  });

  test('from a card, and from a project page: exactly those cards', async ({ page }) => {
    const s = await open(page);
    await page.evaluate(([a, b]) => TTBoard.setRange({ from: a, to: b }), [day(-20), day(-15)]);
    await page.evaluate(() => TTBoard.exportReport([1]));
    await expect(ask(page).locator('.kb-exp-range input')).toBeDisabled();
    await expect(ask(page).locator('.kb-exp-range')).toContainText('已選的卡片在這段時間沒有符合的工作');
    await ask(page).getByRole('button', { name: '取消' }).click();
    await expect(ask(page)).toHaveCount(0);
    await page.evaluate(() => { location.hash = '#/favorites'; });
    await expect(page.locator('.board-page')).toHaveCount(0);
    await page.evaluate(() => TTBoard.exportReport([4]));
    await expect(ask(page).locator('.kb-exp-range')).toHaveCount(0);                      // the period belongs to the board page
    await ask(page).getByRole('button', { name: '匯出' }).click();
    await expect.poll(() => sent(s, EXPORT).map(b => b.ids)).toEqual([[4]]);
  });

  // ------------------------------------------------------------------ by person
  test('by person: a department, a name, statuses, the kind', async ({ page }) => {
    const s = await open(page);
    await select(page);
    await press(page, '依人員匯出…');
    await expect(bar(page)).toHaveCount(0);
    await mine(page);
    const go = people(page).locator('.modal-foot .btn-primary'), search = people(page).getByPlaceholder('搜尋姓名或帳號…');
    await expect(search).toBeFocused();
    await expect(go).toHaveText('匯出 0 人的報告');
    await expect(go).toBeDisabled();
    await expect(people(page).locator('.kb-exp-dept strong')).toHaveText(['工程部', '財務部', '業務部'].sort((a, b) => a.localeCompare(b, 'zh-Hant')));
    const dept = people(page).locator('.kb-exp-dept', { hasText: '工程部' }).locator('input');
    await dept.check();
    await expect(go).toHaveText('匯出 2 人的報告');
    await people(page).locator('.kb-exp-name', { hasText: '測試甲' }).locator('input').uncheck();
    await expect(dept).not.toBeChecked();
    await search.fill('u4');
    await expect(people(page).locator('.kb-exp-name')).toHaveText([/測試乙/]);
    await people(page).locator('.kb-exp-name input').check();
    await expect(go).toHaveText('匯出 2 人的報告');
    await search.fill('');
    await expect(people(page).locator('.kb-exp-name input:checked')).toHaveCount(2);
    await people(page).locator('.kb-exp-st', { hasText: '進行中' }).locator('input').check();
    await expect(people(page).locator('.kb-exp-st')).toHaveCount(8);
    await people(page).locator('.segmented').getByRole('button', { name: '專案' }).click();
    await people(page).locator('.switch').click();
    await go.click();
    await expect(people(page)).toHaveCount(0);
    expect(sent(s, EXPORT)[0]).toMatchObject({ ids: [], people: [2, 4], statuses: ['ongoing'], kind: 'project', only_people: false, format: 'xlsx' });
  });

  test('by person: nothing found by the server keeps what was chosen', async ({ page }) => {
    await open(page, { on: { [EXPORT]: () => ({ refuse: '沒有符合的卡片' }) } });
    await page.evaluate(() => TTBoard.exportByPeople([3, 999]));
    const go = people(page).locator('.modal-foot .btn-primary');
    await expect(go).toHaveText('匯出 1 人的報告');
    await go.click();
    await expect(toast(page, '匯出失敗：沒有符合的卡片')).toBeVisible();
    await expect(people(page).locator('.kb-exp-name input:checked')).toHaveCount(1);
    await expect(go).toBeEnabled();
  });

  test('by person: the Esc of a Chinese input method is not ours', async ({ page }) => {
    const s = await open(page);
    await page.evaluate(() => TTBoard.exportByPeople());
    const ime = await chineseInput(page, s.sent);
    await ime('the search', people(page).getByPlaceholder('搜尋姓名或帳號…'));
    await expect(people(page)).toHaveCount(0);                                             // and then a real Esc
  });

  // ------------------------------------------------------------------ a report that comes back
  const ANSWER = { applied: false, counts: { create: 1, update: 1, error: 1, unchanged: 1 }, people: { rows: [], create: 0, departments: [] }, rows: [
    { row: 5, kind: 'card', title: '換機櫃', action: 'update', changes: ['狀態：進行中 → 完成'], warnings: ['負責人「王小明」找不到，保留原本的'], errors: [] },
    { row: 6, kind: 'sub', title: '新的子任務', action: 'create', changes: [], warnings: [], errors: [] },
    { row: 7, kind: 'sub', title: '壞的', action: 'error', changes: [], warnings: [], errors: ['日期格式不對'] },
    { row: 8, kind: 'collab', title: '協作的', action: 'unchanged', changes: [], warnings: [], errors: [] }] };
  const file = (name, text = 'PK') => ({ name, mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: Buffer.from(text) });
  const pick = (page, ...a) => back(page).locator('input[type=file]').setInputFiles(file(...a));
  const applied = b => /name="apply"\r\n\r\ntrue/.test(b);

  test('importing: looked at first, then taken', async ({ page }) => {
    const s = await open(page, { on: { [IMPORT]: (b, x) => {
      if (!applied(b)) return ANSWER;
      x.cards.find(c => c.id === 1).status = 'complete';
      return { ...ANSWER, applied: true, rows: ANSWER.rows.map(r => ({ ...r, done: ['create', 'update'].includes(r.action) })) };
    } } });
    await select(page);
    await press(page, '匯入報告…');
    await expect(bar(page)).toHaveCount(0);
    await mine(page);
    const go = back(page).locator('.modal-foot .btn-primary');
    await expect(go).toHaveText('套用');
    await expect(go).toBeDisabled();
    await pick(page, '十二月.xlsx');
    await expect(back(page).locator('.kb-imp-pick .hint')).toHaveText('十二月.xlsx');
    await expect(back(page).locator('.kb-imp-counts .kb-imp-badge')).toHaveText(['新增 1', '更新 1', '不變 1', '錯誤 1']);
    await expect(back(page).locator('.kb-imp-sum')).toContainText('有錯誤的列不會匯入');
    await expect(back(page).locator('tbody td.title')).toHaveText(['換機櫃', '└ 新的子任務', '└ 壞的', '└ 協作的']);
    await expect(back(page).locator('tbody tr').first()).toContainText('⚠ 負責人「王小明」找不到，保留原本的');
    await expect(back(page).locator('tbody tr').nth(2)).toContainText('✕ 日期格式不對');
    await expect(go).toHaveText('套用 2 筆');
    await go.click();
    await expect(toast(page, '已匯入 2 筆，1 筆有錯誤')).toBeVisible();
    await expect(go).toHaveText('已套用');
    await expect(go).toBeDisabled();
    await expect(back(page).locator('.kb-imp-sum')).toContainText('已套用：');
    await expect(back(page).locator('tbody .kb-imp-badge')).toHaveText(['✓ 更新', '✓ 新增', '錯誤', '不變']);
    await back(page).getByRole('button', { name: '關閉視窗' }).click();
    await expect(back(page)).toHaveCount(0);
    await expect(page.locator('.kb-col[data-status="complete"] .kb-card', { hasText: '換機櫃' })).toBeVisible();
    expect(sent(s, IMPORT).map(applied)).toEqual([false, true]);
  });

  test('importing: people the file brings, a file that cannot be read, one that cannot be taken', async ({ page }) => {
    let how = 'unreadable';
    await open(page, { on: { [IMPORT]: b => (how === 'unreadable' ? { refuse: '不是 Excel 檔' } : applied(b) ? { refuse: '有人正在匯入' }
      : { applied: false, counts: { unchanged: 0 }, rows: [], people: { create: 2, departments: ['工程部', '業務部'], rows: [{ username: 'a', action: 'create', errors: [] }, { username: 'b', action: 'create', errors: [] }, { username: 'c', action: 'exists', errors: [] }, { username: 'd', action: 'error', errors: ['帳號重複', '沒有部門'] }] } }) } });
    await page.evaluate(() => TTBoard.importXlsx());
    const go = back(page).locator('.modal-foot .btn-primary');
    await pick(page, 'a.xlsx');
    await expect(back(page).locator('.kb-imp-error')).toHaveText('不是 Excel 檔');
    await expect(go).toBeDisabled();
    how = 'people';
    await pick(page, 'b.xlsx');
    await expect(back(page).locator('.kb-imp-people')).toContainText('人員（2 個部門）');
    await expect(back(page).locator('.kb-imp-people')).toContainText('新增 2 位，1 位已存在：工程部、業務部');
    await expect(back(page).locator('.kb-imp-people .err')).toHaveText('✕ d：帳號重複；沒有部門');
    await go.click();
    await expect(toast(page, '匯入失敗：有人正在匯入')).toBeVisible();
    await expect(go).toBeEnabled();
    await page.keyboard.press('Escape');
    await expect(back(page)).toHaveCount(0);
  });

  test('importing: another file while the first is still read: what is shown is what is taken', async ({ page }) => {
    const slow = later(), s = await open(page, { on: { [IMPORT]: async b => {
      const first = b.includes('filename="first.xlsx"');
      if (first) await slow.promise;
      return { applied: applied(b), counts: { create: 1 }, people: { rows: [], create: 0, departments: [] }, rows: [{ row: 5, kind: 'card', title: first ? '第一個檔' : '第二個檔', action: 'create', done: applied(b), changes: [], warnings: [], errors: [] }] };
    } } });
    await page.evaluate(() => TTBoard.importXlsx());
    await pick(page, 'first.xlsx');
    await expect(back(page)).toContainText('讀取中…');
    await pick(page, 'second.xlsx');
    await expect(back(page).locator('td.title')).toHaveText('第二個檔');
    slow.now();
    await page.waitForTimeout(400);
    await expect(back(page).locator('td.title')).toHaveText('第二個檔');
    await back(page).locator('.modal-foot .btn-primary').click();
    await expect(toast(page, '已匯入 1 筆')).toBeVisible();
    expect(sent(s, IMPORT).filter(applied).map(b => /filename="([^"]+)"/.exec(b)[1])).toEqual(['second.xlsx']);
  });

  test('importing: no other file while one is being taken', async ({ page }) => {
    const slow = later();
    await open(page, { on: { [IMPORT]: async b => { if (applied(b)) await slow.promise; return { ...ANSWER, applied: applied(b) }; } } });
    await page.evaluate(() => TTBoard.importXlsx());
    await pick(page, 'a.xlsx');
    await back(page).locator('.modal-foot .btn-primary').click();
    await expect(back(page).getByRole('button', { name: '選擇 Excel 檔…' })).toBeDisabled();
    slow.now();
    await expect(back(page).locator('.modal-foot .btn-primary')).toHaveText('已套用');
    await expect(back(page).getByRole('button', { name: '選擇 Excel 檔…' })).toBeEnabled();
  });

  test('the dialogs in English, on a phone', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 780 });
    await open(page, { lang: 'en', on: { [IMPORT]: () => ANSWER } });
    const inside = async box => { const b = await box.boundingBox(); expect([b.x >= 0, b.x + b.width <= 390.5, b.y >= 0, b.y + b.height <= 780.5]).toEqual([true, true, true, true]); };
    await page.evaluate(([a, b]) => TTBoard.setRange({ from: a, to: b }), [day(1), day(5)]);
    await page.evaluate(() => TTBoard.exportReport([3]));
    await inside(page.locator('.kb-exp'));
    await expect(page.locator('.kb-exp')).not.toContainText(/[\u4e00-\u9fff]/);
    await page.keyboard.press('Escape');
    await page.evaluate(() => TTBoard.exportByPeople([3]));
    await inside(page.locator('.kb-exp'));
    await page.keyboard.press('Escape');
    await page.evaluate(() => TTBoard.importXlsx());
    await page.locator('.kb-imp input[type=file]').setInputFiles(file('a.xlsx'));
    await expect(page.locator('.kb-imp tbody tr')).toHaveCount(4);
    await inside(page.locator('.kb-imp'));
    await fits(page);
  });
});
