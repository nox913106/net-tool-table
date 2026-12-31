/* 登入 (/login), 後台登入, the first password of the local account, and 連結單機版 (/link). */
const { test, expect, bothVersions, startWith, fits } = require('./app');

test.use({ who: null });

const AD = { auth: true, ldap: true, directory: true, local_admin: 'localadmin', entra: false, entra_label: '', upn_suffix: 'corp.example.com' };
const NONE = { ...AD, ldap: false, directory: false, upn_suffix: '' };

/** The sign-in page. status: what the server says about its accounts; answer: what it says to a sign-in (a text: refused). → s.sent */
async function openLogin(page, { at = '/login', status = AD, answer = { user: { username: 'amy' } }, me = { user: null }, wait } = {}) {
  const s = { sent: [], answer, gone: [] };
  await page.route('**/api/auth/status', async r => { await wait; await r.fulfill({ json: status }); });
  await page.route('**/api/auth/me', r => r.fulfill({ json: me }));
  await page.route('**/api/auth/login', r => {
    s.sent.push(r.request().postDataJSON());
    return typeof s.answer === 'string' ? r.fulfill({ status: 401, json: { detail: s.answer } }) : r.fulfill({ json: s.answer });
  });
  await page.route('**/api/auth/password', r => { s.sent.push(r.request().postDataJSON()); return typeof s.password === 'string' ? r.fulfill({ status: 400, json: { detail: s.password } }) : r.fulfill({ json: { success: true } }); });
  await page.route(/\/there/, r => r.fulfill({ contentType: 'text/html', body: '<h1>arrived</h1>' }));       // where it goes on to
  page.on('framenavigated', f => s.gone.push(f.url()));
  await page.goto(at);
  return s;
}
const hint = page => page.locator('#login-hint'), error = page => page.locator('#login-error');
const right = async page => expect(page.locator('#front > .vue-page'), 'made with Vue').toHaveCount(await page.evaluate(() => TTProfile.vuePages) ? 1 : 0);

