/* 每週回顧 (#/weekly): the same tests for the page made with Vue and for the one before it.
   The week is made up here: which one the server opens with depends on the day, and its lists on everything else in the database. */
const { readFileSync } = require('fs');
const { test, expect, fits, startWith, openBoard, onlyVue, undisturbed } = require('./app');
const { later, toast } = require('./admin');

const W51 = { no: 51, year: 2026, from: '2026-12-14', to: '2026-12-20', next_no: 52, next_from: '2026-12-21', next_to: '2026-12-27', prev: '2026-12-07', current: true };
const W50 = { no: 50, year: 2026, from: '2026-12-07', to: '2026-12-13', next_no: 51, next_from: '2026-12-14', next_to: '2026-12-20', prev: '2026-11-30', current: false };

const TEXT = { planning: '規劃中', new: '新建', ongoing: '進行中', pending: '待確認', blocked: '卡住', onhold: '暫緩', complete: '完成', canceled: '取消' };
const NEXT = { start: '下週開始', due: '下週到期', span: '排程跨過下週', carry: '延續' };
/** One item as the server gives it. */
const it = (card, title, o = {}) => {
  const st = o.status || 'ongoing';
  return { card, sub: null, title, trail: '', card_title: title, theme: null, project: null, project_title: null, is_project: false, lead: 1, people: [1], status: st, status_text: TEXT[st], now: null,
    late: false, done: st === 'complete', done_on: null, due: null, due_text: '', span: '', changed: false, new: false, added: false, changes: [], created: { day: '2026-12-15', on: '12/15 建立', by: '測試主管', by_id: 1 },
    subs: 0, subs_done: 0, next: null, next_text: NEXT[o.next] || '', plan: false, hold: false, hot: [], brief: [], stuck: null, links: [], parent: null, note: null, can_comment: true, history: false, minutes: 0, ...o };
};
const LAB = { project: 10, project_title: '機房整理', card_title: '機房整理', trail: '' };
const ITEMS = {
  s1: it(10, '更換交換器', { ...LAB, sub: 1, trail: '第一期', theme: '第一期', status: 'blocked', late: true, due: '2026-12-16', due_text: '12/16', hot: ['過期 4 天', '卡住：等備品'], brief: ['過期 4 天', '卡住：等備品'], stuck: '卡住：等備品',
    next: 'carry', span: '～12/16', links: [{ key: 'NET-1', url: 'https://jira.example.com/browse/NET-1' }], note: { body: '供應商說週五到貨 <b>', by: '測試甲', day: '12/17' } }),
  t20: it(20, '辦公室網路', { changed: true, changes: ['新建 → 進行中', '工時 2.5 小時'], due: '2026-12-24', due_text: '12/24', next: 'due', span: '12/10–12/24' }),
  s3: it(10, '貼標籤', { ...LAB, sub: 3, trail: '第一期', theme: '第一期', changed: true, added: true, changes: ['本週新增的子任務', '工時 1 小時'], next: 'carry', people: [2, 1], lead: 2 }),
  s4: it(10, '拍照', { ...LAB, sub: 4, trail: '第一期', theme: '第一期', status: 'complete', changed: true, changes: ['進行中 → 完成（12/15）'], done_on: '2026-12-15' }),
  s5: it(10, '量電壓', { ...LAB, sub: 5, trail: '第一期', theme: '第一期', status: 'complete', changed: true, changes: ['進行中 → 完成（12/16）'], done_on: '2026-12-16' }),
  s6: it(10, '寫報告', { ...LAB, sub: 6, trail: '第二期', theme: '第二期', status: 'complete', changed: true, changes: ['進行中 → 完成（12/17）'], done_on: '2026-12-17', note: { body: '已寄出', by: null, day: '12/17' } }),
  s7: it(10, '清點', { ...LAB, sub: 7, theme: null, status: 'complete', changed: true, changes: ['新建 → 完成（12/18）'], done_on: '2026-12-18', can_comment: false }),
  t30: it(30, '新的盤點', { new: true, status: 'new', subs: 4, subs_done: 1, created: { day: '2026-12-16', on: '12/16 建立', by: '測試甲', by_id: 2 } }),
  t40: it(40, '備份演練', { next: 'start', span: '12/22–12/23', status: 'new' }),
  t41: it(41, '長期甲', { next: 'span', span: '12/1–1/15' }), t42: it(42, '長期乙', { next: 'span', span: '12/1–1/15' }),
  t43: it(43, '長期丙', { next: 'span', span: '12/1–1/15' }), t44: it(44, '長期丁', { next: 'span', span: '12/1–1/15' }),
  t50: it(50, '測試甲的事', { people: [2], lead: 2, changed: true, changes: ['到期日 12/15 → 12/18'], due: '2026-12-18', due_text: '12/18', history: true, can_comment: false }),
  t60: it(60, '沒有人的事', { people: [], lead: null, changed: true, changes: ['新建 → 暫緩'], status: 'onhold' }),
};
const group = (id, name, o) => ({ id, name, department: '', changed: [], new: [], next: [], plan: [], hold: [], hot: [], done: 0, ...o });
const DATA = {
  week: W51, items: ITEMS, me: 1, manager: { name: '測試經理', email: 'manager@example.com' }, log_since: null,
  people: [
    group(2, '測試甲', { department: '工程部', changed: ['t50', 's3'], next: ['s3'] }),
    group(1, '測試主管', { department: '資訊部', changed: ['s1', 's3', 's4', 's5', 's6', 's7', 't20'], new: ['t30'], next: ['s1', 's3', 't20', 't40', 't41', 't42', 't43', 't44'], hot: ['s1'], done: 4 }),
    group(null, '未指派', { changed: ['t60'] })],
  projects: [
    { ...group(10, '機房整理', { changed: ['s1', 's3', 's4', 's5', 's6', 's7'], next: ['s1', 's3'], hot: ['s1'], done: 4 }), pct: 62 },
    { ...group(null, '一般工作', { changed: ['t50', 't20', 't60'], new: ['t30'], next: ['t20', 't40', 't41', 't42', 't43', 't44'] }), pct: null }],
};
const PAST = { ...DATA, week: W50, log_since: '2026-12-09', items: { ...ITEMS, t20: { ...ITEMS.t20, now: '完成' } } };
const clone = x => JSON.parse(JSON.stringify(x));
/** The same week with a lot planned: two cards with much of theirs next week, and what is only written down so far. */
const FIRE = { card_title: '防火牆汰換' }, PLANS = ['無線基地台離線', '考慮換監控系統', '備援線路評估', '帶載測試', '教育訓練', '線路整理'];
const BUSY = clone(DATA);
Object.assign(BUSY.items, {
  t70: it(70, '防火牆汰換', { next: 'due', span: '12/1–12/26' }),
  s71: it(70, '政策匯出', { ...FIRE, sub: 71, trail: '防火牆汰換 › 移轉', theme: '移轉', status: 'new', next: 'start', span: '12/21–12/28' }),
  s72: it(70, '切換演練', { ...FIRE, sub: 72, trail: '防火牆汰換 › 上線', theme: '上線', status: 'new', next: 'start', span: '12/22–12/29' }),
  s73: it(70, '舊機下架', { ...FIRE, sub: 73, trail: '防火牆汰換 › 上線', theme: '上線', next: 'span', span: '12/1–1/15' }),
  s8: it(10, '門禁測試', { ...LAB, sub: 8, status: 'new', next: 'start', span: '12/21' }), s9: it(10, '消防檢查', { ...LAB, sub: 9, next: 'due', span: '12/1–12/23' }),
  s31: it(30, '盤點倉庫', { sub: 31, card_title: '新的盤點', trail: '新的盤點', next: 'carry', span: '未排' }),
  ...Object.fromEntries(PLANS.map((t, n) => ['p' + n, it(80 + n, t, n < 2 ? { plan: true, status: 'planning', span: '未排', subs: n, ...(n ? {} : { changes: ['進行中 → 規劃中'] }) }
    : { ...(n === 3 ? { ...LAB, card: 10, sub: 83, trail: '第二期', theme: '第二期' } : {}), hold: true, status: 'onhold', span: '12/20–3/31' })])),
});
Object.assign(BUSY.people[1], { next: ['s8', 's9', 's1', ...BUSY.people[1].next.slice(1), 's71', 's72', 't70', 's73', 's31'], plan: ['p0', 'p1'], hold: PLANS.slice(2).map((_, n) => 'p' + (n + 2)) });
Object.assign(BUSY.people[2], { plan: ['p1'] });

