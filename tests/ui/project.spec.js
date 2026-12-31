/* The page of one project (#/project/ID) with a project made up here, on the page made with Vue (ui/src/pages/Project.vue)
   and on the one before it. The dates count from today. The Gantt itself has its own tests (gantt.spec.js). */
const { test, expect, day, fits, startWith, onlyVue, withoutJarvis, undisturbed } = require('./app');

const md = n => { const [, m, d] = day(n).split('-'); return `${+m}/${+d}`; };
const who = (id, display_name) => ({ id, username: 'u' + id, display_name });
const ME = who(2, '測試主管'), AMY = who(3, '測試甲');
const none = { overdue: 0, blocked: 0, conflict: 0, xdep: 0, window: 0, overload: 0 };
const project = (id, rank, title, f = {}) => ({ id, rank, title, status: 'ongoing', priority: 'normal', start: null, due: null, end: null, base_due: null, slip: null, pct: 0, items: 0, open: 0, next: null, problems: none, problem_items: 0, attached: [], ...f });
const PROJECTS = [
  project(10, 1, '機房搬遷', { start: day(-20), due: day(30), base_due: day(28), slip: 5, pct: 40, next: { title: '驗收', due: day(12), key: 's:7' }, problems: { ...none, overdue: 3 }, problem_items: 3 }),
  project(20, 2, '網路更新', { due: day(15), base_due: day(15), slip: -2, pct: 75 }),
  project(30, null, '還沒排日期', { status: 'new' }),
];
const analysis = (projects = PROJECTS) => ({ can_rank: true, load_hours: 40, default_hours: 4, week0: day(-2), projects, problems: [], load: [], windows: [] });
const card = (id, title, f = {}) => ({ id, title, kind: 'project', status: 'ongoing', updated_at: 'a', comments: 0, assignees: [], tags: [], sort_order: id, can_edit: true, can_delete: true, owner: ME,
  base_start: null, base_due: null, start_at: null, due_at: null, project_id: null, outline_style: null, ...f });
const daily = (id, title, f = {}) => card(id, title, { kind: 'ops', project_id: 10, ...f });
const CARDS = [
  card(10, '機房搬遷', { base_start: day(-20), base_due: day(28), start_at: day(-20), due_at: day(30), subtasks: { total: 7, done: 2, canceled: 1 } }),
  card(20, '網路更新', { can_edit: false, can_delete: false, owner: AMY, base_due: day(15), due_at: day(15), outline_style: 'zh' }),
  card(30, '還沒排日期', { status: 'new', owner: null }),
  daily(40, '年度盤點', { due_at: day(3), assignees: [ME] }), daily(41, '換電池', { assignees: [AMY], subtasks: { total: 1, done: 0, canceled: 0 } }), daily(42, '印標籤', { status: 'complete' }),
  card(50, '別的事', { kind: 'ops', owner: AMY, subtasks: { total: 1, done: 0, canceled: 0 } }),
];
const row = (id, on, parent, title, status, f = {}) => ({ id, card: on, parent, title, status, priority: 'normal', start_at: null, due_at: null, milestone: false, deps: [], base_start: null, base_due: null,
  started_at: null, completed_at: null, estimate: null, spent: 0, win: null, mine_edit: true, history: false, ...f,
  assignee: f.assignee ? { id: f.assignee.id, username: f.assignee.username, name: f.assignee.display_name } : null });
const ROWS = [
  row(1, 10, null, '規劃', 'complete', { start_at: day(-20), due_at: day(-10) }),
  row(2, 10, 1, '現勘', 'complete', { start_at: day(-20), due_at: day(-18), assignee: ME, estimate: 120 }),
  row(3, 10, null, '佈線施工', 'ongoing', { start_at: day(-5), due_at: day(9) }),
  row(4, 10, 3, '拉線', 'ongoing', { start_at: day(-5), due_at: day(-2), assignee: AMY, estimate: 90 }),
  row(5, 10, 4, '標示', 'new', { due_at: day(5), assignee: ME }),
  row(6, 10, 3, '測試', 'canceled'),
  row(7, 10, null, '驗收', 'new', { due_at: day(12), milestone: true }),
  row(21, 20, null, '盤點設備', 'pending'), row(22, 20, 21, '列清單', 'pending'),
  row(40, 41, null, '拆舊電池', 'new', { due_at: day(2) }),                    // the same number as a card: they must not be taken for one another
  row(9, 50, null, '寫報告', 'ongoing', { due_at: day(-1), assignee: ME }),
];
const PAST = [card(90, '舊機房', { status: 'complete', history: true, closed_at: '2026-01-20 02:00:00', start_at: day(-300), due_at: day(-280), base_due: day(-283), can_edit: false, can_delete: false, subtasks: { total: 4, done: 2, canceled: 1 } }),
  daily(91, '拆機櫃', { project_id: 90, status: 'complete', history: true, closed_at: '2026-01-20 02:00:00' })];
const PAST_ROWS = [row(95, 90, null, '收尾', 'complete', { history: true, assignee: AMY }), row(96, 90, null, '報廢', 'canceled', { history: true })];
const clone = x => JSON.parse(JSON.stringify(x));
const later = () => { let now; const promise = new Promise(r => { now = r; }); return { promise, now }; };
const LOST = '找不到這個專案，或你沒有權限看到它。';

