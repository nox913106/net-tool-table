/* 歷史區 (#/history) with cases made up here, on the page made with Vue (ui/src/pages/History.vue) and on the one before it.
   The dates are fixed: these cases were closed long ago, and the list of years comes from them. */
const { test, expect, fits, startWith, onlyVue, undisturbed } = require('./app');

const ME = { id: 2, username: 'boss', display_name: '測試主管' }, AMY = { id: 3, username: 'amy', display_name: '測試甲' };
const card = (id, title, f = {}) => ({ id, title, kind: 'ops', status: 'complete', history: true, closed_at: '2025-03-01 01:00:00', updated_at: 'a', comments: 0, description: '', tags: [],
  assignees: [], sort_order: id, can_edit: false, owner: ME, project_id: null, start_at: null, due_at: null, base_start: null, base_due: null, ...f });
const BOARD = [card(10, '機房搬遷', { kind: 'project', status: 'ongoing', history: false, closed_at: null })];
const CASES = [                                                                                             // as the server sends them: closed last, first
  card(1, '更換交換器', { closed_at: '2026-10-05 02:00:00', due_at: '2026-10-04T17:00', assignees: [AMY], tags: ['網路', '2F'], project_id: 10 }),
  card(2, '清點備品', { closed_at: '2025-12-31 17:30:00', status: 'canceled' }),                            // in Taipei that is 2026
  card(3, '導入監控', { kind: 'project', status: 'canceled', closed_at: '2025-09-15 03:00:00', due_at: '2025-09-10', base_due: '2025-09-12', assignees: [AMY] }),
  card(4, '汰換電池', { closed_at: '2025-06-10 01:00:00', due_at: '2025-06-09', description: '地下室的 UPS', project_id: 99 }),      // a project one cannot see
  card(5, '舊機房退租', { kind: 'project', closed_at: '2025-03-02 01:00:00', start_at: '2025-01-02', due_at: '2025-02-20', base_due: '2025-02-10' }),
  card(6, '拆除機櫃', { project_id: 5 }),                                                                   // its project is history as well
  card(7, '整理標籤', { kind: 'project', closed_at: '2025-02-01 01:00:00', tags: ['網路'] }),
];
const clone = x => JSON.parse(JSON.stringify(x));
const later = () => { let now; const promise = new Promise(r => { now = r; }); return { promise, now }; };

