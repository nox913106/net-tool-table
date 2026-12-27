/* 我的工作 (#/mine) with cards and subtasks made up here, on the page made with Vue (ui/src/pages/Mine.vue) and on the one
   before it. The dates count from today: the page sorts by them. */
const { test, expect, day, fits, startWith, onlyVue, undisturbed } = require('./app');

const md = n => { const [, m, d] = day(n).split('-'); return `${+m}/${+d}`; };
const ME = { id: 2, username: 'boss', display_name: '測試主管' }, AMY = { id: 3, username: 'amy', display_name: '測試甲' };
const card = (id, title, f = {}) => ({ id, title, kind: 'ops', status: 'ongoing', updated_at: 'a', comments: 0, assignees: [], sort_order: id, can_edit: true, owner: AMY, project_id: null, start_at: null, due_at: null, ...f });
const sub = (id, on, title, f = {}) => ({ id, card: on, parent: null, title, status: 'ongoing', due_at: null, start_at: null, milestone: 0, sort_order: id, assignee: ME, preds: [], ...f });
const CARDS = [
  card(10, '機房搬遷', { kind: 'project', owner: ME, assignees: [ME], due_at: day(-9) }),                   // a project is not a task
  card(40, '年度盤點', { assignees: [ME], due_at: day(-9) }),                                                // nor is a card that has subtasks
  card(50, '換電池', { assignees: [AMY, ME], due_at: day(-2) }),
  card(51, '佈線驗收', { owner: ME, project_id: 10, due_at: day(0) + 'T17:00', status: 'pending' }),         // nobody is assigned: the owner's
  card(52, '別人在做', { owner: ME, assignees: [AMY], due_at: day(0) }),
  card(53, '做完了', { assignees: [ME], status: 'complete', due_at: day(-1) }),
  card(54, '別人的卡', { due_at: day(-1) }),
  card(55, '整理標籤', { assignees: [ME], status: 'new' }),
  card(56, '拉線工程', { project_id: 10 }),
];
const ROWS = [
  sub(1, 10, '拆線', { due_at: day(7) }), sub(2, 10, '貼標', { parent: 1, due_at: day(8) }), sub(3, 10, '取消了', { status: 'canceled', due_at: day(-3) }),
  sub(4, 10, '到貨', { milestone: 1, due_at: day(2) }), sub(5, 40, '盤點一樓', { due_at: day(1) }), sub(6, 40, '盤點二樓', { assignee: AMY, due_at: day(-1) }),
  sub(7, 56, '穿管', { due_at: day(-1) }), sub(8, 40, '沒有人的', { assignee: null, due_at: day(-1) }),
];
const clone = x => JSON.parse(JSON.stringify(x));
const later = () => { let now; const promise = new Promise(r => { now = r; }); return { promise, now }; };

