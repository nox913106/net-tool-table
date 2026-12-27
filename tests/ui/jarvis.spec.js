/* 賈維斯, the window of one project (window.TTAIPM), with answers made up here: made with Vue (ui/src/ai/Panel.vue) and the one before it (frontend/assets/js/aipm.js).
   No AI service is asked: the tests look at what is shown and at what is sent. */
const { test, expect, fits, startWith, onlyVue, undisturbed } = require('./app');

const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const item = (id, kind, title, f = {}) => ({ id, kind, title, card_id: 10, code: null, detail: null, status: 'pending', assignee_id: null, assignee: null, options: null, action: null, undo: null, risk: 'low',
  source: 'chat', created_at: '2026-12-20 09:30:00', due: null, error: null, answer: null, done_by_name: null, ...f });
const ITEMS = [
  item(1, 'question', '報價有效到哪一天？', { code: 'A1', detail: '會影響下單的日期', assignee_id: 2, assignee: '測試主管', options: ['月底', '下個月'] }),
  item(2, 'question', '停機時間談好了嗎？', { assignee_id: 2, assignee: '測試主管' }),
  item(3, 'question', '備品放在哪裡？', { assignee_id: 3, assignee: '測試甲' }),
  item(4, 'proposal', '新增「通知住戶」', { risk: 'high', detail: '停機前要先說', action: { action: 'add_subtask', text: '停機前三天貼公告', start: '2026-12-21', due: '2026-12-22', assignee: '測試甲' } }),
  item(5, 'proposal', '到期日延後', { action: { action: 'set_dates', due: '2026-12-30' }, error: '這一項已經完成' }),
  item(6, 'tracking', '追廠商的交期', { code: 'A2', due: '2026-12-28', detail: '還沒回信' }),
  item(7, 'proposal', '補充說明', { status: 'applied', undo: true, action: { action: 'append_note', text: '舊的說明' }, done_by_name: '測試主管' }),
  item(8, 'question', '誰去現場？', { status: 'answered', answer: '測試甲', done_by_name: '測試主管' }),
];
const MESSAGES = [
  { id: 1, role: 'user', text: '報價收到了\n比預算高', who: '測試主管', at: '2026-12-20 09:00:00', images: [{ id: 5, task: 10 }], payload: null },
  { id: 2, role: 'aipm', text: '先確認**預算**。\n\n- 問廠商\n- 問主管', source: 'chat', at: '2026-12-20 09:01:00', images: [],
    payload: { understanding: '報價高於預算', forecast: [{ severity: 'high', code: 'A1', text: '可能延後下單' }, { severity: 'low', text: '備品還夠' }], model: 'test-model', images_seen: 1 } },
];
const STATE = { root: { id: 10, title: '機房搬遷', kind: 'project', status: 'ongoing' }, history: false, enabled: true, me: 2, vision: true, can_approve: true, approvers: ['測試主管'], patrol: '08:30',
  run: { last_at: '2026-12-20 08:30:00', last_error: null }, messages: MESSAGES, items: ITEMS, signals: [{ severity: 'high', code: 'A1', title: '下單', text: '已經逾期 3 天' }],
  targets: [{ code: 'A', title: '機房搬遷', kind: 'card', card: 10, sub: null, level: 1, status: 'ongoing' }, { code: 'A1', title: '下單', kind: 'sub', card: 10, sub: 71, level: 2, status: 'ongoing' },
    { code: 'A2', title: '佈線', kind: 'sub', card: 10, sub: 72, level: 2, status: 'new' }],
  counts: { items: 12, done: 3, pct: 25, overdue: 1, blocked: 0 } };
const clone = x => JSON.parse(JSON.stringify(x));
const later = () => { let now; const promise = new Promise(r => { now = r; }); return { promise, now }; };

