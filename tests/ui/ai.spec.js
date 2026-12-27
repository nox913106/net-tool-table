/* AI 助理 (#/ai) and the window 「AI 建議」, with answers made up here: made with Vue (ui/src/pages/Assistant.vue, ui/src/ai/Suggest.vue) and the ones before (frontend/assets/js/aiassist.js). */
const { test, expect, fits, startWith, onlyVue, day, VUE_DIALOG, undisturbed } = require('./app');

const said = (name, text, f = {}) => ({ ok: true, name, text, model: 'model-' + name, location: 'onprem', latency_ms: 1240, input_tokens: 10, output_tokens: 20, ...f });
const failed = (name, error) => ({ ok: false, name, error, model: 'model-' + name, location: 'cloud', latency_ms: 300 });
const ONE = text => ({ mode: 'fallback', results: [said('地端', text)], answer: said('地端', text) });
const LISTS = { counts: { items: 12, done: 3, pct: 25, overdue: 1, blocked: 1, done_week: 2, undone_week: 4 }, week: ['2026-12-21', '2026-12-27'], next_week: ['2026-12-28', '2027-01-03'],
  done_week: [{ code: 'A1', title: '下單', status: 'complete', who: '測試甲', due: '2026-12-22', done_at: '2026-12-21', blocked: '' }], undone_week: [], overdue: [{ code: 'B', title: '清點備品', status: 'overdue', who: '', due: '2026-12-10', done_at: null, blocked: '等料' }],
  blocked: [], candidates_next: Array.from({ length: 13 }, (_, i) => ({ code: `C${i}`, title: `下週 ${i}`, status: 'new', who: '', due: null, done_at: null, blocked: '' })) };
const REPORT = (f = {}) => ({ title: '進度摘要：機房搬遷', empty: false, lists: LISTS, result: ONE('## 摘要\n\n進度**正常**。'), ...f });
const task = (title, start_day, days, f = {}) => ({ title, start_day, days, description: '', flow: [], screenshots: [], milestone: false, children: [], ...f });
const PLAN = { title: 'UPS 更換', description: '換掉舊的 UPS', tasks: [task('準備', 0, 3, { description: '先量電流', flow: ['量電流', '拍照'], screenshots: ['電表'], children: [task('詢價', 0, 2, { children: [task('比價', 1, 1)] }), task('下單', 2, 1)] }), task('驗收', 9, 1, { milestone: true })] };
const DRAFTS = { drafts: [{ ok: true, name: '地端', model: 'm1', latency_ms: 2000, plan: PLAN }, { ok: true, name: '雲端', model: 'm2', latency_ms: 4000, plan: { ...PLAN, title: '另一種規劃', tasks: [task('全部外包', 0, 5)] } }, { ok: false, name: '備援', error: '逾時' }] };
const card = (id, title, f = {}) => ({ id, title, kind: 'project', status: 'ongoing', assignees: [], tags: [], sort_order: id, comments: 0, description: '', owner: null, project_id: null, start_at: null, due_at: null, updated_at: 'a', ...f });
const CARDS = [card(10, '機房搬遷'), card(11, '年度維護'), card(12, '日常', { kind: 'ops' })];
const clone = x => JSON.parse(JSON.stringify(x));
const later = () => { let now; const promise = new Promise(r => { now = r; }); return { promise, now }; };

