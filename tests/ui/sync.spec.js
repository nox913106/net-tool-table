/* What a standalone copy shows of its connection with the server (sync.js, ui/src/sync): the button in the bar at the top, its window, the cover while it is
   being updated, and the window of an attachment that is not here yet. The server of the tests is no such copy: its answers about that are the test's own. */
const { test, expect, bothVersions, onlyVue, chineseInput, fits } = require('./app');
const { later, toast } = require('./admin');

const NOW = () => Date.now() / 1000;
const LOCAL = (more = {}) => ({ available: true, linked: false, was_linked: false, server: null, user: null, online: null, syncing: false, pending: 0, conflicts: 0, last_ok: null, error: null, rev: 0, verify: true, update: {}, files: null, net: 'unknown', ...more });
const FILES = (more = {}) => ({ left: 0, failed: 0, bad: 0, active: null, next_retry: null, error: null, rate: 'auto', ...more });
const LINKED = (more = {}) => LOCAL({ linked: true, server: 'https://ipms.example.com', user: { username: 'amy', display_name: '測試甲', role: 'user' }, online: true, last_ok: NOW() - 2, rev: 3, files: FILES(), net: 'lan', net_source: 'server', ...more });
const CONFLICT = (id, more = {}) => ({ id, kind: 'conflict', status: 'open', card_id: null, card: '卡片' + id, what: '卡片', field: '標題', mine: '我寫的', theirs: '對方寫的', winner: 'theirs', at: '2026-12-01 03:00:00', ...more });

/** The portal of such a copy. s: { state, log, sent, answers: { 'POST …': value or function; { refuse } } } */
async function open(page, state, answers = {}) {
  const s = { state, log: [], sent: [], answers };
  await page.route('**/api/sync/client**', async route => {
    const r = route.request(), at = new URL(r.url()).pathname.replace('/api/sync/client', ''), what = `${r.method()} ${at || '/'}`;
    if (r.method() !== 'GET') s.sent.push([what, r.postDataJSON()]);
    const a = what in s.answers ? s.answers[what] : what === 'GET /' ? s.state : what === 'GET /log' ? s.log : { refuse: 'the test has no answer for ' + what };
    const got = await (typeof a === 'function' ? a(r.postDataJSON()) : a);
    return got?.refuse ? route.fulfill({ status: 400, json: { detail: got.refuse } }) : got === 'gone' ? route.abort() : route.fulfill({ json: got ?? null });
  });
  await page.goto('/#/help');
  await expect(pill(page)).toBeVisible();
  return s;
}
const pill = page => page.locator('.topbar-right .sync-pill');
/** The state is another one now, and has been read. */
const now = async (page, s, state) => { s.state = state; await page.evaluate(() => TTSync.refresh()); };
const box = page => page.getByRole('dialog', { name: '伺服器同步' });
const openPanel = async page => { await pill(page).click(); await expect(box(page)).toBeVisible(); };
const row = (page, k) => box(page).locator('.sync-kv', { has: page.locator('span:first-child', { hasText: new RegExp(`^${k}$`) }) });
const button = (page, name) => box(page).getByRole('button', { name });