for (const vue of [true, false]) {
  test.describe(vue ? 'Vue' : 'before', () => {
    /** What only the page made with Vue does right. */
    const older = () => onlyVue(vue, 'the page before Vue draws everything again, or loses this');

    /** The page with this week. on: { 'GET /api/weekly': value or function(url), … }; prefs: what the account has kept; late: the answer comes later.
        → { sent: other than GET, asked: the weeks and searches asked for, on, tasks } */
    const open = async (page, data = DATA, { on = {}, prefs = {}, lang, tasks = [], late = false } = {}) => {
      const s = { sent: [], asked: [], tasks, on: { 'GET /api/weekly': data, 'GET /api/weekly/mailbook': [], ...on } };
      await startWith(page, { vue_pages: vue, lang });
      await undisturbed(page);
      await page.route('**/api/tasks', r => r.request().method() === 'GET' ? r.fulfill({ json: s.tasks }) : r.fallback());
      await page.route(/\/api\/(weekly|tasks\/\d+\/comments)/, async r => {
        const q = r.request(), url = new URL(q.url()), what = `${q.method()} ${url.pathname}`;
        if (q.method() === 'GET') s.asked.push(url.pathname.replace('/api/', '') + (url.searchParams.get('week') || url.searchParams.get('q') || '').replace(/^(?=.)/, ' ')); else s.sent.push([what, q.postDataJSON()]);
        const a = s.on[what], got = await (typeof a === 'function' ? a(url, q) : a);
        if (got?.file) return r.fulfill({ body: Buffer.from(got.file), contentType: 'application/octet-stream', headers: { 'Content-Disposition': `attachment; filename="x"; filename*=UTF-8''${encodeURIComponent(got.name)}` } });
        return r.fulfill(got === undefined || got?.refuse ? { status: 400, json: { detail: got?.refuse || 'the test has no answer for ' + what } } : { json: got });
      });
      await page.addInitScript(() => {
        window.did = { opened: [], mail: [], saved: [], copied: null };
        const click = HTMLAnchorElement.prototype.click;
        HTMLAnchorElement.prototype.click = function () { if (this.href.startsWith('mailto:')) { window.did.mail.push(this.href); return; } if (this.download) window.did.saved.push(this.download); click.call(this); };
        const put = DataTransfer.prototype.setData;
        DataTransfer.prototype.setData = function (t, v) { (window.did.copied ||= {})[t] = v; return put.call(this, t, v); };
      });
      await page.goto('/#/favorites');
      await page.waitForFunction(() => window.TTBoard?.load && window.TTProfile);
      await expect(page.locator('#view h1')).toBeVisible();                                // the portal has begun: before that, another address would be drawn twice
      await page.evaluate(p => {
        Object.entries(p).forEach(([k, v]) => TT.store.set(k, v));
        TTBoard.openTaskWindow = (c, sub) => window.did.opened.push([c, sub]);
      }, prefs);
      await show(page, '#/weekly');
      await expect(page.locator('#view > .vue-page')).toHaveCount(vue ? 1 : 0);                   // really that version
      if (!late) await expect(page.locator('.wk-body')).not.toHaveText(/^(載入中…|Loading…)$/);   // the week is there: some tests read the page without waiting
      return s;
    };
    const TITLE = { '#/weekly': /每週回顧|Weekly/, '#/favorites': /我的最愛|Favorites/ };
    /** Goes to a page, and waits for it: the browser changes the page a moment after the address, and until then the keys still go to the one before. */
    const show = async (page, hash) => { await page.evaluate(h => { location.hash = h; }, hash); await expect(page.locator('#view h1')).toHaveText(TITLE[hash]); };
    const main = page => page.locator('.wk-main');
    const btn = (at, name) => at.getByRole('button', { name, exact: true });
    const row = (page, title) => page.locator('.wk-row', { has: page.locator('.wk-t > b', { hasText: title }) });
    /** Every row as "title | what | state | date". */
    const rows = page => page.locator('.wk-main .wk-row').evaluateAll(l => l.map(r => [...r.children].map(c => [...c.querySelectorAll('b, small, .wk-new, .wk-c > span, .wk-st')].map(x => x.textContent).join('/') || c.textContent).join(' | ')));
    const who = page => page.locator('.wk-who[aria-current=true] b');
    const kept = (page, key) => page.evaluate(k => TT.store.get(k, null), key);
    const box = page => page.locator('.wk-in input');
    const dialog = page => page.locator('.modal:not([hidden]) [role=dialog]');
    const field = (page, name) => dialog(page).locator('.field', { hasText: name }).locator('input, textarea').first();
    const chips = (page, name) => dialog(page).locator('.field', { hasText: name }).locator('.wk-to-name');

    test.describe('the lists', () => {
      test('people: my own first, with the numbers of each', async ({ page }) => {
        const s = await open(page);
        await expect(page.locator('.wk-who b')).toHaveText(['測試主管', '測試甲', '未指派']);
        await expect(page.locator('.wk-who small')).toHaveText(['異動 7・完成 4・新建 1・下週 8', '異動 2・完成 0・新建 0・下週 1', '異動 1・完成 0・新建 0・下週 0']);
        await expect(page.locator('.wk-hot')).toHaveText(['1 項討論', '', '']);
        await expect(who(page)).toHaveText('測試主管');
        await expect(page.locator('.wk-week')).toHaveText('W5112/14 – 12/20');
        await expect(main(page).locator('h2')).toHaveText('測試主管');
        await expect(main(page).locator('.wk-h')).toContainText('1 / 3');
        await expect(main(page).locator('.wk-h')).not.toContainText('狀態為該週結束時');
        expect(s.asked.filter(x => x.startsWith('weekly'))).toEqual(['weekly']);
      });

      test('the sections: what is in them, and what is said about it', async ({ page }) => {
        await open(page);
        await expect(page.locator('.wk-sec')).toHaveText(['要討論的過期、卡住或一再延期', '本週異動', '本週新建', '下週預計12/21 – 12/27　另有 2 項延續，上面已列出']);
        expect(await rows(page)).toEqual([
          '更換交換器/機房整理 › 第一期 | 過期 4 天/卡住：等備品 | 卡住 | 12/16',
          '貼標籤/新/機房整理 › 第一期　協作 | 工時 1 小時 | 進行中 | —',
          '完成 4 項/機房整理 | 第一期 2、第二期 1、其他 1 | 展開',
          '辦公室網路 | 新建 → 進行中/工時 2.5 小時 | 進行中 | 12/24',
          '新的盤點 | 12/16 建立（測試甲）/含 4 項子任務，完成 1 項 | 新建 | —',
          '辦公室網路 | 下週到期 | 進行中 | 12/10–12/24', '備份演練 | 下週開始 | 新建 | 12/22–12/23',
          '排程跨過下週 4 項 | 長期甲、長期乙、長期丙、長期丁 | 展開']);
        await expect(page.locator('.wk-row .wk-d.wk-late')).toHaveText(['12/16']);
      });

      test('one line for many: a click shows them, all of them with one button, and they stay so', async ({ page }) => {
        await open(page);
        await btn(page, /完成 4 項/).click();
        await expect(page.locator('.wk-theme')).toHaveText(['第一期', '第二期', '其他']);
        await expect(page.locator('.wk-folded .wk-t > b')).toHaveText(['拍照', '量電壓', '寫報告', '清點']);
        await expect(btn(page, /完成 4 項/)).toHaveAttribute('aria-expanded', 'true');
        await expect(btn(page, /完成 4 項/)).toContainText('收合');
        await btn(page, '全部展開').click();
        await expect(page.locator('.wk-folded')).toHaveCount(2);
        await expect(page.locator('.wk-folded').last().locator('.wk-t > b')).toHaveText(['長期甲', '長期乙', '長期丙', '長期丁']);
        await btn(page, '全部收合').click();
        await expect(page.locator('.wk-folded')).toHaveCount(0);
        await btn(page, /排程跨過下週 4 項/).click();
        await show(page, '#/favorites');
        await show(page, '#/weekly');
        await expect(page.locator('.wk-folded')).toHaveCount(1);
        await page.locator('.wk-who', { hasText: '測試甲' }).click();                       // another person's are their own
        await expect(page.locator('.wk-folded')).toHaveCount(0);
        await expect(btn(page, '全部展開')).toHaveCount(0);
      });

      test('next week: one line per card, however many of its subtasks are in it', async ({ page }) => {
        await open(page, BUSY);
        await expect(page.locator('.wk-sec', { hasText: '下週預計' })).toHaveText('下週預計12/21 – 12/27　另有 3 項延續，上面已列出');      // one of them counted in 新的盤點
        const next = (await rows(page)).slice(5);
        expect(next.slice(0, -2)).toEqual([
          '機房整理 | 下週開始 1 項、下週到期 1 項 | 展開',
          '辦公室網路 | 下週到期 | 進行中 | 12/10–12/24', '備份演練 | 下週開始 | 新建 | 12/22–12/23',
          '防火牆汰換 | 下週到期；子任務：下週開始 2 項、排程跨過下週 1 項 | 展開',
          '排程跨過下週 4 項 | 長期甲、長期乙、長期丙、長期丁 | 展開']);
        await btn(page, /防火牆汰換/).click();
        await expect(page.locator('.wk-theme')).toHaveText(['移轉', '上線']);
        expect(await page.locator('.wk-folded .wk-row').evaluateAll(l => l.map(x => [...x.children].map(c => c.textContent).join(' | ')))).toEqual([
          '防火牆汰換 | 下週到期 | 進行中 | 12/1–12/26', '政策匯出 | 下週開始 | 新建 | 12/21–12/28', '切換演練 | 下週開始 | 新建 | 12/22–12/29', '舊機下架 | 排程跨過下週 | 進行中 | 12/1–1/15']);
        await btn(page, /防火牆汰換.*收合/).click();
        await btn(page, /機房整理.*下週開始/).click();
        await expect(page.locator('.wk-theme')).toHaveCount(0);                                            // nothing to tell apart
        await expect(page.locator('.wk-folded .wk-t > b')).toHaveText(['門禁測試', '消防檢查']);
        await row(page, '門禁測試').click();
        await btn(page.locator('.wk-more'), '開啟任務').click();
        expect(await page.evaluate(() => window.did.opened)).toEqual([[10, 8]]);
      });

      test('what is planned and what is on hold: a line each at the very end, counted nowhere else', async ({ page }) => {
        await open(page, BUSY);
        const list = page.locator('.wk-main .wk-row');
        await expect(page.locator('.wk-who small').first()).toHaveText('異動 7・完成 4・新建 1・下週 15');
        expect((await page.locator('.wk-sec').allTextContents()).slice(-2)).toEqual(['規劃中狀態是「規劃中」的項目；不算進新建與下週', '暫緩這週新建或排在下週、但先暫緩的項目']);
        expect((await rows(page)).slice(-2)).toEqual(['規劃中 2 項 | 無線基地台離線、考慮換監控系統 | 展開', '暫緩 4 項 | 備援線路評估、帶載測試、教育訓練、' + PLANS[5] + ' | 展開']);
        await list.last().click();
        await list.nth(-5 - 1).click();
        expect((await rows(page)).slice(-7, -1)).toEqual([
          '無線基地台離線 | 進行中 → 規劃中 | 規劃中 | 未排', '考慮換監控系統 | 12/15 建立/含 1 項子任務 | 規劃中 | 未排', '暫緩 4 項 | 備援線路評估、帶載測試、教育訓練、' + PLANS[5] + ' | 收合', '備援線路評估 | 12/15 建立 | 暫緩 | 12/20–3/31',
          '帶載測試/機房整理 › 第二期 | 12/15 建立 | 暫緩 | 12/20–3/31', '教育訓練 | 12/15 建立 | 暫緩 | 12/20–3/31']);
        await btn(page, '全部展開').click();
        await expect(page.locator('.wk-folded')).toHaveCount(6);
        await btn(page, '全部收合').click();
        await expect(page.locator('.wk-folded')).toHaveCount(0);
        await btn(page, '只看要討論的').click();
        await expect(page.locator('.wk-sec')).toHaveText(['要討論的過期、卡住或一再延期']);
        await btn(page, '只看要討論的').click();
        await page.locator('.wk-who', { hasText: '未指派' }).click();
        await expect(page.locator('.wk-sec').last()).toContainText('規劃中');
        expect((await rows(page)).at(-1)).toBe('考慮換監控系統 | 12/15 建立/含 1 項子任務 | 規劃中 | 未排');                      // one alone needs no line for many
      });

      test('only carried over: said in one line', async ({ page }) => {
        await open(page, DATA);
        await page.locator('.wk-who', { hasText: '測試甲' }).click();
        await expect(page.locator('.wk-sec')).toHaveText(['本週異動', '下週預計另有 1 項延續，上面已列出']);
        expect(await rows(page)).toEqual(['測試甲的事 | 到期日 12/15 → 12/18 | 進行中 | 12/18', '貼標籤/新/機房整理 › 第一期 | 工時 1 小時 | 進行中 | —']);
      });

      test('projects: with the part that is done, and who works on it; the choice is kept', async ({ page }) => {
        await open(page);
        await btn(page, '依專案').click();
        await expect(btn(page, '依專案')).toHaveAttribute('aria-pressed', 'true');
        await expect(page.locator('.wk-who b')).toHaveText(['機房整理', '一般工作']);
        await expect(main(page).locator('.wk-h')).toContainText('完成 62%');
        expect((await rows(page)).slice(0, 2)).toEqual(['更換交換器/第一期　測試主管 | 過期 4 天/卡住：等備品 | 卡住 | 12/16', '貼標籤/新/第一期　測試甲、測試主管 | 工時 1 小時 | 進行中 | —']);
        await btn(page, '討論完，下一個 →').click();
        await expect(who(page)).toHaveText('一般工作');
        await expect(main(page).locator('.wk-h')).not.toContainText('%');
        await expect(btn(page, '← 上一個')).toBeEnabled();
        expect(await kept(page, 'weekly-by')).toBe('projects');
        await show(page, '#/favorites');
        await show(page, '#/weekly');
        await expect(who(page)).toHaveText('一般工作');
      });

      test('one department, and only what is to be talked about', async ({ page }) => {
        await open(page);
        const dept = page.getByLabel('部門');
        expect(await dept.locator('option').allTextContents()).toEqual(['所有部門', '工程部', '資訊部']);
        await dept.selectOption('工程部');
        await expect(page.locator('.wk-who b')).toHaveText(['測試甲']);
        await expect(who(page)).toHaveText('測試甲');
        await btn(page, '只看要討論的').click();
        await expect(page.locator('.wk-none')).toHaveText('沒有過期、卡住或一再延期的項目。');
        await expect(page.locator('.wk-row')).toHaveCount(0);
        await dept.selectOption('');
        await expect(page.locator('.wk-who b')).toHaveText(['測試主管', '測試甲', '未指派']);
        await page.locator('.wk-who').first().click();
        await expect(page.locator('.wk-sec')).toHaveText(['要討論的過期、卡住或一再延期']);
        await expect(btn(page, '全部展開')).toHaveCount(0);
        await btn(page, '只看要討論的').click();
        await expect(page.locator('.wk-sec')).toHaveCount(4);
        await btn(page, '依專案').click();
        await expect(dept).toHaveCount(0);
      });

      test('a department that is not in the week any more is not kept', async ({ page }) => {
        const s = await open(page);
        await page.getByLabel('部門').selectOption('工程部');
        s.on['GET /api/weekly'] = { ...PAST, people: [PAST.people[1], { ...PAST.people[2], department: '業務部' }] };
        await btn(page, '上一週').click();
        await expect(page.locator('.wk-who b')).toHaveText(['測試主管', '未指派']);
        await expect(page.getByLabel('部門')).toHaveValue('');
      });

      test('nobody signed in (the standalone copy), and a week with nothing in it', async ({ page }) => {
        const s = await open(page, { ...DATA, me: null, manager: null });
        await expect(page.locator('.wk-who b')).toHaveText(['測試甲', '測試主管', '未指派']);
        await page.locator('.wk-who').nth(1).click();
        await btn(page, '寄出我的週報').click();                                             // the one that is shown
        await expect(field(page, '主旨')).toHaveValue('Weekly Output W51 - 測試主管 工作進度');
        await expect(chips(page, '副本')).toHaveCount(0);
        await btn(dialog(page), '關閉').click();
        s.on['GET /api/weekly'] = { ...PAST, items: {}, people: [], projects: [], log_since: null };
        await btn(page, '上一週').click();
        await expect(page.locator('.wk-none')).toHaveText('這一週沒有項目。');
        await expect(btn(page, '下載 Excel')).toBeDisabled();
        await expect(page.getByRole('button', { name: /寄出我的週報|這一週沒有與你有關的項目/ })).toBeDisabled();
      });
    });

    test.describe('through the weeks and the people', () => {
      test('another week is asked for, and is still there after coming back', async ({ page }) => {
        const s = await open(page, DATA, { on: { 'GET /api/weekly': url => url.searchParams.get('week') === '2026-12-07' ? PAST : DATA } });
        await expect(btn(page, '下一週')).toBeDisabled();
        await btn(page, '上一週').click();
        await expect(page.locator('.wk-week')).toHaveText('W5012/7 – 12/13');
        await expect(main(page).locator('.wk-h')).toContainText('狀態為該週結束時');
        await expect(page.locator('.wk-warn')).toHaveText('活動紀錄從 2026/12/09 才開始，這一週的異動可能不完整。');
        await expect(row(page, '辦公室網路').first().locator('.wk-s small')).toHaveText('現在：完成');
        await show(page, '#/favorites');
        await show(page, '#/weekly');
        await expect(page.locator('.wk-week')).toHaveText('W5012/7 – 12/13');
        await btn(page, '下一週').click();
        await expect(page.locator('.wk-week')).toHaveText('W5112/14 – 12/20');
        expect(s.asked.filter(x => /^weekly( |$)/.test(x))).toEqual(['weekly', 'weekly 2026-12-07', 'weekly 2026-12-07', 'weekly 2026-12-14']);
      });

      test('a week that cannot be read says why; a slow answer does not come over a newer one', async ({ page }) => {
        const slow = later(), s = await open(page, DATA);
        s.on['GET /api/weekly'] = { refuse: '資料庫忙碌' };
        await btn(page, '上一週').click();
        await expect(page.locator('.wk-body')).toHaveText('資料庫忙碌');
        await expect(btn(page, '上一週')).toBeEnabled();
        s.on['GET /api/weekly'] = () => slow.promise;
        await btn(page, '上一週').click();
        await expect(page.locator('.wk')).toHaveClass(/is-busy/);
        s.on['GET /api/weekly'] = PAST;
        await btn(page, '上一週').click();
        await expect(page.locator('.wk-week')).toHaveText('W5012/7 – 12/13');
        await expect(page.locator('.wk')).not.toHaveClass(/is-busy/);
        slow.now({ ...DATA, week: { ...W51, no: 99 } });
        await page.waitForTimeout(200);
        await expect(page.locator('.wk-week')).toHaveText('W5012/7 – 12/13');
      });

      test('one person after the other: who has been talked about is ticked', async ({ page }) => {
        await open(page, DATA, { prefs: { 'weekly-seen': { week: '2026-12-07', keys: ['people:1'] } } });
        const ticks = page.locator('.wk-ck');
        await expect(ticks).toHaveText(['', '', '']);                                       // that was another week
        await expect(btn(page, '← 上一位')).toBeDisabled();
        await btn(page, '討論完，下一位 →').click();
        await expect(who(page)).toHaveText('測試甲');
        await expect(ticks).toHaveText(['✓', '', '']);
        await page.keyboard.press('ArrowRight');
        await expect(who(page)).toHaveText('未指派');
        await page.keyboard.press('ArrowLeft');
        await expect(who(page)).toHaveText('測試甲');
        await expect(ticks).toHaveText(['✓', '✓', '']);
        await page.keyboard.press('ArrowRight');
        await btn(page, '討論完').click();
        await toast(page, '每一位都討論完了');
        await expect(ticks).toHaveText(['✓', '✓', '✓']);
        await expect(ticks.last()).toHaveAttribute('title', '已討論');
        expect(await kept(page, 'weekly-seen')).toEqual({ week: '2026-12-14', keys: ['people:1', 'people:2', 'people:none'] });
      });

      test('the arrow keys belong to a text and to a dialog first', async ({ page }) => {
        await open(page);
        await row(page, '更換交換器').click();
        await box(page).fill('ab');
        await page.keyboard.press('ArrowLeft');
        await page.keyboard.press('ArrowRight');
        await expect(who(page)).toHaveText('測試主管');
        await box(page).fill('');
        await btn(page, '下載 Excel').click();
        await page.keyboard.press('ArrowRight');
        await page.keyboard.press('Escape');
        await expect(dialog(page)).toHaveCount(0);
        await expect(who(page)).toHaveText('測試主管');
        await page.keyboard.press('Shift+ArrowRight');
        await expect(who(page)).toHaveText('測試主管');
        await show(page, '#/favorites');
        await page.keyboard.press('ArrowRight');                                           // the page is gone, and its keys with it
        await show(page, '#/weekly');
        await expect(who(page)).toHaveText('測試主管');
      });

      test('for a meeting: larger, without mail and Excel, until the page is left', async ({ page }) => {
        await open(page);
        await btn(page, '放大文字，隱藏寄信與下載，適合投影').click();
        await expect(page.locator('.wk')).toHaveClass(/is-meet/);
        await expect(page.locator('body')).toHaveClass(/wk-meeting/);
        await expect(btn(page, '寄出我的週報')).toHaveCount(0);
        await expect(btn(page, '下載 Excel')).toHaveCount(0);
        await btn(page, '討論完，下一位 →').click();
        await expect(page.locator('.wk')).toHaveClass(/is-meet/);
        await btn(page, '結束開會模式').click();
        await expect(page.locator('body')).not.toHaveClass(/wk-meeting/);
        await btn(page, '放大文字，隱藏寄信與下載，適合投影').click();
        await show(page, '#/favorites');
        await expect(page.locator('body')).not.toHaveClass(/wk-meeting/);
        await show(page, '#/weekly');
        await expect(btn(page, '下載 Excel')).toBeVisible();
      });
    });

    test.describe('one item', () => {
      test('its last comment, its links, and its window', async ({ page }) => {
        await open(page);
        const more = page.locator('.wk-more');
        await row(page, '更換交換器').click();
        await expect(row(page, '更換交換器')).toHaveAttribute('aria-expanded', 'true');
        await expect(more).toContainText('最新留言：供應商說週五到貨 <b>　測試甲 12/17');
        await expect(more.getByRole('link', { name: 'NET-1' })).toHaveAttribute('href', 'https://jira.example.com/browse/NET-1');
        await expect(more.getByRole('link', { name: 'NET-1' })).toHaveAttribute('rel', 'noopener noreferrer');
        await btn(more, '開啟任務').click();
        await row(page, '新的盤點').click();                                                // one at a time
        await expect(more).toHaveCount(1);
        await expect(more).toContainText('還沒有留言');
        await btn(more, '開啟任務').click();
        expect(await page.evaluate(() => window.did.opened)).toEqual([[10, 1], [30, null]]);
        await row(page, '新的盤點').click();
        await expect(more).toHaveCount(0);
        await btn(page, /完成 4 項/).click();
        await row(page, '寫報告').click();
        await expect(more).toContainText('最新留言：已寄出　12/17');
        await row(page, '清點').click();                                                    // no comments from me there
        await expect(box(page)).toHaveCount(0);
        await expect(btn(more, '開啟任務')).toBeVisible();
        await page.locator('.wk-who', { hasText: '測試甲' }).click();
        await expect(more).toHaveCount(0);
        await row(page, '測試甲的事').click();
        await expect(more).toContainText('已移到歷史區，只能檢視');
      });

      test('a conclusion is kept as a comment, and the next one can be typed', async ({ page }) => {
        const s = await open(page, DATA, { on: { 'POST /api/tasks/10/comments': { id: 9 }, 'POST /api/tasks/20/comments': { refuse: '沒有權限' } } });
        await row(page, '更換交換器').click();
        await btn(page, '存成留言').click();                                                // nothing typed: nothing sent
        await expect(box(page)).toBeFocused();
        await box(page).fill('  下週一回覆 ');
        const after = clone(DATA);
        after.items.s1.note = { body: '會議結論：下週一回覆', by: '測試主管', day: '12/18' };
        s.on['GET /api/weekly'] = after;
        await page.keyboard.press('Enter');
        await toast(page, '已存成留言');
        await expect(page.locator('.wk-more')).toContainText('最新留言：會議結論：下週一回覆');
        await expect(box(page)).toHaveValue('');
        await expect(box(page)).toBeFocused();
        await page.keyboard.type('第二個');
        await btn(page, '存成留言').click();
        await expect.poll(() => s.sent).toEqual([['POST /api/tasks/10/comments', { body: '會議結論：下週一回覆', parent_id: 1 }], ['POST /api/tasks/10/comments', { body: '會議結論：第二個', parent_id: 1 }]]);
        await row(page, '辦公室網路').first().click();
        await box(page).fill('不行');
        await btn(page, '存成留言').click();
        await toast(page, '沒有權限');
        await expect(box(page)).toHaveValue('不行');
        await expect(box(page)).toBeEnabled();
        expect(s.sent.at(-1)).toEqual(['POST /api/tasks/20/comments', { body: '會議結論：不行', parent_id: null }]);
      });

      test('it is saved but the week cannot be read again: the box can be used', async ({ page }) => {
        older();
        const s = await open(page, DATA, { on: { 'POST /api/tasks/10/comments': { id: 9 } } });
        await row(page, '更換交換器').click();
        await box(page).fill('一');
        s.on['GET /api/weekly'] = { refuse: '資料庫忙碌' };
        await page.keyboard.press('Enter');
        await toast(page, '已存成留言');
        await expect(box(page)).toBeEnabled({ timeout: 2000 });
        await expect(box(page)).toHaveValue('');
      });

      for (const [what, act] of [['many are unfolded', page => btn(page, '全部展開').click()], ['one line is unfolded', page => btn(page, /完成 4 項/).click()],
        ['the meeting begins', page => btn(page, '放大文字，隱藏寄信與下載，適合投影').click()]]) {
        test(`what is typed stays when ${what}`, async ({ page }) => {
          older();
          await open(page);
          await row(page, '更換交換器').click();
          await box(page).fill('還沒存');
          await act(page);
          await expect(box(page)).toHaveValue('還沒存', { timeout: 2000 });
        });
      }

      test('really: a card of this week, its conclusion, and the comment on the card', async ({ page, api, name }) => {
        await startWith(page, { vue_pages: vue });
        const id = await api.card(name);
        await page.goto('/#/weekly');
        await expect(main(page)).toBeVisible();
        if (await btn(page, '下一週').isEnabled()) await btn(page, '下一週').click();        // on Monday and Tuesday it opens with last week
        await expect(btn(page, '下一週')).toBeDisabled();
        await expect(row(page, name)).not.toHaveCount(0);
        await row(page, name).first().click();
        await box(page).fill('照這樣做');
        await page.keyboard.press('Enter');
        await expect(page.locator('.wk-more')).toContainText('會議結論：照這樣做');
        expect((await api.comments(id)).map(c => c.body)).toEqual(['會議結論：照這樣做']);
      });
    });

    test.describe('while it is open', () => {
      const card = (id, at) => ({ id, title: 'x', updated_at: at, status: 'ongoing', comments: 0, assignees: [], sort_order: id });
      /** The board has changed, as when a colleague has saved something; not before it has been read the first time. */
      const changed = async (page, s, list) => { await page.evaluate(() => TTBoard.load()); s.tasks = list; await page.evaluate(() => TTBoard.load(true)); };

      test('something changed on the board: the week is read again, but not under what is typed', async ({ page }) => {
        const s = await open(page, DATA, { tasks: [card(1, 'a')] });
        const weeks = () => s.asked.filter(x => /^weekly( |$)/.test(x)).length;
        await expect(main(page)).toBeVisible();
        await changed(page, s, [card(1, 'a')]);
        await page.waitForTimeout(700);
        expect(weeks()).toBe(1);                                                            // the same board
        const after = clone(DATA);
        after.items.t20.title = '辦公室網路改名';
        s.on['GET /api/weekly'] = after;
        await changed(page, s, [card(1, 'b')]);
        await expect(row(page, '辦公室網路改名')).toHaveCount(2);
        await row(page, '更換交換器').click();
        await box(page).fill('打到一半');
        await changed(page, s, [card(1, 'c')]);
        await page.waitForTimeout(700);
        expect(weeks()).toBe(2);
        await expect(box(page)).toHaveValue('打到一半');
      });

      test('opened when the board was there already: the first change counts too', async ({ page }) => {
        const s = await open(page, DATA, { tasks: [card(1, 'a')] });
        const weeks = () => s.asked.filter(x => /^weekly( |$)/.test(x)).length;
        await page.evaluate(() => TTBoard.load());
        await show(page, '#/favorites');
        await show(page, '#/weekly');
        await expect(main(page)).toBeVisible();
        const before = weeks();
        await changed(page, s, [card(1, 'b')]);
        await expect.poll(weeks).toBe(before + 1);
      });

      test('what was not read again because of the text comes when the text is gone', async ({ page }) => {
        older();
        const s = await open(page, DATA, { tasks: [card(1, 'a')] });
        await row(page, '更換交換器').click();
        await box(page).fill('打到一半');
        const after = clone(DATA);
        after.items.t20.title = '辦公室網路改名';
        s.on['GET /api/weekly'] = after;
        await changed(page, s, [card(1, 'b')]);
        await page.waitForTimeout(600);
        await expect(row(page, '辦公室網路改名')).toHaveCount(0);
        await box(page).fill('');
        await expect(row(page, '辦公室網路改名')).toHaveCount(2, { timeout: 2000 });
      });

      test('typing began while the week was being read again', async ({ page }) => {
        older();
        const wait = later(), s = await open(page, DATA, { tasks: [card(1, 'a')] });
        await row(page, '更換交換器').click();
        s.on['GET /api/weekly'] = () => wait.promise;
        const asked = page.waitForRequest('**/api/weekly?*');
        await changed(page, s, [card(1, 'b')]);
        await asked;
        await box(page).pressSequentially('打到');
        const after = clone(DATA);
        after.items.t20.title = '辦公室網路改名';
        after.items.s1.hot = [];
        after.people[1].hot = [];                                                           // that item is no longer one to talk about
        const came = page.waitForResponse('**/api/weekly?*');
        wait.now(after);
        s.on['GET /api/weekly'] = after;
        await (await came).finished();
        await page.waitForTimeout(300);                                                     // and has been dealt with
        await expect(box(page)).toBeFocused({ timeout: 2000 });
        await page.keyboard.type('一半');
        await expect(box(page)).toHaveValue('打到一半');
        await box(page).fill('');
        await expect(row(page, '辦公室網路改名')).toHaveCount(2);
      });

      test('the person shown stays, also when the order changes', async ({ page }) => {
        const s = await open(page, DATA, { tasks: [card(1, 'a')] });
        await page.locator('.wk-who', { hasText: '未指派' }).click();
        const after = clone(DATA);
        after.people = [after.people[2], after.people[0], after.people[1]];
        s.on['GET /api/weekly'] = after;
        await changed(page, s, [card(1, 'b')]);
        await expect(page.locator('.wk-who b')).toHaveText(['測試主管', '未指派', '測試甲']);
        await expect(who(page)).toHaveText('未指派');
        after.people = after.people.slice(1);                                              // gone: the first one, and that one stays then
        await changed(page, s, [card(1, 'c')]);
        await expect(page.locator('.wk-who b')).toHaveText(['測試主管', '測試甲']);
        await expect(who(page)).toHaveText('測試主管');
        s.on['GET /api/weekly'] = { ...after, me: 2 };
        await changed(page, s, [card(1, 'd')]);
        await expect(page.locator('.wk-who b')).toHaveText(['測試甲', '測試主管']);
        await expect(who(page)).toHaveText('測試主管');
      });

      test('a folder is changed by someone: the page is not drawn again', async ({ page }) => {
        await open(page);
        await row(page, '更換交換器').click();
        await box(page).fill('打到一半');
        await page.route('**/api/nodes/tree', r => r.fulfill({ json: [{ id: 987654, name: '新資料夾', node_type: 'folder', children: [] }] }));
        await page.evaluate(() => TTPortal.reloadTree('live'));
        await expect(page.locator('.sidebar, nav').filter({ hasText: '新資料夾' }).first()).toBeAttached();
        await expect(box(page)).toHaveValue('打到一半');
        await expect(box(page)).toBeFocused();
      });
    });

    test.describe('Excel', () => {
      const ANSWER = { 'POST /api/weekly/export.xlsx': { file: 'xlsx', name: '週報 W51.xlsx' } };

      test('of one, or of all', async ({ page }) => {
        const s = await open(page, DATA, { on: ANSWER });
        await btn(page, '下載 Excel').click();
        await expect(dialog(page).locator('h3')).toHaveText('下載 Excel');
        await expect(btn(dialog(page), '只有測試主管')).toBeFocused();
        await Promise.all([page.waitForEvent('download'), page.keyboard.press('Enter')]);
        expect(await page.evaluate(() => window.did.saved)).toEqual(['週報 W51.xlsx']);
        await toast(page, '已下載 Excel');
        await expect(dialog(page)).toHaveCount(0);
        await btn(page, '下載 Excel').click();
        await Promise.all([page.waitForEvent('download'), btn(dialog(page), '全部 3 人').click()]);
        await btn(page, '依專案').click();
        await btn(page, '下載 Excel').click();
        await Promise.all([page.waitForEvent('download'), btn(dialog(page), '只有機房整理').click()]);
        await btn(page, '下載 Excel').click();
        s.on['POST /api/weekly/export.xlsx'] = { refuse: '磁碟已滿' };
        await btn(dialog(page), '全部 2 個專案').click();
        await toast(page, '磁碟已滿');
        const z = { week: '2026-12-14', tz: -480, tz_name: 'Asia/Taipei' };
        expect(s.sent.map(x => x[1])).toEqual([{ ...z, by: 'person', id: 1, all: false }, { ...z, by: 'person', id: null, all: true }, { ...z, by: 'project', id: 10, all: false }, { ...z, by: 'project', id: null, all: true }]);
      });

      test('nobody to choose from: at once; otherwise it can be called off', async ({ page }) => {
        const s = await open(page, DATA, { on: ANSWER });
        const xls = btn(page, '下載 Excel');
        for (const off of [() => page.keyboard.press('Escape'), () => btn(dialog(page), '取消').click(), () => page.mouse.click(5, 5)]) {
          await xls.click();
          await expect(dialog(page)).toHaveCount(1);
          await off();
          await expect(dialog(page)).toHaveCount(0);
          await expect(xls).toBeFocused();
        }
        expect(s.sent).toEqual([]);
        s.on['GET /api/weekly'] = { ...PAST, people: [PAST.people[1]] };
        await btn(page, '上一週').click();
        await expect(page.locator('.wk-who')).toHaveCount(1);
        await Promise.all([page.waitForEvent('download'), xls.click()]);
        expect(s.sent[0][1]).toMatchObject({ week: '2026-12-07', id: 1, all: false });
      });
    });

    test.describe('the mail', () => {
      const mail = async (page, ...a) => { const s = await open(page, ...a); await btn(page, '寄出我的週報').click(); await expect(dialog(page).locator('h3')).toHaveText('寄出我的週報'); return s; };
      const text = page => page.locator('.wk-mail').evaluate(x => x.innerText.replace(/\s*\n\s*/g, '\n').replace(/[ \t\u00a0]+/g, ' '));

      test('is about my own week, whoever is shown; my manager is in Cc', async ({ page }) => {
        await open(page);
        await page.locator('.wk-who', { hasText: '測試甲' }).click();
        await btn(page, '寄出我的週報').click();
        await expect(field(page, '收件人')).toBeFocused();
        await expect(chips(page, '收件人')).toHaveCount(0);
        await expect(chips(page, '副本')).toHaveText(['測試經理']);
        await expect(field(page, '主旨')).toHaveValue('Weekly Output W51 - 測試主管 工作進度');
        const t = await text(page);
        expect(t).toContain('W51（12/14 – 12/20）異動 7 項，完成 4 項，新建 1 項；W52 預計 8 項。 1 項過期未結案：更換交換器。');
        for (const x of ['機房整理　完成 62%', '一般工作', '完成 4 項', '第一期 2、第二期 1、其他 1', '含 4 項子任務，完成 1 項', '12/16 建立（測試甲）', '下週預計（12/21 – 12/27）', '卡住：等備品', '排程跨過下週 4 項：長期甲、長期乙、長期丙、長期丁', '另有 1 項延續，上面已列出。', '完整清單請見附件 Excel。']) expect(t).toContain(x);
        for (const x of ['Hi ', '補充說明', '供應商']) expect(t).not.toContain(x);
        await expect(page.locator('.wk-mail a').first()).toHaveAttribute('href', 'https://jira.example.com/browse/NET-1');
      });

      test('is as short as the page: one line per card next week, what is planned and what is on hold in one each', async ({ page }) => {
        await mail(page, BUSY);
        const t = await text(page);
        expect(t).toContain('異動 7 項，完成 4 項，新建 1 項；W52 預計 15 項。');
        for (const x of ['機房整理　完成 62%\n下週開始 1 項、下週到期 1 項', '防火牆汰換\n下週到期；子任務：下週開始 2 項、排程跨過下週 1 項', '另有 2 項延續，上面已列出。',
          '規劃中\n狀態是「規劃中」的項目；不算進新建與下週\n規劃中 2 項：' + PLANS.slice(0, 2).join('、'), '暫緩\n這週新建或排在下週、但先暫緩的項目\n暫緩 4 項：' + PLANS.slice(2).join('、')]) expect(t).toContain(x);
        for (const x of ['政策匯出', '門禁測試', '盤點倉庫']) expect(t).not.toContain(x);
      });

      test('the greeting, a note and the last comments are in it as they are typed', async ({ page }) => {
        await mail(page);
        await field(page, '稱呼').fill('小明 <i>');
        await field(page, '補充說明').fill('第一行\n<b>第二行');
        await dialog(page).getByText('附上每個異動項目的最新留言').click();
        const t = await text(page);
        expect(t.startsWith('Hi 小明 <i>，\n')).toBe(true);
        for (const x of ['補充說明\n第一行\n<b>第二行', '供應商說週五到貨 <b>', '已寄出', '寫報告']) expect(t).toContain(x);
        expect(t).toContain('完成 3 項');                                                   // the one with a comment is a row of its own
        await field(page, '補充說明').fill('  ');
        expect(await text(page)).not.toContain('補充說明');
      });

      test('whom it went to is there the next time: after 關閉, not after Esc', async ({ page }) => {
        await mail(page, DATA, { prefs: { 'weekly-mail': { to: '王小明 <ming@example.com>; b@example.com', cc: '', hi: '小明', notes: true } } });
        await expect(chips(page, '收件人')).toHaveText(['王小明', 'b@example.com']);
        await expect(chips(page, '副本')).toHaveCount(0);                                    // taken out once: not put back
        await expect(field(page, '稱呼')).toHaveValue('小明');
        await expect(dialog(page).getByRole('checkbox')).toBeChecked();
        await field(page, '稱呼').fill('別的');
        await field(page, '副本').fill('c@example.com');
        await page.keyboard.press('Escape');
        await expect(dialog(page)).toHaveCount(0);
        expect((await kept(page, 'weekly-mail')).hi).toBe('小明');
        await btn(page, '寄出我的週報').click();
        await field(page, '稱呼').fill('老闆');
        await field(page, '副本').fill('c@example.com');
        await dialog(page).getByRole('checkbox').uncheck();
        await dialog(page).locator('.wk-to-x').first().click();
        await btn(dialog(page), '關閉').click();
        await expect(dialog(page)).toHaveCount(0);
        expect(await kept(page, 'weekly-mail')).toEqual({ to: 'b@example.com', cc: 'c@example.com', hi: '老闆', notes: false });
      });

      const BOOK = [{ name: '測試甲', email: 'amy@example.com', department: '工程部', kind: 'user' }, { name: '甲組', email: 'team-a@example.com', department: '', kind: 'group' }, { name: '甲廠商', email: 'vendor@example.com', department: '', kind: 'contact' }];
      const pop = page => page.locator('.wk-to-pop:visible .mention-item');

      test('the address book: by mouse and by keys', async ({ page }) => {
        const s = await mail(page, DATA, { on: { 'GET /api/weekly/mailbook': BOOK } });
        const to = field(page, '收件人');
        await to.pressSequentially('甲', { delay: 20 });
        await expect(pop(page).locator('.mention-text')).toHaveText(['測試甲amy@example.com · 工程部', '甲組team-a@example.com', '甲廠商vendor@example.com']);
        await expect(pop(page).locator('.mention-rel')).toHaveText(['群組', '聯絡人']);
        await expect(to).toHaveAttribute('aria-expanded', 'true');
        await pop(page).nth(1).click();
        await expect(chips(page, '收件人')).toHaveText(['甲組']);
        await expect(to).toHaveValue('');
        await expect(to).toBeFocused();
        await to.pressSequentially('甲');
        await expect(pop(page)).toHaveCount(2);                                             // who is there already is not offered
        await page.keyboard.press('ArrowDown');
        await expect(pop(page).nth(1)).toHaveClass(/active/);
        await page.keyboard.press('Enter');
        await to.pressSequentially('甲');
        await expect(pop(page)).toHaveCount(1);
        await page.keyboard.press('Escape');                                               // the list goes, the dialog stays
        await expect(pop(page)).toHaveCount(0);
        await expect(dialog(page)).toHaveCount(1);
        await to.fill('');
        await expect(chips(page, '收件人')).toHaveText(['甲組', '甲廠商']);
        await page.keyboard.press('Backspace');
        await expect(chips(page, '收件人')).toHaveText(['甲組']);
        await dialog(page).getByRole('button', { name: '移除 甲組' }).click();
        await expect(chips(page, '收件人')).toHaveCount(0);
        await expect(to).toBeFocused();
        await expect(to).toHaveAttribute('placeholder', '輸入姓名或信箱搜尋');
        expect(s.asked.filter(x => x.includes('mailbook'))).toContain('weekly/mailbook 甲');
      });

      test('typed and pasted addresses', async ({ page }) => {
        await mail(page, DATA, { on: { 'GET /api/weekly/mailbook': url => BOOK.filter(b => b.email === url.searchParams.get('q')) } });
        const to = field(page, '收件人');
        await to.pressSequentially('amy@example.com ');                                     // a space ends it; whose it is comes from the book
        await expect(chips(page, '收件人')).toHaveText(['測試甲']);
        await to.fill('王小明 <ming@example.com>; x@example.com；y@example.com, 不是信箱');
        await expect(chips(page, '收件人')).toHaveText(['測試甲', '王小明', 'x@example.com', 'y@example.com']);
        await expect(to).toHaveValue('不是信箱');
        await btn(dialog(page), '備妥整封信').click();
        await toast(page, '「不是信箱」不是完整的信箱');
        await expect(to).toBeFocused();
        await to.fill('AMY@example.com');                                                  // there already
        await page.keyboard.press('Enter');
        await expect(chips(page, '收件人')).toHaveCount(4);
        await expect(to).toHaveValue('');
        await to.fill('z@example.com');
        await field(page, '主旨').click();                                                  // leaving the box ends it too
        await expect(chips(page, '收件人')).toHaveCount(5);
      });

      test('an input method: nothing is searched or split before the word is chosen', async ({ page }) => {
        const s = await mail(page, DATA, { on: { 'GET /api/weekly/mailbook': url => /@/.test(url.searchParams.get('q')) ? new Promise(r => setTimeout(() => r(BOOK.slice(0, 1)), 300)) : BOOK } });
        const to = field(page, '收件人');
        await to.pressSequentially('amy@example.com ');                                     // its name comes in the middle of the next word
        const ime = await page.context().newCDPSession(page);
        await ime.send('Input.imeSetComposition', { text: 'ㄐ', selectionStart: 1, selectionEnd: 1 });
        await expect(chips(page, '收件人')).toHaveText(['測試甲']);
        await ime.send('Input.imeSetComposition', { text: 'ㄐㄧ', selectionStart: 2, selectionEnd: 2 });
        await expect(to).toHaveValue('ㄐㄧ');
        await page.waitForTimeout(300);
        expect(s.asked.filter(x => /ㄐ/.test(x))).toEqual([]);
        await ime.send('Input.insertText', { text: '甲' });
        await expect(to).toHaveValue('甲');
        await expect(pop(page)).toHaveCount(2);
      });

      test('a new mail to paste it into', async ({ page }) => {
        await mail(page);
        await field(page, '收件人').fill('a@example.com; b@example.com');
        await btn(dialog(page), '開新信自己貼上').click();
        await toast(page, '新信已開啟，內容已複製');
        const did = await page.evaluate(() => window.did);
        expect(did.mail).toEqual(['mailto:a@example.com,b@example.com?cc=manager@example.com&subject=' + encodeURIComponent('Weekly Output W51 - 測試主管 工作進度')]);
        expect(did.copied['text/html']).toBe(await page.locator('.wk-mail').evaluate(x => x.innerHTML));
        expect(did.copied['text/plain']).toContain('更換交換器');
        await expect(dialog(page)).toHaveCount(1);
        expect((await kept(page, 'weekly-mail')).to).toBe('a@example.com; b@example.com');
      });

      /** A mail file taken apart: its heads, its text, its attachment. */
      const taken = raw => {
        expect(raw).toMatch(/^[\x00-\x7f]*$/);
        const [head, ...parts] = raw.split(new RegExp('--' + /boundary="([^"]+)"/.exec(raw)[1].replace(/[=.]/g, '\\$&') + '(?:--)?\r\n'));
        const word = t => t.replace(/\r\n /g, ' ').replace(/=\?UTF-8\?B\?([^?]*)\?=(?: (?==\?))?/g, (_, b) => Buffer.from(b, 'base64').toString());
        const body = p => Buffer.from(p.slice(p.indexOf('\r\n\r\n') + 4).replace(/\s/g, ''), 'base64').toString();
        return { head: Object.fromEntries(head.trim().split(/\r\n(?! )/).map(l => [l.slice(0, l.indexOf(':')), word(l.slice(l.indexOf(':') + 2))])), html: body(parts[0]), file: body(parts[1]), about: word(parts[1].slice(0, parts[1].indexOf('\r\n\r\n'))) };
      };

      test('a finished mail with everything in it', async ({ page }) => {
        const s = await mail(page, DATA, { on: { 'POST /api/weekly/export.xlsx': { file: 'xlsx', name: '週報 W51.xlsx' } }, prefs: { 'weekly-by': 'projects', 'weekly-mail': { to: '王小明 <ming@example.com>; b@example.com' } } });
        await field(page, '主旨').fill('W51 週報');
        const [d] = await Promise.all([page.waitForEvent('download'), btn(dialog(page), '備妥整封信').click()]);
        await toast(page, '信已備妥並下載');
        expect(await page.evaluate(() => window.did.saved)).toEqual(['週報 W51.eml']);
        const m = taken(readFileSync(await d.path(), 'latin1'));
        expect(m.head).toMatchObject({ 'X-Unsent': '1', To: '王小明 <ming@example.com>, b@example.com', Cc: '測試經理 <manager@example.com>', Subject: 'W51 週報' });
        expect(m.html).toContain(await page.locator('.wk-mail').evaluate(x => x.innerHTML));
        expect(m.file).toBe('xlsx');
        expect(m.about).toContain('filename="週報 W51.xlsx"');
        expect(s.sent[0][1]).toMatchObject({ by: 'person', id: 1, all: false });            // my week, also when projects are shown
        s.on['POST /api/weekly/export.xlsx'] = { refuse: '磁碟已滿' };
        await btn(dialog(page), '備妥整封信').click();
        await toast(page, '磁碟已滿');
        await expect(btn(dialog(page), '備妥整封信')).toBeEnabled();
        await btn(dialog(page), '下載附件 Excel').click();
        await expect.poll(() => s.sent.length).toBe(3);
        expect(s.sent[2][1]).toEqual(s.sent[0][1]);
      });

      test('an address typed, then the button at once: the button does not move away from under the click', async ({ page }) => {
        await page.setViewportSize({ width: 1440, height: 1000 });                         // a short mail, in a dialog that has room to become higher
        const few = clone(DATA);
        Object.assign(few.people.find(p => p.id === few.me), { hot: [], changed: [], new: [], next: [] });
        const s = await open(page, few, { on: { 'POST /api/weekly/export.xlsx': { file: 'xlsx', name: '週報 W51.xlsx' } } });
        await btn(page, '寄出我的週報').click();
        await field(page, '收件人').pressSequentially('someone@example.com');
        const at = await btn(dialog(page), '備妥整封信').boundingBox();
        await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2);                   // not click(): it tries again when the button has moved
        await page.mouse.down();
        await page.waitForTimeout(120);
        await page.mouse.up();
        await expect.poll(() => s.sent.length).toBe(1);
        await expect(chips(page, '收件人')).toHaveText(['someone@example.com']);
        expect((await kept(page, 'weekly-mail')).to).toBe('someone@example.com');
      });
      test('closed before the file is there: the mail still comes, as it was', async ({ page }) => {
        const wait = later();
        await mail(page, DATA, { on: { 'POST /api/weekly/export.xlsx': () => wait.promise }, prefs: { 'weekly-mail': { to: 'b@example.com' } } });
        const html = await page.locator('.wk-mail').evaluate(x => x.innerHTML);
        await btn(dialog(page), '備妥整封信').click();
        await expect(btn(dialog(page), '備妥整封信')).toBeDisabled();
        await btn(dialog(page), '關閉').click();
        await expect(dialog(page)).toHaveCount(0);
        const [d] = await Promise.all([page.waitForEvent('download'), wait.now({ file: 'xlsx', name: 'a.xlsx' })]);
        const m = taken(readFileSync(await d.path(), 'latin1'));
        expect(m.head.To).toBe('b@example.com');
        expect(m.html).toContain(html);
      });

      test('the week changes behind it: the mail stays one of the week it was opened with', async ({ page }) => {
        const s = await mail(page, DATA, { tasks: [{ id: 1, updated_at: 'a', status: 'ongoing', comments: 0, assignees: [], title: 'x' }] });
        const after = clone(DATA);
        delete after.items.s1;
        after.people[1] = { ...after.people[1], changed: ['t20'], next: [], hot: [] };
        s.on['GET /api/weekly'] = after;
        s.tasks = [{ ...s.tasks[0], updated_at: 'b' }];
        await page.evaluate(() => TTBoard.load(true));
        await expect(page.locator('.wk-main')).not.toContainText('更換交換器');
        await field(page, '稱呼').fill('小明');
        expect(await text(page)).toContain('Hi 小明，\nW51（12/14 – 12/20）異動 7 項');
        expect(await text(page)).toContain('更換交換器');
      });
    });

    test.describe('on a phone', () => {
      test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

      test('nothing sticks out, and the one shown is in view', async ({ page }) => {
        const many = clone(BUSY);
        many.people.push(...Array.from({ length: 8 }, (_, i) => group(100 + i, `測試同事${i}`, { changed: ['t60'] })));
        await open(page, many);
        await fits(page);
        await btn(page, '全部展開').click();
        await row(page, '更換交換器').click();
        await fits(page);
        await row(page, '更換交換器').click();
        await btn(page, '全部收合').click();
        await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
        for (let i = 0; i < 9; i++) await btn(page, '討論完，下一位 →').click();
        await expect(who(page)).toHaveText('測試同事6');
        await expect(who(page)).toBeInViewport({ ratio: 1 });
        await expect(main(page).locator('h2')).toBeInViewport();
        const left = await page.locator('.wk-list').evaluate(x => x.scrollLeft);
        await row(page, '沒有人的事').click();
        expect(await page.locator('.wk-list').evaluate(x => x.scrollLeft)).toBe(left);
        await btn(page, '放大文字，隱藏寄信與下載，適合投影').click();
        await fits(page);
      });

      test('the mail: pasting comes first there', async ({ page }) => {
        await open(page);
        await btn(page, '寄出我的週報').click();
        await expect(dialog(page).locator('.modal-foot .btn')).toHaveText(['關閉', '下載附件 Excel', '備妥整封信', '開新信自己貼上']);
        await expect(btn(dialog(page), '開新信自己貼上')).toHaveClass(/btn-primary/);
        const r = await dialog(page).boundingBox();
        expect(r.x).toBeGreaterThanOrEqual(0);
        expect(r.x + r.width).toBeLessThanOrEqual(390);
      });
    });

    test('in English', async ({ page }) => {
      const s = await open(page, BUSY, { lang: 'en' });
      const data = JSON.stringify(BUSY);
      /** Chinese that did not come from the server, text by text. */
      const chinese = async at => (await at.evaluate(x => {
        const out = [...x.querySelectorAll('[title], [aria-label], [placeholder]')].flatMap(e => [e.title, e.getAttribute('aria-label'), e.getAttribute('placeholder')]);
        for (const w = document.createTreeWalker(x, NodeFilter.SHOW_TEXT); w.nextNode();) out.push(w.currentNode.data);
        return out;
      })).flatMap(t => (t || '').match(/[\u3400-\u9fff]+/g) || []).filter(t => !data.includes(t));
      expect(await chinese(page.locator('.wk'))).toEqual([]);
      await btn(page, 'Expand all').click();
      await row(page, '更換交換器').click();
      expect(await chinese(page.locator('.wk'))).toEqual([]);
      await btn(page, 'Send my weekly report').click();
      expect(await chinese(dialog(page))).toEqual([]);
      expect(s.sent).toEqual([]);
    });

    test('from the menu on the left, beside the board', async ({ page }) => {
      await startWith(page, { vue_pages: vue });
      await openBoard(page);
      await page.getByRole('link', { name: '每週回顧' }).first().click();
      await expect(main(page)).toBeVisible();
      await expect(page.locator('#view > .vue-page')).toHaveCount(vue ? 1 : 0);
    });
  });
}