for (const vue of [true, false]) {
  test.describe(vue ? 'Vue' : 'before', () => {
    /** on[path]: the answer to a POST under /api/ (a value or a function of what was sent; { status, json }: refused). sent: what was posted. */
    const start = async (page, { lang, enabled = true, cards = CARDS, inbox = { enabled: false } } = {}) => {
      const s = { on: {}, sent: [] };
      await startWith(page, { vue_pages: vue, lang });
      await undisturbed(page);
      await page.route('**/api/ai/status', r => r.fulfill({ json: { enabled, mode: 'fallback', usable: 1 } }));
      await page.route(u => u.pathname === '/api/tasks', r => (r.request().method() === 'GET' ? r.fulfill({ json: cards }) : r.fallback()));
      await page.route(/\/api\/(ai|aipm|aipm-my)(\/|$)/, async r => {
        const q = r.request(), path = new URL(q.url()).pathname.replace('/api/', '');
        if (path === 'ai/status') return r.fallback();
        if (path === 'aipm/inbox') return r.fulfill({ json: inbox });
        if (path === 'aipm-my/count') return r.fulfill({ json: { closures: 0, enabled: true } });
        if (q.method() === 'GET') return r.fulfill({ status: 404, json: { detail: '找不到' } });
        const body = (q.headers()['content-type'] || '').startsWith('multipart') ? /name="text"\r\n\r\n([^]*?)\r\n--/.exec(q.postDataBuffer().toString())[1] : q.postDataJSON();
        s.sent.push([path, body]);
        const a = s.on[path] ?? {}, got = await (typeof a === 'function' ? a(body) : a);
        return got.json ? r.fulfill(got) : r.fulfill({ json: got });
      });
      return s;
    };
    const open = async (page, at = '', o = {}) => {
      const s = await start(page, o);
      await page.goto('/#/ai' + at);
      await expect(page.locator('.page-title')).toHaveText(o.lang === 'en' ? 'AI assistant' : 'AI 助理');
      await expect(page.locator('#view > .vue-page')).toHaveCount(vue ? 1 : 0);
      return s;
    };
    const view = page => page.locator('#view');
    const btn = (at, name) => at.getByRole('button', { name, exact: true });
    const out = page => page.locator('.ai-card').filter({ has: page.getByRole('heading', { name: '進度與排程' }) }).locator('.ai-out');
    const toast = (page, text) => page.locator('.toast', { hasText: text });

    test.describe('the page', () => {
      test('off', async ({ page }) => {
        await open(page, '', { enabled: false });
        await expect(page.locator('.empty')).toContainText('AI 助理尚未啟用');
        await expect(page.locator('.ai-card')).toHaveCount(0);
      });

      test('what 賈維斯 waits for', async ({ page }) => {
        await open(page, '', { inbox: { enabled: true, questions: [{ id: 1, card_id: 10, title: '報價有效到哪一天？', code: 'A1', card_title: '機房搬遷' }], projects: [{ card_id: 11, title: '年度維護', n: 3 }] } });
        await expect(page.locator('.ai-card').first()).toHaveClass(/aipm-inbox/);
        await expect(page.locator('.aipm-inrow')).toHaveText(['報價有效到哪一天？機房搬遷 · A1 · 賈維斯的問題', '年度維護3 項建議待確認']);
        for (const [n, id] of [[1, 11], [0, 10]]) {
          const asked = page.waitForRequest(q => new URL(q.url()).pathname === `/api/aipm/${id}`);
          await page.locator('.aipm-inrow').nth(n).click();
          await asked;
          await expect(page.getByRole('dialog', { name: '賈維斯' })).toBeVisible();
          await page.keyboard.press('Escape');
          await expect(page.getByRole('dialog', { name: '賈維斯' })).toHaveCount(0);
        }
        await page.unroute(/\/api\/(ai|aipm|aipm-my)(\/|$)/);
        await page.route('**/api/aipm/inbox', r => r.fulfill({ json: { enabled: true, questions: [], projects: [] } }));
        await page.evaluate(() => { location.hash = '#/favorites'; });
        await expect(page.locator('.page-title')).toHaveText('我的最愛');
        await page.evaluate(() => { location.hash = '#/ai'; });
        await expect(page.locator('.aipm-inbox')).toContainText('目前沒有賈維斯的問題或待確認的建議。');
      });

      test('left while the cards are still being read: the other page stays', async ({ page }) => {
        const wait = later();
        await start(page);
        await page.unroute('**/api/ai/status');
        await page.route('**/api/ai/status', async r => { await wait.promise; await r.fulfill({ json: { enabled: true } }); });
        await page.goto('/#/ai');
        await page.waitForFunction(() => window.TTPortal || window.TTBoard?.load);
        await page.evaluate(() => { location.hash = '#/favorites'; });
        await expect(page.locator('.page-title')).toHaveText('我的最愛');
        wait.now();
        await page.waitForTimeout(400);
        await expect(page.locator('.page-title')).toHaveText('我的最愛');
        await expect(page.locator('.ai-card')).toHaveCount(0);
      });

      test('in English', async ({ page }) => {
        const s = await open(page, '', { lang: 'en' });
        s.on['ai/report'] = REPORT({ title: 'x', result: ONE('ok') });
        await page.locator('.ai-btns button').first().click();
        await expect(page.locator('.ai-lists')).toBeVisible();
        const left = await page.locator('#view').evaluate(b => [...b.querySelectorAll('h2, button, .field-label, summary, .hint, .ai-chip small, .page-desc, .ai-label')].map(x => x.textContent).filter(t => /[\u4e00-\u9fff]/.test(t)));
        expect(left.filter(t => !/測試甲|等料|^地端$|model-/.test(t))).toEqual([]);
      });

      for (const w of [1440, 390]) {
        test(`fits ${w} px`, async ({ page }) => {
          await page.setViewportSize({ width: w, height: 900 });
          const long = '很長的標題'.repeat(12) + 'x'.repeat(60), s = await open(page, '', { cards: [card(10, long)] });
          s.on['ai/report'] = REPORT({ title: long, lists: { ...LISTS, overdue: [{ ...LISTS.overdue[0], title: long }] }, result: { mode: 'parallel', results: [said(long, `| 項目 | 狀態 |\n|---|---|\n| ${long} | 好 |`), failed('雲端', long)] } });
          s.on['ai/project/draft'] = { drafts: [{ ...DRAFTS.drafts[0], plan: { ...PLAN, tasks: [task(long, 0, 3, { children: [task(long, 0, 2)] })] } }] };
          await btn(view(page), '進度摘要').click();
          await expect(out(page).locator('.ai-md table')).toBeVisible();
          await view(page).locator('label.field', { hasText: '專案名稱' }).locator('input').first().fill('x');
          await btn(view(page), '生成專案規劃').click();
          await expect(page.locator('.ai-plan-tree')).toBeVisible();
          await fits(page);
        });
      }
    });

    test.describe('a report', () => {
      test('for what: mine, a project, or everything', async ({ page }) => {
        const s = await open(page), scope = view(page).locator('.segmented'), project = view(page).locator('.ai-row > select');
        s.on['ai/report'] = REPORT();
        await expect(btn(scope, '我的工作')).toHaveAttribute('aria-pressed', 'true');
        await expect(project).toBeHidden();
        await btn(view(page), '進度摘要').click();
        await expect(out(page).locator('.ai-title')).toHaveText('進度摘要：機房搬遷');
        await btn(scope, '專案').click();
        await expect(project).toBeVisible();
        await expect(project.locator('option')).toHaveText(['機房搬遷', '年度維護']);
        await project.selectOption('11');
        await btn(view(page), '週進度（完成／未完成）').click();
        await expect.poll(() => s.sent.length).toBe(2);
        await expect(btn(view(page), '下週排程工作建議')).toBeEnabled();
        await btn(scope, '我看得到的全部').click();
        await btn(view(page), '下週排程工作建議').click();
        await expect.poll(() => s.sent.length).toBe(3);
        expect(s.sent.map(x => x[1])).toEqual([{ kind: 'summary', scope: 'mine', project_id: null }, { kind: 'week', scope: 'project', project_id: 11 }, { kind: 'next_week', scope: 'all', project_id: null }]);
      });

      test('no project: only the others can be chosen', async ({ page }) => {
        await open(page, '', { cards: [CARDS[2]] });
        await expect(btn(view(page).locator('.segmented'), '專案')).toBeDisabled();
      });

      test('from the page of a project, at once', async ({ page }) => {
        const s = await start(page);
        s.on['ai/report'] = REPORT();
        await page.goto('/#/ai/project/11/blocked');
        await expect(out(page).locator('.ai-title')).toBeVisible();
        expect(s.sent).toEqual([['ai/report', { kind: 'blocked', scope: 'project', project_id: 11 }]]);
        await expect(view(page).locator('.ai-row > select')).toHaveValue('11');
      });

      test('the answer and the lists it can be checked with', async ({ page }) => {
        const s = await open(page), wait = later();
        s.on['ai/report'] = async () => { await wait.promise; return REPORT(); };
        await btn(view(page), '進度摘要').click();
        await expect(out(page)).toHaveText('AI 正在整理「進度摘要」…');
        for (const b of ['進度摘要', '下週排程工作建議']) await expect(btn(view(page), b)).toBeDisabled();
        wait.now();
        await expect(out(page).locator('.ai-chip')).toHaveText(['項目12', '完成3（25%）', '逾期1', '卡住1', '本週完成2', '本週未完成4']);
        await expect(out(page).locator('.ai-md h4')).toHaveText('摘要');
        await expect(out(page).locator('.ai-meta')).toContainText('地端地端model-地端 · 1.2s · 10+20 token');
        await expect(out(page).locator('.ai-list summary')).toHaveText(['本週已完成（12-21～12-27）（1）', '本週未完成（0）', '逾期（1）', '卡住（0）', '下週候選工作（12-28～01-03）（13）']);
        expect(await out(page).locator('.ai-list').evaluateAll(l => l.map(d => d.open))).toEqual([true, true, true, true, false]);                // a long one is closed
        await expect(out(page).locator('.ai-list li').nth(0)).toHaveText('A1 下單 · 完成 · 測試甲 · 到期 12-22 · 完成 12-21');
        await expect(out(page).locator('.ai-list').nth(2).locator('li')).toHaveText('B 清點備品 · 過期未結案 · 到期 12-10 · ⛔ 等料');
        await expect(out(page).locator('.ai-list').nth(1).locator('p')).toHaveText('無');
      });

      test('nothing in it, or refused', async ({ page }) => {
        const s = await open(page);
        s.on['ai/report'] = REPORT({ empty: true, result: null });
        await btn(view(page), '進度摘要').click();
        await expect(out(page)).toContainText('這個範圍沒有任何工作。');
        await expect(out(page).locator('.ai-convo')).toHaveCount(0);
        s.on['ai/report'] = { status: 400, json: { detail: '沒有可用的服務' } };
        await btn(view(page), '進度摘要').click();
        await expect(out(page)).toHaveText('沒有可用的服務');
        await expect(btn(view(page), '進度摘要')).toBeEnabled();
      });

      test('several services: each has a tab; those that did not answer are named', async ({ page }) => {
        const s = await open(page);
        s.on['ai/report'] = REPORT({ result: { mode: 'parallel', results: [said('甲', '甲說'), failed('乙', '逾時'), said('丙', '丙說', { location: 'cloud' })] } });
        await btn(view(page), '進度摘要').click();
        const tabs = out(page).locator('.ai-tabs button');
        await expect(tabs).toHaveText(['甲', '乙', '丙']);
        await expect(tabs.nth(1)).toHaveClass(/fail/);
        await expect(out(page).locator('.ai-pane')).toContainText('甲說');
        await tabs.nth(1).click();
        await expect(tabs.nth(1)).toHaveAttribute('aria-pressed', 'true');
        await expect(out(page).locator('.ai-pane .ai-err')).toHaveText('逾時');
        await expect(btn(out(page).locator('.ai-pane'), '複製')).toHaveCount(0);
        await tabs.nth(2).click();
        await expect(out(page).locator('.ai-loc')).toHaveText('雲端');
        s.on['ai/report'] = REPORT({ result: { mode: 'fallback', results: [failed('乙', '逾時'), said('丙', '丙說')], answer: said('丙', '丙說') } });
        await btn(view(page), '進度摘要').click();
        await expect(out(page)).toContainText('已略過無法回覆的服務：乙（逾時）');
        await expect(tabs.first()).toBeHidden();
      });

      test('copied', async ({ page, context, baseURL }) => {
        await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: baseURL });
        const s = await open(page);
        s.on['ai/report'] = REPORT();
        await btn(view(page), '進度摘要').click();
        await btn(out(page), '複製').click();
        await expect(toast(page, '已複製')).toBeVisible();
        expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('## 摘要\n\n進度**正常**。');
      });
    });

    test.describe('asked further', () => {
      const ask = page => page.locator('.ai-follow textarea');

      test('the questions and the answers one below the other', async ({ page }) => {
        const s = await open(page), wait = later();
        s.on['ai/report'] = REPORT({ result: { mode: 'parallel', results: [said('甲', '甲說'), said('乙', '乙說')] } });
        await btn(view(page), '進度摘要').click();
        await out(page).locator('.ai-tabs button', { hasText: '乙' }).click();                              // the one shown is what is talked about
        await btn(out(page), '追問／補充').click();
        expect(s.sent.length).toBe(1);
        s.on['ai/followup'] = async () => { await wait.promise; return { result: ONE('第二個回答') }; };
        await ask(page).fill(' 第 2 點做完了 ');
        await ask(page).press('Control+Enter');
        await expect(out(page).locator('.ai-q')).toHaveText('你第 2 點做完了');
        await expect(out(page).locator('.ai-thread .ai-wait')).toContainText('AI 正在回覆…');
        await expect(ask(page)).toBeDisabled();
        wait.now();
        await expect(out(page).locator('.ai-md').last()).toHaveText('第二個回答');
        await expect(ask(page)).toHaveValue('');
        await expect(ask(page)).toBeFocused();
        s.on['ai/followup'] = { status: 400, json: { detail: '逾時' } };
        await ask(page).fill('誰來做？');
        await btn(out(page), '追問／補充').click();
        await expect(out(page).locator('.ai-thread .ai-err')).toHaveText('逾時');
        await expect(ask(page)).toHaveValue('誰來做？');
        expect(s.sent.slice(1)).toEqual([
          ['ai/followup', { kind: 'report', report: { kind: 'summary', scope: 'mine', project_id: null }, history: [{ q: '', a: '乙說' }], question: '第 2 點做完了' }],
          ['ai/followup', { kind: 'report', report: { kind: 'summary', scope: 'mine', project_id: null }, history: [{ q: '', a: '乙說' }, { q: '第 2 點做完了', a: '第二個回答' }], question: '誰來做？' }]]);
      });

      test('handed to 賈維斯: the one of the project, or mine', async ({ page }) => {
        const s = await open(page);
        await page.evaluate(() => { window.did = []; TTAIPM.open = (...a) => did.push(a); });
        s.on['ai/report'] = REPORT();
        await btn(view(page).locator('.segmented'), '專案').click();
        await btn(view(page), '進度摘要').click();
        s.on['ai/followup'] = { result: ONE('再一個') };
        await ask(page).fill('然後呢');
        await ask(page).press('Control+Enter');
        await expect(out(page).locator('.ai-md')).toHaveCount(2);
        await btn(out(page), '交給賈維斯變成專案行動').click();
        await expect.poll(() => page.evaluate(() => did)).toEqual([[10]]);
        const text = '以下是 AI 助理的建議與後續討論。請依此檢視，提出需要核准的具體變更與要追蹤的事項；不清楚或需要人決定的地方，請向相關的人追問。\n\n## 摘要\n\n進度**正常**。\n\n【追問】然後呢\n再一個';
        expect(s.sent.at(-1)).toEqual(['aipm/10/chat', { text, record: false }]);
        await btn(view(page).locator('.segmented'), '我的工作').click();
        await btn(view(page), '進度摘要').click();
        await expect(out(page).locator('.ai-q')).toHaveCount(0);
        s.on['aipm-my/chat'] = { status: 400, json: { detail: '賈維斯沒有回應' } };
        await btn(out(page), '交給賈維斯變成專案行動').click();
        await expect(toast(page, '賈維斯沒有回應')).toBeVisible();
        s.on['aipm-my/chat'] = {};
        await btn(out(page), '交給賈維斯變成專案行動').click();
        await expect.poll(() => page.evaluate(() => location.hash)).toBe('#/aipm');
      });

      test('the page was left meanwhile: 賈維斯 does not take one away from the other', async ({ page }) => {
        const s = await open(page), wait = later();
        s.on['ai/report'] = REPORT();
        await btn(view(page), '進度摘要').click();
        s.on['aipm-my/chat'] = async () => { await wait.promise; return {}; };
        await btn(out(page), '交給賈維斯變成專案行動').click();
        await page.evaluate(() => { location.hash = '#/favorites'; });
        await expect(page.locator('.page-title')).toHaveText('我的最愛');
        wait.now();
        await page.waitForTimeout(400);
        expect(await page.evaluate(() => location.hash)).toBe('#/favorites');
      });
    });

    test.describe('a project made up', () => {
      const field = (page, name) => view(page).locator('.ai-card').last().locator('label.field', { hasText: name }).locator('input, select, textarea').first();
      const node = (page, title) => page.locator('.ai-plan-node').filter({ has: page.locator('summary b', { hasText: title }) });
      const plan = async (page, s, drafts = DRAFTS) => {
        s.on['ai/project/draft'] = clone(drafts);
        await field(page, '專案名稱').fill('UPS 更換');
        await field(page, '開始日').fill('2027-01-04');
        await btn(view(page), '生成專案規劃').click();
      };

      test('planned as described', async ({ page }) => {
        const s = await open(page);
        await expect(field(page, '開始日')).toHaveValue(day(0));
        await expect(field(page, '拆到第幾層')).toHaveValue('3');
        await btn(view(page), '生成專案規劃').click();
        await expect(toast(page, '請輸入專案名稱')).toBeVisible();
        await expect(field(page, '專案名稱')).toBeFocused();
        await field(page, '希望完成日').fill('2027-02-01');
        await field(page, '拆到第幾層').selectOption('4');
        await field(page, '需求與範圍').fill('兩台，夜間停機');
        await plan(page, s);
        await expect(page.locator('.ai-plan-title')).toHaveValue('UPS 更換');
        expect(s.sent).toEqual([['ai/project/draft', { name: 'UPS 更換', brief: '兩台，夜間停機', start: '2027-01-04', end: '2027-02-01', levels: 4 }]]);
        await expect(page.locator('.ai-drafts .ai-tabs button')).toHaveText(['地端', '雲端']);
        await expect(page.locator('.ai-drafts')).toContainText('無法產生規劃的服務：備援（逾時）');
        await expect(page.locator('.ai-plan .ai-meta')).toContainText('m1 · 2.0s · 5 項工作');
        await expect(page.locator('.ai-plan-node summary')).toHaveText(['A1 準備 · 1/4–1/6（3 天）', 'A1-1 詢價 · 1/4–1/5（2 天）', 'A1-1.1 比價 · 1/5–1/5（1 天）', 'A1-2 下單 · 1/6–1/6（1 天）', 'A2 驗收 ◆ · 1/13']);
        await node(page, '準備').locator('summary').click();
        await expect(node(page, '準備')).toContainText('先量電流');
        await expect(node(page, '準備').locator('ol li')).toHaveText(['量電流', '拍照']);
        await expect(node(page, '準備').locator('ul li')).toHaveText('📷 電表');
      });

      test('made, without what was taken out', async ({ page }) => {
        const s = await open(page);
        await plan(page, s);
        await node(page, '詢價').getByRole('checkbox').uncheck();
        await expect(node(page, '詢價')).toHaveClass(/off/);
        await expect(node(page, '比價').getByRole('checkbox')).toBeDisabled();
        await node(page, '驗收').getByRole('checkbox').uncheck();
        await page.locator('.ai-plan-title').fill('UPS 更換（夜間）');
        s.on['ai/project/create'] = { status: 400, json: { detail: '標題太長' } };
        await btn(page.locator('.ai-plan'), '建立專案').first().click();
        await expect(toast(page, '標題太長')).toBeVisible();
        await expect(btn(page.locator('.ai-plan'), '建立專案').last()).toBeEnabled();
        s.on['ai/project/create'] = { id: 10, items: 2 };
        await btn(page.locator('.ai-plan'), '建立專案').last().click();
        await expect(toast(page, '已建立專案「UPS 更換（夜間）」：2 個項目')).toBeVisible();
        await expect.poll(() => page.evaluate(() => location.hash)).toBe('#/project/10');
        const body = s.sent.at(-1)[1], tree = l => l.map(t => [t.title, tree(t.children)]);
        expect([body.start, body.plan.title, tree(body.plan.tasks)]).toEqual(['2027-01-04', 'UPS 更換（夜間）', [['準備', [['下單', []]]]]]);
      });

      test('nothing left in it', async ({ page }) => {
        const s = await open(page);
        await plan(page, s, { drafts: [{ ...DRAFTS.drafts[0], plan: { ...PLAN, tasks: [task('一項', 0, 1)] } }] });
        await expect(page.locator('.ai-drafts .ai-tabs')).toBeHidden();
        await node(page, '一項').getByRole('checkbox').uncheck();
        await btn(page.locator('.ai-plan'), '建立專案').first().click();
        await expect(toast(page, '至少保留一項工作')).toBeVisible();
        expect(s.sent.length).toBe(1);
      });

      test('no service could plan it, or it was refused', async ({ page }) => {
        const s = await open(page);
        await plan(page, s, { drafts: [DRAFTS.drafts[2]] });
        await expect(page.locator('.ai-drafts')).toHaveText('沒有可用的規劃：備援（逾時）');
        s.on['ai/project/draft'] = { status: 400, json: { detail: '沒有可用的服務' } };
        await btn(view(page), '生成專案規劃').click();
        await expect(view(page).locator('.ai-card').last().locator('.ai-err')).toHaveText('沒有可用的服務');
        await expect(btn(view(page), '生成專案規劃')).toBeEnabled();
      });

      test('what was changed in one plan stays while another is looked at', async ({ page }) => {
        onlyVue(vue, 'a plan is drawn anew when its tab is pressed');
        const s = await open(page);
        await plan(page, s);
        await node(page, '詢價').getByRole('checkbox').uncheck();
        await page.locator('.ai-plan-title').fill('改過的名稱');
        await btn(page.locator('.ai-drafts'), '雲端').click();
        await expect(page.locator('.ai-plan-title')).toHaveValue('另一種規劃');
        await expect(page.locator('.ai-plan-node')).toHaveCount(1);
        await btn(page.locator('.ai-drafts'), '地端').click();
        await expect(page.locator('.ai-plan-title')).toHaveValue('改過的名稱');
        await expect(node(page, '詢價').getByRole('checkbox')).not.toBeChecked();
      });
    });

    test.describe('「AI 建議」', () => {
      const box = page => page.locator('.ai-modal');
      const show = async (page, on = {}, use = true) => {
        const s = await start(page);
        Object.assign(s.on, on);
        await page.goto('/#/favorites');
        await page.waitForFunction(() => window.TTAIPM && window.TTAI?.on);
        await page.evaluate(u => { window.did = []; TTAIPM.open = (...a) => did.push(['jarvis', ...a]); TTAI.suggest({ card_id: 10, comment_id: 71, title: '下單' }, u ? t => did.push(['use', t]) : undefined); }, use);
        await expect(page.locator(VUE_DIALOG)).toHaveCount(vue ? 1 : 0);
        return s;
      };
      const did = page => page.evaluate(() => did);

      test('asked for one item, and put into its description', async ({ page }) => {
        const wait = later();
        const s = await show(page, { 'ai/task-suggest': async () => { await wait.promise; return { result: ONE('先詢價') }; } });
        await expect(box(page).locator('h3')).toHaveText('AI 建議：下單');
        await expect(box(page)).toContainText('AI 正在整理建議內容、任務執行流程與紀錄所需截圖…');
        wait.now();
        await expect(box(page).locator('.ai-md')).toHaveText('先詢價');
        await expect(box(page)).toContainText('AI 的建議僅供參考，請確認後再採用。');
        s.on['ai/followup'] = { result: ONE('再比價') };
        await box(page).locator('textarea').fill('然後呢');
        await btn(box(page), '追問／補充').click();
        await expect(btn(box(page), '加到說明')).toHaveCount(2);
        await btn(box(page), '加到說明').last().click();
        await expect(box(page)).toHaveCount(0);
        await expect(toast(page, '已加到說明，記得儲存')).toBeVisible();
        expect(await did(page)).toEqual([['use', '再比價']]);
        expect(s.sent).toEqual([['ai/task-suggest', { card_id: 10, comment_id: 71 }], ['ai/followup', { kind: 'task', task: { card_id: 10, comment_id: 71 }, history: [{ q: '', a: '先詢價' }], question: '然後呢' }]]);
      });

      test('only to read; handed to 賈維斯', async ({ page }) => {
        const s = await show(page, { 'ai/task-suggest': { result: ONE('先詢價') } }, false);
        await expect(box(page).locator('.ai-md')).toBeVisible();
        await expect(btn(box(page), '加到說明')).toHaveCount(0);
        await btn(box(page), '交給賈維斯變成專案行動').click();
        await expect(box(page)).toHaveCount(0);
        expect(await did(page)).toEqual([['jarvis', 10, { target: { card: 10, sub: 71 } }]]);
        expect(s.sent[1][0]).toBe('aipm/10/chat');
        expect({ ...s.sent[1][1], text: '' }).toEqual({ text: '', card: 10, sub: 71, record: false });
      });

      test('refused; closed with Esc, the ✕ or beside it, but not with the Esc of an input method', async ({ page }) => {
        const s = await show(page, { 'ai/task-suggest': { status: 400, json: { detail: '沒有可用的服務' } } });
        await expect(box(page).locator('.ai-err')).toHaveText('沒有可用的服務');
        await page.keyboard.press('Escape');
        await expect(box(page)).toHaveCount(0);
        s.on['ai/task-suggest'] = { result: ONE('先詢價') };
        const again = () => page.evaluate(() => { TTAI.suggest({ card_id: 10, title: '機房' }); });
        await again();
        await box(page).locator('textarea').evaluate(b => b.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', keyCode: 229, isComposing: true, bubbles: true, cancelable: true })));
        await expect(box(page)).toBeVisible();
        await btn(box(page), '關閉視窗').click();
        await expect(box(page)).toHaveCount(0);
        await again();
        await expect(box(page).locator('.ai-md')).toBeVisible();
        await page.locator('.modal', { has: page.locator('.ai-modal') }).click({ position: { x: 4, y: 4 } });
        await expect(box(page)).toHaveCount(0);
        expect(s.sent.at(-1)).toEqual(['ai/task-suggest', { card_id: 10, comment_id: null }]);
      });

      test('closed while 賈維斯 is told: it does not open by itself later', async ({ page }) => {
        const wait = later();
        await show(page, { 'ai/task-suggest': { result: ONE('先詢價') }, 'aipm/10/chat': async () => { await wait.promise; return {}; } });
        await btn(box(page), '交給賈維斯變成專案行動').click();
        await page.keyboard.press('Escape');
        await expect(box(page)).toHaveCount(0);
        wait.now();
        await page.waitForTimeout(300);
        expect(await did(page)).toEqual([]);
      });
    });
  });
}