bothVersions(vue => {
  test.describe('the button in the bar', () => {
    test('is not there on the server', async ({ page }) => {
      const asked = page.waitForResponse('**/api/sync/client');
      await page.goto('/#/help');
      expect(await (await asked).json()).toEqual({ available: false });
      await page.waitForTimeout(200);
      await expect(page.locator('.sync-pill')).toHaveCount(0);
    });

    test('comes first in the bar, and says how things stand', async ({ page }) => {
      const s = await open(page, LOCAL());
      expect(await page.locator('.topbar-right > *').first().evaluate(x => (x.matches('.sync-place') ? x.firstElementChild : x).classList.contains('sync-pill'))).toBe(true);
      await expect(page.locator('.sync-place')).toHaveCount(vue ? 1 : 0);          // really that version
      await expect(pill(page)).toHaveAttribute('aria-label', '同步狀態');
      const up = (state, error) => LINKED({ update: { state, error, build: '1.0', server: '2.0' } });
      for (const [state, cls, text, title] of [
        [LOCAL(), 'is-local', '單機', /尚未連線到伺服器/],
        [LINKED(), 'is-ok', '已同步', /已與 https:\/\/ipms\.example\.com 同步（剛剛）/],
        [LINKED({ last_ok: NOW() - 30 }), 'is-ok', '已同步', /（3\d 秒前）/],
        [LINKED({ last_ok: NOW() - 600 }), 'is-ok', '已同步', /（10 分鐘前）/],
        [LINKED({ last_ok: null }), 'is-ok', '已同步', /（尚未同步）/],
        [LINKED({ syncing: true }), 'is-busy', '同步中…', /正在與伺服器同步/],
        [LINKED({ pending: 4 }), 'is-busy', '4 筆待同步', /稍後自動送出/],
        [LINKED({ online: false, pending: 2, error: '逾時' }), 'is-off', '離線 · 2 筆待同步', /逾時\n恢復連線後會自動送出/],
        [LINKED({ online: false }), 'is-off', '離線', /連不到伺服器\n/],
        [LINKED({ error: '權限不足' }), 'is-err', '同步錯誤', /^權限不足$/],
        [LINKED({ conflicts: 3 }), 'is-ok', '已同步3 衝突', /\n3 筆衝突等你選擇保留哪個版本/],
        [LINKED({ files: FILES({ left: 3, active: { name: '圖.png', done: 512, size: 2048 } }) }), 'is-ok', '已同步', /\n附件：下載中：圖\.png　512 B／2 KB；2 個等待下載/],
      ]) {
        await now(page, s, state);
        await expect(pill(page), text).toHaveClass(new RegExp(`(^| )${cls}$`));
        await expect(pill(page)).toHaveText(text);
        await expect(pill(page)).toHaveAttribute('title', title);
      }
      await now(page, s, up('failed', '下載失敗'));
      await expect(pill(page)).toHaveClass(/is-err/);
      await expect(pill(page)).toHaveText('需要更新');
      await expect(pill(page)).toHaveAttribute('title', '下載失敗');
    });

    test('is read again by itself', async ({ page }) => {
      const s = await open(page, LINKED());
      await expect(pill(page)).toHaveText('已同步');
      s.state = LINKED({ pending: 1 });
      await expect(pill(page)).toHaveText('1 筆待同步', { timeout: 9000 });
      s.state = LINKED();                                                    // while there is something to do: every 2 seconds
      await expect(pill(page)).toHaveText('已同步', { timeout: 4500 });
    });

    test('keeps the focus while it is read again', async ({ page }) => {
      const s = await open(page, LINKED());
      await pill(page).focus();
      await now(page, s, LINKED({ pending: 2 }));
      await expect(pill(page)).toHaveText('2 筆待同步');
      await expect(pill(page)).toBeFocused();
    });

    test('at the width of a phone: only its light, and nothing sticks out', async ({ page }) => {
      await page.setViewportSize({ width: 375, height: 700 });
      const s = await open(page, LINKED({ conflicts: 2 }));
      await expect(pill(page).locator('.sync-dot')).toBeVisible();
      await expect(pill(page).locator('.sync-text')).toBeHidden();
      await expect(pill(page).locator('.sync-conf')).toBeVisible();
      await fits(page);
      await openPanel(page);
      await fits(page);
      await now(page, s, LOCAL({ server: 'https://a-very-long-name-of-a-server.department.example.com:8443' }));
      await expect(box(page).locator('form')).toBeVisible();
      await fits(page);
    });
  });

  test.describe('not linked', () => {
    const field = (page, name) => box(page).getByLabel(name, { exact: true });
    const fill = async page => { await field(page, '伺服器網址').fill('https://ipms.example.com'); await field(page, '帳號').fill('amy'); await field(page, '密碼').fill('secret'); };

    test('it is linked with an account, and the page starts again as that person', async ({ page }) => {
      const wait = later(), s = await open(page, LOCAL(), { 'POST /connect': async () => { s.state = LINKED(); return await wait.promise; } });
      await openPanel(page);
      await expect(field(page, '伺服器網址')).toBeFocused();
      await expect(box(page)).toContainText('這台電腦上已有的卡片會歸到這個帳號');
      await expect(field(page, '驗證伺服器憑證（伺服器用自簽憑證時才取消）')).toBeChecked();
      await fill(page);
      await field(page, '驗證伺服器憑證（伺服器用自簽憑證時才取消）').uncheck();
      await page.evaluate(() => { window.before = true; });
      await field(page, '密碼').press('Enter');
      await expect(button(page, '連線中…')).toBeDisabled();
      expect(s.sent).toEqual([['POST /connect', { server: 'https://ipms.example.com', username: 'amy', password: 'secret', verify: false }]]);
      wait.now(LINKED());
      await toast(page, '已連線，開始同步');
      await expect(pill(page)).toHaveText('已同步');
      await expect(row(page, '帳號')).toContainText('測試甲（amy）');
      await page.waitForFunction(() => !window.before);                      // started again
      await expect(pill(page)).toHaveText('已同步');
    });

    test('refused: it is said why, and it can be tried again', async ({ page }) => {
      let n = 0;
      const s = await open(page, LOCAL(), { 'POST /connect': () => (++n === 1 ? { refuse: '帳號或密碼不正確' } : LINKED({ error: '伺服器忙碌' })) });
      await openPanel(page);
      await fill(page);
      await button(page, '連線並同步').click();
      await expect(box(page).locator('.sync-err')).toHaveText('帳號或密碼不正確');
      await expect(field(page, '密碼')).toHaveValue('secret');
      await button(page, '連線並同步').click();
      await toast(page, '已連結，但同步失敗：伺服器忙碌');
      expect(s.sent).toHaveLength(2);
    });

    test('it was linked before: the server and the account are filled in', async ({ page }) => {
      await open(page, LOCAL({ was_linked: true, server: 'https://ipms.example.com', user: { username: 'amy' }, verify: false }));
      await openPanel(page);
      await expect(field(page, '伺服器網址')).toHaveValue('https://ipms.example.com');
      await expect(field(page, '帳號')).toHaveValue('amy');
      await expect(field(page, '密碼')).toBeFocused();
      await expect(field(page, '驗證伺服器憑證（伺服器用自簽憑證時才取消）')).not.toBeChecked();
      await expect(box(page)).not.toContainText('這台電腦上已有的卡片會歸到這個帳號');
    });

    test('what is typed stays while the state is read again', async ({ page }) => {
      const s = await open(page, LOCAL());
      await openPanel(page);
      await page.keyboard.type('https://ipms');
      await now(page, s, LOCAL({ rev: 1 }));
      await now(page, s, LOCAL({ rev: 2, server: 'https://other.example.com' }));
      await page.keyboard.type('.example.com');
      await expect(field(page, '伺服器網址')).toHaveValue('https://ipms.example.com');
    });

    test('Esc, a press beside it and the button close it; not the Esc of an input method', async ({ page }) => {
      const s = await open(page, LOCAL());
      await openPanel(page);
      await field(page, '帳號').focus();
      await (await chineseInput(page, s.sent))('the account', field(page, '帳號'));
      await expect(box(page)).toHaveCount(0);
      await openPanel(page);
      await button(page, '關閉視窗').click();
      await expect(box(page)).toHaveCount(0);
      await openPanel(page);
      await page.mouse.click(5, 400);
      await expect(box(page)).toHaveCount(0);
      await expect(page.locator('body')).not.toHaveClass(/modal-open/);
    });

    test('with the browser: the server is needed first', async ({ page }) => {
      const s = await open(page, LOCAL());
      await openPanel(page);
      await field(page, '帳號').focus();
      await button(page, '改用瀏覽器登入（Microsoft 帳號）').click();
      await expect(box(page).locator('.sync-err')).toHaveText('請輸入伺服器網址');
      await expect(field(page, '伺服器網址')).toBeFocused();
      expect(s.sent).toEqual([]);
    });

    test('with the browser: the code, and it is linked once that was allowed', async ({ page, context }) => {
      await context.route(u => u.hostname === 'ipms.example.com', r => r.fulfill({ contentType: 'text/html', body: 'allow it here' }));
      let n = 0;
      const s = await open(page, LOCAL(), {
        'POST /connect/start': { url: 'https://ipms.example.com/link?code=ABCD-1234', code: 'ABCD-1234', expires_in: 600 },
        'POST /connect/poll': () => (++n < 2 ? { pending: true } : (s.state = LINKED())),
      });
      await openPanel(page);
      await field(page, '伺服器網址').fill('https://ipms.example.com');
      await page.evaluate(() => { window.before = true; });
      const [tab] = await Promise.all([context.waitForEvent('page'), button(page, '改用瀏覽器登入（Microsoft 帳號）').click()]);
      expect(tab.url()).toBe('https://ipms.example.com/link?code=ABCD-1234');
      await tab.close();
      await expect(box(page).locator('.sync-code')).toHaveText('ABCD-1234');
      await expect(box(page).getByRole('link', { name: '開啟核准頁面' })).toHaveAttribute('href', 'https://ipms.example.com/link?code=ABCD-1234');
      await expect(button(page, '改用瀏覽器登入（Microsoft 帳號）')).toBeDisabled();
      expect(s.sent[0]).toEqual(['POST /connect/start', { server: 'https://ipms.example.com', verify: true }]);
      await now(page, s, LOCAL({ rev: 1 }));                                 // the code stays
      await expect(box(page).locator('.sync-code')).toHaveText('ABCD-1234');
      await toast(page, '已連線，開始同步');
      await page.waitForFunction(() => !window.before);
    });

    for (const closed of [false, true]) test(`with the browser: ${closed ? 'the window was closed' : 'the state says it is linked'} before the answer is there`, async ({ page, context }) => {
      await context.route(u => u.hostname === 'ipms.example.com', r => r.fulfill({ contentType: 'text/html', body: 'allow it here' }));
      const wait = later(), asked = later(), s = await open(page, LOCAL(), {
        'POST /connect/start': { url: 'https://ipms.example.com/link?code=ABCD-1234', code: 'ABCD-1234', expires_in: 600 },
        'POST /connect/poll': () => { asked.now(); return wait.promise; },                 // it takes a while: everything is fetched first
      });
      await openPanel(page);
      await field(page, '伺服器網址').fill('https://ipms.example.com');
      await page.evaluate(() => { window.before = true; });
      const [tab] = await Promise.all([context.waitForEvent('page'), button(page, '改用瀏覽器登入（Microsoft 帳號）').click()]);
      await tab.close();
      await asked.promise;
      if (closed) await page.keyboard.press('Escape');
      await now(page, s, LINKED());
      if (closed) await expect(box(page)).toHaveCount(0); else await expect(row(page, '帳號')).toContainText('測試甲（amy）');
      wait.now(LINKED());
      await toast(page, '已連線，開始同步');
      await page.waitForFunction(() => !window.before);                      // the board now works as this account
    });

    test('with a password: the state says it is linked before the answer is there', async ({ page }) => {
      const wait = later(), s = await open(page, LOCAL(), { 'POST /connect': () => wait.promise });
      await openPanel(page);
      await fill(page);
      await page.evaluate(() => { window.before = true; });
      await field(page, '密碼').press('Enter');
      await expect(button(page, '連線中…')).toBeDisabled();
      await now(page, s, LINKED());
      await expect(row(page, '帳號')).toContainText('測試甲（amy）');
      wait.now(LINKED());
      await toast(page, '已連線，開始同步');
      await page.waitForFunction(() => !window.before);
    });

    test('with the browser: refused', async ({ page, context }) => {
      await context.route(u => u.hostname === 'ipms.example.com', r => r.fulfill({ contentType: 'text/html', body: 'allow it here' }));
      let n = 0;
      await open(page, LOCAL({ server: 'https://ipms.example.com' }), {
        'POST /connect/start': () => (++n === 1 ? { refuse: '這台伺服器不支援' } : { url: 'https://ipms.example.com/link?code=X', code: 'X', expires_in: 600 }),
        'POST /connect/poll': { refuse: '使用者拒絕了連結' },
      });
      await openPanel(page);
      const b = button(page, '改用瀏覽器登入（Microsoft 帳號）');
      await b.click();
      await expect(box(page).locator('.sync-err')).toHaveText('這台伺服器不支援');
      await expect(b).toBeEnabled();
      await b.click();
      await expect(box(page).locator('.sync-code')).toBeVisible();
      await expect(box(page).locator('.sync-err')).toHaveText('使用者拒絕了連結');
      await expect(box(page).locator('.sync-code')).toBeHidden();
      await expect(b).toBeEnabled();
    });
  });

  test.describe('linked', () => {
    test('with whom, since when, and what went wrong', async ({ page }) => {
      const s = await open(page, LINKED({ last_ok: NOW() - 120 }));
      await openPanel(page);
      await expect(row(page, '狀態').locator('.sync-pill')).toHaveText('已同步');
      await expect(row(page, '伺服器')).toContainText('https://ipms.example.com');
      await expect(row(page, '帳號')).toContainText('測試甲（amy）');
      await expect(row(page, '上次同步')).toContainText('2 分鐘前');
      await expect(row(page, '訊息')).toHaveCount(0);
      await expect(row(page, '附件')).toHaveCount(0);
      await now(page, s, LINKED({ online: false, error: '連線逾時', files: FILES({ left: 4, failed: 1, bad: 2, next_retry: NOW() + 60, error: '404', active: { name: '圖.png', done: 1048576, size: 4194304 } }) }));
      await expect(row(page, '狀態').locator('.sync-pill')).toHaveClass(/is-off/);
      await expect(row(page, '訊息')).toContainText('連線逾時');
      await expect(row(page, '附件')).toContainText(/下載中：圖\.png　1\.0 MB／4\.0 MB；2 個等待下載；1 個下載失敗，\d\d:\d\d 重試（404）；2 個無法使用（見同步紀錄）/);
      expect(await row(page, '附件').locator('.sync-bar span').evaluate(x => x.style.width)).toBe('25%');
    });

    test('now: it is told what came of it', async ({ page }) => {
      const wait = later(), s = await open(page, LINKED({ pending: 1 }), { 'POST /now': () => wait.promise });
      await openPanel(page);
      await button(page, '立即同步').click();
      await expect(button(page, '同步中…')).toBeDisabled();
      s.log = [CONFLICT(1)];
      s.state = LINKED({ conflicts: 1 });
      wait.now(s.state);
      await toast(page, '同步完成');
      await expect(box(page)).toContainText('衝突：1 筆等你選擇');                    // the records were read again
      await expect(button(page, '立即同步')).toBeEnabled();
      for (const [answer, text] of [[LINKED({ online: false }), '連不到伺服器，修改會保留到恢復連線'], [LINKED({ error: '權限不足' }), '權限不足'], [{ refuse: '正在更新' }, '正在更新']]) {
        s.answers['POST /now'] = answer;
        await button(page, '立即同步').click();
        await toast(page, text);
        await expect(button(page, '立即同步')).toBeEnabled();
      }
      await now(page, s, LINKED({ syncing: true }));
      await expect(box(page).locator('.modal-foot .btn-primary')).toBeDisabled();
    });

    test('the speed of the attachments', async ({ page }) => {
      const s = await open(page, LINKED(), { 'POST /rate': b => (s.state = { ...s.state, files: FILES({ rate: b.rate }) }) });
      await openPanel(page);
      const speed = box(page).getByLabel('附件下載速度'), net = box(page).locator('.sync-net');
      await expect(speed).toHaveValue('auto');
      await expect(net).toHaveText('目前：內網，不限速（依伺服器設定的網段）');
      await speed.selectOption('512k');
      await toast(page, '已更新附件下載速度');
      await expect(net).toHaveText('目前：內網（依伺服器設定的網段）；使用上面選的速度');
      expect(s.sent).toEqual([['POST /rate', { rate: '512k' }]]);
      for (const [state, text] of [[{ net: 'vpn', net_source: 'route', files: FILES() }, '目前：VPN，最高 2 MB/s'], [{ net: 'unknown', net_source: null, files: FILES() }, '目前：無法判斷是內網或 VPN，最高 2 MB/s'], [{ net: 'vpn', net_source: 'route', files: FILES({ rate: '1m' }) }, '目前：VPN；使用上面選的速度']]) {
        await button(page, '關閉視窗').focus();
        await now(page, s, LINKED(state));
        await expect(net).toHaveText(text);
      }
    });

    test('a speed that is refused goes back', async ({ page }) => {
      await open(page, LINKED(), { 'POST /rate': { refuse: '下載速度設定無效' } });
      await openPanel(page);
      await box(page).getByLabel('附件下載速度').selectOption('off');
      await toast(page, '下載速度設定無效');
      await expect(box(page).getByLabel('附件下載速度')).toHaveValue('auto');
    });

    test('the speed keeps the focus while the state is read again, and the state shows all the same', async ({ page }) => {
      const s = await open(page, LINKED());
      await openPanel(page);
      await box(page).getByLabel('附件下載速度').focus();
      await now(page, s, LINKED({ pending: 5 }));
      await expect(row(page, '狀態').locator('.sync-pill')).toHaveText('5 筆待同步');
      await expect(box(page).getByLabel('附件下載速度')).toBeFocused();
    });

    test('a conflict: one of the two is kept', async ({ page }) => {
      const s = await open(page, LINKED({ conflicts: 2 }), { 'POST /resolve': b => { s.log = s.log.map(r => (r.id === b.id ? { ...r, status: 'kept-' + b.keep } : r)); s.state = LINKED({ conflicts: s.state.conflicts - 1 }); return { ok: true }; } });
      s.log = [CONFLICT(1), CONFLICT(2, { winner: 'mine', field: '說明' })];
      await openPanel(page);
      const one = box(page).locator('.sync-conflict', { hasText: '卡片1' }), two = box(page).locator('.sync-conflict', { hasText: '卡片2' });
      await expect(one.locator('.sync-ver')).toHaveText(['我的我寫的', '對方（目前）對方寫的']);
      await expect(two.locator('.sync-ver')).toHaveText(['我的（目前）我寫的', '對方對方寫的']);
      await expect(one.locator('.sync-ver.is-now')).toHaveText('對方（目前）對方寫的');
      await expect(one).toContainText('卡片 · 標題');
      await one.getByRole('button', { name: '用我的' }).click();
      await toast(page, '已改回你的版本，會同步到伺服器');
      await expect(one).toHaveCount(0);
      await expect(pill(page).locator('.sync-conf')).toHaveText('1 衝突');
      await two.getByRole('button', { name: '用對方的' }).click();
      await toast(page, '已保留對方的版本');
      await expect(box(page)).toContainText('沒有衝突。兩邊改了同一個欄位時');
      expect(s.sent).toEqual([['POST /resolve', { id: 1, keep: 'mine' }], ['POST /resolve', { id: 2, keep: 'theirs' }]]);
      await box(page).getByText('同步紀錄（2）').click();
      await expect(box(page).locator('.sync-past-row').first()).toContainText('卡片1：衝突已處理：保留我的版本（標題）');
      await expect(box(page).locator('.sync-past-row').last()).toContainText('卡片2：衝突已處理：保留對方的版本（說明）');
    });

    test('a conflict pressed twice is settled once', async ({ page }) => {
      const wait = later(), s = await open(page, LINKED({ conflicts: 1 }), { 'POST /resolve': async () => { await wait.promise; s.log = []; return { ok: true }; } });
      s.log = [CONFLICT(1)];
      await openPanel(page);
      await box(page).getByRole('button', { name: '用我的' }).dblclick();
      await page.waitForTimeout(100);
      wait.now();
      await toast(page, '已改回你的版本，會同步到伺服器');
      expect(s.sent).toHaveLength(1);
    });

    test('a conflict that comes while the window is open is on the list', async ({ page }) => {
      const s = await open(page, LINKED());
      await openPanel(page);
      await expect(box(page)).toContainText('沒有衝突');
      s.log = [CONFLICT(1)];
      await now(page, s, LINKED({ conflicts: 1 }));
      await expect(box(page).locator('.sync-conflict')).toHaveCount(1);
    });

    test('a conflict that cannot be settled stays', async ({ page }) => {
      const s = await open(page, LINKED({ conflicts: 1 }), { 'POST /resolve': { refuse: '這筆已經處理過了' } });
      s.log = [CONFLICT(1)];
      await openPanel(page);
      await box(page).getByRole('button', { name: '用我的' }).click();
      await toast(page, '這筆已經處理過了');
      await expect(box(page).getByRole('button', { name: '用我的' })).toBeEnabled();
    });

    test('the card of a conflict opens; a deleted one has no link', async ({ page, api, name }) => {
      const id = await api.card(name), s = await open(page, LINKED({ conflicts: 2 }));
      s.log = [CONFLICT(1, { card_id: id, card: name }), CONFLICT(2, { card: null })];
      await openPanel(page);
      await expect(box(page).locator('.sync-conflict').nth(1).locator('strong')).toHaveText('（已刪除）');
      await box(page).getByRole('button', { name }).click();
      await expect(box(page)).toHaveCount(0);
      await expect(page.getByRole('dialog').last()).toContainText('子任務');
    });

    test('the records stay open, where they were scrolled to, while the state is read again', async ({ page }) => {
      onlyVue(vue, 'the window before it was drawn again each time, which folded them');
      const s = await open(page, LINKED());
      s.log = Array.from({ length: 45 }, (_, i) => CONFLICT(i + 1, { kind: i % 2 ? 'refused' : 'note', status: 'done', note: '附註' + i, field: i % 4 === 1 ? '標題' : null }));
      await openPanel(page);
      await box(page).getByText('同步紀錄（40）').click();
      await expect(box(page).locator('.sync-past-row')).toHaveCount(40);
      await expect(box(page).locator('.sync-past-row').nth(1)).toContainText('卡片2：伺服器拒絕：附註1（標題：我寫的 → 維持 對方寫的）');
      await expect(box(page).locator('.sync-past-row').nth(2)).toContainText('卡片3：附註2');
      const body = box(page).locator('.modal-body');
      const at = await body.evaluate(x => { const y = [x, ...document.querySelectorAll('.modal, .modal-card')].find(e => e.scrollHeight > e.clientHeight + 40 && /auto|scroll/.test(getComputedStyle(e).overflowY)); y.id = 'scrolled'; y.scrollTop = 300; return y.scrollTop; });
      expect(at).toBeGreaterThan(200);
      await now(page, s, LINKED({ pending: 1 }));
      await expect(row(page, '狀態').locator('.sync-pill')).toHaveText('1 筆待同步');
      await expect(box(page).locator('.sync-past-row').first()).toBeVisible();
      expect(await page.locator('#scrolled').evaluate(x => x.scrollTop)).toBe(at);
    });

    test('a button keeps the focus while the state is read again', async ({ page }) => {
      onlyVue(vue, 'the window before it was drawn again each time');
      const s = await open(page, LINKED());
      s.log = [CONFLICT(1)];
      await openPanel(page);
      for (const b of ['用對方的', '中斷連線', '立即同步']) {
        await button(page, b).focus();
        await now(page, s, LINKED({ pending: b.length }));
        await expect(row(page, '狀態').locator('.sync-pill')).toHaveText(`${b.length} 筆待同步`);
        await expect(button(page, b)).toBeFocused();
      }
    });

    test('a slow press counts, also when the state is read in the middle of it', async ({ page }) => {
      const s = await open(page, LINKED(), { 'POST /now': LINKED() });
      await openPanel(page);
      await expect(box(page)).toContainText('沒有衝突');
      await button(page, '立即同步').hover();
      await page.mouse.down();
      await now(page, s, LINKED({ pending: 1 }));
      await page.waitForTimeout(100);
      await page.mouse.up();
      await toast(page, '同步完成');
    });

    test('it is unlinked, after a question', async ({ page }) => {
      const s = await open(page, LINKED({ pending: 3 }), { 'POST /disconnect': () => (s.state = LOCAL({ was_linked: true, server: 'https://ipms.example.com', user: { username: 'amy' } })) });
      await openPanel(page);
      const asked = [];
      page.once('dialog', d => { asked.push(d.message()); d.dismiss(); });
      await button(page, '中斷連線').click();
      expect(asked[0]).toMatch(/中斷和伺服器的連線？[\s\S]*還有 3 筆修改沒送出/);
      expect(s.sent).toEqual([]);
      page.once('dialog', d => d.accept());
      await button(page, '中斷連線').click();
      await expect(box(page).locator('form')).toBeVisible();
      await expect(pill(page)).toHaveText('單機');
    });

    test('a state that was asked for before it was unlinked does not bring the connection back', async ({ page }) => {
      const wait = later(), s = await open(page, LINKED(), { 'POST /disconnect': () => (s.state = LOCAL({ was_linked: true, server: 'https://ipms.example.com' })) });
      await openPanel(page);
      await expect(box(page)).toContainText('沒有衝突');
      const early = LINKED(), asked = page.waitForRequest('**/api/sync/client');
      s.answers['GET /'] = () => wait.promise;
      await Promise.all([asked, page.evaluate(() => { TTSync.refresh(); })]);
      delete s.answers['GET /'];
      page.once('dialog', d => d.accept());
      await button(page, '中斷連線').click();
      await expect(box(page).locator('form')).toBeVisible();
      const read = page.waitForResponse('**/api/sync/client');
      wait.now(early);
      await read;
      await page.waitForTimeout(100);
      await expect(box(page).locator('form')).toBeVisible();
      await expect(pill(page)).toHaveText('單機');
    });

    test('it cannot be unlinked: it is said why', async ({ page }) => {
      await open(page, LINKED(), { 'POST /disconnect': { refuse: '正在同步，請稍後再試' } });
      await openPanel(page);
      page.once('dialog', d => d.accept());
      await button(page, '中斷連線').click();
      await toast(page, '正在同步，請稍後再試');
      await expect(row(page, '伺服器')).toBeVisible();
    });

    test('in English: nothing is left in Chinese', async ({ page }) => {
      await page.route('**/api/profile', async r => { if (r.request().method() !== 'GET') return r.fulfill({ json: null }); const a = await r.fetch(), was = await a.json(); return r.fulfill({ response: a, json: { ...was, prefs: { ...was.prefs, lang: 'en' }, vue_pages: vue } }); });
      const s = await open(page, LINKED({ conflicts: 1, online: false, user: { username: 'amy', display_name: 'Amy' }, files: FILES({ left: 2, failed: 1, error: '404', next_retry: NOW() }) }));
      s.log = [CONFLICT(1, { card: 'A card', what: 'Card', field: 'Title', mine: 'mine', theirs: 'theirs' }), CONFLICT(2, { card: 'B', what: 'Card', field: 'Title', status: 'kept-mine' })];
      const chinese = () => page.evaluate(() => [...document.querySelectorAll('.sync-pill, .modal')].flatMap(x => [x.innerText, ...[x, ...x.querySelectorAll('[title], [aria-label], [placeholder]')].flatMap(e => [e.title, e.getAttribute('aria-label'), e.getAttribute('placeholder')])]).filter(t => /[\u4e00-\u9fff]/.test(t || '')));
      await pill(page).click();
      await expect(page.locator('.sync-card .sync-conflict')).toBeVisible();
      expect(await chinese()).toEqual([]);
      await now(page, s, LOCAL());
      await expect(page.locator('.sync-card form')).toBeVisible();
      expect(await chinese()).toEqual([]);
      await page.keyboard.press('Escape');
      await now(page, s, LINKED({ user: { username: 'amy' }, update: { state: 'installer', installer: 'https://ipms.example.com/setup.exe', build: '1', server: '2' } }));
      await expect(page.locator('.sync-update')).toBeVisible();
      expect(await chinese()).toEqual([]);
    });
  });

  test.describe('its version', () => {
    const up = (state, more = {}) => LINKED({ update: { state, build: '26.1.0', server: '26.2.0', ...more } });
    const cover = page => page.getByRole('alertdialog');

    test('another one than the server has: the page is covered until it is the same', async ({ page }) => {
      const s = await open(page, LINKED());
      await expect(cover(page)).toHaveCount(0);
      await now(page, s, up('downloading'));
      await expect(cover(page)).toContainText('正在更新 IPMS');
      await expect(cover(page)).toContainText('伺服器已更新，正在下載同一版本…');
      await expect(cover(page)).toContainText('這台電腦 26.1.0 · 伺服器 26.2.0');
      await expect(cover(page).getByRole('button')).toHaveCount(0);
      await expect(pill(page)).toHaveText('更新中…');
      await page.keyboard.press('Escape');
      await expect(cover(page)).toBeVisible();
      await now(page, s, LINKED());
      await expect(cover(page)).toHaveCount(0);
    });

    test('it failed: again', async ({ page }) => {
      let n = 0;
      const s = await open(page, up('failed', { error: '下載中斷' }), { 'POST /update': () => (++n === 1 ? { refuse: '連不到伺服器' } : (s.state = up('downloading'))) });
      await expect(cover(page)).toContainText('需要更新 IPMS');
      await expect(cover(page)).toContainText('下載中斷');
      await cover(page).getByRole('button', { name: '重試更新' }).click();
      await toast(page, '連不到伺服器');
      await cover(page).getByRole('button', { name: '重試更新' }).click();
      await expect(cover(page)).toContainText('正在更新 IPMS');
    });

    test('one that has to be installed', async ({ page }) => {
      const s = await open(page, up('installer', { installer: 'https://ipms.example.com/setup.exe' }), { 'POST /update': () => (s.state = LINKED()) });
      await expect(cover(page)).toContainText('這份 IPMS 的版本與伺服器不同');
      await expect(cover(page).getByRole('link', { name: '下載完整安裝程式' })).toHaveAttribute('href', 'https://ipms.example.com/setup.exe');
      await cover(page).getByRole('button', { name: '重新檢查' }).click();
      await expect(cover(page)).toHaveCount(0);
      await expect(pill(page)).toHaveText('已同步');
    });

    test('it starts again: the page comes back with the new version', async ({ page }) => {
      const s = await open(page, LINKED());
      await page.evaluate(() => { window.before = true; });
      await now(page, s, up('restarting'));
      await expect(cover(page)).toContainText('下載完成，IPMS 正在重新啟動');
      s.answers['GET /'] = 'gone';
      await page.waitForTimeout(1300);
      s.answers['GET /'] = LINKED();
      await page.waitForFunction(() => !window.before);
      await expect(pill(page)).toHaveText('已同步');
      await expect(cover(page)).toHaveCount(0);
    });
  });

  test.describe('an attachment that is not here yet', () => {
    const FILE = { id: 7, name: '報價單.pdf', url: '/resource/task/x.pdf' };
    const file = page => page.getByRole('dialog', { name: '附件還沒下載到這台電腦' });
    const S = (state, more = {}) => ({ state, linked: true, online: true, done: 0, size: 4096, ...more });
    /** opens: what opening it gives (false: the browser did not allow a new tab). */
    const ask = (page, opens) => page.evaluate(([f, o]) => { window.opened = 0; TTSync.pendingFile(f, o === null ? undefined : () => { window.opened++; return o; }); }, [FILE, opens]);

    test('where it stands, and it opens when it is here', async ({ page }) => {
      const s = await open(page, LINKED(), { 'GET /file/7': S('queued', { position: 2, total: 5 }) });
      await ask(page, true);
      await expect(file(page)).toContainText('報價單.pdf');
      await expect(file(page)).toContainText('附件還在從伺服器下載（第 2 個，共 5 個）');
      await expect(file(page)).toContainText('下載完成後會自動開啟。');
      await expect(file(page).locator('.sync-bar')).toBeHidden();
      s.answers['GET /file/7'] = S('active', { done: 1024 });
      await expect(file(page)).toContainText('正在從伺服器下載：1 KB／4 KB（25%）');
      await expect(file(page).locator('.sync-bar')).toBeVisible();
      await expect(file(page).getByRole('button', { name: '立即下載' })).toBeHidden();
      s.answers['GET /file/7'] = S('wait', { error: '逾時', retry_at: NOW() + 60 });
      await expect(file(page)).toContainText(/下載失敗（逾時），將於 \d\d:\d\d 重試/);
      s.answers['GET /file/7'] = S('queued', { online: false });
      await expect(file(page)).toContainText('目前連不到伺服器，恢復連線後會自動下載。');
      s.answers['GET /file/7'] = S('bad', { error: '檔案不見了' });
      await expect(file(page)).toContainText('伺服器上的這個檔案無法使用：檔案不見了');
      s.answers['GET /file/7'] = S('done');
      await expect(file(page)).toHaveCount(0);
      expect(await page.evaluate(() => window.opened)).toBe(1);
      await expect(page.locator('body')).not.toHaveClass(/modal-open/);
    });

    test('at once', async ({ page }) => {
      let n = 0;
      const s = await open(page, LINKED(), { 'GET /file/7': S('queued'), 'POST /file/7/now': () => (++n === 1 ? { refuse: '連不到伺服器' } : (s.answers['GET /file/7'] = S('active', { done: 2048 }))) });
      await ask(page, true);
      const b = file(page).getByRole('button', { name: '立即下載' });
      await b.click();
      await toast(page, '連不到伺服器');
      await b.click();
      await expect(file(page)).toContainText('（50%）');
      expect(s.sent).toHaveLength(2);
    });

    test('the browser does not open it: a link does', async ({ page }) => {
      await open(page, LINKED(), { 'GET /file/7': S('done') });
      await ask(page, false);
      await expect(file(page)).toContainText('已下載完成。');
      await expect(file(page).getByRole('link', { name: '開啟' })).toHaveAttribute('href', FILE.url);
      await expect(file(page).getByRole('button', { name: '立即下載' })).toHaveCount(0);
      await page.keyboard.press('Escape');
      await expect(file(page)).toHaveCount(0);
    });

    test('not linked: there is nothing to wait for', async ({ page }) => {
      await open(page, LOCAL(), { 'GET /file/7': S('queued', { linked: false }) });
      await ask(page, true);
      await expect(file(page)).toContainText('這台電腦沒有連線到伺服器，無法下載附件。');
      await expect(file(page).getByRole('button', { name: '立即下載' })).toBeHidden();
      await file(page).getByRole('button', { name: '關閉視窗' }).click();
      await expect(file(page)).toHaveCount(0);
    });

    test('it comes just after it was closed: it does not open', async ({ page }) => {
      const wait = later(), s = await open(page, LINKED(), { 'GET /file/7': S('queued') });
      await ask(page, true);
      await expect(file(page)).toContainText('附件還在從伺服器下載');
      const asked = page.waitForRequest('**/file/7');
      s.answers['GET /file/7'] = () => wait.promise;
      await asked;
      await page.keyboard.press('Escape');
      await expect(file(page)).toHaveCount(0);
      wait.now(S('done'));
      await page.waitForTimeout(200);
      expect(await page.evaluate(() => window.opened)).toBe(0);
    });

    test('closed: it is not asked for any more, and does not open by itself', async ({ page }) => {
      let n = 0;
      const s = await open(page, LINKED(), { 'GET /file/7': () => { n++; return S('queued'); } });
      await ask(page, true);
      await expect(file(page)).toContainText('附件還在從伺服器下載');
      await page.mouse.click(5, 400);
      await expect(file(page)).toHaveCount(0);
      const was = n;
      s.answers['GET /file/7'] = () => { n++; return S('done'); };
      await page.waitForTimeout(1300);
      expect(n).toBe(was);
      expect(await page.evaluate(() => window.opened)).toBe(0);
    });
  });
});