for (const vue of [true, false]) {
  test.describe(vue ? 'Vue' : 'before', () => {
    /** What only the page made with Vue does right. */
    const older = () => onlyVue(vue, 'the page before Vue draws everything again, or loses this');

    /** on: { 'GET /api/tasks/10/watch': value or function, … }; ai, report: these are set up.
        → { sent: other than GET, asked: what was read, on, cards, rows } */
    const open = async (page, { id = 10, tab, on = {}, lang, cards = CARDS, rows = ROWS, ai = false, report = null, title } = {}) => {
      const s = { sent: [], asked: [], cards, rows, on: { 'GET /api/tasks/projects/analysis': analysis(), 'GET /api/tasks/10/watch': { mode: 'all', default: true, lead: true }, 'GET /api/tasks/20/watch': { mode: 'mine', default: true, lead: false },
        'GET /api/tasks/30/watch': { mode: 'off', default: false, lead: false }, 'GET /api/tasks?history=1&project=90': PAST, 'GET /api/tasks/gantt?project=90': PAST_ROWS, ...on } };
      await startWith(page, { vue_pages: vue, lang, prefs: { 'radar-open': false } });       // the radar would lie over the lower part
      await undisturbed(page);
      await page.route('**/api/ai/status', r => r.fulfill({ json: { enabled: ai } }));
      await page.route('**/api/reports/daily/config', r => r.fulfill({ json: { available: !!report, tags: report || [] } }));
      await page.route(u => /^\/api\/tasks(\/gantt|\/projects\/analysis|\/\d+(\/watch|\/baseline|\/comments\/\d+\/task)?)?$/.test(u.pathname), async r => {
        const q = r.request(), url = new URL(q.url()), what = `${q.method()} ${url.pathname}${url.search}`;
        if (q.method() === 'GET') s.asked.push(what.slice(4)); else s.sent.push([what, q.postDataJSON()]);
        const a = what in s.on ? s.on[what] : what === 'GET /api/tasks' ? s.cards : what === 'GET /api/tasks/gantt' ? s.rows : undefined;
        const got = await (typeof a === 'function' ? a(q) : a);
        return r.fulfill(got === undefined || got?.refuse ? { status: 400, json: { detail: got?.refuse || 'the test has no answer for ' + what } } : { json: got });
      });
      await page.goto('/#/favorites');
      await page.waitForFunction(() => window.TTBoard?.load && window.TTProfile);
      await expect(page.locator('#view h1')).toBeVisible();                                // the portal has begun: before that, another address would be drawn twice
      await page.evaluate(() => {
        window.did = [];
        TTBoard.openEditor = c => did.push(['editor', c.id]);
        TTBoard.openNavigator = (c, path) => did.push(['window', c.id, ...(path ? [path] : [])]);
        TTBoard.exportReport = ids => did.push(['excel', ids]);
      });
      await page.evaluate(i => { location.hash = `#/project/${i}`; }, id);
      if (title !== null) {
        await expect(page.locator('.pj-title h1')).toHaveText(title || [...cards, ...PAST].find(c => c.id === id).title);
        await expect(page.locator('#view > .vue-page')).toHaveCount(vue ? 1 : 0);                 // really that version
      }
      if (tab) await show(page, tab);
      return s;
    };
    const did = page => page.evaluate(() => window.did);
    const btn = (at, name) => at.getByRole('button', { name, exact: true });
    const tabOf = (page, name) => page.getByRole('tab', { name, exact: true });
    const FIRST = { 甘特圖: '.pj-pane .gantt-host', 專案看板: '.pj-pane .kb', 清單: '.pj-pane .pj-table', Board: '.pj-pane .kb', List: '.pj-pane .pj-table' };
    const show = async (page, name) => { await tabOf(page, name).click(); await expect(page.locator(FIRST[name])).toBeVisible(); };
    const go = async (page, hash, title) => { await page.evaluate(h => { location.hash = h; }, hash); await expect(page.locator('#view h1')).toHaveText(title); };
    const col = (page, k) => page.locator(`.pj-kb .kb-col[data-status="${k}"]`);
    const item = (page, title) => page.locator('.pj-item', { has: page.locator('.kb-card-title', { hasText: new RegExp(`^${title}$`) }) });
    const names = (page, k) => col(page, k).locator('.kb-card-title');
    const line = (page, title) => page.locator('.pj-row', { hasText: title });
    const bell = page => page.locator('.pj-watch');
    const switcher = page => page.locator('.pj-switch');
    const added = vue ? ['新增卡片', '放入我的卡片…'] : [];                                       // only in the version made with Vue (into-project.spec.js)
    /** The board has changed, as when a colleague has saved something. */
    const changed = async (page, s, f = {}) => { Object.assign(s, f); s.cards = s.cards.map(c => ({ ...c, updated_at: c.updated_at + 'x' })); await page.evaluate(() => TTBoard.load(true).catch(() => {})); };
    /** … and the analysis that follows a moment later has come and is on the page. */
    const pct = (page, text) => expect(page.locator('.pj-stat b').first()).toHaveText(text);
    const analysed = async (page, s, n) => { s.on['GET /api/tasks/projects/analysis'] = analysis([{ ...PROJECTS[0], pct: n }, PROJECTS[1], PROJECTS[2]]); await changed(page, s); await pct(page, `${n}%`); };
    const mid = async (page, x) => {
      let b = null;
      await expect.poll(async () => { b = await x.boundingBox(); return !!b; }).toBe(true);
      return [b.x + b.width / 2, b.y + Math.min(b.height / 2, 40)];
    };
    const take = async (page, x) => { await expect(() => x.scrollIntoViewIfNeeded({ timeout: 1000 })).toPass(); await page.mouse.move(...await mid(page, x)); await page.mouse.down(); };
    // A real browser says "dragover" again and again while the pointer rests. This one only when it moves within one element, so it moves on
    // until the column has noticed.
    const over = async (page, k) => {
      const at = await mid(page, col(page, k));
      await page.mouse.move(...at, { steps: 8 });
      let n = 0;
      await expect(async () => {
        n += 1;
        await page.mouse.move(at[0] + (n % 5), at[1] + 2);
        await expect(col(page, k)).toHaveClass(/drop-over/, { timeout: 200 });
      }).toPass({ timeout: 7000 });
    };
    const drag = async (page, x, k) => { await take(page, x); await over(page, k); await page.mouse.up(); await expect(page.locator('body')).not.toHaveClass(/kb-is-dragging/); };

    test.describe('its head', () => {
      test('what is known about it', async ({ page }) => {
        await open(page);
        await expect(page.locator('.pj-kicker')).toHaveText('專案 · 排序 #1');
        await expect(page.locator('.pj-title .page-desc')).toHaveText(`負責 測試主管 · ${md(-20)} – ${md(30)} · 基準線結案 ${md(28)}`);
        await expect(page.locator('.pj-stat')).toHaveText(['40%完成度', '+5 天相對基準線調整基準線', `${md(12)}◆ 驗收`, '3有問題的項目']);
        await expect(page.locator('.pj-stat.bad')).toHaveCount(2);
        await expect(page.locator('.pj-actions button')).toHaveText([...added, '任務視窗', '編輯專案卡', 'Excel 報告', '刪除專案']);
        await expect(page.locator('.pj-strip')).toHaveText('其他地方你在其他地方還有 1 項今天到期或逾期');
        await expect(page.locator('.pj-strip a')).toHaveAttribute('href', '#/mine');
        await expect(tabOf(page, '甘特圖')).toHaveAttribute('aria-selected', 'true');
      });

      test('nothing known yet, and nobody has it', async ({ page }) => {
        await open(page, { id: 30, rows: [] });
        await expect(page.locator('.pj-kicker')).toHaveText('專案');
        await expect(page.locator('.pj-title .page-desc')).toHaveText('尚未設定基準線');
        await expect(page.locator('.pj-stat')).toHaveText(['0%完成度', '—相對基準線調整基準線', '—下個里程碑', '0有問題的項目']);
        await expect(page.locator('.pj-stat.bad')).toHaveCount(0);
        await expect(page.locator('.pj-strip')).toBeHidden();
      });

      test('the analysis cannot be read: the rest is there', async ({ page }) => {
        await open(page, { on: { 'GET /api/tasks/projects/analysis': { refuse: '資料庫忙碌' } } });
        await expect(page.locator('.pj-kicker')).toHaveText('專案');
        await expect(page.locator('.pj-stat').first()).toHaveText('0%完成度');
        await expect(switcher(page)).toHaveCount(0);
        await show(page, '清單');
        await expect(line(page, '拉線')).toBeVisible();
      });

      test('the Gantt does not wait for the analysis', async ({ page }) => {
        const wait = later();
        await open(page, { on: { 'GET /api/tasks/projects/analysis': () => wait.promise }, title: null });
        await expect(page.locator('.pj-pane .gantt-host')).toBeVisible();
        wait.now(analysis());
        await pct(page, '40%');
      });

      test('not mine to change', async ({ page }) => {
        await open(page, { id: 20 });
        await expect(page.locator('.pj-stat').nth(1)).toHaveText('-2 天相對基準線');
        await expect(page.locator('.pj-stat.bad')).toHaveCount(0);
        await expect(page.locator('.pj-actions button')).toHaveText([...added, '任務視窗', '編輯專案卡', 'Excel 報告']);
      });

      test('the task window, the card and the report', async ({ page }) => {
        await open(page);
        await btn(page, '任務視窗').click();
        await btn(page, '編輯專案卡').click();
        await btn(page, 'Excel 報告').click();
        expect(await did(page)).toEqual([['window', 10], ['editor', 10], ['excel', [10, 40, 41, 42]]]);
      });

      test('the AI and the daily report, where they are set up', async ({ page }) => {
        await open(page, { ai: true, report: ['日報'], cards: CARDS.map(c => c.id === 10 ? { ...c, tags: ['日報'] } : c) });
        await expect(page.locator('.pj-actions button')).toHaveText(['賈維斯', 'AI 助理', ...added, '任務視窗', '編輯專案卡', 'Excel 報告', '日報', '刪除專案']);
        await page.evaluate(() => { TTDaily.open = o => did.push(['daily', o.scope, o.ids, o.scopes]); TTAIPM.open = id => did.push(['jarvis', id]); });
        await btn(page, '日報').click();
        expect(await did(page)).toEqual([['daily', 'project', [10], [['project', '整個專案（含歸屬的卡片）', [10]]]]]);
        await btn(page, 'AI 助理').click();
        expect(await page.evaluate(() => location.hash)).toBe('#/ai/project/10');
      });

      test('the daily report is for cards with its tag', async ({ page }) => {
        await open(page, { report: ['日報'] });
        await expect(btn(page, '編輯專案卡')).toBeVisible();
        await expect(btn(page, '日報')).toHaveCount(0);
      });

      test('the AI is known only later: its buttons still come', async ({ page }) => {
        older();
        const wait = later();
        await open(page, { report: ['日報'], cards: CARDS.map(c => c.id === 10 ? { ...c, tags: ['日報'] } : c) });
        await page.evaluate(() => TTAI.load(true));                                        // still off
        await page.unroute('**/api/ai/status');
        await page.route('**/api/ai/status', async r => { await wait.promise; await r.fulfill({ json: { enabled: true } }); });
        await page.evaluate(() => { TTAI.load(true); });
        await go(page, '#/favorites', '我的最愛');
        await go(page, '#/project/10', '機房搬遷');
        await expect(btn(page, 'AI 助理')).toHaveCount(0);
        wait.now();
        await expect(btn(page, 'AI 助理')).toBeVisible({ timeout: 2500 });
        await expect(btn(page, '賈維斯')).toBeVisible();
      });

      test('the standalone copy has no 賈維斯', async ({ page }) => {
        await withoutJarvis(page);
        await open(page, { ai: true });
        await expect(btn(page, 'AI 助理')).toBeVisible();
        await expect(btn(page, '賈維斯')).toHaveCount(0);
      });

      test('deleted: to the projects; not after all: the focus is on 刪除 again', async ({ page }) => {
        const s = await open(page, { on: { 'DELETE /api/tasks/10': { refuse: '資料庫忙碌' } } });
        const ask = page.getByRole('alertdialog');
        const sure = async () => { await btn(page, '刪除專案').click(); await expect(ask).toContainText('刪除「機房搬遷」？'); await ask.getByRole('textbox').fill('刪除'); await ask.locator('.tt-danger-go').click(); };
        await btn(page, '刪除專案').click();
        await ask.getByRole('button', { name: '取消' }).click();
        await expect(btn(page, '刪除專案')).toBeFocused();
        await sure();
        await expect(page.getByText('資料庫忙碌')).toBeVisible();
        expect(await page.evaluate(() => location.hash)).toBe('#/project/10');
        s.on['DELETE /api/tasks/10'] = { ok: true };
        await sure();
        await expect(page.locator('#view h1')).toHaveText('專案總覽');
      });

      test('the baseline is changed in its dialog', async ({ page }) => {
        const s = await open(page, { on: { 'POST /api/tasks/10/baseline': { base_start: day(-20), base_due: day(35) } } });
        await btn(page, '調整基準線').click();
        const d = page.getByRole('dialog', { name: '基準線' });
        await d.getByLabel('原定到期').last().fill(day(35));
        s.cards = s.cards.map(c => c.id === 10 ? { ...c, base_due: day(35) } : c);
        s.on['GET /api/tasks/projects/analysis'] = analysis([{ ...PROJECTS[0], base_due: day(35), slip: -5 }, PROJECTS[1]]);
        await btn(d, '儲存日期').click();
        await expect(d).toHaveCount(0);
        await expect(page.locator('.pj-stat').nth(1)).toContainText('-5 天');
        await expect(page.locator('.pj-title .page-desc')).toContainText(`基準線結案 ${md(35)}`);
        expect(s.sent).toEqual([['POST /api/tasks/10/baseline', { base_start: day(-20), base_due: day(35) }]]);
      });

      test('then the focus is on its button again', async ({ page }) => {
        older();
        await open(page, { on: { 'POST /api/tasks/10/baseline': { base_start: day(-20), base_due: day(28) } } });
        await btn(page, '調整基準線').click();
        await btn(page.getByRole('dialog', { name: '基準線' }), '儲存日期').click();
        await expect(page.getByRole('dialog', { name: '基準線' })).toHaveCount(0);
        await expect(btn(page, '調整基準線')).toBeFocused({ timeout: 2000 });
      });
    });

    test.describe('its notifications', () => {
      test('which ones, and another choice', async ({ page }) => {
        const s = await open(page, { on: { 'PUT /api/tasks/10/watch': { mode: 'digest' } } });
        await expect(bell(page)).toHaveValue('all');
        await expect(bell(page).locator('option')).toHaveText(['通知：全部', '通知：只跟我有關', '通知：每日摘要', '通知：關閉']);
        await expect(bell(page)).toHaveAttribute('title', /3 天內到期的里程碑\n（目前是預設值：負責人預設「全部」）$/);
        await bell(page).selectOption('digest');
        await expect(page.getByText('已更新這個專案的通知設定')).toBeVisible();
        await expect(bell(page)).toHaveValue('digest');
        expect(s.sent).toEqual([['PUT /api/tasks/10/watch', { mode: 'digest' }]]);
      });

      test('the default of those who take part; none where it cannot be read', async ({ page }) => {
        const s = await open(page, { id: 20 });
        await expect(bell(page)).toHaveValue('mine');
        await expect(bell(page)).toHaveAttribute('title', /參與者預設「只跟我有關」/);
        s.on['GET /api/tasks/30/watch'] = { refuse: '請先登入' };
        await go(page, '#/project/30', '還沒排日期');
        await expect(bell(page)).toBeHidden();
      });

      test('refused: what is kept is shown again', async ({ page }) => {
        older();
        await open(page, { on: { 'PUT /api/tasks/10/watch': { refuse: '資料庫忙碌' } } });
        await expect(bell(page)).toHaveValue('all');
        await bell(page).selectOption('off');
        await expect(page.getByText('資料庫忙碌')).toBeVisible();
        await expect(bell(page)).toHaveValue('all', { timeout: 2000 });
      });

      test('chosen while the kept one is still being read: the choice stays', async ({ page }) => {
        older();
        const wait = later();
        await open(page, { on: { 'GET /api/tasks/10/watch': () => wait.promise, 'PUT /api/tasks/10/watch': { mode: 'digest' } } });
        await bell(page).selectOption('digest');
        await expect(page.getByText('已更新這個專案的通知設定')).toBeVisible();
        const read = page.waitForResponse(r => r.request().method() === 'GET' && r.url().endsWith('/10/watch'));
        wait.now({ mode: 'all', default: true, lead: true });
        await (await read).finished();
        await page.evaluate(() => new Promise(r => { setTimeout(r); }));
        await expect(bell(page)).toHaveValue('digest');
      });
    });

    test.describe('to another project', () => {
      test('by the list and by ‹ ›, on the same tab', async ({ page }) => {
        await open(page, { tab: '清單' });
        await expect(switcher(page).locator('option')).toHaveText(['#1 機房搬遷', '#2 網路更新', '還沒排日期']);
        await expect(btn(page, '上一個專案')).toBeDisabled();
        await btn(page, '下一個專案').click();
        await expect(page.locator('#view h1')).toHaveText('網路更新');
        await expect(tabOf(page, '清單')).toHaveAttribute('aria-selected', 'true');
        await expect(line(page, '列清單')).toBeVisible();
        await expect(switcher(page)).toHaveValue('20');
        await switcher(page).selectOption('30');
        await expect(page.locator('#view h1')).toHaveText('還沒排日期');
        await expect(btn(page, '下一個專案')).toBeDisabled();
        await expect(tabOf(page, '清單')).toHaveAttribute('aria-selected', 'true');
        expect(await page.evaluate(() => location.hash)).toBe('#/project/30');
        await go(page, '#/favorites', '我的最愛');
        await go(page, '#/project/10', '機房搬遷');
        await expect(tabOf(page, '甘特圖')).toHaveAttribute('aria-selected', 'true');        // from elsewhere: from the start
      });

      test('there is no other', async ({ page }) => {
        await open(page, { on: { 'GET /api/tasks/projects/analysis': analysis([PROJECTS[0]]) } });
        await expect(switcher(page)).toHaveCount(0);
      });

      test('the page is left while it is still being read: it does not come over the next one', async ({ page }) => {
        older();
        const s = await open(page);
        const wait = later();
        await go(page, '#/favorites', '我的最愛');
        s.on['GET /api/tasks?history=1&project=77'] = () => wait.promise;
        await page.evaluate(() => { location.hash = '#/project/77'; });
        await expect.poll(() => s.asked).toContain('/api/tasks?history=1&project=77');
        await go(page, '#/favorites', '我的最愛');
        const read = page.waitForResponse(r => r.url().includes('project=77'));
        wait.now([card(77, '慢的專案', { history: true, status: 'complete', closed_at: '2026-01-20 02:00:00' })]);
        await (await read).finished();
        await page.evaluate(() => new Promise(r => { setTimeout(r); }));
        await expect(page.locator('#view h1')).toHaveText('我的最愛');
      });
    });

    test.describe('the board', () => {
      test.use({ viewport: { width: 1600, height: 900 } });                                // every column in view: a drag does not scroll

      test('every item in the column of its status', async ({ page }) => {
        await open(page, { tab: '專案看板' });
        await expect(names(page, 'new')).toHaveText(['標示', '拆舊電池']);                  // not the milestone; what is under an everyday card stands for that card
        await expect(names(page, 'ongoing')).toHaveText(['佈線施工', '拉線', '年度盤點']);
        await expect(names(page, 'pending')).toHaveText([]);
        await expect(names(page, 'complete')).toHaveText(['規劃', '現勘', '測試', '印標籤']);
        await expect(page.locator('.pj-kb .kb-count')).toHaveText(['0', '2', '3', '0', '0', '4']);
      });

      test('what a card says', async ({ page }) => {
        await open(page, { tab: '專案看板' });
        const chips = t => item(page, t).locator('.kb-chip');
        await expect(chips('佈線施工')).toHaveText(['摘要', 'B', `${md(9)} 到期`]);
        await expect(chips('拉線')).toHaveText(['摘要', 'B1', '佈線施工', '逾期 2 天']);
        await expect(chips('拉線').last()).toHaveClass(/due-overdue/);
        await expect(chips('標示')).toHaveText(['B1-1', '佈線施工', `${md(5)} 到期`]);
        await expect(chips('標示').first()).toHaveAttribute('title', '第 4 層');
        await expect(chips('年度盤點')).toHaveText(['一般卡', `${md(3)} 到期`]);
        await expect(item(page, '拉線').locator('.hint')).toHaveText('測試甲');
        await expect(item(page, '佈線施工')).toHaveAttribute('title', '摘要：狀態由下層彙總，不能拖');
        await expect(col(page, 'pending').locator('.kb-empty')).toHaveText('拖曳到這裡');
        await expect(page.locator('.pj-legend .help-tip')).toHaveCount(5);
        await expect(page.locator('.pj-pane > .hint')).toContainText('拖到其他欄改狀態');
      });

      test('every column fits on the screen; an empty one is a strip that takes a card', async ({ page }) => {
        const s = await open(page, { tab: '專案看板', on: { 'PUT /api/tasks/10/comments/5/task': q => { s.rows = s.rows.map(r => r.id === 5 ? { ...r, ...q.postDataJSON() } : r); return { ok: true }; } } });
        const box = page.locator('.pj-kb'), width = async k => Math.round((await col(page, k).boundingBox()).width);
        expect(await box.evaluate(b => b.scrollWidth <= b.clientWidth)).toBe(true);
        onlyVue(vue, 'the page before Vue has columns of one width');
        expect(await width('planning')).toBe(52);
        await expect(col(page, 'planning')).toHaveAttribute('title', 'Planning（規劃中）');
        await drag(page, item(page, '標示'), 'planning');
        await expect(names(page, 'planning')).toHaveText(['標示']);
        expect(s.sent).toEqual([['PUT /api/tasks/10/comments/5/task', { status: 'planning' }]]);
        await expect.poll(() => width('planning')).toBeGreaterThan(150);
        expect(await box.evaluate(b => b.scrollWidth <= b.clientWidth)).toBe(true);
      });

      test('the prefix the project has chosen', async ({ page }) => {
        await open(page, { id: 20, tab: '專案看板' });
        await expect(item(page, '盤點設備').locator('.kb-chip')).toHaveText(['摘要', '一、']);
        await expect(item(page, '列清單').locator('.kb-chip')).toHaveText(['（一）', '盤點設備']);
      });

      test('a click opens the item', async ({ page }) => {
        await open(page, { tab: '專案看板' });
        await item(page, '標示').click();
        await item(page, '年度盤點').click();
        expect(await did(page)).toEqual([['window', 10, [3, 4, 5]], ['editor', 40]]);
      });

      test('dragged to another column: its status', async ({ page }) => {
        const s = await open(page, { tab: '專案看板', on: { 'PUT /api/tasks/10/comments/5/task': q => { s.rows = s.rows.map(r => r.id === 5 ? { ...r, ...q.postDataJSON() } : r); return { ok: true }; } } });
        await expect(item(page, '佈線施工')).toHaveAttribute('draggable', 'false');          // what is below it decides
        await expect(item(page, '標示')).toHaveAttribute('draggable', 'true');
        await take(page, item(page, '標示'));
        await over(page, 'pending');
        await expect(col(page, 'pending').locator('.kb-placeholder')).toHaveText('放在這裡');
        await expect(page.locator('body')).toHaveClass(/kb-is-dragging/);
        await over(page, 'onhold');
        await expect(page.locator('.kb-placeholder')).toHaveCount(1);
        await expect(page.locator('.drop-over')).toHaveCount(1);
        await page.mouse.up();
        await expect(names(page, 'onhold')).toHaveText(['標示']);
        await expect(page.locator('body')).not.toHaveClass(/kb-is-dragging/);
        await expect(page.locator('.kb-placeholder, .drop-over')).toHaveCount(0);
        expect(s.sent).toEqual([['PUT /api/tasks/10/comments/5/task', { status: 'onhold' }]]);
      });

      test('an everyday card: that card itself', async ({ page }) => {
        const s = await open(page, { tab: '專案看板', on: { 'PUT /api/tasks/40': q => { s.cards = s.cards.map(c => c.id === 40 ? { ...c, ...q.postDataJSON() } : c); return s.cards.find(c => c.id === 40); } } });
        await drag(page, item(page, '年度盤點'), 'complete');
        await expect(names(page, 'complete')).toHaveText(['規劃', '現勘', '測試', '年度盤點', '印標籤']);
        expect(s.sent).toEqual([['PUT /api/tasks/40', { status: 'complete' }]]);
      });

      test('refused, let go elsewhere, or under something canceled: nothing moves', async ({ page }) => {
        const s = await open(page, { tab: '專案看板', on: { 'PUT /api/tasks/10/comments/5/task': { refuse: '你不能修改這個子任務' } } });
        await drag(page, item(page, '標示'), 'pending');
        await expect(page.getByText('你不能修改這個子任務')).toBeVisible();
        await expect(names(page, 'new')).toHaveText(['標示', '拆舊電池']);
        await take(page, item(page, '標示'));
        await over(page, 'pending');
        await page.mouse.move(...await mid(page, page.locator('.pj-legend')), { steps: 5 });
        await expect(page.locator('.kb-placeholder, .drop-over')).toHaveCount(0);
        await page.mouse.up();
        await expect(page.locator('body')).not.toHaveClass(/kb-is-dragging/);
        expect(s.sent).toHaveLength(1);
        await changed(page, s, { rows: s.rows.map(r => r.id === 4 ? { ...r, status: 'canceled' } : r) });
        await expect(names(page, 'ongoing')).toHaveText(['佈線施工', '年度盤點']);
        await drag(page, item(page, '標示'), 'ongoing');
        await expect(page.getByText('上層已取消，這一項不能重新打開')).toBeVisible();
        expect(s.sent).toHaveLength(1);
      });

      // everyday cards in every state the main board knows; 65 has only a milestone below it
      const STATES = [card(10, '機房搬遷'), daily(59, '卡 planning', { status: 'planning' }), daily(60, '卡 new', { status: 'new' }), daily(61, '卡 ongoing'), daily(62, '卡 pending', { status: 'pending' }), daily(63, '卡 onhold', { status: 'onhold' }),
        daily(64, '卡 complete', { status: 'complete' }), daily(66, '卡 canceled', { status: 'canceled' }), daily(67, '卡 overdue', { status: 'overdue', due_at: day(-3) }),
        daily(68, '卡 recurring', { status: 'recurring', repeat: 'weekly', repeat_every: 1, due_at: day(4) }), daily(65, '只有里程碑', { subtasks: { total: 1, done: 0, canceled: 0 } })];
      const BELOW = [row(70, 65, null, '簽收', 'new', { milestone: true, due_at: day(6) }), row(71, 10, null, '不做了', 'canceled')];
      const states = (page, more = {}) => open(page, { tab: '專案看板', cards: STATES, rows: BELOW, ...more });

      test('an everyday card of any status is in one column', async ({ page }) => {
        await states(page);
        const all = await page.evaluate(() => TTBoard.STATUSES.map(s => `卡 ${s.key}`));
        expect(all).toHaveLength(9);
        for (const title of all) await expect(item(page, title), title).toHaveCount(1);
        await expect(names(page, 'planning')).toHaveText(['卡 planning']);
        await expect(names(page, 'new')).toHaveText(['卡 new']);
        await expect(names(page, 'ongoing')).toHaveText(['卡 ongoing', '卡 overdue', '卡 recurring', '只有里程碑']);
        await expect(names(page, 'complete')).toHaveText(['不做了', '卡 complete', '卡 canceled']);
        await expect(page.locator('.pj-kb .kb-count')).toHaveText(['1', '1', '4', '1', '1', '3']);
        await expect(item(page, '卡 overdue').locator('.kb-chip')).toHaveText(['一般卡', '逾期 3 天']);
        await expect(item(page, '卡 overdue').locator('.kb-chip').last()).toHaveClass(/due-overdue/);
        await expect(item(page, '卡 recurring').locator('.kb-chip')).toHaveText(['一般卡', '週期工作', `${md(4)} 到期`]);
        await expect(item(page, '卡 canceled').locator('.kb-chip')).toHaveText(['一般卡']);
      });

      test('an everyday card due earlier today is late too', async ({ page }) => {
        await page.clock.setFixedTime(new Date(`${day(0)}T15:00:00+08:00`));
        await states(page, { cards: [STATES[0], daily(67, '早上的', { status: 'overdue', due_at: `${day(0)}T10:00` }), daily(61, '晚上的', { due_at: `${day(0)}T20:00` })], rows: [] });
        await expect(item(page, '早上的').locator('.kb-chip')).toHaveText(['一般卡', '已逾期（10:00）']);
        await expect(item(page, '早上的').locator('.kb-chip').last()).toHaveClass(/due-overdue/);
        await expect(item(page, '晚上的').locator('.due-overdue')).toHaveCount(0);
      });

      test('put back in its own column: nothing is changed', async ({ page }) => {
        const s = await states(page);
        for (const [title, c] of [['卡 overdue', 'ongoing'], ['卡 recurring', 'ongoing'], ['卡 canceled', 'complete'], ['不做了', 'complete'], ['卡 new', 'new']]) {
          await take(page, item(page, title));
          await over(page, 'onhold');
          await over(page, c);
          await page.mouse.up();
          await expect(page.locator('body')).not.toHaveClass(/kb-is-dragging/);
        }
        await drag(page, item(page, '卡 overdue'), 'pending');                              // … and what is sent next is the first
        await expect.poll(() => s.sent.filter(x => x[0].startsWith('PUT'))).toEqual([['PUT /api/tasks/67', { status: 'pending' }]]);
      });

      test('a recurring one that is done', async ({ page }) => {
        const s = await states(page, { on: { 'PUT /api/tasks/68': q => { s.cards = [...s.cards.map(c => c.id === 68 ? { ...c, ...q.postDataJSON(), next_id: 69 } : c),
          daily(69, '下一次', { status: 'recurring', repeat: 'weekly', repeat_every: 1, due_at: day(11) })]; return s.cards.find(c => c.id === 68); } } });
        await drag(page, item(page, '卡 recurring'), 'complete');
        await expect(names(page, 'complete')).toHaveText(['不做了', '卡 complete', '卡 canceled', '卡 recurring']);
        await expect(names(page, 'ongoing')).toHaveText(['卡 ongoing', '卡 overdue', '只有里程碑', '下一次']);
      });

      /** Someone adds an item while one of mine is being dragged. */
      const added = async (page, s) => {
        const read = page.waitForResponse('**/api/tasks/gantt');
        await changed(page, s, { rows: [...s.rows, row(8, 10, null, '新的階段', 'onhold')] });
        await (await read).finished();
        await page.evaluate(() => new Promise(r => { setTimeout(r, 100); }));
      };

      test('something changes while one is dragged: it can still be dropped', async ({ page }) => {
        const s = await open(page, { tab: '專案看板', on: { 'PUT /api/tasks/10/comments/5/task': { ok: true } } });
        await take(page, item(page, '標示'));
        await over(page, 'pending');
        await added(page, s);
        await over(page, 'ongoing');
        await page.mouse.up();
        await expect.poll(() => s.sent).toEqual([['PUT /api/tasks/10/comments/5/task', { status: 'ongoing' }]]);
        await expect(page.locator('body')).not.toHaveClass(/kb-is-dragging/);
        await expect(names(page, 'onhold')).toHaveText(['新的階段']);
      });

      test('something changes just before it is dropped: the drop counts', async ({ page }) => {
        const s = await open(page, { tab: '專案看板', on: { 'PUT /api/tasks/10/comments/5/task': { ok: true } } });
        await take(page, item(page, '標示'));
        await over(page, 'pending');
        await added(page, s);
        await page.mouse.up();
        await expect.poll(() => s.sent).toEqual([['PUT /api/tasks/10/comments/5/task', { status: 'pending' }]]);
        await expect(page.locator('body')).not.toHaveClass(/kb-is-dragging/);
        await expect(names(page, 'onhold')).toHaveText(['新的階段']);
      });

      test('… and let go beside the columns: the page is not left dimmed, and the change shows', async ({ page }) => {
        const s = await open(page, { tab: '專案看板' });
        await take(page, item(page, '標示'));
        await over(page, 'pending');
        await added(page, s);
        await page.mouse.move(...await mid(page, page.locator('.pj-legend')), { steps: 5 });
        await page.mouse.up();
        await expect(page.locator('body')).not.toHaveClass(/kb-is-dragging/, { timeout: 1500 });
        await expect(page.locator('.kb-placeholder, .drop-over')).toHaveCount(0);
        await expect(names(page, 'onhold')).toHaveText(['新的階段']);
        expect(s.sent).toEqual([]);
      });

      test('the page is left while one is dragged: the next page is not left dimmed', async ({ page }) => {
        await open(page, { tab: '專案看板' });
        await take(page, item(page, '標示'));
        await over(page, 'pending');
        await go(page, '#/favorites', '我的最愛');
        await page.mouse.up();
        await expect(page.locator('body')).not.toHaveClass(/kb-is-dragging/);
      });
    });

    test.describe('the list', () => {
      test('every item, in the order of the levels', async ({ page }) => {
        await open(page, { tab: '清單' });
        const cells = t => line(page, t).locator('td');
        await expect(page.locator('.pj-table th')).toHaveText(['編號', '項目', '負責', '開始', '到期', '預估', '狀態']);
        await expect(page.locator('.pj-row td:nth-child(2)')).toHaveText(['A規劃', 'A1現勘', 'B佈線施工', 'B1拉線', 'B1-1標示', 'B2測試', 'C◆ 驗收', '年度盤點（一般卡）', '換電池（一般卡）', '印標籤（一般卡）']);
        await expect(cells('現勘')).toHaveText(['2', 'A1現勘', '測試主管', md(-20), md(-18), '2h', '完成']);
        await expect(cells('拉線')).toHaveText(['4', 'B1拉線', '測試甲', md(-5), md(-2), '1.5h', '逾期']);
        await expect(cells('驗收')).toHaveText(['7', 'C◆ 驗收', '—', '', md(12), '—', '新建']);
        await expect(cells('年度盤點')).toHaveText(['8', '年度盤點（一般卡）', '測試主管', '—', md(3), '—', '進行中']);
        await expect(page.locator('.pj-row.mine td:nth-child(2)')).toHaveText(['A1現勘', 'B1-1標示', '年度盤點（一般卡）']);
        await expect(page.locator('.pj-pane > .hint')).toContainText('底色標出指派給你的項目');
      });

      test('a click opens the item', async ({ page }) => {
        await open(page, { tab: '清單' });
        await line(page, '標示').click();
        await line(page, '換電池').click();
        expect(await did(page)).toEqual([['window', 10, [3, 4, 5]], ['editor', 41]]);
      });
    });

    test.describe('while it is open', () => {
      test('something changes: it shows', async ({ page }) => {
        const s = await open(page, { tab: '清單' });
        await changed(page, s, { rows: s.rows.map(r => r.id === 5 ? { ...r, title: '貼標示' } : r) });
        await expect(line(page, '貼標示')).toBeVisible();
        await show(page, '專案看板');
        await changed(page, s, { rows: s.rows.map(r => r.id === 5 ? { ...r, status: 'pending' } : r) });
        await expect(names(page, 'pending')).toHaveText(['貼標示']);
        s.cards = s.cards.map(c => c.id === 10 ? { ...c, title: '機房大搬遷' } : c);
        await analysed(page, s, 55);
        await expect(page.locator('#view h1')).toHaveText('機房大搬遷');
      });

      test('the Gantt keeps what was searched there', async ({ page }) => {
        const s = await open(page);
        await page.locator('.gantt-host').evaluate(x => { x.mine = true; });
        await analysed(page, s, 55);
        expect(await page.locator('.gantt-host').evaluate(x => x.mine)).toBe(true);
      });

      test('a list is open, or a button has the focus: it stays', async ({ page }) => {
        older();
        const s = await open(page);
        await bell(page).focus();
        await analysed(page, s, 55);
        await expect(bell(page)).toBeFocused({ timeout: 500 });
        await switcher(page).focus();
        await analysed(page, s, 56);
        await expect(switcher(page)).toBeFocused({ timeout: 500 });
        await btn(page, '編輯專案卡').focus();
        await analysed(page, s, 57);
        await expect(btn(page, '編輯專案卡')).toBeFocused({ timeout: 500 });
      });

      test('the item with the focus keeps it', async ({ page }) => {
        older();
        const s = await open(page, { tab: '清單' });
        await line(page, '標示').focus();
        await changed(page, s, { rows: s.rows.map(r => r.id === 4 ? { ...r, title: '拉長線' } : r) });
        await expect(line(page, '拉長線')).toBeVisible();
        await expect(line(page, '標示')).toBeFocused({ timeout: 500 });
        await show(page, '專案看板');
        await item(page, '標示').focus();
        await changed(page, s, { rows: s.rows.map(r => r.id === 5 ? { ...r, status: 'pending' } : r) });
        await expect(names(page, 'pending')).toHaveText(['標示']);
        await expect(item(page, '標示')).toBeFocused({ timeout: 500 });
      });

      test('on a phone: what was pushed aside stays there', async ({ page }) => {
        older();
        await page.setViewportSize({ width: 390, height: 850 });
        const s = await open(page, { tab: '清單', rows: ROWS.map(r => r.id === 2 ? { ...r, title: 'averyveryverylongsinglewordwithoutanyspaces' } : r) });
        const pushed = x => page.locator(x).evaluate(e => { e.scrollLeft = 120; return new Promise(r => { requestAnimationFrame(() => r(e.scrollLeft)); }); });
        const list = await pushed('.pj-tw');
        expect(list).toBeGreaterThan(50);
        await changed(page, s, { rows: s.rows.map(r => r.id === 4 ? { ...r, title: '拉長線' } : r) });
        await expect(line(page, '拉長線')).toBeAttached();
        expect(await page.locator('.pj-tw').evaluate(e => e.scrollLeft)).toBe(list);
        await show(page, '專案看板');
        await page.locator('.pj-kb').evaluate(e => { e.style.scrollSnapType = 'none'; });
        const board = await pushed('.pj-kb');
        expect(board).toBeGreaterThan(50);
        await changed(page, s, { rows: s.rows.map(r => r.id === 4 ? { ...r, title: '拉更長線' } : r) });
        await expect(item(page, '拉更長線')).toBeAttached();
        expect(await page.locator('.pj-kb').evaluate(e => e.scrollLeft)).toBe(board);
      });

      test('another tab while the items are read: that one is shown', async ({ page }) => {
        older();
        const s = await open(page, { tab: '清單' });
        const wait = later();
        s.on['GET /api/tasks/gantt'] = () => wait.promise;
        await changed(page, s);
        await show(page, '甘特圖');
        wait.now(ROWS);
        await expect(page.locator('.g-row').first()).toBeVisible({ timeout: 2500 });
        await expect(page.locator('.pj-table')).toHaveCount(0);
      });

      test('on a phone: from the Gantt to the board while the items are read again: nothing jumps', async ({ page }) => {
        await page.setViewportSize({ width: 390, height: 700 });
        const s = await open(page);
        await expect(page.locator('.g-row').first()).toBeVisible();
        const wait = later();
        s.on['GET /api/tasks/gantt'] = () => wait.promise;
        await changed(page, s);
        await page.evaluate(() => Promise.all([document.fonts.ready, ...document.querySelector('.view').getAnimations({ subtree: true }).filter(x => x.effect.getComputedTiming().endTime < 5000).map(x => x.finished)]));       // the page moves up a little as it opens
        expect(await tabOf(page, '專案看板').evaluate(x => { scrollBy(0, x.getBoundingClientRect().top - 160); return scrollY; })).toBeGreaterThan(100);
        const at = await tabOf(page, '專案看板').evaluate(x => Math.round(x.getBoundingClientRect().top));
        const place = () => tabOf(page, '專案看板').evaluate(x => [Math.round(x.getBoundingClientRect().top), window.said]);              // on the screen: not how far the page is scrolled, which changes with what is above
        await page.evaluate(() => { window.said = []; new MutationObserver(() => { const t = document.querySelector('.pj-pane').innerText; if (t.includes('載入中')) said.push(t); }).observe(document.querySelector('.pj-pane'), { childList: true, subtree: true }); });
        await tabOf(page, '專案看板').evaluate(x => x.click());                              // not a click of the test: that one scrolls by itself when it likes
        await page.evaluate(() => new Promise(r => { setTimeout(r, 200); }));
        expect(await place()).toEqual([at, []]);
        wait.now(ROWS.map(r => r.id === 5 ? { ...r, title: '貼標示' } : r));
        await expect(item(page, '貼標示')).toBeAttached();
        expect(await place()).toEqual([at, []]);
      });

      test('the items cannot be read: it says so, and keeps those it had', async ({ page }) => {
        older();
        const s = await open(page, { on: { 'GET /api/tasks/gantt': { refuse: '資料庫忙碌' } } });
        await tabOf(page, '專案看板').click();
        await expect(page.locator('.pj-pane').getByText('無法讀取資料')).toBeVisible({ timeout: 2500 });
        delete s.on['GET /api/tasks/gantt'];
        await changed(page, s);
        await expect(names(page, 'new')).toHaveText(['標示', '拆舊電池']);
        await expect(page.locator('.pj-pane').getByText('無法讀取資料')).toHaveCount(0);
        await show(page, '甘特圖');                                                        // also when it fails while the Gantt is open
        s.on['GET /api/tasks/gantt'] = { refuse: '資料庫忙碌' };
        await changed(page, s);
        await tabOf(page, '專案看板').click();
        await expect(page.locator('.pj-pane').getByText('無法讀取資料')).toBeVisible();
        await expect(names(page, 'new')).toHaveText(['標示', '拆舊電池']);
      });

      for (const tab of ['清單', '專案看板', '甘特圖']) {
        test(`the project is gone (${tab}): nothing breaks`, async ({ page }) => {
          const s = await open(page, { tab });
          const read = page.waitForResponse('**/api/tasks/projects/analysis');
          await changed(page, s, { cards: CARDS.filter(c => c.id !== 10), rows: ROWS.filter(r => r.card !== 10) });
          await (await read).finished();
          await page.evaluate(() => new Promise(r => { setTimeout(r, 300); }));
          await expect(page.locator('.pj-title h1')).toHaveText('機房搬遷');
        });
      }
    });

    test.describe('not on the board', () => {
      test('a history project: only to look at', async ({ page }) => {
        const s = await open(page, { id: 90 });
        await expect(page.locator('.pj-history')).toHaveText('歷史案件：2026-01-20 結案，超過 3 天，只能檢視，不能修改。回歷史區');
        await expect(page.locator('.pj-kicker')).toHaveText('專案 · 歷史');
        await expect(page.locator('.pj-stat')).toHaveText(['67%完成度', '+3 天相對基準線', '—下個里程碑', '0有問題的項目']);
        await expect(page.locator('.pj-actions button')).toHaveText(['任務視窗', '檢視專案卡', 'Excel 報告']);
        await expect(bell(page)).toBeHidden();
        await expect(page.locator('.pj-strip')).toBeHidden();
        await show(page, '專案看板');
        await expect(names(page, 'complete')).toHaveText(['收尾', '報廢', '拆機櫃']);
        await expect(item(page, '收尾')).toHaveAttribute('draggable', 'false');
        await expect(item(page, '拆機櫃')).toHaveAttribute('draggable', 'false');
        await expect(col(page, 'new').locator('.kb-empty')).toHaveText('—');
        await expect(page.locator('.pj-pane > .hint')).toContainText('歷史案件，只能檢視');
        await show(page, '清單');
        await expect(page.locator('.pj-row')).toHaveCount(3);
        await btn(page, '檢視專案卡').click();
        await btn(page, 'Excel 報告').click();
        expect(await did(page)).toEqual([['editor', 90], ['excel', [90, 91]]]);
        expect(s.asked).not.toContain('/api/tasks/90/watch');
      });

      test('there is no such project, or it is not for me', async ({ page }) => {
        await open(page, { id: 77, title: null, on: { 'GET /api/tasks?history=1&project=77': [] } });
        await expect(page.getByText(LOST)).toBeVisible();
      });

      test('the cards could not be read when it was opened: it says so, and comes with the next reading', async ({ page }) => {
        older();
        const s = await open(page, { id: 77, title: null, cards: [card(77, '慢的專案')], on: { 'GET /api/tasks': { refuse: '資料庫忙碌' }, 'GET /api/tasks?history=1&project=77': { refuse: '資料庫忙碌' }, 'GET /api/tasks/77/watch': { mode: 'all' } } });
        await expect(page.locator('#view').getByText('無法讀取資料')).toBeVisible({ timeout: 2500 });
        delete s.on['GET /api/tasks'];
        await changed(page, s);
        await expect(page.locator('.pj-title h1')).toHaveText('慢的專案');
      });
    });

    test.describe('on the screen', () => {
      for (const width of [1440, 390]) {
        test(`nothing sticks out at ${width}`, async ({ page }) => {
          await page.setViewportSize({ width, height: 850 });
          const long = '名稱很長的項目用來確認會換行而不是超出螢幕', word = 'averyveryverylongsinglewordwithoutanyspaces';
          await open(page, { ai: true, report: [], cards: CARDS.map(c => ({ ...c, title: c.title + long + word })), rows: ROWS.map(r => ({ ...r, title: r.title + long + word })),
            on: { 'GET /api/tasks/projects/analysis': analysis(PROJECTS.map(p => ({ ...p, title: p.title + long + word, next: { title: long + word, due: day(12) } }))) }, title: CARDS[0].title + long + word });
          for (const t of ['甘特圖', '專案看板', '清單']) { await show(page, t); await fits(page); }
        });
      }

      test('in English: nothing is left in Chinese', async ({ page }) => {
        const en = t => ({ ...t, title: 'T' + t.id }), person = { id: 2, username: 'boss', display_name: 'Boss' };
        await open(page, { lang: 'en', ai: true, report: [], title: 'T10', cards: CARDS.map(c => ({ ...en(c), owner: person, assignees: c.assignees.length ? [person] : [] })), rows: ROWS.map(r => ({ ...en(r), assignee: r.assignee && { id: 2, username: 'boss', name: 'Boss' } })),
          on: { 'GET /api/tasks/projects/analysis': analysis(PROJECTS.map(p => ({ ...en(p), next: null }))) } });
        const chinese = () => page.locator('#view').evaluate(x => {
          const out = [...x.querySelectorAll('[title], [aria-label], [placeholder], [data-tip]')].flatMap(e => [e.title, e.getAttribute('aria-label'), e.getAttribute('placeholder'), e.dataset.tip]);
          return [x.innerText, ...out].map(t => (t || '').replace('一、', '')).filter(t => /[\u4e00-\u9fff]/.test(t));     // 一、 is one of the prefixes
        });
        for (const t of ['Board', 'List']) { const b = page.locator('.pj-tab').nth(t === 'Board' ? 1 : 2); await b.click(); await expect(page.locator(FIRST[t])).toBeVisible(); expect(await chinese()).toEqual([]); }
      });
    });
  });
}