for (const vue of [true, false]) {
  test.describe(vue ? 'Vue' : 'before', () => {
    /** on.cases / on.cards: what the server answers, a value or a function (null: it fails). */
    const open = async (page, { cases = clone(CASES), cards = clone(BOARD), prefs = {}, hours, lang } = {}) => {
      const s = { on: { cases, cards }, asked: 0 };
      await startWith(page, { vue_pages: vue, lang, prefs: { 'radar-open': false, ...prefs } });   // the radar would lie over the lower part
      await undisturbed(page);
      await page.route(u => u.pathname === '/api/tasks', async r => {
        if (r.request().method() !== 'GET') return r.fallback();
        const hist = new URL(r.request().url()).searchParams.get('history') === '1';
        if (hist) s.asked += 1;
        const a = s.on[hist ? 'cases' : 'cards'], got = await (typeof a === 'function' ? a() : a);
        return got ? r.fulfill({ json: got }) : r.fulfill({ status: 503, json: { detail: '資料庫忙碌' } });
      });
      if (hours) await page.route('**/api/settings', async r => { const res = await r.fetch(); await r.fulfill({ response: res, json: { ...await res.json(), board_history_hours: hours } }); });
      await page.addInitScript(() => { window.did = []; });
      await page.goto('/#/history');
      await page.waitForFunction(() => window.TTBoard?.load);
      await page.evaluate(() => {
        TTBoard.openEditor = c => did.push(['editor', c.id, c.title]);
        TTBoard.exportReport = ids => did.push(['export', ids]);
      });
      await expect(page.locator('h1')).toHaveText(/歷史區|History/);
      await expect(page.locator('#view > .vue-page')).toHaveCount(vue ? 1 : 0);                                      // really that version
      return s;
    };
    const did = page => page.evaluate(() => window.did);
    const rows = page => page.locator('.hist-table tbody tr');
    const titles = page => page.locator('.hist-table tbody td:first-child b');
    const row = (page, title) => rows(page).filter({ hasText: title });
    const cells = (page, title) => row(page, title).locator('td');
    const tab = (page, name) => page.getByRole('tab', { name });
    const search = page => page.getByRole('searchbox', { name: '搜尋歷史案件' });
    const status = page => page.getByRole('combobox', { name: '狀態' });
    const year = page => page.getByRole('combobox', { name: '結案年份' });
    const OPS = ['更換交換器', '清點備品', '汰換電池', '拆除機櫃'], PROJECTS = ['導入監控', '舊機房退租', '整理標籤'];

    test.describe('what is listed', () => {
      test('everyday work', async ({ page }) => {
        await open(page);
        await expect(titles(page)).toHaveText(OPS);
        await expect(page.locator('.hist-table th')).toHaveText(['卡片', '負責', '所屬專案', '到期', '狀態', '結案']);
        await expect(cells(page, '更換交換器')).toHaveText(['更換交換器 #網路 #2F', '測試甲', '機房搬遷', '2026-10-04', '完成', '2026-10-05']);
        await expect(cells(page, '清點備品')).toHaveText(['清點備品', '測試主管', '—', '—', '取消', '2026-01-01']);
        await expect(cells(page, '汰換電池').nth(2)).toHaveText('（專案）');
        await expect(cells(page, '拆除機櫃').nth(2)).toHaveText('舊機房退租');
        await expect(page.getByText('4 件；點一列檢視卡片、子任務、留言與附件。')).toBeVisible();
      });

      test('projects', async ({ page }) => {
        await open(page);
        await tab(page, '專案').click();
        await expect(titles(page)).toHaveText(PROJECTS);
        await expect(page.locator('.hist-table th')).toHaveText(['專案', '負責', '期間', '相對基準線', '狀態', '結案']);
        await expect(cells(page, '導入監控')).toHaveText(['導入監控', '測試甲', '— – 2025-09-10', '-2 天', '取消', '2025-09-15']);
        await expect(cells(page, '舊機房退租')).toHaveText(['舊機房退租', '測試主管', '2025-01-02 – 2025-02-20', '+10 天', '完成', '2025-03-02']);
        await expect(cells(page, '整理標籤')).toHaveText(['整理標籤 #網路', '測試主管', '—', '—', '完成', '2025-02-01']);
        await expect(cells(page, '舊機房退租').nth(3)).toHaveClass(/bad/);
        await expect(cells(page, '導入監控').nth(3)).not.toHaveClass(/bad/);
        await expect(page.getByText('3 件；點一列開啟專案頁（甘特圖、專案看板、清單）。')).toBeVisible();
      });

      test('how many there are of each, whatever is searched for', async ({ page }) => {
        await open(page);
        await expect(page.getByRole('tab')).toHaveText(['維運4', '專案3']);
        await search(page).fill('網路');
        await expect(titles(page)).toHaveText(['更換交換器']);
        await expect(page.getByRole('tab')).toHaveText(['維運4', '專案3']);
        await expect(tab(page, '維運')).toHaveAttribute('aria-selected', 'true');
        await expect(tab(page, '專案')).toHaveAttribute('aria-selected', 'false');
      });

      test('after how long a case comes here is the setting', async ({ page }) => {
        await open(page, { cases: [], hours: 36 });
        await expect(page.locator('.page-desc')).toContainText('超過 36 小時 就移到這裡');
        await expect(page.locator('.hist-body')).toContainText('主卡完成或取消 36 小時後，會自動移到這裡。');
      });

      test('nothing yet, and nothing that fits', async ({ page }) => {
        const s = await open(page, { cases: [] });
        await expect(page.getByRole('heading', { name: '還沒有歷史案件' })).toBeVisible();
        await expect(page.getByRole('tab')).toHaveText(['維運0', '專案0']);
        s.on.cases = clone(CASES);
        await page.evaluate(() => { location.hash = '#/favorites'; });
        await expect(page.locator('#view h1')).toHaveText('我的最愛');
        await page.evaluate(() => { location.hash = '#/history'; });
        await expect(titles(page)).toHaveText(OPS);
        await search(page).fill('沒有這個');
        await expect(page.getByRole('heading', { name: '沒有符合的歷史案件' })).toBeVisible();
        await expect(rows(page)).toHaveCount(0);
      });
    });

    test.describe('looking for one', () => {
      test('by title, description, tag, person and project', async ({ page }) => {
        await open(page);
        for (const [text, found] of [['交換', ['更換交換器']], ['ups', ['汰換電池']], ['#2f', ['更換交換器']], ['測試甲', ['更換交換器']], ['機房搬', ['更換交換器']], ['退租', ['拆除機櫃']], ['  備品 ', ['清點備品']], ['', OPS]]) {
          await search(page).fill(text);
          await expect(titles(page), text).toHaveText(found);
        }
      });

      test('letter by letter: the box keeps the cursor', async ({ page }) => {
        await open(page);
        await expect(titles(page)).toHaveText(OPS);
        await search(page).pressSequentially('UPS', { delay: 30 });
        await expect(titles(page)).toHaveText(['汰換電池']);
        await expect(search(page)).toBeFocused();
        await expect(search(page)).toHaveValue('UPS');
      });

      test('by status and by year', async ({ page }) => {
        await open(page);
        await expect(titles(page)).toHaveText(OPS);
        await expect(status(page).locator('option')).toHaveText(['完成與取消', '只看完成', '只看取消']);
        await expect(year(page).locator('option')).toHaveText(['所有年份', '2026 年', '2025 年']);
        await status(page).selectOption({ label: '只看完成' });
        await expect(titles(page)).toHaveText(['更換交換器', '汰換電池', '拆除機櫃']);
        await year(page).selectOption({ label: '2025 年' });
        await expect(titles(page)).toHaveText(['汰換電池', '拆除機櫃']);
        await status(page).selectOption({ label: '只看取消' });
        await expect(titles(page)).toHaveCount(0);
        await year(page).selectOption({ label: '2026 年' });
        await expect(titles(page)).toHaveText(['清點備品']);                                                 // closed on New Year's Eve, but not here
      });

      test('it stays when going to the projects and back', async ({ page }) => {
        await open(page);
        await search(page).fill('網路');
        await year(page).selectOption({ label: '2025 年' });
        await expect(titles(page)).toHaveCount(0);
        await tab(page, '專案').click();
        await expect(titles(page)).toHaveText(['整理標籤']);
        await expect(search(page)).toHaveValue('網路');
        await tab(page, '維運').click();
        await expect(titles(page)).toHaveCount(0);
        await year(page).selectOption({ label: '所有年份' });
        await expect(titles(page)).toHaveText(['更換交換器']);
      });

      test('with the keyboard: the tab one has chosen keeps the focus', async ({ page }) => {
        onlyVue(vue, 'the page before Vue makes the tabs again');
        await open(page);
        await tab(page, '專案').press('Enter');
        await expect(titles(page)).toHaveText(PROJECTS);
        await expect(tab(page, '專案')).toBeFocused();
        await page.keyboard.press('Shift+Tab');
        await page.keyboard.press('Enter');
        await expect(titles(page)).toHaveText(OPS);
      });

      test('typed before the cases are there', async ({ page }) => {
        const wait = later();
        await open(page, { cases: () => wait.promise.then(() => clone(CASES)) });
        await expect(page.getByText('載入中…')).toBeVisible();
        await search(page).fill('電池');
        await status(page).selectOption({ label: '只看完成' });
        wait.now();
        await expect(titles(page)).toHaveText(['汰換電池']);
        await expect(search(page)).toHaveValue('電池');
      });
    });

    test.describe('opening', () => {
      test('a card opens in the editor', async ({ page }) => {
        await open(page);
        await row(page, '更換交換器').click();
        await row(page, '汰換電池').press('Enter');
        await row(page, '拆除機櫃').press('Space');                                                          // only Enter opens
        expect(await did(page)).toEqual([['editor', 1, '更換交換器'], ['editor', 4, '汰換電池']]);
      });

      test('a project opens on its page', async ({ page }) => {
        await open(page, { prefs: { 'history-tab': 'project' } });
        await row(page, '舊機房退租').click();
        await expect(page).toHaveURL(/#\/project\/5$/);
        await expect(page.locator('#view h1')).toHaveText('舊機房退租');
        await page.goBack();
        await expect(titles(page)).toHaveText(PROJECTS);
        await row(page, '導入監控').press('Enter');
        await expect(page).toHaveURL(/#\/project\/3$/);
        expect(await did(page)).toEqual([]);
      });

      test('the page before it was left on the projects', async ({ page }) => {
        await open(page);
        await tab(page, '專案').click();
        await page.evaluate(() => { location.hash = '#/favorites'; });
        await expect(page.locator('#view h1')).toHaveText('我的最愛');
        await page.evaluate(() => { location.hash = '#/history'; });
        await expect(titles(page)).toHaveText(PROJECTS);
        await expect(tab(page, '專案')).toHaveAttribute('aria-selected', 'true');
      });

      test('the editor, the task window and the page of a project find the cases', async ({ page }) => {
        await open(page);
        await expect(titles(page)).toHaveText(OPS);
        expect(await page.evaluate(() => [1, 5, 99].map(id => TTBoard.find(id)?.title ?? null))).toEqual(['更換交換器', '舊機房退租', null]);
      });
    });

    test.describe('Excel', () => {
      const xls = page => page.getByRole('button', { name: '匯出 Excel' });

      test('what is listed', async ({ page }) => {
        await open(page);
        await expect(titles(page)).toHaveText(OPS);
        await xls(page).click();
        await status(page).selectOption({ label: '只看取消' });
        await xls(page).click();
        await tab(page, '專案').click();
        await xls(page).click();
        expect(await did(page)).toEqual([['export', [1, 2, 4, 6]], ['export', [2]], ['export', [3]]]);
      });

      test('nothing is listed', async ({ page }) => {
        await open(page);
        await search(page).fill('沒有這個');
        await expect(rows(page)).toHaveCount(0);
        await xls(page).click();
        await expect(page.getByText('沒有可匯出的案件')).toBeVisible();
        expect(await did(page)).toEqual([]);
      });

      test('before the cases are there', async ({ page }) => {
        const wait = later();
        await open(page, { cases: () => wait.promise.then(() => clone(CASES)) });
        await xls(page).click();
        wait.now();
        await expect(titles(page)).toHaveText(OPS);
        await expect(page.getByText('沒有可匯出的案件')).toHaveCount(0);
        expect(await did(page)).toEqual([]);
      });
    });

    test.describe('the board', () => {
      test('it comes after the cases: the names of the projects are there', async ({ page }) => {
        const wait = later();
        await open(page, { cards: () => wait.promise.then(() => clone(BOARD)) });
        await expect(titles(page)).toHaveText(OPS);
        wait.now();
        await expect(cells(page, '更換交換器').nth(2)).toHaveText('機房搬遷', { timeout: 2500 });
      });

      test('it changes: the row in use and the cases stay, a project has its new name', async ({ page }) => {
        onlyVue(vue, 'the page before Vue does not follow the board');
        const s = await open(page);
        await expect(titles(page)).toHaveText(OPS);
        await row(page, '汰換電池').focus();
        const asked = s.asked;
        s.on.cards = [{ ...clone(BOARD[0]), title: '機房搬遷二期' }];
        await page.evaluate(() => TTBoard.load(true));
        await expect(cells(page, '更換交換器').nth(2)).toHaveText('機房搬遷二期');
        await expect(row(page, '汰換電池')).toBeFocused();
        expect(s.asked).toBe(asked);
        await search(page).fill('二期');
        await expect(titles(page)).toHaveText(['更換交換器']);
      });

      test('it cannot be read: the cases are listed all the same', async ({ page }) => {
        await open(page, { cards: null });
        await expect(titles(page)).toHaveText(OPS);
        await expect(cells(page, '更換交換器').nth(2)).toHaveText('（專案）');
        await expect(cells(page, '拆除機櫃').nth(2)).toHaveText('舊機房退租');
      });
    });

    test('the cases cannot be read: why, and the next time they are there', async ({ page }) => {
      const s = await open(page, { cases: null });
      await expect(page.locator('.hist-body')).toHaveText('資料庫忙碌');
      await expect(page.getByRole('tab')).toHaveCount(0);
      s.on.cases = clone(CASES);
      await page.evaluate(() => { location.hash = '#/favorites'; });
      await expect(page.locator('#view h1')).toHaveText('我的最愛');
      await page.evaluate(() => { location.hash = '#/history'; });
      await expect(titles(page)).toHaveText(OPS);
    });

    test('left before everything is there: nothing is drawn over the next page', async ({ page }) => {
      const wait = later();
      await open(page, { cases: () => wait.promise.then(() => clone(CASES)) });
      await page.evaluate(() => { location.hash = '#/favorites'; });
      await expect(page.locator('#view h1')).toHaveText('我的最愛');
      wait.now();
      await page.waitForTimeout(300);
      await expect(page.locator('.hist-table')).toHaveCount(0);
      await expect(page.locator('#view h1')).toHaveText('我的最愛');
    });

    for (const [width, height] of [[1440, 900], [390, 844]]) for (const lang of ['zh-TW', 'en']) {
      test(`fits: ${width} ${lang}`, async ({ page }) => {
        await page.setViewportSize({ width, height });
        const long = '很長的名稱'.repeat(12) + 'withoutanyspaceatall'.repeat(6);
        await open(page, { lang, cases: [card(20, long, { tags: [long, '短'], project_id: 21, due_at: '2025-01-01' }), card(21, long, { kind: 'project', start_at: '2025-01-01', due_at: '2025-01-02', base_due: '2025-01-01' }), ...clone(CASES)] });
        await expect(titles(page)).toHaveCount(5);
        await fits(page);
        await page.getByRole('tab').nth(1).click();
        await expect(titles(page)).toHaveCount(4);
        await fits(page);
        if (lang === 'en') expect(await page.locator('#view').evaluate((v, known) => {                      // what the page itself says: not the names made up here
          const own = v.cloneNode(true);
          own.querySelectorAll('td:first-child, td:nth-child(2)').forEach(x => x.remove());
          return own.textContent.match(new RegExp(`(?!${known})[\\u4e00-\\u9fff]+`, 'g'));
        }, long.slice(0, 5))).toBeNull();
      });
    }
  });
}
