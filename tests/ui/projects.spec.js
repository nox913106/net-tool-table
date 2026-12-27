/* 專案總覽 (#/projects) with projects made up here, on the page made with Vue (ui/src/pages/Projects.vue) and on the one
   before it. The dates count from today: the page draws them on a line around today. */
const { test, expect, day, fits, startWith, onlyVue, undisturbed } = require('./app');

const md = n => { const [, m, d] = day(n).split('-'); return `${+m}/${+d}`; };
const none = { overdue: 0, blocked: 0, conflict: 0, xdep: 0, window: 0, overload: 0 };
const project = (id, rank, title, f = {}) => ({ id, rank, title, status: 'ongoing', priority: 'normal', start: null, due: null, end: null, base_due: null, slip: null, pct: 0, items: 0, open: 0, next: null, problems: none, problem_items: 0, attached: [], ...f });
const item = (title, hours, f = {}) => ({ key: 's:' + title, card: 10, project: 10, title, hours, estimated: true, due: day(1), ...f });
const week = (hours = 0, items = []) => ({ hours, count: items.length, no_estimate: items.filter(x => !x.estimated).length, items });
const DATA = {
  can_rank: true, load_hours: 40, default_hours: 4, week0: day(-2),
  projects: [
    project(10, 1, '機房搬遷', { start: day(-20), due: day(30), end: day(33), base_due: day(28), slip: 5, pct: 40, next: { title: '驗收', due: day(12), key: 's:1' }, problems: { ...none, overdue: 2, blocked: 1 }, problem_items: 3 }),
    project(20, 2, '網路更新', { start: day(-5), due: day(15), end: day(13), base_due: day(15), slip: -2, pct: 75, next: { title: '結案', due: day(15), key: 't:20' } }),
    project(30, null, '還沒排日期', { status: 'new' }),
  ],
  problems: [
    { key: 's:9', card: 20, project: 20, type: 'xdep', type_zh: '跨專案前置延誤', title: '切換線路', card_title: '網路更新', text: '前置「佈線」在「機房搬遷」，延誤 3 天', who: 2, who_name: '測試甲', due: day(3) },
    { key: 's:1', card: 10, project: 10, type: 'overdue', type_zh: '逾期', title: '拆線', card_title: '機房搬遷', text: '過期 2 天', who: 1, who_name: '測試主管', due: day(-2) },
  ],
  load: [
    { user: 1, name: '測試主管', over: true, weeks: [week(44, [item('佈線', 30), item('驗線', 10), item('開會', 4, { project: null, card: 40, estimated: false })]), week(8, [item('切換', 8, { project: 20, card: 20 })]), week(), week(), week(), week()] },
    { user: 2, name: '測試甲', over: false, weeks: [week(20, [item('貼標', 20)]), week(30, [item('盤點', 30)]), week(), week(), week(), week()] },
  ],
  windows: [
    { id: 'w1', title: '大樓停電', kind: 'outage', from: day(5), to: day(6), capacity: 1, projects: 2, clash: true, users: [{ key: 's:1', card: 10, project: 10, title: '佈線', who: '測試甲' }, { key: 's:2', card: 20, project: 20, title: '切換', who: null }] },
    { id: 'w2', title: '年底凍結', kind: 'freeze', from: day(9), to: day(9), capacity: 0, projects: 0, clash: false, users: [] },
  ],
};
const who = (id, display_name) => ({ id, username: 'u' + id, display_name });
const card = (id, title, f = {}) => ({ id, title, kind: 'project', status: 'ongoing', updated_at: 'a', comments: 0, assignees: [], sort_order: id, can_edit: true, owner: who(1, '測試主管'), base_start: null, base_due: null, start_at: null, due_at: null, ...f });
const CARDS = [
  card(10, '機房搬遷', { base_start: day(-20), base_due: day(28), start_at: day(-20), due_at: day(30) }),
  card(20, '網路更新', { can_edit: false, owner: who(2, '測試甲'), base_due: day(15), due_at: day(15) }), card(30, '還沒排日期', { status: 'new', owner: null }), card(40, '年度盤點', { kind: 'ops' })];
const LIKE = [{ id: 40, title: '年度盤點', why: ['有基準線', '12 個子任務'] }];
const clone = x => JSON.parse(JSON.stringify(x));
const later = () => { let now; const promise = new Promise(r => { now = r; }); return { promise, now }; };