/* With the real server: the address, the Gantt, a drag on the board and the notifications. */
for (const vue of [true, false]) {
  test(`with the real server (${vue ? 'Vue' : 'before'})`, async ({ page, api, name }) => {
    const id = await api.card(name, { kind: 'project', due_at: day(20) }), a = await api.sub(id, `${name}-A`, { due_at: day(5) }), b = await api.sub(id, `${name}-B`, { parent: a, due_at: day(3), status: 'new' });
    const own = await api.card(`${name}-C`, { project_id: id });
    await startWith(page, { vue_pages: vue, prefs: { 'radar-open': false } });
    await page.goto(`/#/project/${id}`);
    await expect(page.locator('.pj-title h1')).toHaveText(name);
    await expect(page.locator('#view > .vue-page')).toHaveCount(vue ? 1 : 0);
    await expect(page.locator('.gantt-host').getByText(`${name}-A`).first()).toBeVisible();
    const bell = page.locator('.pj-watch');
    await expect(bell).toHaveAttribute('title', /預設值/);                                  // it has been read
    await bell.selectOption('off');
    await expect(page.getByText('已更新這個專案的通知設定')).toBeVisible();
    expect(await api.call('GET', `/api/tasks/${id}/watch`)).toMatchObject({ mode: 'off', default: false });
    await page.getByRole('tab', { name: '專案看板' }).click();
    const col = k => page.locator(`.pj-kb .kb-col[data-status="${k}"]`), item = t => page.locator('.pj-item', { hasText: t });
    for (const [t, k] of [[`${name}-B`, 'pending'], [`${name}-C`, 'onhold']]) {
      await item(t).dragTo(col(k), { targetPosition: { x: 26, y: 60 } });
      await expect(col(k).locator('.pj-item', { hasText: t })).toBeVisible();
    }
    expect((await api.subs(id))[b].status).toBe('pending');
    expect((await api.get(own)).status).toBe('onhold');
    await page.getByRole('tab', { name: '清單' }).click();
    await expect(page.locator('.pj-row')).toHaveCount(3);
    await page.locator('.pj-row', { hasText: `${name}-B` }).click();
    await expect(page.locator('.kb-nav [data-k="h1"]')).toBeVisible();
  });
}