bothVersions(vue => {
  test('sign in with the form: wrong password, then the right one', async ({ page, context }) => {
    await page.goto('/');
    await expect(page.locator('#login-form')).toBeVisible();            // not signed in: the sign-in page
    await page.goto('/admin');
    await right(page);
    await expect(page.locator('input[name=method][value=local]')).toBeChecked();      // no AD here: the local account is chosen by itself
    await expect(page.locator('#login-seg')).toBeHidden();
    await expect(page.locator('#login-btn')).toHaveText('登入後台');
    await page.fill('#username', 'localadmin');
    await page.fill('#password', 'not-the-password');
    await page.click('#login-btn');
    await expect(error(page)).toBeVisible();
    await expect(page.locator('#login-btn'), 'what the button says stays').toHaveText('登入後台');
    await page.fill('#password', 'Test-only-password-1');
    await page.click('#login-btn');
    await expect(page.locator('#login-form')).toHaveCount(0);
    await expect.poll(async () => (await context.cookies()).some(c => c.name === 'tt_session')).toBeTruthy();
  });

  test('an AD account: the domain is added by itself, unless there is one', async ({ page }) => {
    const s = await openLogin(page, { at: '/login?next=' + encodeURIComponent('/there?a=1#/board'), answer: '帳號或密碼不正確' });
    await right(page);
    await expect(page.locator('#login-title')).toHaveText('IPMS');
    await expect(page).toHaveTitle('登入 · IPMS');
    await expect(page.locator('#login-sub')).toHaveText('請使用公司 AD 帳號與密碼（與電腦登入相同）');
    await expect(hint(page)).toContainText('只要輸入帳號，@corp.example.com 會自動帶入');
    await expect(page.locator('.login-suffix')).toHaveText('@corp.example.com');
    await expect(page.locator('#login-seg')).toBeHidden();
    await expect(page.locator('#login-dash')).toBeVisible();
    await expect(page.locator('#login-footer')).toHaveText(/^IPMS · v[\d.]+ · © \d{4} RallyTech 版權所有$/);
    await expect(page.locator('#intro-points li')).toHaveText(['待辦看板與多層子任務', '專案甘特圖、里程碑與基準線', 'AD 帳號與組織架構', '賈維斯 AI 專案經理']);
    await expect(page.locator('#intro-flow li')).toHaveText(['1建立卡片', '2拆解子任務', '3指派負責人', '4甘特排程', '5追蹤進度', '6結案報告']);
    await expect(page.locator('#username')).toBeFocused();
    await page.click('#login-btn');
    await expect(error(page)).toHaveText('請輸入帳號與密碼');
    expect(s.sent).toEqual([]);
    for (const [typed, shown] of [['amy', true], ['amy@other.example.com', false], ['CORP\\amy', false], ['localadmin', false], ['', true]]) {
      await page.fill('#username', typed);
      await expect(page.locator('.login-suffix'), typed).toBeVisible({ visible: shown });
    }
    await page.fill('#username', ' amy ');
    await page.fill('#password', 'secret one');
    await page.keyboard.press('Enter');
    await expect(error(page)).toHaveText('帳號或密碼不正確');
    await expect(page.locator('#login-btn')).toHaveText('登入');
    await expect(page.locator('#password')).toBeFocused();
    expect(await page.evaluate(() => getSelection().toString() || document.getElementById('password').selectionEnd), 'the password is marked: the next key replaces it').toBeTruthy();
    s.answer = { user: { username: 'amy' } };
    await page.fill('#username', 'localadmin');
    await page.click('#login-btn');
    await page.waitForURL(/\/there\?a=1#\/board$/);
    expect(s.sent).toEqual([{ username: 'amy@corp.example.com', password: 'secret one' }, { username: 'localadmin', password: 'secret one' }]);
  });

  test('Microsoft accounts: one press, on the ordinary page only', async ({ page }) => {
    await openLogin(page, { at: '/login?next=%2Fthere', status: { ...AD, entra: true, entra_label: '用公司帳號登入' } });
    const ms = page.locator('.login-ms');
    await expect(ms).toHaveText('用公司帳號登入');
    await expect(ms).toHaveAttribute('href', '/api/auth/entra/start?next=%2Fthere');
    await expect(page.locator('.login-or')).toHaveText('或用 AD 帳號密碼');
    expect(await page.evaluate(() => [...document.querySelector('#login-form').children].filter(x => !x.hidden).map(x => x.id || x.classList[0])))
      .toEqual(['login-head', 'login-sub', 'btn', 'login-or', 'field', 'field', 'login-btn', 'login-hint', 'login-dash', 'btn']);
    await page.goto('/login?next=%2Fadmin');
    await expect(page.locator('#login-tag')).toBeVisible();
    await expect(hint(page)).toBeHidden();
    await expect(ms).toHaveCount(0);
  });

  test('without AD: only the Microsoft account or the local one', async ({ page }) => {
    await openLogin(page, { status: { ...NONE, entra: true, entra_label: '' } });
    await expect(page.locator('#login-sub')).toHaveText('請用公司的 Microsoft 帳號登入');
    await expect(page.locator('.login-ms')).toHaveText('以 Microsoft 帳號登入');
    await expect(page.locator('.login-or')).toHaveText('或用本機帳號');
    await page.unroute('**/api/auth/status');
    await page.route('**/api/auth/status', r => r.fulfill({ json: { ...NONE, local_admin: '<b>local</b>' } }));
    await page.goto('/login?error=' + encodeURIComponent('Microsoft 登入失敗'));
    await expect(page.locator('#login-sub')).toHaveText('尚未設定 AD 連線，目前只能用本機管理員帳號登入');
    await expect(hint(page)).toHaveText('尚未設定 AD 連線，目前只能用本機管理員帳號 <b>local</b> 登入。');
    await expect(error(page)).toHaveText('Microsoft 登入失敗');
  });

  test('後台登入: AD or the local account', async ({ page }) => {
    const s = await openLogin(page, { at: '/login?next=%2Fadmin%23users' });
    await expect(page).toHaveTitle('後台登入 · IPMS');
    await expect(page.locator('#login-head')).toHaveText('後台登入管理員');
    await expect(page.locator('#login-warn')).toBeVisible();
    await expect(page.locator('#login-dash')).toBeHidden();
    await expect(page.locator('.login-suffix')).toBeVisible();
    await page.locator('#login-seg').getByText('本機帳號').click();
    await expect(page.locator('.login-suffix')).toBeHidden();
    await expect(page.locator('#login-sub')).toHaveText('本機帳號是緊急帳號，AD 無法使用時才用。');
    await expect(hint(page)).toContainText('tool-table.sh reset-admin');
    await expect(page.locator('#username')).toBeFocused();
    await page.fill('#username', 'somebody');
    await page.locator('#login-seg').getByText('AD 帳號').click();
    await expect(page.locator('.login-suffix')).toBeVisible();
    await expect(page.locator('#username')).toHaveValue('somebody');
    await page.locator('#login-seg').getByText('本機帳號').click();
    await page.fill('#password', 'x');
    await page.keyboard.press('Enter');
    await expect.poll(() => s.sent).toEqual([{ username: 'somebody', password: 'x' }]);
  });

  test('where it goes on to: only pages of this server, and at once when nothing is to be asked', async ({ page }) => {
    for (const bad of ['//evil.example.com/there', '/\\evil.example.com/there', 'https://evil.example.com/there', 'javascript:alert(1)']) {
      await page.unrouteAll({ behavior: 'ignoreErrors' });
      await startWith(page, { vue_pages: vue });
      await page.route(/:\d+\/$/, r => r.fulfill({ contentType: 'text/html', body: '<h1>home</h1>' }));
      await openLogin(page, { at: '/login?next=' + encodeURIComponent(bad), status: { ...AD, auth: false } });
      await expect(page.locator('h1'), bad).toHaveText('home');
      expect(new URL(page.url()).pathname, bad).toBe('/');
    }
    await openLogin(page, { at: '/login?next=%2Fthere%3Fx', me: { user: { username: 'amy' } } });
    await expect(page.locator('h1'), 'already signed in').toHaveText('arrived');
  });

  test('a link to one page of the portal (from Teams), opened without being signed in, goes on to that page', async ({ page, context }) => {
    await page.goto('/#/mine');
    await right(page);
    await expect(page).toHaveURL(/\/login\?/);
    await page.fill('#username', 'localadmin');
    await page.fill('#password', 'Test-only-password-1');
    await page.keyboard.press('Enter');
    await expect(page.locator('#view h1')).toHaveText('我的工作');
    await page.goto('about:blank');                                            // the portal finds out by itself, and would go to the sign-in page too
    await context.clearCookies();
    await openLogin(page, { at: '/login?next=%2F#/card/12', status: { ...AD, entra: true } });
    await expect(page.locator('.login-ms'), 'with Microsoft too').toHaveAttribute('href', '/api/auth/entra/start?next=' + encodeURIComponent('/#/card/12'));
  });

  test('pressed while the page still asks the server: signed in as soon as it is, and the password is never in the address', async ({ page }) => {
    let go;
    const s = await openLogin(page, { at: '/login?next=%2Fthere', wait: new Promise(r => { go = r; }) });
    await right(page);
    await page.fill('#username', 'amy');
    await page.fill('#password', 'secret');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(300);
    expect(s.sent).toEqual([]);
    go();
    await page.waitForURL(/\/there$/);
    expect(s.sent).toEqual([{ username: 'amy@corp.example.com', password: 'secret' }]);
    expect(s.gone.some(u => u.includes('secret'))).toBe(false);
  });

  test('the first password of the local account', async ({ page }) => {
    const s = await openLogin(page, { at: '/login?next=%2Fthere', answer: { user: { username: 'localadmin', must_change_password: true } } });
    await page.fill('#username', 'localadmin');
    await page.fill('#password', 'made-by-the-installer');
    await page.keyboard.press('Enter');
    const card = page.locator('.login-card');
    await expect(card.locator('h1')).toHaveText('設定新密碼');
    await expect(card.locator('input')).toHaveCount(2);
    await expect(card.locator('input').first()).toBeFocused();
    await card.locator('input').first().fill('a new password 1');
    await card.locator('input').nth(1).fill('a new password 2');
    await page.keyboard.press('Enter');
    await expect(card.locator('.login-error')).toHaveText('兩次輸入的新密碼不一樣');
    s.password = '新密碼太短';
    await card.locator('input').nth(1).fill('a new password 1');
    await page.keyboard.press('Enter');
    await expect(card.locator('.login-error')).toHaveText('新密碼太短');
    delete s.password;
    await card.getByRole('button', { name: '設定新密碼並繼續' }).click();
    await page.waitForURL(/\/there$/);
    expect(s.sent.at(-1)).toEqual({ current: 'made-by-the-installer', new: 'a new password 1' });
  });

  test('the first password, asked for by another page', async ({ page }) => {
    const s = await openLogin(page, { at: '/login?change=1&next=%2Fthere', me: { user: { username: 'localadmin', must_change_password: true } } });
    const card = page.locator('.login-card');
    await expect(card.locator('.field-label')).toHaveText(['目前的密碼', '新密碼', '再輸入一次']);
    await expect(card.locator('input').first()).toBeFocused();
    for (const [i, t] of ['old one', 'a new password 1', 'a new password 1'].entries()) await card.locator('input').nth(i).fill(t);
    await page.keyboard.press('Enter');
    await page.waitForURL(/\/there$/);
    expect(s.sent).toEqual([{ current: 'old one', new: 'a new password 1' }]);
  });

  test('what is typed while the scripts are still on their way stays', async ({ page }) => {
    let go;
    const late = new Promise(r => { go = r; });
    await page.route('**/assets/vue/front.js', async r => { await late; await r.continue(); });
    const opened = openLogin(page, { at: '/login?next=%2Fthere' });
    await expect(page.locator('#login-btn')).toBeEnabled();                   // login.js is there
    await page.locator('#username').pressSequentially('amy');
    await page.locator('#password').pressSequentially('sec');
    go();
    const s = await opened;
    await right(page);
    await expect(page.locator('#username')).toHaveValue('amy');
    await expect(page.locator('#password')).toBeFocused();
    await page.keyboard.type('ret');
    await page.keyboard.press('Enter');
    await page.waitForURL(/\/there$/);
    expect(s.sent).toEqual([{ username: 'amy@corp.example.com', password: 'secret' }]);
  });

  test.describe('signed in', () => {
    test.use({ who: 'amy' });
    test('連結單機版: allowed, refused, dealt with already, unknown', async ({ page }) => {
      const sent = [];
      let ask = { json: { name: '測試電腦', ip: '192.0.2.7', approved: false, denied: false } }, says = { json: { success: true } };
      await page.route('**/api/auth/me', r => r.fulfill({ json: { auth: true, user: { username: 'amy', display_name: '測試甲' } } }));
      await page.route('**/api/sync/link/request*', r => { expect(new URL(r.request().url()).searchParams.get('code')).toBe('AB-12'); return r.fulfill(ask); });
      await page.route('**/api/sync/link/approve', r => { sent.push(r.request().postDataJSON()); return r.fulfill(says); });
      const card = page.locator('.login-card');
      for (const [name, title, allow] of [['允許連結', '已允許', true], ['拒絕', '已拒絕', false]]) {
        await page.goto('/link?code=AB-12');
        await right(page);
        await expect(card.locator('dd')).toHaveText(['測試電腦', '192.0.2.7', 'AB-12', '測試甲']);
        await card.getByRole('button', { name }).click();
        await expect(card.locator('h1')).toHaveText(title);
        await expect(card.getByRole('link', { name: '回到入口' })).toHaveAttribute('href', '/');
        expect(sent.at(-1)).toEqual({ code: 'AB-12', allow });
      }
      says = { status: 400, json: { detail: '代碼已過期' } };
      await page.goto('/link?code=AB-12');
      await card.getByRole('button', { name: '允許連結' }).click();
      await expect(card.locator('.login-brand')).toHaveText('無法連結代碼已過期');
      ask = { json: { name: '', ip: '', approved: true, denied: false } };
      await page.goto('/link?code=AB-12');
      await expect(card.locator('.login-brand')).toHaveText('連結單機版這個連結代碼已經處理過了');
      ask = { status: 404, json: { detail: '找不到這個代碼' } };
      await page.goto('/link?code=AB-12');
      await expect(card.locator('.login-brand')).toHaveText('無法連結找不到這個代碼');
    });
  });

  for (const [width, height] of [[1440, 900], [390, 844]]) {
    test(`fits a screen ${width} wide`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await openLogin(page, { status: { ...AD, entra: true, entra_label: '使用公司的 Microsoft 365 帳號登入這個系統（工作或學校帳戶）' } });
      await expect(page.locator('.login-ms')).toBeVisible();
      await fits(page);
    });
  }
});

test('the page made with Vue cannot be drawn: the one of login.html is used', async ({ context, baseURL }) => {
  const page = await context.newPage();                                      // not the page of app.js: that one allows no error
  await page.route('**/assets/vue/front.js', r => r.fulfill({ contentType: 'text/javascript', body: 'window.TTVue = { has: () => true, show(box) { box.replaceChildren("half"); return false; } };' }));
  await openLogin(page, { at: `${baseURL}/login?next=%2Fthere` });
  await expect(page.locator('.login-suffix')).toBeVisible();
  await page.fill('#username', 'amy');
  await page.fill('#password', 'x');
  await page.keyboard.press('Enter');
  await page.waitForURL(/\/there$/);
});