for (const vue of [true, false]) {
  test.describe(vue ? 'Vue' : 'before', () => {
    /** What only the page made with Vue does right. */
    const older = () => onlyVue(vue, 'the page before Vue draws everything again, or loses this');

    /** on: { 'GET /api/tasks/projects/analysis': value or function, … }; prefs: what the account has kept.
        → { sent: other than GET, asked: how often each was read, on, cards } */
    const open = async (page, { on = {}, prefs = {}, lang, cards = CARDS } = {}) => {
      const s = { sent: [], asked: [], cards, on: { 'GET /api/tasks/projects/analysis': DATA, 'GET /api/tasks/projects/suspected': [], ...on } };
      await startWith(page, { vue_pages: vue, lang, prefs: { 'radar-open': false } });       // the radar would lie over the lower part
      await undisturbed(page);
      await page.route('**/api/tasks', r => r.request().method() === 'GET' ? r.fulfill({ json: s.cards }) : r.fallback());
      await page.route(/\/api\/tasks\/(projects\/|\d+(\/baseline)?$)/, async r => {
        const q = r.request(), what = `${q.method()} ${new URL(q.url()).pathname}`;
        if (q.method() === 'GET') s.asked.push(what.slice(15)); else s.sent.push([what, q.postDataJSON()]);
        const a = s.on[what], got = await (typeof a === 'function' ? a(q) : a);
        return r.fulfill(got === undefined || got?.refuse ? { status: 400, json: { detail: got?.refuse || 'the test has no answer for ' + what } } : { json: got });
      });
      await page.goto('/#/favorites');
      await page.waitForFunction(() => window.TTBoard?.load && window.TTProfile);
      await expect(page.locator('#view h1')).toBeVisible();                                // the portal has begun: before that, another address would be drawn twice
      await page.evaluate(p => {
        window.did = [];
        Object.entries(p).forEach(([k, v]) => TT.store.set(k, v));
        TTBoard.openEditor = (c, o) => did.push(['editor', c?.id ?? null, o]);
        TTBoard.openNavigator = c => did.push(['window', c.id]);
        TTBoard.importXlsx = () => did.push(['import']);
      }, prefs);
      await page.evaluate(() => { location.hash = '#/projects'; });
      await expect(page.locator('h1')).toHaveText(/專案總覽|Project/);
      await expect(page.locator('#view > .vue-page')).toHaveCount(vue ? 1 : 0);                   // really that version
      return s;
    };
    const did = page => page.evaluate(() => window.did);
    const btn = (at, name) => at.getByRole('button', { name, exact: true });
    const tab = (page, name) => page.getByRole('tab', { name, exact: true });
    const row = (page, title) => page.locator('.pj-row', { hasText: title });
    const titles = page => page.locator('.pj-row td:nth-child(2) b');
    const kept = (page, key) => page.evaluate(k => TT.store.get(k, null), key);
    const pick = page => page.locator('.pj-pick-btn');
    const pop = page => page.locator('.pj-pick-pop');
    const find = page => pop(page).getByRole('searchbox');
    const tick = (page, title) => pop(page).locator('.pj-pick-row', { hasText: title }).locator('input');
    /** The board has changed, as when a colleague has saved something. */
    const changed = (page, s, at = 'b') => { s.cards = s.cards.map(c => ({ ...c, updated_at: at })); return page.evaluate(() => TTBoard.load(true)); };

    test.describe('the projects', () => {
      test('one line each, in the order of the managers', async ({ page }) => {
        await open(page);
        await expect(titles(page)).toHaveText(['機房搬遷', '網路更新', '還沒排日期']);
        const cells = t => row(page, t).locator('td');
        await expect(cells('機房搬遷')).toHaveText([/#1$/, '機房搬遷測試主管', '進行中', ' 40%', '落後 5 天', `◆ 驗收 ${md(12)}`, '逾期 2卡住 1', '']);
        await expect(cells('網路更新')).toHaveText([/#2$/, '網路更新測試甲', '進行中', ' 75%', '提前 2 天', `◆ 結案 ${md(15)}`, '正常', '']);
        await expect(cells('還沒排日期')).toHaveText([/#—$/, '還沒排日期', '新建', ' 0%', '—', '—', '正常', '未排日期']);
        await expect(row(page, '機房搬遷').locator('.pj-mg > *')).toHaveCount(4);                 // the bar, the baseline, the milestone, today
        await expect(row(page, '機房搬遷').locator('.pj-mg-b')).toHaveClass(/late/);
        await expect(page.getByText('用 ▲▼ 調整專案的先後')).toBeVisible();
      });

      test('a click or Enter opens one', async ({ page }) => {
        await open(page);
        await row(page, '網路更新').click();
        expect(await page.evaluate(() => location.hash)).toBe('#/project/20');
        await page.evaluate(() => { location.hash = '#/projects'; });
        await row(page, '機房搬遷').press('Enter');
        expect(await page.evaluate(() => location.hash)).toBe('#/project/10');
      });

      test('none yet; and when they cannot be read', async ({ page }) => {
        const s = await open(page, { on: { 'GET /api/tasks/projects/analysis': { ...DATA, projects: [] } } });
        await expect(page.getByText('還沒有專案。按「新增專案」')).toBeVisible();
        await expect(pick(page)).toHaveCount(0);
        s.on['GET /api/tasks/projects/analysis'] = { refuse: '資料庫忙碌' };
        await changed(page, s);
        await expect(page.getByText('讀不到專案資料')).toBeVisible();
      });

      test('a new one, and the Excel file', async ({ page }) => {
        await open(page);
        await btn(page, '新增專案').click();
        await btn(page, '匯入 Excel').click();
        expect(await did(page)).toEqual([['editor', null, { kind: 'project' }], ['import']]);
      });
    });

    test.describe('the order', () => {
      const now = ids => ({ ...DATA, projects: ids.map((id, i) => ({ ...DATA.projects.find(p => p.id === id), rank: i + 1 })) });
      /** A server that keeps the order. */
      const kept3 = () => { let order = [10, 20, 30]; return { 'GET /api/tasks/projects/analysis': () => now(order), 'POST /api/tasks/projects/order': q => { order = q.postDataJSON().ids; return { order }; } }; };

      test('▲ and ▼ change places with the neighbour', async ({ page }) => {
        const s = await open(page, { on: kept3() });
        await expect(row(page, '機房搬遷').getByLabel('往前')).toBeDisabled();
        await expect(row(page, '還沒排日期').getByLabel('往後')).toBeDisabled();
        await row(page, '機房搬遷').getByLabel('往後').click();
        await expect(titles(page)).toHaveText(['網路更新', '機房搬遷', '還沒排日期']);
        await row(page, '還沒排日期').getByLabel('往前').click();
        await expect(titles(page)).toHaveText(['網路更新', '還沒排日期', '機房搬遷']);
        expect(s.sent).toEqual([['POST /api/tasks/projects/order', { ids: [20, 10, 30] }], ['POST /api/tasks/projects/order', { ids: [20, 30, 10] }]]);
        expect(await page.evaluate(() => location.hash)).toBe('#/projects');
      });

      test('with some hidden: with the neighbour that is shown', async ({ page }) => {
        const s = await open(page, { on: kept3(), prefs: { 'projects-pick': [10, 30] } });
        await expect(titles(page)).toHaveText(['機房搬遷', '還沒排日期']);
        await row(page, '機房搬遷').getByLabel('往後').click();
        await expect(titles(page)).toHaveText(['還沒排日期', '機房搬遷']);
        expect(s.sent).toEqual([['POST /api/tasks/projects/order', { ids: [30, 20, 10] }]]);
      });

      test('by keys: the button works, and the project stays closed', async ({ page }) => {
        const s = await open(page, { on: kept3() });
        await row(page, '機房搬遷').getByLabel('往後').press('Enter');
        await expect(titles(page)).toHaveText(['網路更新', '機房搬遷', '還沒排日期']);
        expect(s.sent.length).toBe(1);
        expect(await page.evaluate(() => location.hash)).toBe('#/projects');
      });

      test('by keys: the focus goes with the project', async ({ page }) => {
        older();
        await open(page, { on: kept3() });
        await row(page, '還沒排日期').getByLabel('往前').press('Enter');
        await expect(titles(page)).toHaveText(['機房搬遷', '還沒排日期', '網路更新']);
        await expect(row(page, '還沒排日期').getByLabel('往前')).toBeFocused({ timeout: 2000 });
      });

      test('pressed twice at once: two places', async ({ page }) => {
        older();
        await open(page, { on: kept3() });
        await row(page, '還沒排日期').getByLabel('往前').evaluate(b => { b.click(); b.click(); });
        await expect(titles(page)).toHaveText(['還沒排日期', '機房搬遷', '網路更新'], { timeout: 2500 });
      });

      test('pressed again before the new order is on the page: two places too', async ({ page }) => {
        older();
        const on = kept3(), now3 = on['GET /api/tasks/projects/analysis'], wait = later();
        const s = await open(page, { on });
        const up = row(page, '還沒排日期').getByLabel('往前');
        await expect(up).toBeEnabled();
        on['GET /api/tasks/projects/analysis'] = () => { const was = now3(); return wait.promise.then(() => was); };   // as it was when it was asked for
        s.on['GET /api/tasks/projects/analysis'] = on['GET /api/tasks/projects/analysis'];
        const reads = s.asked.length;
        await up.click();
        await expect.poll(() => s.asked.length).toBeGreaterThan(reads);                     // the first one is kept, and being read
        await up.click();
        wait.now();
        await expect(titles(page)).toHaveText(['還沒排日期', '機房搬遷', '網路更新'], { timeout: 2500 });
        expect(s.sent.map(x => x[1].ids)).toEqual([[10, 30, 20], [30, 10, 20]]);
      });

      test('refused: it is said why, and nothing moves', async ({ page }) => {
        await open(page, { on: { 'POST /api/tasks/projects/order': { refuse: '只有主管可以調整' } } });
        await row(page, '機房搬遷').getByLabel('往後').click();
        await expect(page.locator('.toast.error')).toHaveText('只有主管可以調整');
        await expect(titles(page)).toHaveText(['機房搬遷', '網路更新', '還沒排日期']);
        await expect(row(page, '機房搬遷').getByLabel('往後')).toBeEnabled();
      });

      test('not everyone may change it', async ({ page }) => {
        await open(page, { on: { 'GET /api/tasks/projects/analysis': { ...DATA, can_rank: false } } });
        await expect(titles(page)).toHaveCount(3);
        await expect(page.locator('.pj-mv')).toHaveCount(0);
        await expect(page.getByText('用 ▲▼ 調整專案的先後')).toHaveCount(0);
      });
    });

    test.describe('the baseline', () => {
      const flag = (page, t) => row(page, t).getByLabel('調整基準線');

      test('its dates are changed from here', async ({ page }) => {
        const s = await open(page, { on: { 'POST /api/tasks/10/baseline': { base_start: day(-20), base_due: day(33) } } });
        await expect(flag(page, '網路更新')).toHaveCount(0);                               // not mine to change
        await expect(flag(page, '機房搬遷')).toHaveAttribute('title', `調整基準線（原定 ${md(28)}）`);
        await expect(flag(page, '還沒排日期')).toHaveAttribute('title', '設定基準線');
        await flag(page, '機房搬遷').press('Enter');
        const dlg = page.getByRole('dialog', { name: '基準線：機房搬遷' });
        await expect(dlg.getByLabel('原定到期')).toHaveValue(day(28));
        await dlg.getByLabel('原定到期').fill(day(33));
        const after = clone(DATA);
        Object.assign(after.projects[0], { base_due: day(33), slip: 0 });
        s.on['GET /api/tasks/projects/analysis'] = after;
        await btn(dlg, '儲存日期').click();
        await expect(dlg).toHaveCount(0);
        await expect(row(page, '機房搬遷').locator('.pj-slip')).toHaveText('準時');
        expect(s.sent).toEqual([['POST /api/tasks/10/baseline', { base_start: day(-20), base_due: day(33) }]]);
        expect(await page.evaluate(() => location.hash)).toBe('#/projects');
      });

      test('then the focus is on its button again', async ({ page }) => {
        older();
        await open(page, { on: { 'POST /api/tasks/10/baseline': { base_start: day(-20), base_due: day(28) } } });
        await flag(page, '機房搬遷').click();
        await btn(page.getByRole('dialog'), '儲存日期').click();
        await expect(page.getByRole('dialog', { name: '基準線' })).toHaveCount(0);
        await expect(flag(page, '機房搬遷')).toBeFocused({ timeout: 2000 });
      });
    });

    test.describe('cards that look like projects', () => {
      test('one becomes a project', async ({ page }) => {
        const s = await open(page, { on: { 'GET /api/tasks/projects/suspected': LIKE, 'PUT /api/tasks/40': card(40, '年度盤點') } });
        await expect(page.locator('.pj-sus h3')).toHaveText('看起來像專案的一般卡片（1）');
        await expect(page.locator('.pj-sus-row')).toHaveText('年度盤點有基準線、12 個子任務轉為專案');
        s.on['GET /api/tasks/projects/suspected'] = [];
        s.on['GET /api/tasks/projects/analysis'] = { ...DATA, projects: [...DATA.projects, project(40, 4, '年度盤點')] };
        await btn(page, '轉為專案').click();
        await expect(page.locator('.toast')).toHaveText('「年度盤點」已轉為專案');
        await expect(titles(page)).toHaveText(['機房搬遷', '網路更新', '還沒排日期', '年度盤點']);
        await expect(page.locator('.pj-sus')).toHaveCount(0);
        expect(s.sent).toEqual([['PUT /api/tasks/40', { kind: 'project' }]]);
      });

      test('refused: it is said why, and it can be tried again', async ({ page }) => {
        await open(page, { on: { 'GET /api/tasks/projects/suspected': LIKE, 'PUT /api/tasks/40': { refuse: '沒有權限' } } });
        await btn(page, '轉為專案').click();
        await expect(page.locator('.toast.error')).toHaveText('沒有權限');
        await expect(btn(page, '轉為專案')).toBeEnabled();
      });

      test('they are not there: the projects are, all the same', async ({ page }) => {
        await open(page, { on: { 'GET /api/tasks/projects/suspected': { refuse: 'x' } } });
        await expect(titles(page)).toHaveCount(3);
        await expect(page.locator('.pj-sus')).toHaveCount(0);
      });
    });

    test.describe('which projects', () => {
      test('ticked, searched, only one, and all again', async ({ page }) => {
        await open(page);
        await expect(pick(page)).toHaveText('顯示：全部專案（3）▾');
        await expect(pop(page)).toBeHidden();
        await pick(page).click();
        await expect(find(page)).toBeFocused();
        await expect(pop(page).locator('.pj-pick-row')).toHaveText(['機房搬遷#1只看這個', '網路更新#2只看這個', '還沒排日期只看這個']);
        await tick(page, '網路更新').uncheck();
        await expect(titles(page)).toHaveText(['機房搬遷', '還沒排日期']);
        await expect(pick(page)).toHaveText('顯示：2 / 3 個專案▾');
        await expect(pop(page)).toBeVisible();
        expect(await kept(page, 'projects-pick')).toEqual([10, 30]);
        await find(page).fill('搬');
        await expect(pop(page).locator('.pj-pick-t')).toHaveText(['機房搬遷']);
        await find(page).fill('沒有這個');
        await expect(pop(page)).toContainText('找不到符合的專案');
        await find(page).fill('');
        await pop(page).locator('.pj-pick-row', { hasText: '網路更新' }).hover();
        await pop(page).locator('.pj-pick-row', { hasText: '網路更新' }).locator('.pj-pick-only').click();
        await expect(titles(page)).toHaveText(['網路更新']);
        await expect(pop(page)).toBeHidden();
        expect(await kept(page, 'projects-pick')).toEqual([20]);
        await btn(page, '顯示全部').click();
        await expect(titles(page)).toHaveCount(3);
        expect(await kept(page, 'projects-pick')).toBe(null);
        await expect(btn(page, '顯示全部')).toHaveCount(0);
      });

      test('the last one unticked: all of them, and all are ticked', async ({ page }) => {
        await open(page, { prefs: { 'projects-pick': [20] } });
        await expect(titles(page)).toHaveText(['網路更新']);
        await pick(page).click();
        await expect(tick(page, '網路更新')).toBeChecked();
        await expect(tick(page, '機房搬遷')).not.toBeChecked();
        await tick(page, '網路更新').click();
        await expect(titles(page)).toHaveCount(3);
        for (const t of ['機房搬遷', '網路更新', '還沒排日期']) await expect(tick(page, t)).toBeChecked();
        await tick(page, '網路更新').click();
        await expect(titles(page)).toHaveText(['機房搬遷', '還沒排日期']);
        await expect(tick(page, '網路更新')).not.toBeChecked();
      });

      test('it closes with Esc, with a press beside it, and with 全部', async ({ page }) => {
        await open(page, { prefs: { 'projects-pick': [20] } });
        await pick(page).click();
        await expect(find(page)).toBeFocused();
        await find(page).fill('沒有這個');
        await page.keyboard.press('Escape');
        await expect(pop(page)).toBeHidden();
        await expect(pick(page)).toBeFocused();
        await expect(pick(page)).toHaveAttribute('aria-expanded', 'false');
        await pick(page).click();
        await expect(find(page)).toHaveValue('');                                          // Esc empties a search box
        await expect(pop(page).locator('.pj-pick-row')).toHaveCount(3);
        await page.locator('h1').click();
        await expect(pop(page)).toBeHidden();
        await pick(page).click();
        await btn(pop(page), '全部').click();
        await expect(pop(page)).toBeHidden();
        await expect(titles(page)).toHaveCount(3);
      });

      test('kept ones that are gone, or only one project', async ({ page }) => {
        const s = await open(page, { prefs: { 'projects-pick': [77] } });
        await expect(titles(page)).toHaveCount(3);
        s.on['GET /api/tasks/projects/analysis'] = { ...DATA, projects: DATA.projects.slice(0, 1) };
        await changed(page, s);
        await expect(titles(page)).toHaveCount(1);
        await expect(pick(page)).toHaveCount(0);
      });

      test('ticking keeps the place in a long list', async ({ page }) => {
        older();
        const many = { ...DATA, projects: Array.from({ length: 30 }, (_, i) => project(100 + i, i + 1, `專案 ${i + 1} 號`)) };
        await open(page, { on: { 'GET /api/tasks/projects/analysis': many } });
        await pick(page).click();
        await tick(page, '專案 28 號').uncheck();
        await expect(titles(page)).toHaveCount(29);
        await page.waitForTimeout(150);
        expect(await pop(page).locator('.pj-pick-list').evaluate(l => l.scrollTop)).toBeGreaterThan(200);
        await expect(tick(page, '專案 28 號')).toBeFocused({ timeout: 1000 });
      });

      test('the board changes in the middle of a word', async ({ page }) => {
        older();
        const s = await open(page);
        await pick(page).click();
        await find(page).pressSequentially('機遷');
        await page.keyboard.press('ArrowLeft');
        const again = s.asked.length;
        await changed(page, s);
        await expect.poll(() => s.asked.length).toBeGreaterThan(again);
        await page.waitForTimeout(300);
        await page.keyboard.type('房搬');
        await expect(find(page)).toHaveValue('機房搬遷', { timeout: 1000 });
      });
    });

    test.describe('the load of the people', () => {
      const cell = (page, name, n) => page.locator('.pj-heat tbody tr', { hasText: name }).locator('td').nth(n + 1);
      const detail = page => page.locator('.pj-load-detail');

      test('hours a week, and what they are made of', async ({ page }) => {
        await open(page);
        await tab(page, '人員負載').click();
        await expect(tab(page, '人員負載')).toHaveAttribute('aria-selected', 'true');
        expect(await kept(page, 'projects-tab')).toBe('load');
        await expect(page.locator('.pj-heat th')).toHaveText(['人員', `本週 ${md(-2)} 週`, ...[5, 12, 19, 26, 33].map(n => `${md(n)} 週`)]);
        await expect(page.locator('.pj-heat tbody tr').first()).toHaveText('測試主管超載44h (1?)8h0h0h0h0h');
        await expect(cell(page, '測試主管', 0)).toHaveClass('h l3 sel');
        await expect(cell(page, '測試甲', 0)).toHaveClass('h l1');
        await expect(cell(page, '測試甲', 1)).toHaveClass('h l2');
        await expect(cell(page, '測試甲', 2)).toHaveClass('h l0');
        await expect(cell(page, '測試主管', 0)).toHaveAttribute('title', '3 項，1 項未填預估');
        await expect(detail(page).locator('h3')).toHaveText('測試主管 · 本週：44 小時 / 上限 40（1 項未填預估，各以 4 小時計）');
        await expect(detail(page).locator('.pj-load-row')).toHaveText(['機房搬遷40h：佈線、驗線', '一般4h：開會（未填）']);
        await cell(page, '測試主管', 1).click();
        await expect(detail(page).locator('h3')).toHaveText('測試主管 · 第 2 週：8 小時 / 上限 40');
        await expect(detail(page).locator('.pj-load-row')).toHaveText(['網路更新8h：切換']);
        await cell(page, '測試甲', 1).press('Enter');
        await expect(detail(page).locator('h3')).toHaveText('測試甲 · 第 2 週：30 小時 / 上限 40');
        await expect(cell(page, '測試甲', 1)).toHaveClass('h l2 sel');
        await expect(page.locator('.pj-heat .sel')).toHaveCount(1);
      });

      test('by keys: the focus stays on the week', async ({ page }) => {
        older();
        await open(page, { prefs: { 'projects-tab': 'load' } });
        await cell(page, '測試甲', 1).press('Enter');
        await expect(cell(page, '測試甲', 1)).toBeFocused({ timeout: 1000 });
      });

      test('nobody has anything', async ({ page }) => {
        await open(page, { on: { 'GET /api/tasks/projects/analysis': { ...DATA, load: [] } }, prefs: { 'projects-tab': 'load' } });
        await expect(page.getByText('這段期間沒有指派給人的到期項目。')).toBeVisible();
        await expect(pick(page)).toHaveCount(0);
      });

      test('the board changes: the week that was chosen stays', async ({ page }) => {
        older();
        const s = await open(page, { prefs: { 'projects-tab': 'load' } });
        await cell(page, '測試甲', 1).click();
        const after = clone(DATA);
        after.load[1].weeks[1].hours = 31;
        s.on['GET /api/tasks/projects/analysis'] = after;
        await changed(page, s);
        await expect(cell(page, '測試甲', 1)).toHaveText('31h');
        await expect(detail(page).locator('h3')).toHaveText('測試甲 · 第 2 週：31 小時 / 上限 40', { timeout: 1000 });
      });
    });

    test.describe('where they meet', () => {
      test('shared windows, and what waits for another project', async ({ page }) => {
        await open(page);
        await tab(page, '時段與跨專案').click();
        await expect(page.locator('.pj-win')).toHaveText([
          `大樓停電停電 · ${md(5)}–${md(6)} · 可容納 1 個專案機房搬遷 佈線（測試甲）網路更新 切換衝突：2 個專案搶用`, `年底凍結變更凍結期 · ${md(9)} · 不可排變更沒有工作使用正常`]);
        await expect(page.locator('.pj-h3')).toHaveText(['共用時段', '跨專案前置延誤（1）']);
        await expect(page.locator('.pj-chain')).toHaveText('網路更新切換線路前置「佈線」在「機房搬遷」，延誤 3 天');
        await page.locator('.pj-chain').click();
        expect(await did(page)).toEqual([['window', 20]]);
      });

      test('only for the projects that were picked', async ({ page }) => {
        await open(page, { prefs: { 'projects-tab': 'links', 'projects-pick': [10] } });
        await expect(page.locator('.pj-win')).toHaveCount(1);
        await expect(page.locator('.pj-win')).not.toContainText('網路更新');
        await expect(page.locator('.pj-h3').last()).toHaveText('跨專案前置延誤（0）');
        await expect(page.getByText('目前沒有：前置任務在別的專案而且延誤時')).toBeVisible();
        await pick(page).click();
        await tick(page, '網路更新').check();
        await expect(page.locator('.pj-chain')).toHaveCount(1);
      });

      test('no windows', async ({ page }) => {
        await open(page, { on: { 'GET /api/tasks/projects/analysis': { ...DATA, windows: [], problems: [] } }, prefs: { 'projects-tab': 'links' } });
        await expect(page.getByText('還沒有設定共用時段')).toBeVisible();
      });
    });

    test.describe('while it is open', () => {
      test('something changed on the board: it is read again', async ({ page }) => {
        const s = await open(page);
        await expect(titles(page)).toHaveCount(3);
        const after = clone(DATA);
        after.projects[0].pct = 55;
        s.on['GET /api/tasks/projects/analysis'] = after;
        s.cards = s.cards.map(c => c.id === 10 ? { ...c, owner: who(3, '測試乙') } : c);
        await changed(page, s);
        await expect(row(page, '機房搬遷').locator('td').nth(3)).toHaveText(' 55%');
        await expect(row(page, '機房搬遷').locator('td').nth(1)).toHaveText('機房搬遷測試乙');
      });

      test('an owner changed by the board itself is seen too', async ({ page }) => {
        const s = await open(page, { on: { 'PUT /api/tasks/10': { ...CARDS[0], owner: who(3, '測試乙') } } });
        await expect(titles(page)).toHaveCount(3);
        await page.evaluate(() => TTBoard.save(10, { owner: 3 }));
        await expect(row(page, '機房搬遷').locator('td').nth(1)).toHaveText('機房搬遷測試乙');
        expect(s.sent.length).toBe(1);
      });

      test('another tab is chosen before everything is there', async ({ page }) => {
        older();
        const wait = later();
        const s = await open(page, { on: { 'GET /api/tasks/projects/suspected': () => wait.promise } });
        await expect.poll(() => s.asked.includes('projects/suspected')).toBe(true);
        await tab(page, '人員負載').click();
        await expect(page.locator('.pj-heat')).toBeVisible();
        wait.now(LIKE);
        await page.waitForTimeout(400);
        await expect(page.locator('.pj-heat')).toBeVisible({ timeout: 500 });
        await expect(titles(page)).toHaveCount(0, { timeout: 500 });
      });

      test('on a phone: the table stays where it was pushed to', async ({ page }) => {
        older();
        await page.setViewportSize({ width: 390, height: 850 });
        const s = await open(page), table = page.locator('.pj-tw');
        await expect(titles(page)).toHaveCount(3);
        await table.evaluate(t => { t.scrollLeft = 200; });
        const after = clone(DATA);
        after.projects[0].pct = 55;
        s.on['GET /api/tasks/projects/analysis'] = after;
        await changed(page, s);
        await expect(row(page, '機房搬遷').locator('td').nth(3)).toHaveText(' 55%');
        expect(await table.evaluate(t => t.scrollLeft)).toBe(200);
      });

      test('two changes, one right after the other: the last one shows', async ({ page }) => {
        const s = await open(page), what = 'GET /api/tasks/projects/analysis', wait = later();
        await expect(titles(page)).toHaveCount(3);
        await page.waitForTimeout(400);                                                     // the board reads it again a little after a change
        const reads = s.asked.length;
        s.on[what] = () => wait.promise.then(() => DATA);                                   // worked out before the second change
        await changed(page, s);
        await expect.poll(() => s.asked.length).toBeGreaterThan(reads);
        s.on[what] = { ...DATA, projects: DATA.projects.slice(0, 2) };
        await changed(page, s, 'c');
        await page.waitForTimeout(400);
        wait.now();
        await expect(titles(page)).toHaveText(['機房搬遷', '網路更新'], { timeout: 2500 });
      });

      test('a folder of the portal is edited: nothing is drawn again', async ({ page }) => {
        await open(page);
        await pick(page).click();
        await expect(find(page)).toBeFocused();
        await page.locator('.pj-table').evaluate(t => { t.mine = true; });
        await page.route('**/api/nodes/tree', r => r.fulfill({ json: [{ id: 987654, name: '新資料夾', node_type: 'folder', children: [] }] }));
        await page.evaluate(() => TTPortal.reloadTree('live'));
        await expect(page.locator('.sidebar, nav').filter({ hasText: '新資料夾' }).first()).toBeAttached();
        expect(await page.locator('.pj-table').evaluate(t => t.mine)).toBe(true);
      });

      test('left and opened again: the tab and the choice are kept', async ({ page }) => {
        await open(page, { prefs: { 'projects-tab': 'links', 'projects-pick': [10] } });
        await expect(page.locator('.pj-win')).toHaveCount(1);
        await page.evaluate(() => { location.hash = '#/favorites'; });
        await expect(page.locator('.pj-win')).toHaveCount(0);
        await page.evaluate(() => { location.hash = '#/projects'; });
        await expect(page.locator('.pj-win')).toHaveCount(1);
        await expect(pick(page)).toHaveText('顯示：1 / 3 個專案▾');
      });
    });

    test('on a phone: nothing sticks out', async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 850 });
      await open(page, { on: { 'GET /api/tasks/projects/suspected': LIKE } });
      await expect(page.locator('.pj-sus')).toBeVisible();
      await fits(page);
      await pick(page).click();
      await fits(page);
      for (const t of ['人員負載', '時段與跨專案']) {
        await page.keyboard.press('Escape');
        await tab(page, t).click();
        await expect(page.locator('.pj-heat, .pj-win').first()).toBeVisible();
        await fits(page);
      }
    });

    test('in English', async ({ page }) => {
      const data = JSON.stringify([DATA, CARDS, LIKE]);
      const chinese = async () => (await page.locator('#view').evaluate(x => {
        const out = [...x.querySelectorAll('[title], [aria-label], [placeholder]')].flatMap(e => [e.title, e.getAttribute('aria-label'), e.getAttribute('placeholder')]);
        for (const w = document.createTreeWalker(x, NodeFilter.SHOW_TEXT); w.nextNode();) out.push(w.currentNode.data);
        return out;
      })).flatMap(t => (t || '').match(/[\u3400-\u9fff]+/g) || []).filter(t => !data.includes(t));
      await open(page, { lang: 'en', on: { 'GET /api/tasks/projects/suspected': LIKE } });
      await expect(page.locator('.pj-sus')).toBeVisible();
      await pick(page).click();
      expect(await chinese()).toEqual([]);
      await page.keyboard.press('Escape');
      for (const t of [1, 2]) {
        await page.getByRole('tab').nth(t).click();
        await expect(page.locator('.pj-heat, .pj-win').first()).toBeVisible();
        expect(await chinese()).toEqual([]);
      }
    });

    test('with the real server: from the menu to a project', async ({ page, api, name }) => {
      const id = await api.card(name, { kind: 'project', due_at: day(20) });
      await api.sub(id, `${name}-1`, { due_at: day(3), assignee: 'boss' });
      await startWith(page, { vue_pages: vue });
      await page.goto('/#/board');
      await page.waitForFunction(() => window.TTBoard?.load);
      await expect(page.locator('#view h1')).toBeVisible();                                // the portal has begun: before that, another address would be drawn twice
      await page.getByRole('link', { name: '專案總覽' }).first().click();
      await expect(row(page, name)).toBeVisible();
      await expect(page.locator('#view > .vue-page')).toHaveCount(vue ? 1 : 0);
      await row(page, name).getByText(name).click();                                       // not the middle: there is the button of the baseline
      await expect(page.locator('.pj-head')).toContainText(name);
    });
  });
}
