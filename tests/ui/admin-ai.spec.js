/* 後台 AI 接入點: the same tests for the page made with Vue and for the one before it. */
const { test, expect, fits, onlyVue } = require('./app');
const { openAdmin, go, later, toast } = require('./admin');

const button = (within, name) => within.getByRole('button', { name, exact: true });
const dialog = page => page.getByRole('dialog');
const card = (page, title) => page.locator('.settings-card', { has: page.getByRole('heading', { name: title }) });
const field = (within, name, n = 0) => within.locator('.field', { has: within.page().getByText(name, { exact: true }) }).last().locator('input, select, textarea').nth(n);
const flip = (within, name) => within.locator('.switch', { hasText: name }).click();

const SETTINGS = { enabled: true, allow_cloud: false, mode: 'fallback', timeout: 120, max_output_tokens: 16000, temperature: 0.2, images_to_cloud: false, aipm_enabled: true, aipm_patrol: '08:30', aipm_daily: true, aipm_autostart: false, system_prompt: '簡潔' };
const service = (id, name, more = {}) => ({ id, name, preset: 'x', kind: 'openai', location: 'onprem', base_url: 'http://ai/v1', model: 'm1', deployment: '', api_version: '', region: '', token_param: 'max_tokens', send_temperature: 1, extra_body: '', enabled: 1, vision: 0,
  priority: 10, billing: 'self_hosted', price_in: 0, price_out: 0, currency: 'USD', monthly_budget: 0, monthly_fee: 0, monthly_token_quota: 0, reset_day: 1, note: '', key_set: false, blocked: '', usage: { calls: 3, ok: 2, tokens: 1500, cost: 0 }, ...more });
const SERVICES = () => [service(1, '機房主機', { note: '機房 A' }),
  service(2, '雲端甲', { kind: 'anthropic', location: 'cloud', billing: 'token', priority: 20, model: '', deployment: '', monthly_budget: 50, price_in: 3, price_out: 15, key_set: true, blocked: '雲端服務未允許', send_temperature: 0, usage: { calls: 9, ok: 9, tokens: 10, cost: 1.234 } }),
  service(3, '包月', { kind: 'azure_openai', model: '', deployment: 'gpt', billing: 'monthly', monthly_token_quota: 1000000, priority: 30, enabled: 0, blocked: '已停用' })];
const AI = (more = {}) => ({ settings: SETTINGS, providers: SERVICES(), usable: 1, groups: { cloud_token: '雲端：按量計費', onprem: '地端' },
  presets: { claude: { group: 'cloud_token', label: '甲公司', kind: 'anthropic', model: 'big', price_in: 4, price_out: 20, vision: 1, hint: '填 <模型>' }, azure: { group: 'cloud_token', label: 'Azure', kind: 'azure_openai', api_version: '2024', token_param: 'max_completion_tokens' }, ollama: { group: 'onprem', label: 'Ollama', kind: 'openai', location: 'onprem', base_url: 'http://127.0.0.1:11434/v1' } },
  kinds: { openai: 'OpenAI 相容', azure_openai: 'Azure', anthropic: 'Claude', bedrock: 'Bedrock' }, billing: { token: '按量', monthly: '包月制', self_hosted: '自建主機' }, ...more });
const CALLS = [{ at: '2026-01-05T09:10:11', provider_name: '機房主機', model: 'm1', purpose: 'playground', ok: 1, input_tokens: 10, output_tokens: 20, cost: 0.5, currency: 'USD', latency_ms: 1234 },
  { at: '2026-01-05T09:00:00', provider_name: '雲端甲', model: '', purpose: 'other', ok: 0, error: '逾時', cost: 0, latency_ms: null }];