for (const vue of [true, false]) {
  test.describe(vue ? 'Vue' : 'before', () => {
    /** What only the page made with Vue does right. */
    const older = () => onlyVue(vue, 'the page before Vue draws everything again, or loses this');

    /** on.cards / on.rows: what the server answers, a value or a function (null: it fails); me: who is signed in. */
    const open = async (page, { cards = clone(CARDS), rows = clone(ROWS), lang, me } = {}) => {
      const s = { on: { cards, rows }, asked: 0 };
      await startWith(page, { vue_pages: vue, lang, prefs: { 'radar-open': false } });                       // the radar would lie over the lower part
      await undisturbed(page);
      const answer = async (r, what) => { const a = s.on[what], got = await (typeof a === 'function' ? a() : a); return got ? r.fulfill({ json: got }) : r.fulfill({ status: 503, json: { detail: '資料庫忙碌' } }); };
      await page.route('**/api/tasks', r => r.request().method() === 'GET' ? answer(r, 'cards') : r.fallback());
      await page.route('**/api/tasks/gantt', r => { s.asked += 1; return answer(r, 'rows'); });
      if (me) await page.route('**/api/auth/me', r => r.fulfill({ json: me }));
      await page.addInitScript(() => { window.did = []; });
      await page.goto('/#/mine');
      await page.waitForFunction(() => window.TTBoard?.load);
      await page.evaluate(() => {
        TTBoard.openEditor = c => did.push(['editor', c?.id ?? null]);
        TTBoard.openNavigator = (c, path) => did.push(['window', c.id, path]);
      });
      await expect(page.locator('h1')).toHaveText(/我的工作|My work/);
      await expect(page.locator('#view > .vue-page')).toHaveCount(vue ? 1 : 0);                                      // really that version
      return s;
    };
    const did = page => page.evaluate(() => window.did);
    const row = (page, title) => page.locator('.pj-mw', { hasText: title });
    const titles = page => page.locator('.pj-mw-t');
    const heads = page => page.locator('.pj-grp h3');
    /** The board has changed, as when a colleague has saved something. */
    const changed = page => page.evaluate(() => TTBoard.load(true).catch(() => {}));

    test.describe('what is listed', () => {
      test('what is mine and not done, by due date', async ({ page }) => {
        await open(page);
        await expect(titles(page)).toHaveText(['換電池', '穿管', '佈線驗收', '盤點一樓', '拆線', '貼標', '整理標籤']);
        await expect(heads(page)).toHaveText(['逾期（2）', '今天（1）', '本週（2）', '之後（1）', '未排日期（1）']);
      });

      test('where each comes from, its date and its status', async ({ page }) => {
        await open(page);
        const cells = t => row(page, t).locator('> *');
        await expect(cells('換電池')).toHaveText(['一般', '換電池', '逾期 2 天', '進行中', '一般（維運）卡']);
        await expect(cells('穿管')).toHaveText(['專案', '穿管', '逾期 1 天', '進行中', /^機房搬遷 › 拉線工程 › \S+$/]);
        await expect(cells('佈線驗收')).toHaveText(['專案', '佈線驗收', md(0), '待確認', '一般卡 · 歸屬「機房搬遷」']);
        await expect(cells('盤點一樓')).toHaveText(['一般', '盤點一樓', md(1), '進行中', '一般卡「年度盤點」› 子任務']);
        await expect(cells('貼標')).toHaveText(['專案', '貼標', md(8), '進行中', /^機房搬遷 › \S+$/]);
        await expect(cells('整理標籤')).toHaveText(['一般', '整理標籤', '—', '新建', '一般（維運）卡']);
        await expect(row(page, '穿管').locator('.pj-mw-when')).toHaveClass(/late/);
        await expect(row(page, '佈線驗收').locator('.pj-mw-when')).not.toHaveClass(/late/);
      });

      test('nothing of mine', async ({ page }) => {
        await open(page, { cards: [card(54, '別人的卡')], rows: [] });
        await expect(page.getByText('沒有指派給你的未完成項目。')).toBeVisible();
        await expect(heads(page)).toHaveCount(0);
      });

      test('without accounts (the standalone edition) everything that is assigned, and every card', async ({ page }) => {
        await open(page, { me: { user: { username: 'local', display_name: '本機', role: 'superadmin' }, auth: false, is_admin: true, board: { view: 'all', edit: 'all', depts: [] } } });
        await expect(titles(page)).toHaveText(['換電池', '盤點二樓', '穿管', '別人的卡', '佈線驗收', '別人在做', '盤點一樓', '拆線', '貼標', '整理標籤']);
      });

      test('the number at the side is that of the page', async ({ page }) => {
        await open(page);
        await expect(page.locator('[data-mine-badge]').first()).toHaveText('3');
      });
    });

    test.describe('opening', () => {
      test('a card, a subtask, and one on a lower level', async ({ page }) => {
        await open(page);
        await row(page, '換電池').click();
        await row(page, '盤點一樓').click();
        await row(page, '貼標').press('Enter');
        expect(await did(page)).toEqual([['editor', 50], ['window', 40, [5]], ['window', 10, [1, 2]]]);
      });
    });

    test.describe('while it is open', () => {
      test('something is done, and something new comes', async ({ page }) => {
        const s = await open(page);
        await expect(row(page, '換電池')).toBeVisible();
        s.on.cards = clone(CARDS).map(c => c.id === 50 ? { ...c, status: 'complete' } : c);
        s.on.rows = [...clone(ROWS), sub(9, 40, '盤點三樓', { due_at: day(0) })];
        await changed(page);
        await expect(titles(page)).toHaveText(['穿管', '盤點三樓', '佈線驗收', '盤點一樓', '拆線', '貼標', '整理標籤']);
        await expect(heads(page).first()).toHaveText('逾期（1）');
      });

      test('by keys: the focus stays on the row', async ({ page }) => {
        older();
        const s = await open(page);
        await row(page, '拆線').focus();
        s.on.rows = clone(ROWS).map(r => r.id === 5 ? { ...r, title: '盤點全部' } : r);
        await changed(page);
        await expect(row(page, '盤點全部')).toBeVisible();
        await expect(row(page, '拆線')).toBeFocused({ timeout: 1000 });
      });

      test('… also when it goes to another group', async ({ page }) => {
        older();
        const s = await open(page);
        await row(page, '拆線').focus();
        s.on.rows = clone(ROWS).map(r => r.id === 1 ? { ...r, due_at: day(0) } : r);
        await changed(page);
        await expect(heads(page).nth(1)).toHaveText('今天（2）');
        await expect(row(page, '拆線')).toBeFocused({ timeout: 1000 });
      });

      test('a row is being pressed: it opens', async ({ page }) => {
        older();
        const s = await open(page);
        await row(page, '拆線').hover();
        await page.mouse.down();
        s.on.rows = clone(ROWS).map(r => r.id === 7 ? { ...r, title: '穿管二' } : r);
        await changed(page);
        await expect(row(page, '穿管二')).toBeVisible();
        await page.mouse.up();
        expect(await did(page)).toEqual([['window', 10, [1]]]);
      });

      test('a row that was read before the card was saved opens the card as it is now', async ({ page }) => {
        const s = await open(page);
        await expect(row(page, '換電池')).toBeVisible();
        s.on.cards = clone(CARDS).map(c => c.id === 50 ? { ...c, title: '換新電池' } : c);
        await changed(page);
        await expect(row(page, '換新電池')).toBeVisible();
        await page.evaluate(() => { TTBoard.openEditor = c => did.push(['editor', c.title]); });
        await row(page, '換新電池').click();
        expect(await did(page)).toEqual([['editor', '換新電池']]);
      });

      test('two changes, one right after the other: the last one shows', async ({ page }) => {
        const s = await open(page);
        await expect(row(page, '拆線')).toBeVisible();
        const wait = later(), before = clone(ROWS), asked = s.asked;
        s.on.rows = () => wait.promise.then(() => before);                                      // read before the second change
        await changed(page);
        await expect.poll(() => s.asked).toBeGreaterThan(asked);
        s.on.rows = clone(ROWS).filter(r => r.id !== 1 && r.id !== 2);
        await changed(page);
        wait.now();
        await expect(titles(page)).toHaveText(['換電池', '穿管', '佈線驗收', '盤點一樓', '整理標籤'], { timeout: 2500 });
      });
    });

    test.describe('it cannot be read', () => {
      test('the subtasks, from the start', async ({ page }) => {
        older();
        const s = await open(page, { rows: null });
        await expect(page.getByText('無法讀取資料')).toBeVisible({ timeout: 2500 });
        await expect(titles(page)).toHaveCount(0);
        s.on.rows = clone(ROWS);
        await changed(page);
        await expect(titles(page)).toHaveCount(7);
        await expect(page.getByText('無法讀取資料')).toHaveCount(0);
      });

      test('the cards, from the start', async ({ page }) => {
        older();
        const s = await open(page, { cards: null });
        await expect(page.getByText('無法讀取資料')).toBeVisible({ timeout: 2500 });
        s.on.cards = clone(CARDS);
        await changed(page);
        await expect(titles(page)).toHaveCount(7);
      });

      test('the subtasks, later: what was there stays', async ({ page }) => {
        older();
        const s = await open(page);
        await expect(titles(page)).toHaveCount(7);
        s.on.rows = null;
        await changed(page);
        await expect(page.getByText('無法讀取資料')).toBeVisible({ timeout: 2500 });
        await expect(titles(page)).toHaveCount(7);
      });

      test('the cards, once, before the page is opened again: those the board still has', async ({ page }) => {
        const s = await open(page);
        await expect(titles(page)).toHaveCount(7);
        s.on.cards = null;
        await changed(page);
        await page.evaluate(() => { location.hash = '#/favorites'; });
        await expect(page.locator('#view h1')).toHaveText('我的最愛');
        await page.evaluate(() => { location.hash = '#/mine'; });
        await expect(titles(page)).toHaveCount(7);
      });
    });

    test('left before everything is there: nothing is drawn over the next page', async ({ page }) => {
      const wait = later();
      await open(page, { rows: () => wait.promise.then(() => clone(ROWS)) });
      await page.evaluate(() => { location.hash = '#/favorites'; });
      await expect(page.locator('#view h1')).toHaveText('我的最愛');
      wait.now();
      await page.waitForTimeout(300);
      await expect(page.locator('.pj-mw')).toHaveCount(0);
    });

    for (const [width, height] of [[1440, 900], [390, 844]]) for (const lang of ['zh-TW', 'en']) {
      test(`fits: ${width} ${lang}`, async ({ page }) => {
        await page.setViewportSize({ width, height });
        const long = '很長的名稱'.repeat(12) + 'withoutanyspaceatall'.repeat(6);
        await open(page, { lang, cards: [...clone(CARDS), card(60, long, { assignees: [ME], due_at: day(3) })], rows: [...clone(ROWS), sub(20, 40, long, { due_at: day(-400) })] });
        await expect(titles(page)).toHaveCount(9);
        await fits(page);
      });
    }
  });
}
