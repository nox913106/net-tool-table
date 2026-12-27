/* The board page (#/board) with cards made up here: columns, cards, dragging, people, filters, quick add, selection, layouts.
   On the page made with Vue (ui/src/pages/Board.vue) and on the one before it (board.js, which the home page still uses).
   The dates count from today. With real data, and the period tool: board.spec.js. */
const { test, expect, day, fits, startWith, onlyVue } = require('./app');

const person = (id, name, department) => ({ id, username: 'u' + id, name, display_name: name, department });
const ME = person(2, '測試主管', '工程部'), AMY = person(3, '測試甲', '工程部'), BEN = person(4, '測試乙', '業務部'), CAI = person(5, '測試丙', '財務部');
const who = { user: { ...ME, role: 'board_admin' }, auth: true, people: true, is_admin: true, board: { view: 'all', edit: 'all', team_edit: true, depts: [] }, team: [{ ...AMY, manager_id: 2 }, { ...CAI, manager_id: 2 }] };
const sub = (id, title, status, assignee, f = {}) => ({ id, title, status, assignee, due_at: null, estimate: null, spent: 0, ...f });
const subtasks = (items, f = {}) => ({ total: items.length, done: items.filter(x => x.status === 'complete').length, canceled: items.filter(x => x.status === 'canceled').length,
  spent: 0, estimate: 0, start: null, end: null, timer: null, items, below: [], mine: [], ...f });
const card = (id, title, status, f = {}) => ({ id, title, kind: 'ops', status, sort_order: id, priority: 'normal', updated_at: 'a', comments: 0, owner: ME, assignees: [], mentions: [], tags: [], images: [], files: [], departments: [],
  description: '', start_at: null, due_at: null, repeat: null, repeat_every: null, remind: null, project_id: null, blocked: null, subtasks: null, mine: true, team: false, can_edit: true, can_delete: true, ...f });
const CARDS = [
  card(1, '換機櫃', 'ongoing', { assignees: [ME], priority: 'high', due_at: day(-3), tags: ['機房'], description: '舊的三座', comments: 2, departments: ['工程部'] }),
  card(2, '盤點交換器', 'ongoing', { assignees: [AMY, BEN], due_at: day(0), tags: ['網路'], departments: ['工程部', '業務部'],
    subtasks: subtasks([sub(21, '一樓', 'complete', AMY), sub(22, '二樓', 'new', BEN, { due_at: day(1) }), sub(23, '三樓', 'canceled', null)], { spent: 90, estimate: 240, start: day(-2), end: day(1) }) }),
  card(3, '寫月報', 'new', { owner: AMY, start_at: day(2), due_at: day(5), mentions: [ME], can_edit: false, team: true, departments: ['工程部'] }),
  card(4, '機房搬遷', 'ongoing', { kind: 'project', due_at: day(30), subtasks: subtasks([sub(41, '規劃', 'ongoing', AMY)], { mine: [41] }), departments: ['工程部'] }),
  card(5, '印標籤', 'pending', { owner: BEN, assignees: [BEN], project_id: 4, tags: ['機房', '耗材'], blocked: { reason: '缺標籤紙', since: '2026-01-05 02:00:00', by: '測試乙' }, mine: false, departments: ['業務部'] }),
  card(6, '每週備份', 'recurring', { repeat: 'weekly', repeat_every: 1, due_at: day(4), remind: 0, assignees: [ME], departments: ['工程部'] }),
  card(7, '舊合約', 'complete', { due_at: day(-9), assignees: [BEN], mine: false, departments: ['業務部'] }),
];
const row = (id, on, title, status, f = {}) => ({ id, card: on, parent: null, title, status, priority: 'normal', start_at: null, due_at: null, milestone: false, deps: [], base_start: null, base_due: null, started_at: null,
  completed_at: null, estimate: null, spent: 0, win: null, assignee: null, mine_edit: true, history: false, ...f });
const ROWS = [row(21, 2, '一樓', 'complete', { due_at: day(-1) }), row(22, 2, '二樓', 'new', { due_at: day(1) }), row(23, 2, '三樓', 'canceled'), row(41, 4, '規劃', 'ongoing', { start_at: day(1), due_at: day(9) })];
const none = { overdue: 0, blocked: 0, conflict: 0, xdep: 0, window: 0, overload: 0 };
const ANALYSIS = { can_rank: true, load_hours: 40, default_hours: 4, week0: day(-2), problems: [], load: [], windows: [], projects: [{ id: 4, rank: 1, title: '機房搬遷', status: 'ongoing', priority: 'normal', start: null, due: day(30), end: null,
  base_due: day(25), slip: 5, pct: 40, items: 1, open: 1, next: { title: '到貨', due: day(3), key: 's:41' }, problems: { ...none, overdue: 2 }, problem_items: 2, attached: [] }] };
const clone = x => JSON.parse(JSON.stringify(x));
const later = () => { let now; const promise = new Promise(r => { now = r; }); return { promise, now }; };
/** as the board writes a date: with the year when it is not this one */
const md = n => { const [y, m, d] = day(n).split('-'); return (y === day(0).slice(0, 4) ? '' : `${y}/`) + `${+m}/${+d}`; };
const short = n => { const [, m, d] = day(n).split('-'); return `${+m}/${+d}`; };           // on a project card: never