for (const vue of [true, false]) {
  test.describe(vue ? 'Vue' : 'before', () => {
    const quick = vue ? {} : { timeout: 1500 };
    const older = () => onlyVue(vue, 'the page before Vue does not');
    const open = (page, more = {}, o) => openAdmin(page, vue, '#ai', { 'GET /api/ai': AI(), 'GET /api/ai/usage': CALLS, ...more }, o);
    const settings = page => card(page, 'AI 接入點設定'), list = page => card(page, /^AI 服務（/), bench = page => card(page, '測試台'), row = (page, name) => list(page).locator('tbody tr', { has: page.locator('b', { hasText: name }) });
    const chip = (page, name) => bench(page).locator('.scope-chip', { hasText: name }), result = (page, n) => list(page).locator('.ai-test-res').nth(n);
    const ONE = 'PUT /api/ai/providers/1';
    /** Opens the dialog of a service. The page before Vue moves to the first field a moment after that, so what is typed at once would land there. */
    const start = async (page, opener) => { await opener.click(); await expect(field(dialog(page), '名稱')).toBeFocused(); };

    test('the services and the last calls', async ({ page }) => {
      const s = await open(page);
      await expect(page.locator('.settings-card h3')).toHaveText(['AI 接入點設定', 'AI 服務（3 個，可用 1 個）', '測試台', '最近的呼叫']);
      expect(s.asked).toEqual(['/api/ai', '/api/ai/usage']);
      const cells = name => row(page, name).locator('td').evaluateAll(x => x.map(y => y.innerText.replace(/\s+/g, ' ').trim()));
      expect(await cells('機房主機')).toEqual(['10', '機房主機 機房 A', '地端', 'OpenAI 相容 m1', '自建主機 自建', '3 次（成功 2）', '可用', '', expect.stringMatching(/^測試 ?編輯$/)]);
      expect((await cells('雲端甲')).slice(0, 7)).toEqual(['20', '雲端甲', '雲端', 'Claude —', '按量 1.23 USD / 50 USD', '9 次（成功 9）', '不可用 雲端服務未允許']);
      expect((await cells('包月'))[4]).toBe('包月制 1,500 / 1,000,000 token');
      await expect(row(page, '雲端甲')).toHaveClass('is-off');
      expect(await card(page, '最近的呼叫').locator('tbody tr').evaluateAll(x => x.map(y => [...y.cells].map(c => c.textContent)))).toEqual([
        ['01-05T09:10', '機房主機', 'm1', '測試台', '成功', '10+20', '0.5 USD', '1.2s'], ['01-05T09:00', '雲端甲', '', 'other', '逾時', '', '', '']]);
      s.answers['GET /api/ai'] = AI({ providers: [], usable: 0 });
      s.answers['GET /api/ai/usage'] = { refuse: 'x' };
      await go(page, '#sysinfo');
      await go(page, '#ai');
      await expect(page.locator('#stage-body')).toContainText('還沒有任何 AI 服務。');
      await expect(page.locator('#stage-body')).toContainText('還沒有呼叫紀錄');
      s.answers['GET /api/ai'] = { refuse: '讀不到 AI 設定' };
      await go(page, '#sysinfo');
      await go(page, '#ai');
      await expect(page.locator('#stage-body')).toHaveText('讀不到 AI 設定');
    });

    test('the settings are saved, and shown as they were stored', async ({ page }) => {
      const s = await open(page, { 'PUT /api/ai/settings': { ok: true } }), save = button(settings(page), '儲存設定');
      await save.click();
      await toast(page, '已儲存');
      expect(s.sent).toEqual([['PUT /api/ai/settings', SETTINGS]]);
      for (const x of ['啟用 AI 接入點', '允許使用雲端服務', '允許把截圖送到雲端服務', '啟用賈維斯', '每日對齊', '開始日自動開工']) await flip(settings(page), x);
      await settings(page).getByRole('button', { name: '並行：' }).click();
      await field(settings(page), '逾時（秒）').fill('5000');
      await field(settings(page), '溫度（只送給勾選「傳送溫度」的服務）').fill('');
      await field(settings(page), '系統提示詞（預設）').fill('短 ');
      await field(settings(page), '每日巡檢時間').fill('');
      const want = { enabled: false, allow_cloud: true, mode: 'parallel', timeout: 5000, max_output_tokens: 16000, temperature: 0, images_to_cloud: true, aipm_enabled: false, aipm_patrol: '08:30', aipm_daily: false, aipm_autostart: true, system_prompt: '短 ' };
      s.answers['GET /api/ai'] = AI({ settings: { ...want, timeout: 900 } });
      await save.click();
      await expect(field(settings(page), '逾時（秒）')).toHaveValue('900');
      await expect(field(settings(page), '每日巡檢時間')).toHaveValue('08:30');
      await expect(button(bench(page), '並行比較')).toHaveAttribute('aria-pressed', 'true');
      expect(s.sent.at(-1)[1]).toEqual(want);
      s.answers['PUT /api/ai/settings'] = { refuse: '時間格式不對' };
      await field(settings(page), '逾時（秒）').fill('77');
      await save.click();
      await toast(page, '時間格式不對');
      await expect(field(settings(page), '逾時（秒）')).toHaveValue('77');
    });

    test('a service is switched off and on', async ({ page }) => {
      const s = await open(page, { [ONE]: { ok: true } }), sw = row(page, '機房主機').getByRole('checkbox');
      s.answers['GET /api/ai'] = AI({ providers: [service(1, '機房主機', { enabled: 0, blocked: '已停用' })], usable: 0 });
      await row(page, '機房主機').locator('.switch').click();
      await expect(list(page).getByRole('heading')).toHaveText('AI 服務（1 個，可用 0 個）');
      await expect(sw).not.toBeChecked();
      await expect(chip(page, '機房主機')).toBeDisabled();
      expect(s.sent).toEqual([[ONE, { values: { enabled: false } }]]);
    });

    test('a switch that is refused goes back', async ({ page }) => {
      older();
      await open(page, { [ONE]: { refuse: '不行' } });
      await row(page, '機房主機').locator('.switch').click();
      await toast(page, '不行');
      await expect(row(page, '機房主機').getByRole('checkbox')).toBeChecked(quick);
    });

    test('what is typed elsewhere stays when a service is switched, removed or saved', async ({ page }) => {
      older();
      const s = await open(page, { [ONE]: { ok: true }, 'POST /api/ai/playground': { mode: 'fallback', answer: null, results: [{ provider_id: 1, name: '機房主機', location: 'onprem', ok: true, text: '回答一', latency_ms: 10 }] } });
      const question = field(bench(page), '問題');
      await question.fill('問題一');
      await button(bench(page), '送出').click();
      await expect(bench(page)).toContainText('回答一');
      await field(settings(page), '系統提示詞（預設）').fill('還沒儲存');
      s.answers['GET /api/ai'] = AI({ providers: SERVICES().slice(0, 1) });
      await row(page, '機房主機').locator('.switch').click();
      await expect(list(page).locator('tbody b')).toHaveCount(1);
      await expect(question).toHaveValue('問題一', quick);
      await expect(bench(page)).toContainText('回答一');
      await expect(field(settings(page), '系統提示詞（預設）')).toHaveValue('還沒儲存');
      s.answers['PUT /api/ai/settings'] = { ok: true };
      await button(settings(page), '儲存設定').click();
      await toast(page, '已儲存');
      await expect(question).toHaveValue('問題一');
    });

    test('a service is removed, after a question', async ({ page }) => {
      const s = await open(page), drop = row(page, '機房主機').getByRole('button').last();
      await drop.click();
      await expect(dialog(page)).toContainText('刪除「機房主機」？');
      await expect(dialog(page)).toContainText('用量紀錄會保留。');
      await button(dialog(page), '取消').click();
      expect(s.sent).toEqual([]);
      s.answers['DELETE /api/ai/providers/1'] = { refuse: '刪不掉' };
      await drop.click();
      await button(dialog(page), '刪除').click();
      await toast(page, '刪不掉');
      s.answers['DELETE /api/ai/providers/1'] = { ok: true };
      s.answers['GET /api/ai'] = AI({ providers: SERVICES().slice(1) });
      await drop.click();
      await button(dialog(page), '刪除').click();
      await expect(list(page).locator('tbody b')).toHaveCount(2);
    });

    test('a service is tested', async ({ page }) => {
      const wait = later(), s = await open(page, { 'POST /api/ai/providers/1/test': () => wait.promise }), run = button(row(page, '機房主機'), '測試');
      await expect(result(page, 0)).toBeHidden();
      await run.click();
      await expect(result(page, 0)).toHaveText('測試中…');
      await expect(run).toBeDisabled();
      wait.now({ ok: true, model: 'm1', latency_ms: 1250, text: '好 <b>' });
      await expect(result(page, 0)).toHaveText('成功（m1，1.3 秒）：好 <b>');
      await expect(result(page, 0)).toHaveClass('ai-test-res ok');
      s.answers['POST /api/ai/providers/1/test'] = { ok: false, latency_ms: 90, error: '連不上' };
      await run.click();
      await expect(result(page, 0)).toHaveText('失敗（0.1 秒）：連不上');
      await expect(result(page, 0)).toHaveClass('ai-test-res fail');
      s.answers['POST /api/ai/providers/1/test'] = { refuse: '找不到' };
      await run.click();
      await expect(result(page, 0)).toHaveText('找不到');
      await expect(result(page, 1)).toBeHidden();
    });

    test('a service is changed', async ({ page }) => {
      const s = await open(page, { 'PUT /api/ai/providers/2': { ok: true } }), edit = button(row(page, '雲端甲'), '編輯'), d = dialog(page), key = field(d, 'API 金鑰');
      const same = (() => { const { id, key_set, blocked, usage, preset, enabled, ...v } = SERVICES()[1]; return v; })();
      await start(page, edit);
      await expect(d.getByRole('heading')).toHaveText('編輯 AI 服務');
      await expect(field(d, '呼叫協定')).toHaveValue('anthropic');
      await expect(key).toHaveValue('');
      await expect(key).toHaveAttribute('placeholder', '••••••••（已設定；留空 = 不變）');
      for (const x of ['部署名稱（Azure）', '區域（Bedrock）', '輸出上限參數', '月費（包月／自建攤提，供比較）', '每期 token 額度（0 = 不限）']) await expect(field(d, x)).toBeHidden();
      await button(d, '儲存').click();
      await toast(page, '已儲存');
      await expect(d).toHaveCount(0);
      expect(s.sent).toEqual([['PUT /api/ai/providers/2', { values: same, api_key: null }]]);
      await start(page, edit);
      await field(d, '名稱').fill('雲端乙');
      await field(d, '位置').selectOption('onprem');
      await field(d, '呼叫協定').selectOption('azure_openai');
      await field(d, '部署名稱（Azure）').fill('dep');
      await field(d, '輸出上限參數').selectOption('none');
      await field(d, '單價（每 100 萬 token：輸入／輸出）', 1).fill('');
      await field(d, '計費方式').selectOption('monthly');
      await expect(field(d, '每期預算上限（0 = 不限）')).toBeHidden();
      await field(d, '每期 token 額度（0 = 不限）').fill('9');
      await flip(d, '傳送溫度');
      await flip(d, '可看圖片');
      await field(d, '備註').fill('b');
      await key.fill('k 1');
      s.answers['PUT /api/ai/providers/2'] = { refuse: '網址不對' };
      await button(d, '儲存').click();
      await toast(page, '網址不對');
      await expect(field(d, '名稱')).toHaveValue('雲端乙');
      await expect(button(d, '儲存')).toBeEnabled();
      expect(s.sent.at(-1)[1]).toEqual({ values: { ...same, name: '雲端乙', location: 'onprem', kind: 'azure_openai', deployment: 'dep', token_param: 'none', price_out: 0, billing: 'monthly', monthly_token_quota: 9, send_temperature: 1, vision: 1, note: 'b' }, api_key: 'k 1' });
      await button(d, '取消').click();
      await expect(d).toHaveCount(0);
      s.answers['PUT /api/ai/providers/2'] = { ok: true };
      await start(page, edit);
      await button(d, '清除金鑰').click();
      await expect(key).toHaveAttribute('placeholder', '（儲存後清除）');
      await button(d, '儲存').click();
      await expect.poll(() => s.sent.at(-1)[1].api_key).toBe('');
      for (const close of [() => button(d, '關閉視窗').click(), () => page.keyboard.press('Escape'), () => page.mouse.click(4, 4)]) {
        await start(page, edit);
        await close();
        await expect(d).toHaveCount(0);
      }
      expect(s.sent.length).toBe(3);
    });

    test('closed while it is being saved: the list shows it all the same, and what was opened meanwhile stays', async ({ page }) => {
      const wait = later(), s = await open(page, { 'PUT /api/ai/providers/2': () => wait.promise }), d = dialog(page);
      await start(page, button(row(page, '雲端甲'), '編輯'));
      await field(d, '名稱').fill('雲端二');
      await button(d, '儲存').click();
      await page.keyboard.press('Escape');
      await expect(d).toHaveCount(0);
      await start(page, button(page, '新增服務'));
      await field(d, '名稱').fill('另一個');
      s.answers['GET /api/ai'] = AI({ providers: SERVICES().map(x => (x.id === 2 ? { ...x, name: '雲端二' } : x)) });
      wait.now({ ok: true });
      await toast(page, '已儲存');
      await expect(row(page, '雲端二')).toBeVisible();
      await expect(field(d, '名稱')).toHaveValue('另一個');
    });

    test('a new key counts more than removing the old one', async ({ page }) => {
      older();
      const s = await open(page, { 'PUT /api/ai/providers/2': { ok: true } }), d = dialog(page);
      await start(page, button(row(page, '雲端甲'), '編輯'));
      await button(d, '清除金鑰').click();
      await field(d, 'API 金鑰').fill('new');
      await button(d, '儲存').click();
      await expect(d).toHaveCount(0);
      expect(s.sent[0][1].api_key).toBe('new');
    });

    test('a new service from a template', async ({ page }) => {
      const s = await open(page, { 'POST /api/ai/providers': { id: 9 } }), d = dialog(page), template = list(page).locator('.adm-card-head select');
      expect(await template.locator('optgroup').evaluateAll(x => x.map(g => [g.label, ...[...g.children].map(o => o.textContent)]))).toEqual([['雲端：按量計費', '甲公司', 'Azure'], ['地端', 'Ollama']]);
      await start(page, button(list(page), '新增服務'));
      await expect(d.getByRole('heading')).toHaveText('新增 AI 服務：甲公司');
      await expect(d).toContainText('填 <模型>');
      await expect(button(d, '清除金鑰')).toHaveCount(0);
      await field(d, 'API 金鑰').fill('k');
      s.answers['GET /api/ai'] = AI({ providers: [...SERVICES(), service(9, '甲公司')] });
      await button(d, '儲存').click();
      await expect(list(page).locator('tbody b')).toHaveCount(4);
      const blank = { deployment: '', api_version: '', region: '', base_url: '', model: '', extra_body: '', note: '', currency: 'USD', monthly_budget: 0, monthly_fee: 0, monthly_token_quota: 0, reset_day: 1, priority: 40 };
      expect(s.sent[0]).toEqual(['POST /api/ai/providers', { api_key: 'k', values: { ...blank, preset: 'claude', name: '甲公司', kind: 'anthropic', location: 'cloud', billing: 'token', model: 'big', price_in: 4, price_out: 20, vision: 1, send_temperature: 0, token_param: 'max_tokens' } }]);
      await template.selectOption('ollama');
      await start(page, button(list(page), '新增服務'));
      await expect(field(d, 'API 金鑰')).toHaveAttribute('placeholder', '地端服務通常不需要');
      await button(d, '儲存').click();
      await expect.poll(() => s.sent[1]).toEqual(['POST /api/ai/providers', { api_key: '', values: { ...blank, preset: 'ollama', name: 'Ollama', kind: 'openai', location: 'onprem', billing: 'self_hosted', base_url: 'http://127.0.0.1:11434/v1', price_in: 0, price_out: 0, vision: 0, send_temperature: 1, token_param: 'max_tokens' } }]);
    });

    test('a question to the services', async ({ page }) => {
      const s = await open(page, { 'GET /api/ai': AI({ providers: [service(1, '甲'), service(2, '乙', { location: 'cloud' }), service(3, '丙', { blocked: '已停用' })] }) }), send = button(bench(page), '送出'), question = field(bench(page), '問題'), PLAY = 'POST /api/ai/playground';
      await expect(bench(page).locator('.scope-chip')).toHaveText(['甲（地端）', '乙（雲端）', '丙（地端）']);
      await expect(chip(page, '丙')).toBeDisabled();
      await expect(chip(page, '丙')).toHaveAttribute('aria-pressed', 'false');
      await send.click();
      await toast(page, '請輸入要問的內容');
      await question.fill('問 ');
      await chip(page, '甲').click();
      await chip(page, '乙').click();
      await send.click();
      await toast(page, '至少選一個可用的服務');
      expect(s.sent).toEqual([]);
      await chip(page, '甲').click();
      await chip(page, '乙').click();
      const wait = later();
      s.answers[PLAY] = () => wait.promise;
      await send.click();
      await expect(bench(page).locator('.ai-results')).toHaveText('等待回覆…');
      await expect(send).toBeDisabled();
      wait.now({ mode: 'fallback', answer: { provider_id: 2 }, results: [{ provider_id: 1, name: '甲', location: 'onprem', ok: false, error: '逾時', model: '', latency_ms: 100 }, { provider_id: 2, name: '乙', location: 'cloud', ok: true, text: '答 <b>', model: 'm2', latency_ms: 1500, input_tokens: 1, output_tokens: 2, cost: 0.1, currency: 'USD' }] });
      const boxes = bench(page).locator('.ai-result');
      await expect(boxes).toHaveText(['甲地端 · 0.1s逾時', '乙雲端m2 · 1.5s · 1+2 token · 0.1 USD答 <b>']);
      await expect(boxes.nth(0)).toHaveClass('ai-result fail');
      await expect(boxes.nth(1)).toHaveClass('ai-result ok chosen');
      s.answers[PLAY] = { refuse: '超過預算' };
      await button(bench(page), '並行比較').click();
      await send.click();
      await expect(bench(page).locator('.ai-results')).toHaveText('超過預算');
      expect(s.sent).toEqual([[PLAY, { prompt: '問 ', mode: 'fallback', ids: [1, 2] }], [PLAY, { prompt: '問 ', mode: 'parallel', ids: [1, 2] }]]);
    });

    test('a service that cannot be used any more is not asked, also when it was chosen', async ({ page }) => {
      const s = await open(page, { [ONE]: { ok: true }, 'GET /api/ai': AI({ providers: [service(1, '甲'), service(2, '乙')] }), 'POST /api/ai/playground': { mode: 'fallback', results: [] } });
      await chip(page, '甲').click();
      await chip(page, '甲').click();
      s.answers['GET /api/ai'] = AI({ providers: [service(1, '甲', { enabled: 0, blocked: '已停用' }), service(2, '乙')] });
      await row(page, '甲').locator('.switch').click();
      await expect(chip(page, '甲')).toBeDisabled();
      await expect(chip(page, '甲')).toHaveAttribute('aria-pressed', 'false');
      await field(bench(page), '問題').fill('問');
      await button(bench(page), '送出').click();
      await expect.poll(() => s.sent.at(-1)[1].ids).toEqual([2]);
    });

    test('at the width of a phone, and in English', async ({ page }) => {
      for (const [width, lang] of [[390, 'zh-TW'], [1440, 'en'], [390, 'en']]) {
        await page.unrouteAll({ behavior: 'ignoreErrors' });
        await page.goto('about:blank');
        await page.setViewportSize({ width, height: 850 });
        await open(page, {}, { lang });
        await expect(page.locator('.ai-table')).toBeVisible();
        if (lang === 'en') await expect(page.locator('h1')).toHaveText('AI services');
        await fits(page);
        await page.locator('.ai-table').getByRole('button', { name: lang === 'en' ? 'Edit' : '編輯', exact: true }).first().click();
        await expect(dialog(page)).toBeVisible();
        await fits(page);
      }
    });
  });
}