for (const vue of [true, false]) {
  test.describe(vue ? 'Vue' : 'before', () => {
    /** The window for card 10. state: changes to STATE. on[path]: the answer to a POST (a value or a function of what was sent; { status, json }: refused). sent: what was posted. */
    const start = async (page, { lang, other = {}, load } = {}) => {
      const s = { state: clone(STATE), on: {}, sent: [] };
      await startWith(page, { vue_pages: vue, lang });
      await undisturbed(page);
      await page.route('**/api/ai/status', r => r.fulfill({ json: { enabled: true, mode: 'fallback', usable: 1 } }));
      await page.route('**/api/tasks/*/images/*', r => r.fulfill({ contentType: 'image/png', body: PIXEL }));
      await page.route(/\/api\/(aipm|tasks\/\d+\/images$)/, async r => {
        const q = r.request(), path = new URL(q.url()).pathname.replace('/api/', '');
        if (path === 'aipm-my/count') return r.fulfill({ json: { closures: 0, enabled: true } });
        if (q.method() === 'GET') {
          const n = Number(path.split('/')[1]);
          if (load) await load(n);
          return r.fulfill(n === 10 ? { json: s.state } : other[n] ? { json: other[n] } : { status: 404, json: { detail: '找不到卡片' } });
        }
        const body = path.endsWith('/images') ? 'a picture' : q.postDataJSON();
        s.sent.push([path, body]);
        const a = s.on[path] ?? (path.endsWith('/images') ? { id: 900 + s.sent.length } : s.state), got = await (typeof a === 'function' ? a(body) : a);
        return got.json ? r.fulfill(got) : r.fulfill({ json: got });
      });
      await page.goto('/#/favorites');
      await page.waitForFunction(() => window.TTAIPM && window.TTAI?.on);
      return s;
    };
    const win = page => page.getByRole('dialog', { name: '賈維斯' });
    const show = async (page, id = 10, opts = {}) => {
      await page.evaluate(([i, o]) => { TTAIPM.open(i, o); }, [id, opts]);
      await expect(page.locator('.vue-page > .aipm-wrap')).toHaveCount(vue ? 1 : 0);                      // really that version
    };
    const open = async (page, o = {}) => { const s = await start(page, o); if (o.state) Object.assign(s.state, o.state); await show(page, 10, o.opts); await expect(win(page).locator('.aipm-head h2')).toHaveText('賈維斯 · 機房搬遷'); return s; };
    const btn = (at, name) => at.getByRole('button', { name, exact: true });
    const option = (at, text) => at.locator('.aipm-opt', { hasText: text });                              // not by its name: the one picked has a ✓
    const it = (page, title) => win(page).locator('.aipm-item', { hasText: title });
    const say = page => win(page).locator('.aipm-compose textarea');
    const about = page => win(page).getByTitle('這段說明屬於哪個項目');
    const pictures = (page, ...names) => page.evaluate(([list, b64]) => {
      const d = new DataTransfer(), bin = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
      list.forEach(n => d.items.add(new File([bin], n, { type: n.endsWith('.png') ? 'image/png' : 'text/plain' })));
      document.querySelector('.aipm-compose textarea').dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true }));
    }, [names, PIXEL.toString('base64')]);

    test.describe('what is shown', () => {
      test('who it is and what was said', async ({ page }) => {
        await open(page);
        await expect(win(page).locator('.aipm-sub span')).toHaveText(['專案', '你可以核准賈維斯的變更', '可以看截圖', '每日巡檢 08:30', '上次檢視 12-20 08:30']);
        const said = win(page).locator('.aipm-msg');
        await expect(said).toHaveCount(2);
        await expect(said.nth(0).locator('.aipm-text')).toHaveText('報價收到了\n比預算高');
        await expect(said.nth(0).locator('a.aipm-pic')).toHaveAttribute('href', '/api/tasks/10/images/5');
        await expect(said.nth(0).locator('small')).toHaveText('測試主管 · 12-20 09:00');
        await expect(said.nth(1).locator('.aipm-und')).toHaveText('我的理解：報價高於預算');
        await expect(said.nth(1).locator('.ai-md b')).toHaveText('預算');
        await expect(said.nth(1).locator('.ai-md li')).toHaveText(['問廠商', '問主管']);
        await expect(said.nth(1).locator('.aipm-fc li')).toHaveText(['高A1可能延後下單', '低備品還夠']);
        await expect(said.nth(1).locator('small')).toHaveText('對話 · 12-20 09:01 · test-model · 已看過截圖');
      });

      test('what is waiting', async ({ page }) => {
        await open(page);
        await expect(win(page).locator('.aipm-chips .ai-chip')).toHaveText(['項目12', '完成3（25%）', '逾期1', '卡住0']);
        await expect(win(page).locator('.aipm-sec > summary')).toHaveText(['賈維斯的問題3', '建議的變更（待核准）2', '已核准的變更（可復原）1', '待追蹤事項1', '系統偵測到的狀況1', '已處理2']);
        expect(await win(page).locator('.aipm-sec').evaluateAll(l => l.map(d => d.open))).toEqual([true, true, false, true, true, false]);
        await expect(it(page, '報價有效')).toContainText('為什麼問：會影響下單的日期');
        await expect(it(page, '報價有效')).toContainText('請 測試主管 回答');
        await expect(it(page, '通知住戶').locator('.aipm-it-head')).toHaveText('新增工作新增「通知住戶」影響較大');
        await expect(it(page, '通知住戶')).toContainText('開始 2026-12-21 · 到期 2026-12-22 · 負責 測試甲');
        await expect(it(page, '通知住戶').locator('pre')).toHaveText('停機前三天貼公告');
        await expect(it(page, '到期日延後').locator('.ai-err')).toHaveText('無法套用：這一項已經完成');
        await expect(it(page, '追廠商').locator('.aipm-it-head')).toHaveText('A2追廠商的交期12-28 前');
        await expect(win(page).locator('.aipm-sig li')).toHaveText('A1下單：已經逾期 3 天');
        await win(page).locator('.aipm-sec > summary', { hasText: '已處理' }).click();
        await expect(win(page).locator('.aipm-done li')).toHaveText(['已採用補充說明 · 測試主管', '已回答誰去現場？ → 測試甲 · 測試主管']);
      });

      test('nothing yet', async ({ page }) => {
        await open(page, { state: { messages: [], items: [], signals: [] } });
        await expect(win(page).locator('.aipm-intro')).toContainText('我是賈維斯，這個專案的 AI 專案經理');
        for (const t of ['目前沒有問題。', '目前沒有待核准的變更。', '目前沒有要追蹤的事。', '沒有偵測到問題。']) await expect(win(page).getByText(t)).toBeAttached();
        await expect(win(page).locator('.aipm-sec')).toHaveCount(4);
      });

      test('somebody who does not approve: what is suggested waits, and the questions of others cannot be answered', async ({ page }) => {
        await open(page, { state: { can_approve: false, me: 3, vision: false, approvers: ['測試主管', '測試乙'], run: { last_at: null, last_error: '連不上' } } });
        await expect(win(page).locator('.aipm-sub span')).toHaveText(['專案', '變更由 測試主管、測試乙 核准', '看不到截圖（只依文字）', '每日巡檢 08:30', '上次背景檢視失敗：連不上']);
        await expect(win(page).locator('.aipm-rule')).toHaveText('只有專案負責人或看板管理人可以核准（測試主管、測試乙）。');
        await expect(it(page, '通知住戶')).toContainText('等待核准');
        await expect(it(page, '通知住戶').getByRole('button')).toHaveCount(0);
        await expect(it(page, '報價有效')).toContainText('等 測試主管 回答');
        await expect(it(page, '報價有效').locator('input, button')).toHaveCount(0);
        await expect(it(page, '備品放在').locator('input')).toHaveCount(1);
        await expect(win(page).locator('.aipm-sec > summary', { hasText: '已核准的變更' })).toHaveCount(0);
        await expect(win(page).getByText('目前的 AI 服務看不到圖片')).toBeVisible();
      });

      test('a project in 歷史區, and an AI that is off: only to look at', async ({ page }) => {
        const s = await open(page, { state: { history: true } });
        await expect(win(page).getByText('歷史區的專案只能查看。')).toBeVisible();
        await expect(btn(win(page), '請賈維斯檢視')).toHaveCount(0);
        await expect(say(page)).toHaveCount(0);
        Object.assign(s.state, { history: false, enabled: false });
        await show(page);
        await expect(win(page).locator('.aipm-chat')).toContainText('賈維斯尚未啟用');
        await expect(say(page)).toHaveCount(0);
      });

      test('it cannot be read', async ({ page }) => {
        await start(page);
        await show(page, 11);
        await expect(win(page).locator('.ai-err')).toHaveText('找不到卡片');
        await btn(win(page), '關閉視窗').click();
        await expect(win(page)).toHaveCount(0);
      });

      test('in English', async ({ page }) => {
        await start(page, { lang: 'en' });
        await show(page);
        await expect(page.locator('.aipm-head h2')).toHaveText('Jarvis · 機房搬遷');
        const left = await page.locator('.aipm').evaluate(b => [...b.querySelectorAll('button, label, summary b, .aipm-chips small, .aipm-rule')].map(x => x.textContent).filter(t => /[\u4e00-\u9fff]/.test(t)));
        expect(left.filter(t => !/月底|下個月/.test(t))).toEqual([]);
      });

      for (const [w, h] of [[1440, 900], [390, 844]]) {
        test(`fits ${w} px`, async ({ page }) => {
          await page.setViewportSize({ width: w, height: h });
          await open(page, { state: { items: [...clone(ITEMS), item(20, 'question', '很長的問題'.repeat(12), { assignee_id: 2, options: ['很長的選項'.repeat(9), 'x'.repeat(80)] })] } });
          await fits(page);
          const chat = win(page).locator('.aipm-chat'), board = win(page).locator('.aipm-board'), tab = win(page).getByRole('button', { name: /^待處理/ });
          await expect(chat).toBeVisible();
          if (w > 900) { await expect(board).toBeVisible(); await expect(tab).toBeHidden(); return; }
          await expect(board).toBeHidden();
          await expect(tab).toHaveText('待處理 7');
          await tab.click();
          await expect(tab).toHaveAttribute('aria-pressed', 'true');
          await expect(board).toBeVisible();
          await expect(chat).toBeHidden();
          await fits(page);
        });
      }
    });

    test.describe('told what happened', () => {
      test('the item, the text and the pictures; also a comment', async ({ page }) => {
        const s = await open(page, { opts: { target: { card: 10, sub: 71 } } });
        await expect(about(page)).toHaveValue('10:71');
        await expect(about(page).locator('option')).toHaveText(['A 機房搬遷', '　A1 下單', '　A2 佈線']);
        await pictures(page, 'a.png', 'note.txt', 'b.png');
        await expect(win(page).locator('.aipm-thumb')).toHaveCount(2);
        await win(page).locator('.aipm-thumb').first().hover();
        await expect(win(page).locator('.aipm-thumb').first().getByRole('button', { name: '移除' })).toHaveCSS('opacity', '1');
        await win(page).locator('.aipm-thumb').first().getByRole('button', { name: '移除' }).click();
        await expect(win(page).locator('.aipm-thumb')).toHaveCount(1);
        await about(page).selectOption('10:72');
        await say(page).fill('  線路接好了  ');
        s.on['aipm/10/chat'] = () => ({ ...s.state, messages: [...s.state.messages, { id: 3, role: 'aipm', text: '記下了', source: 'chat', at: '2026-12-20 10:00:00', images: [], payload: {} }] });
        await btn(win(page), '送出').click();
        await expect(win(page).locator('.aipm-msg').last()).toContainText('記下了');
        expect(s.sent).toEqual([['tasks/10/images', 'a picture'], ['aipm/10/chat', { text: '線路接好了', images: [901], card: 10, sub: 72, code: 'A2', record: true }]]);
        await expect(say(page)).toHaveValue('');
        await expect(win(page).locator('.aipm-thumb')).toHaveCount(0);
        await expect(about(page)).toHaveValue('10:72');                                                   // the next note is about the same
      });

      test('Ctrl+Enter sends; nothing written: nothing is sent', async ({ page }) => {
        const s = await open(page);
        await btn(win(page), '送出').click();
        await expect(say(page)).toBeFocused();
        await win(page).getByText('同時記錄為留言').click();
        await say(page).fill('只問一下');
        await say(page).press('Control+Enter');
        await expect(say(page)).toHaveValue('');
        expect(s.sent).toEqual([['aipm/10/chat', { text: '只問一下', images: [], card: 10, sub: null, code: 'A', record: false }]]);
      });

      test('at most six pictures', async ({ page }) => {
        await open(page);
        await pictures(page, ...[...'abcdefgh'].map(c => c + '.png'));
        await expect(win(page).locator('.aipm-thumb')).toHaveCount(6);
        await expect(page.locator('.toast', { hasText: '一次最多 6 張截圖' })).toBeVisible();
      });

      test('while it thinks nothing else can be pressed, and it says so', async ({ page }) => {
        const s = await open(page), wait = later();
        s.on['aipm/10/chat'] = async () => { await wait.promise; return s.state; };
        await say(page).fill('報價收到了');
        await btn(win(page), '送出').click();
        await expect(win(page).locator('.aipm-thinking')).toHaveText('賈維斯正在讀專案…');
        await expect(win(page).locator('.aipm-thinking')).toBeVisible();
        for (const b of ['送出', '請賈維斯檢視']) await expect(btn(win(page), b)).toBeDisabled();
        await expect(btn(it(page, '通知住戶'), '核准採用')).toBeDisabled();
        await expect(btn(win(page), '關閉視窗')).toBeEnabled();
        wait.now();
        await expect(win(page).locator('.aipm-thinking')).toBeHidden();
        await expect(btn(win(page), '送出')).toBeEnabled();
      });

      test('refused: what was written, the pictures and the tick stay', async ({ page }) => {
        const s = await open(page);
        s.on['aipm/10/chat'] = { status: 400, json: { detail: 'AI 沒有回應' } };
        await pictures(page, 'a.png');
        await win(page).getByText('同時記錄為留言').click();
        await about(page).selectOption('10:71');
        await say(page).fill('報價收到了');
        await btn(win(page), '送出').click();
        await expect(page.locator('.toast', { hasText: 'AI 沒有回應' })).toBeVisible();
        await expect(say(page)).toHaveValue('報價收到了');
        await expect(win(page).locator('.aipm-thumb')).toHaveCount(1);
        await expect(about(page)).toHaveValue('10:71');
        await expect(win(page).getByRole('checkbox')).not.toBeChecked();
        await expect(btn(win(page), '送出')).toBeEnabled();
      });

      test('no answer, but the note is a comment by then: sent again it is not a second one, and the picture is not sent twice', async ({ page }) => {
        const s = await open(page);
        s.on['aipm/10/chat'] = { status: 400, json: { detail: { msg: 'AI 沒有回應', recorded: true } } };
        await pictures(page, 'a.png');
        await say(page).fill('報價收到了');
        await btn(win(page), '送出').click();
        await expect(page.locator('.toast', { hasText: 'AI 沒有回應' })).toBeVisible();
        await expect(win(page).getByRole('checkbox')).not.toBeChecked();
        delete s.on['aipm/10/chat'];
        await btn(win(page), '送出').click();
        await expect(say(page)).toHaveValue('');
        await expect(win(page).getByRole('checkbox')).toBeChecked();                                     // the next note is a comment again
        expect(s.sent.map(x => [x[0], x[1].record, x[1].images])).toEqual([['tasks/10/images', undefined, undefined], ['aipm/10/chat', true, [901]], ['aipm/10/chat', false, [901]]]);
      });

      test('what is written while it thinks is kept', async ({ page }) => {
        const s = await open(page), wait = later();
        s.on['aipm/10/chat'] = async () => { await wait.promise; return s.state; };
        await say(page).fill('第一件');
        await btn(win(page), '送出').click();
        await expect(win(page).locator('.aipm-thinking')).toBeVisible();
        await say(page).fill('第二件');
        wait.now();
        await expect(win(page).locator('.aipm-thinking')).toBeHidden();
        await expect(say(page)).toHaveValue('第二件');
      });

      test('asked to look at the project; a warning is said', async ({ page }) => {
        const s = await open(page);
        s.on['aipm/10/review'] = () => ({ ...s.state, warning: '只看了前 200 項' });
        await btn(win(page), '請賈維斯檢視').click();
        await expect(page.locator('.toast', { hasText: '只看了前 200 項' })).toBeVisible();
        expect(s.sent.map(x => x[0])).toEqual(['aipm/10/review']);
      });
    });

    test.describe('questions', () => {
      const bar = page => win(page).locator('.aipm-qbar');

      test('several are answered together', async ({ page }) => {
        const s = await open(page), a = it(page, '報價有效'), b = it(page, '停機時間');
        await expect(bar(page)).toContainText('已填 0 / 3 題');
        await expect(btn(bar(page), '送出回答')).toBeDisabled();
        await option(a, '月底').click();
        await expect(option(a, '月底')).toHaveAttribute('aria-pressed', 'true');
        await expect(a).toHaveClass(/is-filled/);
        await option(a, '月底').click();                                                                     // again: not picked any more
        await expect(bar(page)).toContainText('已填 0 / 3 題');
        await option(a, '下個月').click();
        await a.locator('input').pressSequentially('到 1/5');                                               // own words instead
        await expect(option(a, '下個月')).toHaveAttribute('aria-pressed', 'false');
        await b.locator('input').fill('談好了');
        await b.locator('input').press('Enter');                                                          // does not send
        await expect(bar(page)).toContainText('已填 2 / 3 題');
        expect(s.sent).toEqual([]);
        s.on['aipm/10/answers'] = () => { s.state.items = s.state.items.filter(i => i.id > 2); return s.state; };
        await btn(bar(page), '送出 2 個回答，讓賈維斯一起調整').click();
        await expect(it(page, '停機時間')).toHaveCount(0);
        expect(s.sent).toEqual([['aipm/10/answers', { answers: [{ id: 1, text: '到 1/5' }, { id: 2, text: '談好了' }] }]]);
        await expect(bar(page)).toContainText('已填 0 / 1 題');
      });

      test('what is filled in stays when something else is done', async ({ page }) => {
        const s = await open(page);
        await option(it(page, '報價有效'), '月底').click();
        await it(page, '停機時間').locator('input').fill('還沒');
        await say(page).fill('草稿');
        s.on['aipm/items/6/resolve'] = () => { s.state.items = s.state.items.filter(i => i.id !== 6); return s.state; };
        await btn(it(page, '追廠商'), '已完成').click();
        await expect(it(page, '追廠商')).toHaveCount(0);
        await expect(option(it(page, '報價有效'), '月底')).toHaveAttribute('aria-pressed', 'true');
        await expect(it(page, '停機時間').locator('input')).toHaveValue('還沒');
        await expect(say(page)).toHaveValue('草稿');
        await expect(bar(page)).toContainText('已填 2 / 3 題');
      });

      test('one is skipped', async ({ page }) => {
        const s = await open(page);
        s.on['aipm/items/2/dismiss'] = () => { s.state.items = s.state.items.filter(i => i.id !== 2); return s.state; };
        await btn(it(page, '停機時間'), '略過').click();
        await expect(it(page, '停機時間')).toHaveCount(0);
        expect(s.sent.map(x => x[0])).toEqual(['aipm/items/2/dismiss']);
      });
    });

    test.describe('changes', () => {
      test('taken over, skipped, put back; the board is read again afterwards', async ({ page }) => {
        const s = await open(page);
        await page.evaluate(() => { window.read = 0; const was = TTBoard.load; TTBoard.load = (...a) => { read += 1; return was(...a); }; });
        const gone = id => () => { s.state.items = s.state.items.filter(i => i.id !== id); return s.state; };
        s.on['aipm/items/4/apply'] = gone(4); s.on['aipm/items/5/dismiss'] = gone(5); s.on['aipm/items/7/undo'] = gone(7);
        await btn(it(page, '通知住戶'), '核准採用').click();
        await expect(it(page, '通知住戶')).toHaveCount(0);
        await btn(it(page, '到期日延後'), '略過').click();
        await expect(it(page, '到期日延後')).toHaveCount(0);
        await win(page).locator('.aipm-sec > summary', { hasText: '已核准的變更' }).click();
        await btn(it(page, '補充說明'), '復原').click();
        await expect(it(page, '補充說明')).toHaveCount(0);
        expect(s.sent.map(x => x[0])).toEqual(['aipm/items/4/apply', 'aipm/items/5/dismiss', 'aipm/items/7/undo']);
        const before = await page.evaluate(() => read);
        await btn(win(page), '關閉視窗').click();
        await expect.poll(() => page.evaluate(() => read)).toBeGreaterThan(before);
      });

      test('refused: said, and it can be pressed again', async ({ page }) => {
        const s = await open(page);
        s.on['aipm/items/4/apply'] = { status: 409, json: { detail: '這一項已經結案' } };
        await btn(it(page, '通知住戶'), '核准採用').click();
        await expect(page.locator('.toast', { hasText: '這一項已經結案' })).toBeVisible();
        await expect(btn(it(page, '通知住戶'), '核准採用')).toBeEnabled();
      });

      test('what is folded and scrolled stays', async ({ page }) => {
        onlyVue(vue, 'everything is drawn again after every press');
        const s = await open(page, { state: { items: [...clone(ITEMS), ...Array.from({ length: 15 }, (_, i) => item(40 + i, 'tracking', `要追的事 ${i}`))] } });
        await win(page).locator('.aipm-sec > summary', { hasText: '賈維斯的問題' }).click();
        await win(page).locator('.aipm-sec > summary', { hasText: '已處理' }).click();
        const board = win(page).locator('.aipm-board');
        await board.evaluate(b => { b.scrollTop = 300; });
        s.on['aipm/items/45/resolve'] = () => { s.state.items = s.state.items.filter(i => i.id !== 45); return s.state; };
        await btn(it(page, '要追的事 5'), '已完成').click();
        await expect(it(page, '要追的事 5')).toHaveCount(0);
        expect(await win(page).locator('.aipm-sec').evaluateAll(l => l.map(d => d.open))).toEqual([false, true, false, true, true, true]);
        expect(await board.evaluate(b => b.scrollTop)).toBeGreaterThan(200);
      });
    });

    test.describe('closing', () => {
      test('while it thinks: the answer that comes later is not an error, and the board shows what was changed', async ({ page }) => {
        const s = await open(page), wait = later();
        s.on['aipm/items/4/apply'] = async () => { await wait.promise; return s.state; };
        await btn(it(page, '通知住戶'), '核准採用').click();
        await btn(win(page), '關閉視窗').click();
        await expect(win(page)).toHaveCount(0);
        const read = page.waitForRequest(q => new URL(q.url()).pathname === '/api/tasks');
        wait.now();
        await read;
        await page.waitForTimeout(200);
        await expect(page.locator('.toast')).toHaveCount(0);
      });

      test('Esc, the ✕ and a press beside it', async ({ page }) => {
        await open(page);
        await page.keyboard.press('Escape');
        await expect(win(page)).toHaveCount(0);
        await show(page);
        await btn(win(page), '關閉視窗').click();
        await expect(win(page)).toHaveCount(0);
        await show(page);
        await expect(win(page).locator('.aipm-head h2')).toBeVisible();
        await page.locator('.aipm-wrap').click({ position: { x: 4, y: 4 } });
        await expect(win(page)).toHaveCount(0);
      });

      test('the Esc of an input method does not close it', async ({ page }) => {
        await open(page);
        await say(page).evaluate(b => b.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', keyCode: 229, isComposing: true, bubbles: true, cancelable: true })));
        await expect(win(page)).toBeVisible();
      });

      test('another card is opened while the first is still being read, or thinks: its answer does not show up there', async ({ page }) => {
        const wait = later(), think = later(), B = { ...clone(STATE), root: { id: 12, title: '另一個專案', kind: 'project', status: 'ongoing' }, messages: [], items: [] };
        const s = await start(page, { other: { 12: B }, load: async n => { if (n === 10) await wait.promise; } });
        const title = win(page).locator('.aipm-head h2');
        await show(page, 10);
        await show(page, 12);
        await expect(title).toHaveText('賈維斯 · 另一個專案');
        wait.now();
        await page.waitForTimeout(300);
        await expect(title).toHaveText('賈維斯 · 另一個專案');
        await expect(win(page)).toHaveCount(1);
        s.on['aipm/12/review'] = async () => { await think.promise; return B; };
        await btn(win(page), '請賈維斯檢視').click();
        await show(page, 10);
        await expect(title).toHaveText('賈維斯 · 機房搬遷');
        think.now();
        await page.waitForTimeout(300);
        await expect(title).toHaveText('賈維斯 · 機房搬遷');
      });
    });
  });
}
