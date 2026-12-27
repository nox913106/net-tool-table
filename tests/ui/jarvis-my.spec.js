/* 我的賈維斯 (#/aipm) with answers made up here: made with Vue (ui/src/pages/MyJarvis.vue) and the one before it (frontend/assets/js/aipm-my.js). */
const { test, expect, fits, startWith, onlyVue, day, undisturbed } = require('./app');

const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const TARGETS = [{ ref: 'A', title: '機房搬遷', project: '機房搬遷', level: 1, status: 'ongoing', mine: true, card: 10 }, { ref: 'A1', title: '下單', project: '機房搬遷', level: 2, status: 'ongoing', mine: true, card: 10 },
  { ref: 'B', title: '清點備品', project: '年度維護', level: 1, status: 'new', mine: false, card: 11 }];
const RECORDS = () => [{ ref: 'A1', title: '下單', note: '報價收到了' }, { ref: 'B', title: '清點備品', note: '少兩顆電池' }, { ref: 'A', title: '機房搬遷', note: '上週就記了', done: true }];
const MESSAGES = [
  { id: 1, role: 'user', text: '報價收到了\n備品少兩顆', at: '2026-12-20 09:00:00', uploads: [7, 8], payload: null, kind: 'chat' },
  { id: 2, role: 'aipm', text: '好，**兩件事**。', at: '2026-12-20 09:01:00', uploads: [], kind: 'chat', payload: { model: 'test-model', images_seen: 2, uploads: [7, 8], records: RECORDS(),
    sent: [{ title: '到期日延後', approvers: ['測試主管', '測試乙'] }, { title: '新增「驗收」' }], tracking: ['追交期', '追報價'] } },
  { id: 3, role: 'aipm', text: '早安', at: '2026-12-21 08:30:00', uploads: [], kind: 'daily', payload: {} },
  { id: 4, role: 'aipm', text: '整理好了', at: '2026-12-21 10:00:00', uploads: [], kind: 'meeting', payload: { meeting: 5 } },
];
const CLOSURES = [
  { id: 31, title: '更換電池', card_title: '更換電池', user_id: 2, closed_at: '2026-12-19 02:00:00', checks: [{ ok: true, text: '有說明' }, { ok: false, text: '沒有附件' }] },
  { id: 32, title: '測試電池', card_title: '機房搬遷', user_id: 3, closed_at: '2026-12-19 17:30:00', checks: [] },
  { id: 33, title: '貼標籤', card_title: '機房搬遷', user_id: 2, closed_at: '2026-12-18 02:00:00', checks: [] },
];
const STATE = { enabled: true, vision: true, me: 2, name: '測試主管', messages: MESSAGES, targets: TARGETS,
  meetings: [{ id: 5, title: 'UPS 協調會', held_on: '2026-12-21', at: '2026-12-21 10:00:00', mine: true }, { id: 6, title: '週會', held_on: null, at: '2026-12-14 02:00:00', mine: false }],
  closures: CLOSURES, closures_total: 3, closures_others: 1,
  work: [{ ref: 'A2', title: '佈線', project: '機房搬遷', status: 'ongoing', due: '2026-12-30', late: false, blocked: '等料', card: 10, sub: 72 }, { ref: 'A1', title: '下單', project: '機房搬遷', status: 'overdue', due: '2026-12-10', late: true, blocked: '', card: 10, sub: 71 },
    { ref: 'B', title: '清點備品', project: '', status: 'new', due: null, late: false, blocked: '', card: 11, sub: null }] };
const MEETING = { id: 5, mine: true, held_on: '2026-12-21', raw: '甲：電池要換\n乙：好', minutes: { title: 'UPS 協調會', model: 'test-model', attendees: ['甲', '乙'], summary: '決定**更換**。', points: ['電池老化'], decisions: [{ text: '年底前換' }],
  actions: [{ title: '下單', owner: '測試甲', due: '2026-12-30' }, { title: '通知住戶' }], open_questions: ['誰去現場？'], sent: [{ title: '新增「下單」', approvers: ['測試主管'] }], records: [{ ref: 'A1', title: '下單', note: '年底前換電池' }] } };
const clone = x => JSON.parse(JSON.stringify(x));
const later = () => { let now; const promise = new Promise(r => { now = r; }); return { promise, now }; };