for (const vue of [true, false]) {
  test.describe(vue ? 'Vue' : 'before', () => {
    /** What only the page made with Vue does right. */
    const older = () => onlyVue(vue, 'the board before Vue is drawn anew at every change');

    /** on: { 'POST /api/tasks/reorder': value or function, … } → { sent: other than GET, kept: what was stored for the account, cards } */
    const open = async (page, { at = '#/board', on = {}, lang, cards = CARDS, me = who, prefs = {}, settings = {}, analysis = ANALYSIS, settled = true } = {}) => {
      const s = { sent: [], kept: {}, cards: clone(cards), rows: ROWS, on, analysis };
      await startWith(page, { vue_pages: vue, lang, prefs: { 'radar-open': false, ...prefs } });
      page.on('request', q => { if (q.method() === 'PUT' && /\/api\/profile$/.test(q.url())) Object.assign(s.kept, q.postDataJSON().values); });
      if (Object.keys(settings).length) await page.route('**/api/settings', async r => { const a = await r.fetch(); return r.fulfill({ response: a, json: { ...await a.json(), ...settings } }); });
      await page.route('**/api/auth/me', r => r.fulfill({ json: me }));
      await page.route('**/api/notifications', r => r.fulfill({ json: [] }));
      await page.route(u => /^\/api\/tasks(\/|$)/.test(u.pathname), async r => {
        const q = r.request(), what = `${q.method()} ${new URL(q.url()).pathname}`, body = q.method() === 'GET' ? null : q.postDataJSON();
        if (what === 'POST /api/tasks/sweep') return r.fulfill({ json: { moved: [], restored: [] } });
        if (q.method() !== 'GET') s.sent.push([what, body]);
        const plain = { 'GET /api/tasks': () => s.cards, 'GET /api/tasks/gantt': () => s.rows, 'GET /api/tasks/projects/analysis': () => s.analysis, 'GET /api/tasks/notes': () => [],
          'POST /api/tasks/reorder': () => { body.ids.forEach((id, i) => Object.assign(s.cards.find(c => c.id === id), { status: body.status, sort_order: i })); return { ok: true, created: [] }; },
          'POST /api/tasks': () => { const c = card(100 + s.cards.length, body.title, body.status, { sort_order: 100 + s.cards.length }); s.cards.push(c); return c; } };
        const got = await (what in s.on ? s.on[what] : plain[what])?.(body, s);
        return r.fulfill(got === undefined || got?.refuse ? { status: 400, json: { detail: got?.refuse || 'the test has no answer for ' + what } } : { json: got });
      });
      await page.goto('/#/favorites');
      await page.waitForFunction(() => window.TTBoard?.load && window.TTProfile);
      await expect(page.locator('#view h1')).toBeVisible();                                // the portal has begun
      if (settled) await page.evaluate(() => TTBoard.load().then(() => TTBoard.projectAnalysis()).catch(() => {}));      // else the board before Vue draws all cards again in the middle of a test
      await page.evaluate(h => { location.hash = h; }, at);
      await expect(page.locator('.board-page')).toBeVisible();
      await expect(page.locator('.vue-page')).toHaveCount(vue ? 1 : 0);                   // really that version
      return s;
    };
    const toast = (page, text) => page.locator('.toast', { hasText: text });
    const editor = page => page.locator('.modal .kb-ed');
    const col = (page, k) => page.locator(`.kb-col[data-status="${k}"]`);
    const names = (page, k) => col(page, k).locator('.kb-card-title > span:not(.kb-flag, .kb-team-tag)');
    const item = (page, title) => page.locator('.kb-card', { has: page.locator('.kb-card-title', { hasText: title }) });
    const shown = page => page.locator('.kb-card .kb-card-title > span:not(.kb-flag, .kb-team-tag)');
    const bar = page => page.locator('.kb-people-bar');
    const pill = (page, name) => bar(page).locator('.kb-person-pill', { hasText: name });
    const lane = (page, id) => page.locator(`.kb-lane[data-person="${id}"]`);
    const cell = (page, id, k) => lane(page, id).locator(`.kb-list[data-status="${k}"]`);
    const layout = (page, name) => page.locator('.board-layout').getByRole('button', { name, exact: true }).click();
    const kind = (page, name) => page.locator('.board-kind').getByRole('button', { name, exact: true });
    /** The board is read again, as every five minutes, or when a colleague has saved something. */
    const again = (page, s, f = {}) => { Object.assign(s, f); return page.evaluate(() => TTBoard.load(true).then(() => {}, () => {})); };
    const mid = async (page, x, top = 40) => {
      let b = null;
      await expect.poll(async () => { b = await x.boundingBox(); return !!b; }).toBe(true);
      return [b.x + b.width / 2, b.y + Math.min(b.height / 2, top)];
    };
    const take = async (page, x) => { await x.scrollIntoViewIfNeeded(); await page.mouse.move(...await mid(page, x)); await page.mouse.down(); };
    const over = async (page, x) => { const at = await mid(page, x, 90); await page.mouse.move(...at, { steps: 8 }); await page.mouse.move(at[0] + 2, at[1] + 2, { steps: 2 }); };
    const overCol = async (page, k) => { await over(page, col(page, k)); await expect(col(page, k)).toHaveClass(/drop-over/); };
    const drop = async page => { await page.mouse.up(); await expect(page.locator('body')).not.toHaveClass(/kb-is-dragging/); await expect(page.locator('.kb-placeholder')).toHaveCount(0); };

    // ---------------------------------------------------------------- columns
    test('columns: in their order, with counts; empty ones are folded and open with a click', async ({ page }) => {
      const s = await open(page);
      await expect(page.locator('.kb-col .kb-name strong')).toHaveText(['Recurring', 'New', 'On going', 'Pending', 'On hold', 'Complete', 'Canceled']);      // no Overdue: nothing is in it
      await expect(page.locator('.kb-col .kb-count')).toHaveText(['1', '1', '3', '1', '0', '1', '0']);
      await expect(names(page, 'ongoing')).toHaveText(['換機櫃', '盤點交換器', '機房搬遷']);
      await expect(col(page, 'onhold')).toHaveClass(/kb-col-empty/);
      await expect(col(page, 'onhold')).toHaveAttribute('title', 'On hold（暫緩）：沒有卡片，點一下展開');
      expect((await col(page, 'onhold').boundingBox()).width).toBe(52);
      await col(page, 'onhold').click();
      await expect(col(page, 'onhold').locator('.kb-empty')).toHaveText('拖曳卡片到這裡');
      await expect(col(page, 'onhold')).not.toHaveClass(/kb-col-empty/);
      await again(page, s);
      await expect(col(page, 'onhold')).not.toHaveClass(/kb-col-empty/);                 // stays open
      await col(page, 'canceled').focus();
      await page.keyboard.press('Enter');
      await expect(col(page, 'canceled').locator('.kb-empty')).toHaveText('—');
      await expect(col(page, 'canceled').locator('.kb-add')).toHaveCount(0);
      await col(page, 'onhold').getByRole('button', { name: '收合這一欄' }).click();
      await expect(col(page, 'onhold')).toHaveClass(/kb-col-empty/);
      await expect(col(page, 'canceled')).not.toHaveClass(/kb-col-empty/);
    });

    test('overdue has a column when something is in it; a column with much in it says so', async ({ page }) => {
      const many = [1, 2, 3, 4, 5, 6].map(n => card(60 + n, `工作 ${n}`, 'pending')), s = await open(page, { cards: [...CARDS, card(50, '忘了的', 'overdue', { due_at: day(-4) }), ...many] });
      await expect(col(page, 'overdue').locator('.kb-col-note')).toHaveText('過了到期日還沒結案的卡片。拖到其他欄就不會再被移回來。');
      await expect(names(page, 'overdue')).toHaveText(['忘了的']);
      await expect(col(page, 'overdue').locator('.kb-add')).toHaveCount(0);
      await expect(col(page, 'pending').locator('.kb-wip')).toHaveText('高負荷');
      await expect(col(page, 'pending').locator('.kb-wip')).toHaveAttribute('title', '7 張：高負荷（6～8）');
      await again(page, s, { cards: [...s.cards.filter(c => c.id !== 50), card(70, '工作 7', 'pending'), card(71, '工作 8', 'pending')] });
      await expect(col(page, 'pending').locator('.kb-wip')).toHaveText('超量');
      await expect(col(page, 'overdue')).toHaveCount(0);
    });

    test('hide completed and canceled: kept for the account', async ({ page }) => {
      const s = await open(page);
      const sw = page.locator('.board-tools .switch', { hasText: '隱藏完成／取消' });
      await sw.click();
      await expect(page.locator('.kb-col .kb-name strong')).toHaveText(['Recurring', 'New', 'On going', 'Pending', 'On hold']);
      await expect.poll(() => s.kept['board-hide-closed']).toBe(true);
      await sw.click();
      await expect(col(page, 'complete')).toHaveCount(1);
    });

    // ---------------------------------------------------------------- cards
    test('a card says what matters', async ({ page }) => {
      await open(page, { cards: [...CARDS, card(8, '有附件', 'new', { images: [{ id: 1, url: '/assets/app/icon-192.png' }], files: [{ id: 1, name: 'a.txt' }, { id: 2, name: 'b.txt' }], subtasks: subtasks([sub(81, '量測', 'ongoing', ME)], { timer: { title: '量測' } }), owner: AMY,
        assignees: [AMY, BEN] })] });
      const a = item(page, '換機櫃');
      await expect(a).toHaveClass(/prio-high/);
      await expect(a).toHaveClass(/is-overdue/);
      await expect(a.locator('.kb-flag')).toHaveAttribute('title', '高優先');
      await expect(a.locator('.kb-tag')).toHaveText(['#機房']);
      await expect(a.locator('.kb-card-desc')).toHaveText('舊的三座');
      await expect(a.locator('.kb-chip')).toHaveText(['逾期 3 天']);
      await expect(a.locator('.kb-meta').first()).toHaveAttribute('title', '2 則留言');
      await expect(a.locator('.kb-who')).toHaveText('測試主管');
      const b = item(page, '盤點交換器');
      await expect(b.locator('.kb-chip')).toHaveText(['今天到期', '1/2']);
      await expect(b.locator('.kb-chip-sub')).toHaveAttribute('title', `子任務 1/2 完成（50%）\n工時 1h 30m / 預估 4h\n期間 ${md(-2)} → ${md(1)}`);
      await expect(b.locator('.kb-progress-text')).toHaveText('50%');
      await expect(b.locator('.kb-who')).toHaveText('2 位負責人');
      await expect(b.locator('.avatars .avatar')).toHaveCount(2);
      await expect(b.locator('.kb-tree-toggle')).toContainText('子任務 1/3');
      const c = item(page, '寫月報');
      await expect(c).toHaveAttribute('title', '唯讀：你可以檢視與留言');
      await expect(c).toHaveAttribute('draggable', 'false');
      await expect(c.locator('.kb-team-tag')).toHaveText('下級');
      await expect(c.locator('.kb-chip')).toHaveText(['2 天後開始', `${md(5)} 到期`]);
      await expect(item(page, '每週備份').locator('.kb-chip')).toHaveCount(3);              // due, repeats, reminder
      const d = item(page, '印標籤');
      await expect(d.locator('.kb-belongs')).toHaveText('↳ 機房搬遷');
      await expect(d.locator('.kb-blocked-bar')).toContainText('缺標籤紙');
      await expect(d.locator('.kb-blocked-bar')).toHaveAttribute('title', '卡住（測試乙 標記）：缺標籤紙');
      const p = item(page, '機房搬遷').first();
      await expect(p.locator('.kb-proj-row').first()).toContainText('◇ 專案');
      await expect(p.locator('.kb-proj')).toContainText('落後 5 天');                      // comes with the analysis
      await expect(p.locator('.kb-proj')).toContainText('問題 2');
      await expect(p.locator('.kb-proj-next')).toHaveText(`◆ 到貨 ${short(3)}`);
      await expect(p.locator('.kb-proj-mine')).toHaveText('我在這個專案的工作 1 項 ›');
      const f = item(page, '有附件');
      await expect(f.locator('.kb-cover img')).toHaveCount(1);
      await expect(f.locator('.kb-chip')).toHaveText(['0/1', '計時中', '1', '2']);
      await expect(f.locator('.kb-who')).toHaveText('測試甲 與其他 1 人');
      await expect(f.locator('.kb-tree-toggle')).toContainText('子任務 0/1 · 協作 0/1');
      await expect(item(page, '舊合約')).toHaveClass(/is-closed/);
    });

    test('how a project stands comes a moment after the cards; a colour the administration gave to a tag', async ({ page }) => {
      const slow = later(), s = await open(page, { settled: false, on: { 'GET /api/tasks/projects/analysis': () => slow.promise.then(() => ANALYSIS) }, settings: { board_tag_colors: { 機房: '#123456' } } });
      const p = col(page, 'ongoing').locator('.kb-card.is-project');
      await expect(item(page, '換機櫃').locator('.kb-tag')).toHaveClass(/custom/);
      expect(await item(page, '換機櫃').locator('.kb-tag').getAttribute('style')).toContain('#123456');
      await expect(p.locator('.kb-proj-pct')).toHaveText('0%');
      await expect(p.locator('.kb-proj-next')).toHaveCount(0);
      await expect(page.locator('.board-strip')).toBeHidden();
      slow.now();
      await expect(p.locator('.kb-proj-pct')).toHaveText('40%');
      await expect(p.locator('.kb-proj-rank')).toHaveText('#1');
      await expect(page.locator('.board-strip')).toBeVisible();
      expect(s.sent).toEqual([]);
    });

    test('a click opens the card, a project its page; what is on the card does its own thing', async ({ page }) => {
      await open(page);
      await item(page, '換機櫃').locator('.kb-card-desc').click();
      await expect(editor(page)).toContainText('換機櫃');
      await page.keyboard.press('Escape');
      await expect(editor(page)).toHaveCount(0);
      await item(page, '寫月報').focus();
      await page.keyboard.press('Enter');
      await expect(editor(page)).toContainText('寫月報');
      await page.keyboard.press('Escape');
      await expect(editor(page)).toHaveCount(0);
      await item(page, '盤點交換器').locator('.kb-tree-toggle').click();                    // the task window, not the editor
      await expect(page.locator('.kb-nav')).toContainText('盤點交換器');
      await page.keyboard.press('Escape');
      await expect(page.locator('.kb-nav')).toHaveCount(0);
      await expect(editor(page)).toHaveCount(0);
      await item(page, '印標籤').locator('.kb-belongs').click();
      await expect(page).toHaveURL(/#\/project\/4$/);
      await page.evaluate(() => { location.hash = '#/board'; });
      await col(page, 'ongoing').locator('.kb-card.is-project .kb-proj').click();
      await expect(page).toHaveURL(/#\/project\/4$/);
    });

    test('the title and the summary at the top; new card', async ({ page }) => {
      await open(page);
      await expect(page.locator('#view h1')).toHaveText('待辦看板');
      await expect(page.locator('.page-meta')).toHaveText('6 張進行中的卡片 · 1 張逾期');
      await page.locator('.board-tools').getByRole('button', { name: '新增卡片' }).click();
      await expect(page.locator('.modal:not([hidden])')).toBeVisible();
    });

    // ---------------------------------------------------------------- filters
    test('whose cards: everyone, mine, my team, a department, one person', async ({ page }) => {
      const s = await open(page), sel = page.locator('.board-who');
      await expect(sel.locator('option')).toHaveText(['全部卡片', '只看我的', '我和下級（2 人）', '部門：工程部', '部門：業務部', '測試乙（業務部）', '測試主管（工程部）', '測試甲（工程部）']);
      await sel.selectOption('mine');
      await expect(shown(page)).toHaveText(['每週備份', '寫月報', '換機櫃', '盤點交換器', '機房搬遷']);
      await expect.poll(() => s.kept['board-filter']).toBe('mine');
      await sel.selectOption('team');
      await expect(shown(page)).toHaveText(['每週備份', '寫月報', '換機櫃', '盤點交換器', '機房搬遷', '舊合約']);     // also what I gave to others
      await sel.selectOption('dept:業務部');
      await expect(shown(page)).toHaveText(['盤點交換器', '印標籤', '舊合約']);
      await sel.selectOption('user:4');
      await expect(shown(page)).toHaveText(['盤點交換器', '印標籤', '舊合約']);
      await again(page, s, { cards: s.cards.filter(c => c.id !== 7) });
      await expect(shown(page)).toHaveText(['盤點交換器', '印標籤']);
      await expect(sel).toHaveValue('user:4');
    });

    test('a stored person who has no cards any more: everyone', async ({ page }) => {
      await open(page, { prefs: { 'board-filter': 'user:99' } });
      await expect(page.locator('.board-who')).toHaveValue('all');
      await expect(shown(page)).toHaveCount(7);
    });

    test('everyday cards or projects', async ({ page }) => {
      const s = await open(page);
      await kind(page, '專案').click();
      await expect(shown(page)).toHaveText(['機房搬遷']);
      await expect(kind(page, '專案')).toHaveAttribute('aria-pressed', 'true');
      await expect(kind(page, '全部')).toHaveAttribute('aria-pressed', 'false');
      await expect.poll(() => s.kept['board-kind']).toBe('project');
      await kind(page, '一般').click();
      await expect(shown(page)).toHaveCount(6);
    });

    test('a tag: its cards only, until it is cleared', async ({ page }) => {
      const s = await open(page), tags = page.locator('.kb-tagbar');
      await expect(tags).toHaveCount(0);
      await item(page, '換機櫃').locator('.kb-tag').click();
      await expect(shown(page)).toHaveText(['換機櫃', '印標籤']);
      await expect(editor(page)).toHaveCount(0);
      await expect(tags).toContainText('#機房');
      await expect(tags).toContainText('2 張卡片');
      await expect.poll(() => s.kept['kb-tag']).toBe('機房');
      await expect(item(page, '換機櫃').locator('.kb-tag')).toHaveClass(/\bon\b/);
      await tags.getByRole('button', { name: '清除' }).click();
      await expect(tags).toHaveCount(0);
      await expect(shown(page)).toHaveCount(7);
      await item(page, '盤點交換器').locator('.kb-tag').click();
      await item(page, '盤點交換器').locator('.kb-tag').click();                            // the same again: off
      await expect(shown(page)).toHaveCount(7);
    });

    test('a link from the war room says what is shown, and stores none of it', async ({ page }) => {
      const s = await open(page, { at: '#/board?user=4&kind=ops', prefs: { 'board-filter': 'mine', 'board-kind': 'project' } }), from = page.locator('.board-from');
      await expect(from).toContainText('戰情室');
      await expect(from).toContainText('人員：測試乙 · 一般維運');
      await expect(shown(page)).toHaveText(['盤點交換器', '印標籤', '舊合約']);
      await expect(page.locator('.board-who')).toHaveValue('user:4');
      await from.getByRole('link', { name: '顯示全部卡片' }).click();
      await expect(from).toBeHidden();
      await expect(shown(page)).toHaveText(['機房搬遷']);                                    // as it was before
      expect(s.kept).not.toHaveProperty('board-filter');
      await page.evaluate(() => { location.hash = '#/board?dept=%E6%A5%AD%E5%8B%99%E9%83%A8'; });
      await expect(from).toContainText('部門：業務部');
      await expect(shown(page)).toHaveText(['盤點交換器', '印標籤', '舊合約']);
    });

    test('a link to a column: it is open and in sight, the closed ones too', async ({ page }) => {
      await page.setViewportSize({ width: 700, height: 800 });
      await open(page, { at: '#/board?status=canceled', prefs: { 'board-hide-closed': true } });
      await expect(page.locator('.board-from')).toContainText('狀態：取消');
      await expect(col(page, 'canceled')).not.toHaveClass(/kb-col-empty/);
      await expect(col(page, 'canceled')).toBeInViewport({ ratio: 0.5 });
    });

    // ---------------------------------------------------------------- people
    test('one person: what they lead and what they are part of', async ({ page }) => {
      const s = await open(page);
      await expect(bar(page).locator('.kb-person-pill')).toHaveCount(4);
      await expect(bar(page).locator('.kb-pp-name')).toHaveText(['測試主管（我）', '測試丙', '測試甲', '測試乙']);
      await expect(bar(page).locator('.kb-pp-label')).toHaveText('點人員專注（下級 2 人）：');
      await expect(pill(page, '測試丙').locator('.kb-pp-zero')).toHaveText('0');
      await expect(pill(page, '測試乙')).toHaveAttribute('title', '測試乙：新建 1、待確認 1、完成 1（主責、子任務、協作都算）');
      await expect(pill(page, '測試乙').locator('.kb-pp-blocked')).toHaveText('⛔1');
      await pill(page, '測試乙').click();
      await expect(shown(page)).toHaveText(['盤點交換器', '印標籤', '舊合約']);
      await expect(pill(page, '測試乙')).toHaveClass(/\bon\b/);
      await expect(pill(page, '測試甲')).toHaveClass(/\boff\b/);
      await expect(item(page, '盤點交換器').locator('.kb-part-head')).toHaveText('協作主責：測試甲');
      await expect(item(page, '盤點交換器').locator('.kb-part-note')).toHaveText('測試乙 在這個任務：子任務「二樓」');
      await expect(item(page, '印標籤').locator('.kb-part-head')).toHaveCount(0);
      await expect(col(page, 'new')).toHaveClass(/kb-col-empty/);
      await again(page, s);
      await expect(pill(page, '測試乙')).toHaveClass(/\bon\b/);
      await page.keyboard.press('Escape');
      await expect(shown(page)).toHaveCount(7);
      await expect(pill(page, '測試乙')).not.toHaveClass(/\bon\b/);
      await pill(page, '測試甲').click();
      await bar(page).getByRole('button', { name: '取消專注（Esc）' }).click();
      await expect(shown(page)).toHaveCount(7);
      await pill(page, '測試甲').click();
      await pill(page, '測試甲').click();                                                   // the same again: off
      await expect(shown(page)).toHaveCount(7);
    });

    test('one person, and then none of their cards are left: everyone', async ({ page }) => {
      const s = await open(page);
      await pill(page, '測試乙').click();
      await again(page, s, { cards: s.cards.filter(c => ![2, 5, 7].includes(c.id)) });
      await expect(pill(page, '測試乙')).toHaveCount(0);
      await expect(bar(page).getByRole('button', { name: '取消專注（Esc）' })).toHaveCount(0);
      await again(page, s);                                                                  // the old board shows them from the next change on
      await expect(shown(page)).toHaveText(['每週備份', '寫月報', '換機櫃', '機房搬遷']);
    });

    test('by person: a row for me, for everyone below me and for whoever leads a card', async ({ page }) => {
      const s = await open(page, { cards: [...CARDS, card(9, '沒人的', 'new', { owner: null })] });
      await layout(page, '依人員');
      await expect.poll(() => s.kept['board-layout']).toBe('lanes');
      await expect(bar(page)).toBeHidden();
      await expect(page.locator('.kb-lane-name strong')).toHaveText(['測試主管（我）', '測試丙', '測試甲', '測試乙', '未指派']);
      await expect(lane(page, 2).locator('.kb-lane-stats')).toHaveText('3 進行1 逾期');
      await expect(lane(page, 2)).toHaveClass(/has-late/);
      await expect(lane(page, 3).locator('small')).toHaveText('工程部 · 下級');
      await expect(cell(page, 2, 'ongoing').locator('.kb-card')).toHaveCount(2);
      await expect(cell(page, 3, 'ongoing').locator('.kb-card')).toHaveCount(1);
      await expect(page.locator('.kb-lane-head .kb-count')).toHaveText(['1', '2', '3', '1', '0', '1', '0']);
      await expect(lane(page, 'none').getByRole('button', { name: '新增' })).toHaveCount(0);
      await lane(page, 4).getByRole('button', { name: '新增' }).click();
      await expect(page.locator('.modal:not([hidden])')).toContainText('測試乙');              // already the assignee
      await page.keyboard.press('Escape');
      await page.locator('.board-who').selectOption('user:4');
      await expect(page.locator('.kb-lane-name strong')).toHaveText(['測試乙']);
      await layout(page, '看板');
      await expect(bar(page)).toBeVisible();
      await expect(col(page, 'ongoing')).toBeVisible();
    });

    test('dropped among the cards of one tag: the others of the column keep their places', async ({ page }) => {
      const s = await open(page, { cards: [card(1, '甲', 'ongoing', { tags: ['機房'] }), card(2, '藏一', 'ongoing'), card(3, '乙', 'ongoing', { tags: ['機房'] }), card(4, '藏二', 'ongoing'), card(5, '丙', 'new', { tags: ['機房'] }),
        card(6, '藏三', 'pending'), card(7, '藏四', 'pending')] });
      const clear = page.locator('.kb-tagbar').getByRole('button', { name: '清除' }), order = () => s.sent.at(-1)[1];
      const put = async (what, k, onto = null) => {                                         // above that card, or at the end
        await take(page, item(page, what));
        await overCol(page, k);
        await expect(async () => {
          const b = onto && await item(page, onto).boundingBox(), c = await col(page, k).locator('.kb-list').boundingBox();
          await page.mouse.move(c.x + c.width / 2, onto ? b.y + 3 : c.y + c.height - 3, { steps: 2 });
          const place = onto ? item(page, onto).locator('xpath=preceding-sibling::*[1]') : col(page, k).locator('.kb-list > :not([hidden])').last();
          await expect(place).toHaveClass(/kb-placeholder/, { timeout: 300 });
        }).toPass();
        await drop(page);
      };
      await item(page, '甲').locator('.kb-tag').click();
      await expect(shown(page)).toHaveText(['丙', '甲', '乙']);
      await put('丙', 'ongoing', '乙');
      await expect(names(page, 'ongoing')).toHaveText(['甲', '丙', '乙']);
      expect(order()).toEqual({ status: 'ongoing', ids: [1, 2, 5, 3, 4], moved: 5 });
      await put('甲', 'ongoing');                                                            // the last of those shown, not of the column
      await expect(names(page, 'ongoing')).toHaveText(['丙', '乙', '甲']);
      expect(order()).toEqual({ status: 'ongoing', ids: [2, 5, 3, 1, 4], moved: 1 });
      await put('乙', 'pending');                                                            // nothing is shown there
      expect(order()).toEqual({ status: 'pending', ids: [6, 7, 3], moved: 3 });
      expect(s.sent).toHaveLength(3);
      await put('丙', 'ongoing', '甲');                                                      // where it is: nothing changes
      await expect(names(page, 'ongoing')).toHaveText(['丙', '甲']);
      expect(s.sent).toHaveLength(3);
      await clear.click();
      await expect(names(page, 'ongoing')).toHaveText(['藏一', '丙', '甲', '藏二']);
      await expect(names(page, 'pending')).toHaveText(['藏三', '藏四', '乙']);
    });

    test('the numbers of the column come back from the server: another card may stand in between', async ({ page }) => {
      const s = await open(page, { on: { 'POST /api/tasks/reorder': (b, s) => { const n = [[5, 3], [2, 4], [4, 5], [1, 9]]; s.cards.forEach(c => { c.sort_order = new Map(n).get(c.id) ?? c.sort_order; }); Object.assign(s.cards[4], { status: 'ongoing' }); return { created: [], order: n }; } } });
      await take(page, item(page, '印標籤'));
      await overCol(page, 'ongoing');
      await drop(page);
      await expect(names(page, 'ongoing')).toHaveText(['印標籤', '盤點交換器', '機房搬遷', '換機櫃']);
      expect(s.sent).toHaveLength(1);
    });

    test('two cards dropped in two columns, one right after the other: both columns get their numbers', async ({ page }) => {
      const answer = {}, wait = { ongoing: later(), new: later() };
      const s = await open(page, { cards: CARDS.filter(c => c.id !== 7), on: { 'POST /api/tasks/reorder': async b => { await wait[b.status].promise; return { created: [], order: answer[b.status] }; } } });
      answer.ongoing = [[2, 1], [4, 2], [5, 3], [1, 8]];
      answer.new = [[3, 40], [6, 41]];
      await take(page, item(page, '印標籤'));
      await overCol(page, 'ongoing');
      await drop(page);
      await take(page, item(page, '每週備份'));
      await overCol(page, 'new');
      await drop(page);
      wait.new.now();
      wait.ongoing.now();
      await expect(names(page, 'ongoing')).toHaveText(['盤點交換器', '機房搬遷', '印標籤', '換機櫃']);
      expect(s.sent.map(x => x[1].moved)).toEqual([5, 6]);
    });

    test('by person: a card moves within its row, not into the row of somebody else', async ({ page }) => {
      const s = await open(page);
      await layout(page, '依人員');
      await take(page, item(page, '換機櫃'));
      await over(page, cell(page, 3, 'pending'));
      await expect(cell(page, 3, 'pending')).not.toHaveClass(/drop-over/);
      await over(page, cell(page, 2, 'pending'));
      await expect(cell(page, 2, 'pending')).toHaveClass(/drop-over/);
      await expect(cell(page, 2, 'pending').locator('.kb-placeholder')).toHaveCount(1);
      await drop(page);
      await expect(cell(page, 2, 'pending').locator('.kb-card')).toHaveCount(1);
      expect(s.sent).toEqual([['POST /api/tasks/reorder', { status: 'pending', ids: [5, 1], moved: 1 }]]);
      await take(page, item(page, '換機櫃'));
      await over(page, cell(page, 4, 'complete'));
      await drop(page);
      await expect(cell(page, 2, 'pending').locator('.kb-card')).toHaveCount(1);
      expect(s.sent).toHaveLength(1);
    });

    // ---------------------------------------------------------------- dragging
    test('dragged to another column, at the place shown', async ({ page }) => {
      await page.setViewportSize({ width: 1440, height: 1300 });                             // all of a long column in sight
      const s = await open(page);
      await take(page, item(page, '盤點交換器'));
      await overCol(page, 'pending');
      await expect(page.locator('body')).toHaveClass(/kb-is-dragging/);
      await expect(item(page, '盤點交換器')).toHaveClass(/dragging/);
      await expect(col(page, 'pending').locator('.kb-placeholder')).toHaveText('放在這裡');
      const b = await item(page, '印標籤').boundingBox();
      await page.mouse.move(b.x + b.width / 2, b.y + 4, { steps: 3 });                       // above the card that is there
      await expect(col(page, 'pending').locator('.kb-list > *').first()).toHaveClass(/kb-placeholder/);
      await drop(page);
      await expect(names(page, 'pending')).toHaveText(['盤點交換器', '印標籤']);
      expect(s.sent).toEqual([['POST /api/tasks/reorder', { status: 'pending', ids: [2, 5], moved: 2 }]]);
      await expect(page.locator('.drop-over')).toHaveCount(0);
      await take(page, item(page, '換機櫃'));                                                 // further down in its own column
      await expect(async () => {                                                             // the place shown moves the cards below it down: aimed at again until it is the last
        const c = await col(page, 'ongoing').locator('.kb-card.is-project').boundingBox();
        await page.mouse.move(c.x + c.width / 2, c.y + c.height - 6, { steps: 3 });
        await page.mouse.move(c.x + c.width / 2, c.y + c.height - 4);
        await expect(col(page, 'ongoing').locator('.kb-list > :not([hidden])').last()).toHaveClass(/kb-placeholder/, { timeout: 300 });
      }).toPass();
      await drop(page);
      await expect(names(page, 'ongoing')).toHaveText(['機房搬遷', '換機櫃']);
      expect(s.sent[1]).toEqual(['POST /api/tasks/reorder', { status: 'ongoing', ids: [4, 1], moved: 1 }]);
    });

    test('dragged: the column it leaves empty folds, an empty one opens under it', async ({ page }) => {
      const s = await open(page);
      await take(page, item(page, '印標籤'));
      await overCol(page, 'onhold');
      await expect(col(page, 'pending')).toHaveClass(/kb-col-empty/);
      await expect(col(page, 'pending').locator('.kb-count')).toHaveText('0');
      await expect(col(page, 'onhold')).not.toHaveClass(/kb-col-empty/);
      await expect(col(page, 'onhold').locator('.kb-placeholder')).toHaveCount(1);
      await overCol(page, 'ongoing');
      await expect(col(page, 'onhold')).toHaveClass(/kb-col-empty/);
      await overCol(page, 'pending');                                                        // back where it came from: open again
      await expect(col(page, 'pending')).not.toHaveClass(/kb-col-empty/);
      await overCol(page, 'onhold');
      await drop(page);
      await expect(names(page, 'onhold')).toHaveText(['印標籤']);
      await expect(col(page, 'pending')).toHaveClass(/kb-col-empty/);
      expect(s.sent).toEqual([['POST /api/tasks/reorder', { status: 'onhold', ids: [5], moved: 5 }]]);
    });

    test('dropped beside the board: everything as before', async ({ page }) => {
      const s = await open(page);
      await take(page, item(page, '印標籤'));
      await overCol(page, 'ongoing');
      await page.mouse.move(...await mid(page, page.locator('#view h1')), { steps: 6 });
      await expect(page.locator('.kb-placeholder')).toHaveCount(0);
      await drop(page);
      await expect(names(page, 'pending')).toHaveText(['印標籤']);
      await expect(col(page, 'pending')).not.toHaveClass(/kb-col-empty/);
      await expect(col(page, 'pending').locator('.kb-count')).toHaveText('1');
      await expect(item(page, '印標籤')).not.toHaveClass(/dragging/);
      expect(s.sent).toEqual([]);
    });

    test('dragged to Complete with work open below: asks first', async ({ page }) => {
      const s = await open(page), asked = [];
      let yes = false;
      page.on('dialog', d => { asked.push(d.message()); return yes ? d.accept() : d.dismiss(); });
      await take(page, item(page, '盤點交換器'));
      await overCol(page, 'complete');
      await drop(page);
      expect(asked).toEqual(['「盤點交換器」底下還有 1 個子任務沒結案，會一起改成 Complete（完成）。要繼續嗎？']);
      await expect(names(page, 'ongoing')).toHaveText(['換機櫃', '盤點交換器', '機房搬遷']);
      expect(s.sent).toEqual([]);
      yes = true;
      await take(page, item(page, '盤點交換器'));
      await overCol(page, 'complete');
      await drop(page);
      await expect(names(page, 'complete')).toHaveText(['盤點交換器', '舊合約']);
      await expect(toast(page, '「盤點交換器」完成 🎉')).toBeVisible();
    });

    test('the only card of a column, taken to Complete and then not: its column is open again', async ({ page }) => {
      const s = await open(page, { cards: CARDS.map(c => (c.id === 5 ? { ...c, subtasks: subtasks([sub(51, '剪裁', 'new', null)]) } : c)) });
      page.on('dialog', d => d.dismiss());
      await take(page, item(page, '印標籤'));
      await overCol(page, 'complete');
      await drop(page);
      await expect(names(page, 'pending')).toHaveText(['印標籤']);
      await expect(col(page, 'pending')).not.toHaveClass(/kb-col-empty/);
      await expect(col(page, 'pending').locator('.kb-count')).toHaveText('1');
      expect(s.sent).toEqual([]);
    });

    test('a move the server refuses goes back', async ({ page }) => {
      await open(page, { on: { 'POST /api/tasks/reorder': () => ({ refuse: '不可以' }) } });
      await take(page, item(page, '換機櫃'));
      await overCol(page, 'pending');
      await drop(page);
      await expect(toast(page, '不可以')).toBeVisible();
      await expect(names(page, 'ongoing')).toHaveText(['換機櫃', '盤點交換器', '機房搬遷']);
    });

    // ---------------------------------------------------------------- quick add
    test('quick add: Enter adds, Escape closes, or on to all the settings', async ({ page }) => {
      const s = await open(page), box = page.locator('.kb-quick');
      await col(page, 'pending').getByRole('button', { name: '新增卡片' }).click();
      await expect(box).toBeFocused();
      await page.keyboard.type('第一張');
      await page.keyboard.press('Enter');
      await expect(names(page, 'pending')).toHaveText(['印標籤', '第一張']);
      expect(s.sent).toEqual([['POST /api/tasks', { title: '第一張', status: 'pending' }]]);
      await page.keyboard.press('Escape');
      await expect(box).toHaveCount(0);
      await col(page, 'new').getByRole('button', { name: '新增卡片' }).click();
      await expect(box).toHaveCount(1);
      await page.keyboard.press('Escape');
      await expect(box).toHaveCount(0);
      await expect(col(page, 'new').locator('.kb-add')).toBeVisible();
      await col(page, 'new').getByRole('button', { name: '新增卡片' }).click();
      await page.keyboard.type('  要細說的 ');
      await page.getByRole('button', { name: '更多設定…' }).click();
      const ed = page.locator('.modal:not([hidden])');
      await expect(ed).toBeVisible();
      expect(await ed.evaluate(x => [...x.querySelectorAll('input, h1, h2, [contenteditable]')].some(e => (e.value || e.textContent) === '要細說的'))).toBe(true);
      await expect(box).toHaveCount(0);
      expect(s.sent).toHaveLength(1);
    });

    test('quick add: one after another', async ({ page }) => {
      older();                                                                               // it says so in the help, but the box closed after the first
      const s = await open(page), box = page.locator('.kb-quick');
      await col(page, 'pending').getByRole('button', { name: '新增卡片' }).click();
      for (const t of ['第一張', '第二張', '第三張']) {
        await expect(box).toBeFocused();
        await expect(box).toHaveValue('');
        await page.keyboard.type(t);
        await page.keyboard.press('Enter');
        await expect(names(page, 'pending').last()).toHaveText(t);
      }
      expect(s.sent.map(([, b]) => b)).toEqual(['第一張', '第二張', '第三張'].map(title => ({ title, status: 'pending' })));
      await col(page, 'new').getByRole('button', { name: '新增卡片' }).click();                // another column: the one that is empty closes
      await expect(box).toHaveCount(1);
      await expect(col(page, 'new').locator('.kb-quick')).toBeFocused();
    });

    test('quick add: left empty it closes, with something typed it stays; refused, the text is still there', async ({ page }) => {
      await open(page, { on: { 'POST /api/tasks': () => ({ refuse: '標題重複' }) } });
      const box = page.locator('.kb-quick');
      await col(page, 'new').getByRole('button', { name: '新增卡片' }).click();
      await page.locator('#view h1').click();
      await expect(box).toHaveCount(0);
      await col(page, 'new').getByRole('button', { name: '新增卡片' }).click();
      await page.keyboard.type('重複的');
      await page.locator('#view h1').click();
      await page.waitForTimeout(300);
      await expect(box).toHaveValue('重複的');
      await box.press('Enter');
      await expect(toast(page, '標題重複')).toBeVisible();
      await expect(box).toHaveValue('重複的');
      await expect(box).toBeEnabled();
    });

    test('quick add in Recurring opens the editor: it needs a rule', async ({ page }) => {
      await open(page);
      await col(page, 'recurring').getByRole('button', { name: '新增卡片' }).click();
      await expect(page.locator('.kb-quick')).toHaveCount(0);
      await expect(page.locator('.modal:not([hidden])')).toBeVisible();
    });

    // ---------------------------------------------------------------- selection
    test('selecting: cards, a whole column, everything shown', async ({ page }) => {
      const s = await open(page), n = page.locator('.kb-selbar-count'), all = col(page, 'ongoing').locator('.kb-col-select input');
      await page.locator('.board-tools').getByRole('button', { name: '選取／匯出' }).click();
      await expect(n).toHaveText('已選 0 張');
      await expect(item(page, '換機櫃')).toHaveAttribute('draggable', 'false');
      await item(page, '換機櫃').locator('.kb-select input').check();
      await expect(item(page, '換機櫃')).toHaveClass(/is-selected/);
      expect(await all.evaluate(x => [x.checked, x.indeterminate])).toEqual([false, true]);
      await item(page, '盤點交換器').locator('.kb-card-title').click();                       // anywhere on the card
      await expect(editor(page)).toHaveCount(0);
      await expect(item(page, '盤點交換器').locator('.kb-select input')).toBeChecked();
      await expect(n).toHaveText('已選 2 張');
      await col(page, 'ongoing').locator('.kb-card.is-project').focus();
      await page.keyboard.press('Space');
      await expect(n).toHaveText('已選 3 張');
      expect(await all.evaluate(x => [x.checked, x.indeterminate])).toEqual([true, false]);
      await again(page, s);
      await expect(item(page, '換機櫃').locator('.kb-select input')).toBeChecked();
      expect(await all.evaluate(x => [x.checked, x.indeterminate])).toEqual([true, false]);
      await all.click();
      await expect(n).toHaveText('已選 0 張');
      await expect(page.locator('.kb-card.is-selected')).toHaveCount(0);
      await all.click();
      await expect(n).toHaveText('已選 3 張');
      await page.locator('.kb-selbar').getByRole('button', { name: '清除選取' }).click();
      expect(await all.evaluate(x => [x.checked, x.indeterminate])).toEqual([false, false]);
      await kind(page, '專案').click();
      await page.locator('.kb-selbar').getByRole('button', { name: '全選目前顯示的' }).click();
      await expect(n).toHaveText('已選 1 張');
      await page.keyboard.press('Escape');
      await expect(page.locator('.kb-selbar')).toHaveCount(0);
      await expect(page.locator('.kb-select')).toHaveCount(0);
      await expect(col(page, 'ongoing').locator('.kb-card').first()).toHaveAttribute('draggable', 'true');
    });

    test('Ctrl and a click begin selecting with that card', async ({ page }) => {
      await open(page);
      await item(page, '印標籤').locator('.kb-card-title').click({ modifiers: ['Control'] });
      await expect(page.locator('.kb-selbar-count')).toHaveText('已選 1 張');
      await expect(item(page, '印標籤').locator('.kb-select input')).toBeChecked();
      await expect(item(page, '印標籤')).toHaveClass(/is-selected/);
      await expect(page.locator('.kb-card.is-selected')).toHaveCount(1);
      await expect(editor(page)).toHaveCount(0);
      expect(await col(page, 'pending').locator('.kb-col-select input').evaluate(x => [x.checked, x.indeterminate])).toEqual([true, false]);
    });

    test('selecting by person: the ticks are there too', async ({ page }) => {
      await open(page, { prefs: { 'board-layout': 'lanes' } });
      await page.locator('.board-tools').getByRole('button', { name: '選取／匯出' }).click();
      await item(page, '換機櫃').locator('.kb-select input').check();
      await expect(page.locator('.kb-selbar-count')).toHaveText('已選 1 張');
      await expect(item(page, '換機櫃')).toHaveClass(/is-selected/);
    });

    // ---------------------------------------------------------------- with the Gantt
    const bars = page => page.locator('.board-gantt .g-row[data-key^="t:"]');
    const keys = page => bars(page).evaluateAll(l => [...new Set(l.map(x => x.dataset.key))].sort());

    test('board and Gantt: the Gantt shows what the board shows, each points at the other', async ({ page }) => {
      await open(page);
      await layout(page, '看板＋甘特');
      await expect(page.locator('.board-page')).toHaveClass(/board-split/);
      await expect(col(page, 'ongoing')).toBeVisible();
      await expect.poll(() => keys(page)).toEqual(['t:1', 't:2', 't:3', 't:4', 't:6', 't:7']);           // 印標籤 has no date
      await kind(page, '專案').click();
      await expect.poll(() => keys(page)).toEqual(['t:4']);
      await kind(page, '全部').click();
      await pill(page, '測試乙').click();
      await expect.poll(() => keys(page)).toEqual(['t:2', 't:7']);
      await page.keyboard.press('Escape');
      await item(page, '換機櫃').locator('.kb-tag').click();
      await expect.poll(() => keys(page)).toEqual(['t:1']);
      await page.locator('.kb-tagbar').getByRole('button', { name: '清除' }).click();
      await page.locator('.board-tools .switch', { hasText: '隱藏完成／取消' }).click();
      await expect.poll(() => keys(page)).toEqual(['t:1', 't:2', 't:3', 't:4', 't:6']);
      await item(page, '換機櫃').hover();
      await expect(page.locator('.board-gantt .g-row[data-key="t:1"]').first()).toHaveClass(/is-linked/);
      await page.locator('.board-gantt .g-row[data-key="t:2"]').first().hover();
      await expect(item(page, '盤點交換器')).toHaveClass(/gantt-hot/);
      await page.locator('.board-gantt .g-row[data-key="t:2"]').first().click();
      await expect(item(page, '盤點交換器')).toHaveClass(/kb-flash/);
    });

    test('Gantt alone: the filters of the board still count while they are linked', async ({ page }) => {
      const s = await open(page), pick = page.locator('.board-tools').getByRole('button', { name: '選取／匯出' });
      await item(page, '換機櫃').locator('.kb-tag').click();
      await layout(page, '甘特圖');
      await expect.poll(() => s.kept['board-layout']).toBe('gantt');
      await expect(page.locator('.kb-col').first()).toBeHidden();
      await expect(pick).toBeHidden();
      await expect.poll(() => keys(page)).toEqual(['t:1']);
      await expect(page.locator('.kb-tagbar')).toBeVisible();
      await expect(bar(page)).toBeVisible();
      await page.locator('.kb-tagbar').getByRole('button', { name: '清除' }).click();
      await expect.poll(() => keys(page)).toHaveLength(6);
      await page.locator('.gantt-link').click();                                              // not linked: what filters the board says nothing here
      await expect(page.locator('.board-page')).toHaveClass(/board-gantt-solo/);
      await expect(bar(page)).toBeHidden();
      await page.locator('.gantt-link').click();
      await expect(page.locator('.board-page')).not.toHaveClass(/board-gantt-solo/);
      await layout(page, '看板');
      await expect(col(page, 'ongoing')).toBeVisible();
      await expect(page.locator('.board-gantt')).toBeHidden();
      await expect(pick).toBeVisible();
    });

    test('what was open and who was looked at stay when the layout changes', async ({ page }) => {
      await open(page);
      await col(page, 'onhold').click();
      await expect(col(page, 'onhold')).not.toHaveClass(/kb-col-empty/);
      await layout(page, '依人員');
      await layout(page, '看板');
      await expect(col(page, 'onhold')).not.toHaveClass(/kb-col-empty/);
      await pill(page, '測試乙').click();
      await layout(page, '甘特圖');
      await layout(page, '依人員');
      await expect(item(page, '寫月報')).toBeVisible();                                       // the rows are of everyone
      await layout(page, '看板');
      await expect(pill(page, '測試乙')).toHaveClass(/\bon\b/);
    });

    test('a period while the Gantt is linked: both follow, the cards say why', async ({ page }) => {
      await open(page, { prefs: { 'board-layout': 'split' } });
      await expect.poll(() => keys(page)).toHaveLength(6);
      await page.evaluate(([a, b]) => TTBoard.setRange({ from: a, to: b }), [day(1), day(3)]);
      await expect(shown(page)).toHaveText(['寫月報', '盤點交換器', '機房搬遷']);
      await expect(item(page, '寫月報').locator('.kb-chip-range')).toHaveText('開始');
      await expect(item(page, '盤點交換器').locator('.kb-chip-range')).toHaveText('1 項符合');
      await expect.poll(() => keys(page)).toEqual(['t:2', 't:3', 't:4']);
      await expect(page.locator('.kb-rg-li')).toHaveCount(3);
      await kind(page, '專案').click();
      await expect(page.locator('.kb-rg-li')).toHaveCount(1);                                   // the list follows the board
      await expect.poll(() => keys(page)).toEqual(['t:4']);
      await page.evaluate(() => TTBoard.setRange(null));
      await kind(page, '全部').click();
      await expect(shown(page)).toHaveCount(7);
    });

    // ---------------------------------------------------------------- around the board
    test('the strip: how the projects stand', async ({ page }) => {
      const s = await open(page), strip = page.locator('.board-strip');
      await expect(strip).toHaveText(`專案1 個進行中1 個落後（最多 5 天）1 個有問題本週里程碑：到貨 ${day(3).slice(5).replace('-', '/')}`);
      await expect(strip.getByRole('link', { name: /到貨/ })).toHaveAttribute('href', '#/project/4');
      await again(page, s, { analysis: { ...ANALYSIS, projects: [{ ...ANALYSIS.projects[0], slip: -1, problem_items: 0, next: null }] } });
      await expect(strip).toHaveText('專案1 個進行中');
      await again(page, s, { analysis: { ...ANALYSIS, projects: [] } });
      await expect(strip).toBeHidden();
    });

    test('a board for one: nobody to choose, no rows by person', async ({ page }) => {
      await open(page, { me: { user: { id: null, username: 'local' }, auth: false, people: false, is_admin: true, board: { view: 'all', edit: 'all', depts: [] } } });
      await expect(page.locator('.board-who')).toHaveCount(0);
      await expect(page.locator('.board-layout button')).toHaveText(['看板', '甘特圖', '看板＋甘特']);
      await expect(bar(page)).toHaveCount(0);
      await expect(shown(page)).toHaveCount(7);
      await expect(item(page, '換機櫃').locator('.kb-people')).toHaveCount(0);
    });

    test('in English; on a phone nothing sticks out', async ({ page }) => {
      await open(page, { lang: 'en' });
      await expect(page.locator('.board-layout button')).toHaveText(['Board', 'By person', 'Gantt', 'Board + Gantt']);
      await expect(col(page, 'ongoing').locator('.kb-zh')).toHaveText('');
      await expect(item(page, '換機櫃').locator('.kb-chip')).toHaveText(['3d overdue']);
      for (const width of [1100, 390]) {
        await page.setViewportSize({ width, height: 844 });
        for (const l of ['By person', 'Gantt', 'Board + Gantt', 'Board']) { await layout(page, l); await fits(page); }
      }
    });

    test('left and opened again: the cards are there at once, and nothing of the board stays behind', async ({ page }) => {
      const s = await open(page);
      await pill(page, '測試乙').click();
      await page.evaluate(() => { location.hash = '#/history'; });
      await expect(page.locator('.board-page')).toHaveCount(0);
      await page.keyboard.press('Escape');
      await again(page, s);
      await page.evaluate(() => { location.hash = '#/board'; });
      await expect(shown(page)).toHaveCount(7);
      await expect(page.locator('.kb-people-bar')).toHaveCount(1);
    });

    // ---------------------------------------------------------------- the board is read again meanwhile
    test('read again: what is being typed stays', async ({ page }) => {
      older();
      const s = await open(page), box = page.locator('.kb-quick');
      await col(page, 'new').getByRole('button', { name: '新增卡片' }).click();
      await page.keyboard.type('還沒打完');
      await again(page, s, { cards: [...s.cards, card(90, '別人加的', 'new')] });
      await expect(names(page, 'new')).toHaveText(['寫月報', '別人加的']);
      await expect(box).toHaveValue('還沒打完');
      await expect(box).toBeFocused();
      await page.keyboard.type('，好了');
      await page.keyboard.press('Enter');
      await expect(names(page, 'new')).toHaveText(['寫月報', '別人加的', '還沒打完，好了']);
    });

    test('read again: columns stay where they were scrolled to, and the board too', async ({ page }) => {
      older();
      await page.setViewportSize({ width: 800, height: 700 });
      const s = await open(page, { cards: [...CARDS, ...Array.from({ length: 20 }, (_, i) => card(200 + i, `工作 ${i}`, 'ongoing')), card(300, '取消的', 'canceled')] });
      const list = col(page, 'ongoing').locator('.kb-list'), board = page.locator('.kb');
      await list.evaluate(x => { x.scrollTop = 600; });
      await board.evaluate(x => { x.scrollLeft = 300; });
      const was = await board.evaluate(x => x.scrollLeft);
      await again(page, s, { cards: [...s.cards, card(301, '別人加的', 'ongoing')] });
      await expect(names(page, 'ongoing').last()).toHaveText('別人加的');
      expect(await list.evaluate(x => x.scrollTop)).toBe(600);
      expect(await board.evaluate(x => x.scrollLeft)).toBe(was);
    });

    test('read again: the keyboard stays on the card, on the person, on the folded column', async ({ page }) => {
      older();
      const s = await open(page);
      await item(page, '印標籤').focus();
      await again(page, s, { cards: s.cards.map(c => (c.id === 5 ? { ...c, status: 'ongoing' } : c)) });
      await expect(names(page, 'ongoing').last()).toHaveText('印標籤');
      await expect(item(page, '印標籤')).toBeFocused();                                       // also when it is in another column now
      await pill(page, '測試甲').focus();
      await page.keyboard.press('Enter');
      await expect(pill(page, '測試甲')).toHaveClass(/\bon\b/);
      await expect(pill(page, '測試甲')).toBeFocused();
      await page.keyboard.press('Enter');
      await col(page, 'onhold').focus();
      await again(page, s);
      await expect(col(page, 'onhold')).toBeFocused();
    });

    test('let go right after the column has opened under it, before the pointer moves again: the card is dropped there', async ({ page }) => {
      const s = await open(page), accepts = box => box.evaluate(x => !x.dispatchEvent(new DragEvent('dragenter', { bubbles: true, cancelable: true, dataTransfer: new DataTransfer(), clientX: x.getBoundingClientRect().left + 5 })));      // all the browser goes by then
      await take(page, item(page, '印標籤'));
      await overCol(page, 'onhold');
      expect(await accepts(col(page, 'onhold').locator('.kb-placeholder'))).toBe(true);
      await drop(page);
      await expect(names(page, 'onhold')).toHaveText(['印標籤']);
      expect(s.sent).toHaveLength(1);
      await layout(page, '依人員');
      await take(page, item(page, '換機櫃'));
      await over(page, cell(page, 2, 'pending'));
      expect(await accepts(cell(page, 2, 'pending').locator('.kb-placeholder'))).toBe(true);
      expect(await accepts(cell(page, 4, 'pending'))).toBe(false);                           // the row of somebody else
      await drop(page);
      await expect(cell(page, 2, 'pending').locator('.kb-card')).toHaveCount(1);
    });

    test('read again while a card is dragged: it is still held, and lands where it is dropped', async ({ page }) => {
      older();
      const s = await open(page);
      await take(page, item(page, '印標籤'));
      await overCol(page, 'onhold');
      await again(page, s, { cards: [...s.cards, card(90, '別人加的', 'new')] });
      await expect(item(page, '印標籤')).toHaveClass(/dragging/);
      await expect(names(page, 'new')).toHaveText(['寫月報']);                                 // waits until the card is dropped
      await overCol(page, 'new');
      await overCol(page, 'onhold');
      expect(await col(page, 'onhold').locator('.kb-placeholder').evaluate(x => x.dispatchEvent(new DragEvent('dragenter', { bubbles: true, cancelable: true, dataTransfer: new DataTransfer(), clientX: x.getBoundingClientRect().left + 5 })))).toBe(false);     // taken: let go right now, it is dropped
      await drop(page);
      await expect(names(page, 'onhold')).toHaveText(['印標籤']);
      await expect(names(page, 'new')).toHaveText(['寫月報', '別人加的']);
      expect(s.sent).toEqual([['POST /api/tasks/reorder', { status: 'onhold', ids: [5], moved: 5 }]]);
    });

    test('the card that is dragged is deleted by somebody else: nothing is sent', async ({ page }) => {
      const s = await open(page);
      await take(page, item(page, '印標籤'));
      await overCol(page, 'new');
      await again(page, s, { cards: s.cards.filter(c => c.id !== 5) });
      await drop(page);
      await expect(item(page, '印標籤')).toHaveCount(0);
      expect(s.sent).toEqual([]);
    });

    test('a click while the board is read again still opens the card', async ({ page }) => {
      older();
      const s = await open(page);
      const [x, y] = await mid(page, item(page, '換機櫃').locator('.kb-card-title'));
      await page.mouse.move(x, y);
      await page.mouse.down();
      await again(page, s);
      await page.mouse.up();
      await expect(editor(page)).toContainText('換機櫃');
    });

    test('the board cannot be read: it says so, and shows it once it can', async ({ page }) => {
      older();
      const s = await open(page, { on: { 'GET /api/tasks': () => ({ refuse: '讀不到' }) } });
      await expect(page.locator('.board-page')).toContainText('無法讀取資料');
      s.on = {};
      await again(page, s);
      await expect(shown(page)).toHaveCount(7);
      await expect(page.locator('.board-page')).not.toContainText('無法讀取資料');
      s.on = { 'GET /api/tasks': () => ({ refuse: '讀不到' }) };
      await again(page, s);
      await expect(shown(page)).toHaveCount(7);                                               // what was there stays
    });
  });
}
