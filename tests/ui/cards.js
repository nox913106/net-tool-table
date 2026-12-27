/* Cards made up here, and a server that answers with them: for the tests of the board and of what belongs to it. The dates count from today. */
const { expect, day, startWith, undisturbed } = require('./app');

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
/** as the board writes a date: with the year when it is not this one */
const md = n => { const [y, m, d] = day(n).split('-'); return (y === day(0).slice(0, 4) ? '' : `${y}/`) + `${+m}/${+d}`; };
const clone = x => JSON.parse(JSON.stringify(x));

/** The server's answers to the board come from s: { cards, rows, analysis, on: { 'POST /api/tasks/reorder': value or function, … } }.
    An answer { refuse: 'why' } is an error, { raw } goes to route.fulfill as it is. What is asked other than GET is added to s.sent; what is stored for the account, to s.kept. */
async function fakeCards(page, s, { me = who, settings = {} } = {}) {
  await undisturbed(page);
  page.on('request', q => { if (q.method() === 'PUT' && /\/api\/profile$/.test(q.url())) Object.assign(s.kept, q.postDataJSON().values); });
  if (Object.keys(settings).length) await page.route('**/api/settings', async r => { const a = await r.fetch(); return r.fulfill({ response: a, json: { ...await a.json(), ...settings } }); });
  await page.route('**/api/auth/me', r => r.fulfill({ json: me }));
  await page.route('**/api/notifications', r => r.fulfill({ json: s.notes || [] }));
  await page.route('**/api/notifications/read', r => { s.sent.push(['POST /api/notifications/read', r.request().postDataJSON()]); return r.fulfill({ json: { ok: true } }); });
  await page.route(u => /^\/api\/tasks(\/|$)/.test(u.pathname), async r => {
    const q = r.request(), what = `${q.method()} ${new URL(q.url()).pathname}`;
    const body = q.method() === 'GET' ? null : /json/.test(q.headers()['content-type'] || '') ? q.postDataJSON() : q.postData();      // else a file with the fields of a form
    if (what === 'POST /api/tasks/sweep') return r.fulfill({ json: { moved: [], restored: [] } });
    if (q.method() !== 'GET') s.sent.push([what, body]);
    const plain = { 'GET /api/tasks': () => s.cards, 'GET /api/tasks/gantt': () => s.rows, 'GET /api/tasks/projects/analysis': () => s.analysis, 'GET /api/tasks/notes': () => [],
      'POST /api/tasks/reorder': () => { body.ids.forEach((id, i) => Object.assign(s.cards.find(c => c.id === id), { status: body.status, sort_order: i })); return { ok: true, created: [] }; },
      'POST /api/tasks': () => { const c = card(100 + s.cards.length, body.title, body.status, { sort_order: 100 + s.cards.length }); s.cards.push(c); return c; } };
    const got = await (what in s.on ? s.on[what] : plain[what])?.(body, s);
    if (got?.raw) return r.fulfill(got.raw);
    return r.fulfill(got === undefined || got?.refuse ? { status: 400, json: { detail: got?.refuse || 'the test has no answer for ' + what } } : { json: got });
  });
}

/** A page with such cards, by the page made with Vue or the one before it. → s, as above */
async function openCards(page, { vue, at = '#/board', on = {}, lang, cards = CARDS, rows = ROWS, notes, me = who, prefs = {}, settings = {}, analysis = ANALYSIS, settled = true } = {}) {
  const s = { sent: [], kept: {}, cards: clone(cards), rows, notes, on, analysis };
  await startWith(page, { vue_pages: vue, lang, prefs: { 'radar-open': false, ...prefs } });
  await fakeCards(page, s, { me, settings });
  await page.goto('/#/favorites');
  await page.waitForFunction(() => window.TTBoard?.load && window.TTProfile);
  await expect(page.locator('#view h1')).toBeVisible();                                // the portal has begun
  if (settled) await page.evaluate(() => TTBoard.load().then(() => TTBoard.projectAnalysis()).catch(() => {}));      // else the board before Vue draws all cards again in the middle of a test
  await page.evaluate(h => { location.hash = h; }, at);
  if (!at.startsWith('#/board')) return s;
  await expect(page.locator('.board-page')).toBeVisible();
  await expect(page.locator('#view .vue-page')).toHaveCount(vue ? 1 : 0);             // really that version
  return s;
}

module.exports = { ANALYSIS, AMY, BEN, CAI, CARDS, ME, ROWS, card, clone, fakeCards, md, none, openCards, person, row, sub, subtasks, who };