for (const vue of [true, false]) {
  test.describe(vue ? 'Vue' : 'before', () => {
    /** on['chat']: the answer to POST /api/aipm-my/chat (a value or a function; { status, json }: refused). sent: what was posted. state: what the page reads, changed as a test goes on. */
    const open = async (page, at = '', { lang, state = {}, cards, load } = {}) => {
      const s = { state: { ...clone(STATE), ...state }, on: {}, sent: [], read: 0 };
      await startWith(page, { vue_pages: vue, lang });
      await undisturbed(page);
      await page.route('**/api/ai/status', r => r.fulfill({ json: { enabled: true, mode: 'fallback', usable: 1 } }));
      if (cards) await page.route(u => u.pathname === '/api/tasks', r => r.fulfill({ json: cards }));
      await page.route(/\/api\/aipm-my/, async r => {
        const q = r.request(), path = new URL(q.url()).pathname.replace(/^\/api\/aipm-my\/?/, '');
        if (path === 'count') return r.fulfill({ json: { closures: s.state.closures_total, enabled: true } });
        if (q.method() === 'GET' && path === '') { s.read += 1; if (load) await load(); return s.state ? r.fulfill({ json: s.state }) : r.fulfill({ status: 503, json: { detail: '資料庫忙碌' } }); }
        if (q.method() === 'GET') return r.fulfill(path === 'meetings/5' ? { json: MEETING } : { status: 404, json: { detail: '找不到這場會議' } });
        const form = (q.headers()['content-type'] || '').startsWith('multipart');
        const body = form ? { text: /name="text"\r\n\r\n([^]*?)\r\n--/.exec(q.postDataBuffer().toString())[1], files: q.postDataBuffer().toString('latin1').split('name="files"').length - 1 } : q.postDataJSON();
        s.sent.push([path, body]);
        const a = s.on[path] ?? {}, got = await (typeof a === 'function' ? a(body) : a);
        return got.json ? r.fulfill(got) : r.fulfill({ json: got });
      });
      await page.goto('/#/aipm' + at);
      if (!load) { await expect(page.locator('.page-title')).toHaveText(lang === 'en' ? 'My Jarvis' : '我的賈維斯'); await expect(page.locator('#view > .vue-page')).toHaveCount(vue ? 1 : 0); }
      return s;
    };
    const view = page => page.locator('#view');
    const btn = (at, name) => at.getByRole('button', { name, exact: true });
    const say = page => page.locator('.aipm-compose textarea');
    const toast = (page, text) => page.locator('.toast', { hasText: text });

    test.describe('the page', () => {
      test('three tabs, and the work of today', async ({ page }) => {
        await open(page);
        await expect(page.getByRole('tab')).toHaveText(['對話', '會議', '結案對齊3']);
        await expect(page.getByRole('tab', { selected: true })).toHaveText('對話');
        await expect(page.locator('.my-side h3')).toHaveText('今天的工作（3）');
        await expect(page.locator('.my-side .my-work')).toHaveText(['佈線機房搬遷 · 進行中 · 到期 12-30 · ⛔ 等料', '下單機房搬遷 · 過期未結案 · 到期 12-10', '清點備品新建']);
        await expect(page.locator('.my-side .my-work').nth(0)).toHaveClass(/blocked/);
        await expect(page.locator('.my-side .my-work').nth(1)).toHaveClass(/late/);
        await expect(page.locator('.nav-item .badge-alert[data-aipm-badge]')).toHaveText('3');
        await page.evaluate(() => { window.did = []; TTAIPM.open = (id, o) => did.push([id, o]); });
        await page.locator('.my-side .my-work').first().click();
        expect(await page.evaluate(() => did)).toEqual([[10, { target: { card: 10, sub: 72 } }]]);
        await page.getByRole('tab', { name: '會議' }).click();
        await expect(page.getByRole('tab', { selected: true })).toHaveText('會議');
        expect(await page.evaluate(() => location.hash)).toBe('#/aipm/meetings');
      });

      test('it is off, or cannot be read', async ({ page }) => {
        await open(page, '', { state: { enabled: false } });
        await expect(page.locator('.empty')).toContainText('賈維斯尚未啟用');
        await page.unroute(/\/api\/aipm-my/);
        await page.route(/\/api\/aipm-my$/, r => r.fulfill({ status: 503, json: { detail: '資料庫忙碌' } }));
        await page.evaluate(() => { location.hash = '#/aipm/closures'; });
        await expect(view(page).locator('.ai-err')).toHaveText('資料庫忙碌');
        await expect(page.locator('.page-title')).toHaveText('我的賈維斯');
      });

      test('nothing yet', async ({ page }) => {
        await open(page, '', { state: { messages: [], work: [], meetings: [], closures: [], closures_total: 0, closures_others: 0 } });
        await expect(page.locator('.aipm-intro h3')).toHaveText('測試主管，我是你的賈維斯');
        await expect(page.locator('.my-side')).toContainText('目前沒有進行中的工作。');
        await expect(page.getByRole('tab')).toHaveText(['對話', '會議', '結案對齊']);
        await page.getByRole('tab', { name: '會議' }).click();
        await expect(view(page)).toContainText('還沒有會議紀錄。');
        await page.getByRole('tab', { name: '結案對齊' }).click();
        await expect(view(page)).toContainText('沒有等你對齊的結案。');
      });

      test('left while it is still being read: the other page stays', async ({ page }) => {
        const wait = later();
        await open(page, '', { load: () => wait.promise });
        await page.waitForFunction(() => document.querySelector('.page-title')?.textContent === '我的賈維斯');
        await page.evaluate(() => { location.hash = '#/favorites'; });
        await expect(page.locator('.page-title')).toHaveText('我的最愛');
        wait.now();
        await page.waitForTimeout(400);
        await expect(page.locator('.page-title')).toHaveText('我的最愛');
        await expect(page.locator('.my-grid')).toHaveCount(0);
      });

      test('in English', async ({ page }) => {
        for (const at of ['', '/meetings', '/meetings/5', '/closures']) {
          await open(page, at, { lang: 'en' });
          await expect(page.locator('.my-main > *').first()).toBeVisible();
          const left = await page.locator('#view').evaluate(b => [...b.querySelectorAll('h2, h4, button, label > span, summary, .hint, .page-desc, [role=tab]')].filter(x => !x.closest('.my-work')).map(x => x.textContent).filter(t => /[\u4e00-\u9fff]/.test(t)));
          expect(left.filter(t => !/協調會|測試主管|甲|機房搬遷|追交期|上週就記了/.test(t)), at).toEqual([]);
        }
      });

      for (const w of [1440, 390]) {
        test(`fits ${w} px`, async ({ page }) => {
          await page.setViewportSize({ width: w, height: 900 });
          const long = '很長的標題'.repeat(12) + 'x'.repeat(60);
          for (const at of ['', '/meetings', '/meetings/5', '/closures']) {
            await open(page, at, { state: { closures: [{ ...CLOSURES[0], title: long }], targets: [{ ...TARGETS[0], title: long }, ...TARGETS], meetings: [{ ...STATE.meetings[0], title: long }], work: [{ ...STATE.work[0], title: long }] } });
            await expect(page.locator('.my-main > *').first()).toBeVisible();
            await fits(page);
          }
        });
      }
    });

    test.describe('the conversation', () => {
      test('what was said', async ({ page }) => {
        await open(page);
        const said = page.locator('.aipm-msg');
        await expect(said).toHaveCount(4);
        await expect(said.nth(0).locator('.aipm-text')).toHaveText('報價收到了\n備品少兩顆');
        await expect(said.nth(0).locator('small')).toHaveText(['附 2 張截圖', '12-20 09:00']);
        await expect(said.nth(1).locator('.ai-md b')).toHaveText('兩件事');
        await expect(said.nth(1).locator('.my-sent li')).toHaveText(['到期日延後（核准人：測試主管、測試乙）', '新增「驗收」']);
        await expect(said.nth(1)).toContainText('已加入追蹤：追交期、追報價');
        await expect(said.nth(1).locator('> small')).toHaveText('12-20 09:01 · test-model · 已看過截圖');
        await expect(said.nth(2)).toHaveClass(/daily/);
        await expect(said.nth(2).locator('.aipm-tag')).toHaveText('每日對齊');
        await expect(said.nth(3).getByRole('link', { name: '打開會議紀錄' })).toHaveAttribute('href', '#/aipm/meetings/5');
        await expect(said.nth(3).locator('.my-records')).toHaveCount(0);
      });

      test('told, with a picture; the answer comes', async ({ page }) => {
        const s = await open(page), wait = later();
        s.on.chat = async () => { await wait.promise; s.state.messages.push({ id: 9, role: 'aipm', text: '記下了', at: '2026-12-22 10:00:00', uploads: [], kind: 'chat', payload: {} }); return {}; };
        await page.evaluate(b64 => {
          const d = new DataTransfer();
          d.items.add(new File([Uint8Array.from(atob(b64), c => c.charCodeAt(0))], 'a.png', { type: 'image/png' }));
          document.querySelector('.aipm-compose textarea').dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true }));
        }, PIXEL.toString('base64'));
        await expect(page.locator('.aipm-thumb')).toHaveCount(1);
        await say(page).fill(' 門禁卡發完了 ');
        await say(page).press('Control+Enter');
        await expect(page.locator('.aipm-thinking')).toBeVisible();
        await expect(btn(view(page), '送出')).toBeDisabled();
        wait.now();
        await expect(page.locator('.aipm-msg').last()).toContainText('記下了');
        expect(s.sent).toEqual([['chat', { text: '門禁卡發完了', files: 1 }]]);
        await expect(say(page)).toHaveValue('');
        await expect(page.locator('.aipm-thumb')).toHaveCount(0);
      });

      test('refused, and gone to another page and back: what was written is still there', async ({ page }) => {
        const s = await open(page);
        await btn(view(page), '送出').click();                                                           // nothing written
        await expect(say(page)).toBeFocused();
        s.on.chat = { status: 400, json: { detail: 'AI 沒有回應' } };
        await say(page).fill('門禁卡發完了');
        await btn(view(page), '送出').click();
        await expect(toast(page, 'AI 沒有回應')).toBeVisible();
        await expect(btn(view(page), '送出')).toBeEnabled();
        await expect(page.locator('.aipm-thinking')).toBeHidden();
        await page.evaluate(() => { location.hash = '#/favorites'; });
        await expect(page.locator('.page-title')).toHaveText('我的最愛');
        await page.evaluate(() => { location.hash = '#/aipm'; });
        await expect(say(page)).toHaveValue('門禁卡發完了');
        expect(s.sent.length).toBe(1);
      });

      test('what is written while it thinks is kept', async ({ page }) => {
        const s = await open(page), wait = later();
        s.on.chat = async () => { await wait.promise; s.state.messages.push({ id: 9, role: 'aipm', text: '記下了', at: '2026-12-22 10:00:00', uploads: [], kind: 'chat', payload: {} }); return {}; };
        await say(page).fill('第一件');
        await btn(view(page), '送出').click();
        await say(page).fill('第二件');
        wait.now();
        await expect(page.locator('.aipm-msg').last()).toContainText('記下了');
        await expect(say(page)).toHaveValue('第二件');
      });
    });

    test.describe('recorded with one press', () => {
      const box = page => page.locator('.my-records');
      const rec = (page, n) => box(page).locator('.my-rec').nth(n);

      test('ticked, with the item and the text as changed', async ({ page }) => {
        const s = await open(page);
        await expect(box(page).locator('p.hint')).toHaveText('會用你的名義記成各項目的留言，附上這次的 2 張截圖。可以改項目或文字。');
        await expect(rec(page, 0).locator('option')).toHaveText(['機房搬遷', '　下單', '清點備品 · 年度維護']);
        await expect(rec(page, 0).locator('select')).toHaveValue('A1');
        await expect(rec(page, 2)).toHaveText('已記錄機房搬遷上週就記了');
        await rec(page, 0).locator('select').selectOption('A');
        await rec(page, 0).locator('textarea').fill('報價收到了，高 8%');
        await rec(page, 1).getByRole('checkbox').uncheck();
        s.on['messages/2/record'] = () => ({ records: [{ ref: 'A', title: '機房搬遷', note: '報價收到了，高 8%', done: true }, RECORDS()[1], RECORDS()[2]] });
        await btn(box(page), '記錄到項目').click();
        await expect(toast(page, '已記錄 1 項')).toBeVisible();
        expect(s.sent).toEqual([['messages/2/record', { pick: [0], edits: { 0: { ref: 'A', note: '報價收到了，高 8%' }, 1: { ref: 'B', note: '少兩顆電池' } } }]]);
        await expect(rec(page, 0)).toHaveText('已記錄機房搬遷報價收到了，高 8%');
        await expect(rec(page, 1).getByRole('checkbox')).toHaveCount(1);
        await expect(box(page)).not.toContainText('null');
      });

      test('nothing ticked, refused, and an item that is not on the list any more', async ({ page }) => {
        const messages = clone(MESSAGES);
        messages[1].payload.records = [{ ref: 'C3', title: '已結案的事', note: '補一筆' }];
        const s = await open(page, '', { state: { messages } });
        await expect(rec(page, 0).locator('select')).toHaveValue('C3');
        await expect(rec(page, 0).locator('option').first()).toHaveText('已結案的事');
        await rec(page, 0).getByRole('checkbox').uncheck();
        await btn(box(page), '記錄到項目').click();
        await expect(toast(page, '請勾選要記錄的項目')).toBeVisible();
        expect(s.sent).toEqual([]);
        await rec(page, 0).getByRole('checkbox').check();
        await rec(page, 0).locator('textarea').fill('改過的字');
        s.on['messages/2/record'] = { status: 400, json: { detail: '找不到要記錄的項目' } };
        await btn(box(page), '記錄到項目').click();
        await expect(toast(page, '找不到要記錄的項目')).toBeVisible();
        await expect(rec(page, 0).locator('textarea')).toHaveValue('改過的字');
        await expect(btn(box(page), '記錄到項目')).toBeEnabled();
      });

      test('what was changed there stays when something else is told meanwhile', async ({ page }) => {
        onlyVue(vue, 'the page is made anew after every answer');
        const s = await open(page);
        s.on.chat = () => { s.state.messages.push({ id: 9, role: 'aipm', text: '記下了', at: '2026-12-22 10:00:00', uploads: [], kind: 'chat', payload: {} }); return {}; };
        await rec(page, 0).locator('textarea').fill('改過的字');
        await rec(page, 1).getByRole('checkbox').uncheck();
        await say(page).fill('另一件');
        await say(page).press('Control+Enter');
        await expect(page.locator('.aipm-msg').last()).toContainText('記下了');
        await expect(rec(page, 0).locator('textarea')).toHaveValue('改過的字');
        await expect(rec(page, 1).getByRole('checkbox')).not.toBeChecked();
      });
    });

    test.describe('meetings', () => {
      const CARDS = [{ id: 10, title: '機房搬遷', kind: 'project', status: 'ongoing' }, { id: 11, title: '日常', kind: 'ops', status: 'ongoing' }, { id: 12, title: '舊專案', kind: 'project', status: 'complete', history: true }]
        .map(c => ({ assignees: [], tags: [], sort_order: c.id, comments: 0, description: '', owner: null, project_id: null, start_at: null, due_at: null, updated_at: 'a', ...c }));
      const field = (page, name) => view(page).locator('label.field', { hasText: name }).locator('input, select');

      test('the list, and notes made into minutes', async ({ page }) => {
        const s = await open(page, '/meetings', { cards: CARDS });
        await expect(view(page).getByRole('heading', { name: '會議紀錄（2）' })).toBeVisible();
        await expect(page.locator('.my-main .my-work')).toHaveText(['UPS 協調會2026-12-21', '週會2026-12-14 · 別人整理的']);
        await expect(field(page, '日期')).toHaveValue(day(0));
        await page.waitForFunction(() => window.TTBoard?.all?.().length);
        await expect.poll(() => field(page, '相關專案').locator('option').allTextContents()).toEqual(['（由賈維斯判斷）', '機房搬遷']);
        await btn(view(page), '整理會議紀錄').click();
        await expect(toast(page, '請貼上會議內容')).toBeVisible();
        await expect(view(page).locator('textarea')).toBeFocused();
        await field(page, '會議名稱').fill(' UPS 更換 ');
        await field(page, '日期').fill('2026-12-21');
        await field(page, '相關專案').selectOption('10');
        await view(page).locator('textarea').fill('甲：電池要換了\n乙：好，年底前');
        s.on.meetings = { status: 400, json: { detail: 'AI 沒有回應' } };
        await btn(view(page), '整理會議紀錄').click();
        await expect(view(page).locator('.ai-err')).toHaveText('AI 沒有回應');
        await expect(view(page).locator('textarea')).toHaveValue('甲：電池要換了\n乙：好，年底前');
        const wait = later();
        s.on.meetings = async () => { await wait.promise; return { id: 5 }; };
        await btn(view(page), '整理會議紀錄').click();
        await expect(view(page).locator('.ai-wait')).toContainText('賈維斯正在整理會議紀錄…');
        await expect(btn(view(page), '整理會議紀錄')).toBeDisabled();
        wait.now();
        await expect(view(page).locator('.my-meeting h2')).toHaveText('UPS 協調會');
        expect(s.sent[1]).toEqual(['meetings', { title: 'UPS 更換', held_on: '2026-12-21', text: '甲：電池要換了\n乙：好，年底前', project_id: 10 }]);
      });

      test('left while the notes are being worked on: one is not taken away from the other page', async ({ page }) => {
        const s = await open(page, '/meetings'), wait = later();
        s.on.meetings = async () => { await wait.promise; return { id: 5 }; };
        await view(page).locator('textarea').fill('甲：電池要換了，乙：好');
        await btn(view(page), '整理會議紀錄').click();
        await expect(view(page).locator('.ai-wait')).toBeVisible();
        await page.evaluate(() => { location.hash = '#/favorites'; });
        await expect(page.locator('.page-title')).toHaveText('我的最愛');
        wait.now();
        await page.waitForTimeout(400);
        await expect(page.locator('.page-title')).toHaveText('我的最愛');
      });

      test('one of them', async ({ page }) => {
        const s = await open(page, '/meetings/5'), m = page.locator('.my-meeting');
        await expect(m.locator('h2')).toHaveText('UPS 協調會');
        await expect(m.locator('h2 + p')).toHaveText('2026-12-21 · 出席：甲、乙');
        await expect(m.locator('.ai-md b')).toHaveText('更換');
        await expect(m.locator('.my-sec h4')).toHaveText(['討論重點', '決議', '待辦', '未決問題']);
        await expect(m.locator('.my-sec li')).toHaveText(['電池老化', '年底前換', '下單 · 負責 測試甲 · 2026-12-30 前', '通知住戶', '誰去現場？']);
        await expect(m.locator('.my-sent li')).toHaveText('新增「下單」（核准人：測試主管）');
        await expect(m.locator('.my-records p.hint')).toHaveText('會用你的名義記成各項目的留言。可以改項目或文字。');
        await m.locator('summary').click();
        await expect(m.locator('.my-raw pre')).toHaveText('甲：電池要換\n乙：好');
        s.on['meetings/5/record'] = { records: [{ ref: 'A1', title: '下單', note: '年底前換電池', done: true }] };
        await btn(m, '記錄到項目').click();
        await expect(m.locator('.my-rec.done')).toHaveCount(1);
        await expect(btn(m, '記錄到項目')).toHaveCount(0);
        expect(s.sent[0][0]).toBe('meetings/5/record');
        await m.getByRole('link', { name: '所有會議' }).click();
        await expect(view(page).getByRole('heading', { name: '會議紀錄（2）' })).toBeVisible();
      });

      test('one that is not there', async ({ page }) => {
        await open(page, '/meetings/77');
        await expect(page.locator('.my-main .ai-err')).toHaveText('找不到這場會議');
      });
    });

    test.describe('what was finished', () => {
      const one = (page, title) => page.locator('.my-close').filter({ has: page.locator('b', { hasText: title }) });
      const without = (s, ...ids) => { s.state.closures = s.state.closures.filter(c => !ids.includes(c.id)); s.state.closures_total = s.state.closures.length; s.state.closures_others = s.state.closures.filter(c => c.user_id !== 2).length; };

      test('a summary, by 賈維斯 or by hand', async ({ page }) => {
        const s = await open(page, '/closures'), c = one(page, '更換電池');
        await expect(view(page).getByRole('heading', { name: '結案對齊（3）' })).toBeVisible();
        await expect(c.locator('.aipm-it-head small')).toHaveText('完成於 2026-12-19');
        await expect(one(page, '測試電池').locator('.aipm-it-head small')).toHaveText('機房搬遷 · 完成於 2026-12-20');          // the day in Taipei
        await expect(c.locator('.my-checks li')).toHaveText(['有說明', '沒有附件']);
        await expect(c.locator('.my-checks li').nth(1)).toHaveClass('no');
        await btn(c, '完成對齊').click();
        await expect(toast(page, '請寫一段結案摘要')).toBeVisible();
        s.on['closures/31/draft'] = { text: '已更換 8 顆電池。' };
        await btn(c, '賈維斯幫我寫').click();
        await expect(c.locator('textarea')).toHaveValue('已更換 8 顆電池。');
        await c.locator('textarea').fill('已更換 8 顆電池，測試正常。 ');
        s.on['closures/31/align'] = () => { without(s, 31); return {}; };
        await btn(c, '完成對齊').click();
        await expect(c).toHaveCount(0);
        await expect(toast(page, '已完成結案對齊')).toBeVisible();
        expect(s.sent).toEqual([['closures/31/draft', null], ['closures/31/align', { summary: '已更換 8 顆電池，測試正常。' }]]);
        await expect(page.locator('.nav-item .badge-alert[data-aipm-badge]')).toHaveText('2');
      });

      test('what is written for one stays when another is done with', async ({ page }) => {
        const s = await open(page, '/closures');
        await one(page, '貼標籤').locator('textarea').fill('寫到一半');
        s.on['closures/31/skip'] = () => { without(s, 31); return {}; };
        await btn(one(page, '更換電池'), '略過').click();
        await expect(one(page, '更換電池')).toHaveCount(0);
        await expect(toast(page, '已略過 1 項')).toBeVisible();
        await expect(one(page, '貼標籤').locator('textarea')).toHaveValue('寫到一半');
      });

      test('skipping what has a summary is asked about', async ({ page }) => {
        const s = await open(page, '/closures'), c = one(page, '更換電池');
        await c.locator('textarea').fill('寫好了');
        const asked = [];
        page.on('dialog', d => { asked.push(d.message()); d[asked.length === 1 ? 'dismiss' : 'accept'](); });
        await btn(c, '略過').click();
        expect(s.sent).toEqual([]);
        await expect(c.locator('textarea')).toHaveValue('寫好了');
        s.on['closures/31/skip'] = () => { without(s, 31); return {}; };
        await btn(c, '略過').click();
        await expect(c).toHaveCount(0);
        expect(asked).toEqual(['略過後，已經寫的摘要不會保留。確定嗎？', '略過後，已經寫的摘要不會保留。確定嗎？']);
      });

      test('all of mine, or everything', async ({ page }) => {
        const s = await open(page, '/closures'), asked = [];
        page.on('dialog', d => { asked.push(d.message()); d.accept(); });
        s.on['closures/skip'] = b => { without(s, ...(b.others ? [32] : [31, 33])); return { skipped: b.others ? 1 : 2 }; };
        await btn(view(page), '略過我負責的 2 項').click();
        await expect(page.locator('.my-close')).toHaveCount(1);
        await expect(toast(page, '已略過 2 項')).toBeVisible();
        await expect(btn(view(page), /^略過我負責的/)).toHaveCount(0);
        await btn(view(page), '全部略過（1）').click();
        await expect(view(page)).toContainText('沒有等你對齊的結案。');
        expect(asked).toEqual(['略過 2 項結案對齊？項目本身不會改變，也不會留下摘要。', '略過 1 項結案對齊？項目本身不會改變，也不會留下摘要。\n其中 1 項由其他同事負責，他們的清單也會一起清掉。']);
        expect(s.sent).toEqual([['closures/skip', { last: 33, others: false }], ['closures/skip', { last: 32, others: true }]]);
      });

      test('more than are listed', async ({ page }) => {
        await open(page, '/closures', { state: { closures_total: 80 } });
        await expect(view(page)).toContainText('先列出最新的 3 項。');
      });

      test('a draft that comes late does not take away what was written meanwhile', async ({ page }) => {
        const s = await open(page, '/closures'), c = one(page, '更換電池'), wait = later();
        s.on['closures/31/draft'] = async () => { await wait.promise; return { text: '草稿' }; };
        await btn(c, '賈維斯幫我寫').click();
        await c.locator('textarea').fill('我自己寫的');
        wait.now();
        await expect(btn(c, '賈維斯幫我寫')).toBeEnabled();
        await expect(c.locator('textarea')).toHaveValue('我自己寫的\n\n草稿');
      });
    });
  });
}
