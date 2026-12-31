/* 後台「帳號管理」→「AD 人員名冊」 (ui/src/admin/Roster.vue): read AD, choose the departments, find people and enable them.
   The page before Vue has none of it. The server's part, with a directory server: tests/api/test_roster.py. */
const { test, expect, fits, startWith } = require('./app');

const ROLES = [['board_admin', '看板總管理者（RW）'], ['board_viewer', '看板總管理者（RO）'], ['dept_admin', '部門看板管理者（RW）'], ['dept_viewer', '部門看板管理者（RO）'], ['pm', 'PM'], ['user', '使用者'], ['guest', '訪客（未開通）']]
  .map(([key, label]) => ({ key, label }));
const someone = (username, display_name, department, more = {}) => ({ username, display_name, department, email: `${username}@example.com`, manager: '', state: '', account: null, ...more });
const PEOPLE = () => [
  someone('ann', '陳安安', '工程部', { account: { role: 'user', active: true } }), someone('bob', '林博', '工程部', { manager: 'ann' }), someone('cat', '方貓', '業務部', { account: { role: 'guest', active: true } }),
  someone('dan', '丁丹', '業務部', { state: 'off' }), someone('eli', '艾利', '業務部', { state: 'gone' }), someone('fay', '費伊', '業務部', { account: { role: 'user', active: false } }),
  someone('localadmin', '同名', '業務部', { account: { role: '', active: true } }), someone('gil', '吉爾', '', { email: '' }),
];
const SAVED = { at: '2026-01-05 09:00', by: '王主任', count: 6, added: 6, skip: [''], more: false, error: null };
const READ = { token: 't1', count: 5, off: 2, odd: 1, more: false, first: false, departments: [{ name: '工程部', count: 2, new: 0, skip: false }, { name: '業務部', count: 2, new: 1, skip: false }, { name: '', count: 1, new: 1, skip: true }] };

/** The page with this roster. s.sent: what it asked for; s.refuse: the next request but reading the list is refused with this. */
async function open(page, { lang, people = PEOPLE(), saved = SAVED, service = false, auto = service, read = READ, ldap = true, vue = true } = {}) {
  const s = { people, saved, sent: [], refuse: null, users: 0 };
  const list = () => ({ saved: s.saved, people: s.people, ldap: true, service, auto, most: 500, keep_days: 30 });
  await startWith(page, { vue_pages: vue, lang });
  await page.route(/\/api\/users(\?|$)/, async route => {
    s.users++;
    const r = await route.fetch(), body = await r.json();
    return route.fulfill({ response: r, json: { ...body, ldap, roles: ROLES, dirsync: { ...body.dirsync, me: 'chief' } } });
  });
  await page.route(/\/api\/roster\b/, async route => {
    const r = route.request(), what = `${r.method()} ${new URL(r.url()).pathname.replace('/api/roster', '')}`.trim(), body = r.postDataJSON?.() ?? null;
    if (what === 'GET') return route.fulfill({ json: list() });
    s.sent.push([what, body]);
    const no = s.refuse;
    s.refuse = null;
    if (no) return route.fulfill({ status: 400, json: { detail: no } });
    if (what === 'POST /read') return route.fulfill({ json: read });
    if (what === 'POST /save') { s.saved = { ...SAVED, count: 3, added: 1, skip: body.skip }; return route.fulfill({ json: list() }); }
    if (what === 'DELETE') { s.saved = null; s.people = []; return route.fulfill({ json: list() }); }
    const done = [], skipped = [];
    for (const n of body.usernames) {
      const p = s.people.find(x => x.username === n);
      if (s.late?.includes(n)) { p.state = 'off'; skipped.push({ username: n, name: p.display_name, why: 'AD 已停用這個帳號' }); } else { p.account = { role: body.role, active: true }; done.push({ username: n, name: p.display_name }); }
    }
    return route.fulfill({ json: { ...list(), done, skipped } });
  });
  await page.goto('/admin#users');
  if (vue && ldap) await page.locator('.users-views').getByRole('button', { name: lang === 'en' ? 'AD directory list' : 'AD 人員名冊' }).click();
  return s;
}
const row = (page, name) => page.locator('.roster-row:not(.roster-head)').filter({ has: page.locator('strong', { hasText: name }) });
const names = page => page.locator('.roster-row:not(.roster-head) strong').allTextContents();
const toast = (page, text) => expect(page.locator('.toast', { hasText: text })).toBeVisible();
const views = (page, text) => page.locator('.roster .segmented').getByRole('button', { name: text });

test('reading AD for the first time: my password, the departments, then the list', async ({ page }) => {
  const s = await open(page, { people: [], saved: null, read: { ...READ, first: true } }), start = page.getByRole('button', { name: '讀取 AD 人員' }), dialog = page.getByRole('dialog');
  await expect(page.locator('.roster-none')).toContainText('不用等對方先登入');
  await expect(page.locator('.roster-list')).toHaveCount(0);
  await start.click();
  await expect(dialog.getByLabel('AD 帳號')).toHaveValue('chief');
  await expect(dialog.getByLabel('密碼')).toBeFocused();
  s.refuse = 'AD 帳號或密碼錯誤';
  await dialog.getByLabel('密碼').fill('wrong');
  await page.keyboard.press('Enter');
  await toast(page, 'AD 帳號或密碼錯誤');
  await start.click();
  await expect(dialog.getByLabel('密碼')).toHaveValue('');                                    // not kept
  await dialog.getByLabel('密碼').fill('not-a-real-one');
  await dialog.getByRole('button', { name: '讀取' }).click();
  await expect(dialog).toContainText('讀到 5 人，要放進名冊的部門');
  await expect(dialog.locator('.roster-depts label')).toHaveText([/工程部\s*2 人/, /業務部\s*2 人/, /（沒有部門）多半是服務帳號或共用信箱\s*1 人/]);
  await expect(dialog.locator('.roster-depts input:checked')).toHaveCount(2);
  await expect(dialog).toContainText('已排除 2 個 AD 已停用的帳號');
  await expect(dialog).toContainText('有 1 個帳號的名稱含有不能用來登入的字元');
  await page.mouse.click(5, 5);                                                               // beside it: what was read is not lost
  await dialog.getByRole('button', { name: '全不選' }).click();
  await expect(dialog.getByRole('button', { name: '儲存名冊（0 人）' })).toBeDisabled();
  await dialog.getByRole('button', { name: '全選' }).click();
  await dialog.getByText('業務部').click();
  s.people = PEOPLE();
  await dialog.getByRole('button', { name: '儲存名冊（3 人）' }).click();
  await toast(page, '名冊已更新：3 人，新增 1 人');
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('.roster .dirsync-bar')).toContainText('2026-01-05 09:00 由 王主任 讀取，共 3 人。沒有設定 AD 服務帳號，所以不會自動更新');
  expect(s.sent.map(([what, body]) => [what, body.username || body.skip])).toEqual([['POST /read', 'chief'], ['POST /read', 'chief'], ['POST /save', ['業務部']]]);
});

test('with a service account no password is asked for, and a failed update is said', async ({ page }) => {
  const s = await open(page, { service: true, saved: { ...SAVED, by: '', error: '無法連線到 AD' } });
  await expect(page.locator('.roster .dirsync-bar')).toContainText('2026-01-05 09:00 自動讀取，共 6 人。每天自動更新一次。（最近一次自動更新失敗：無法連線到 AD）');
  await page.getByRole('button', { name: '讀取 AD 人員' }).click();
  await expect(page.getByRole('dialog')).toContainText('2 人，新增 1');
  expect(s.sent).toEqual([['POST /read', {}]]);
  await page.getByRole('dialog').getByRole('button', { name: '取消' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(s.sent).toHaveLength(1);                                                             // nothing stored
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await page.goto('about:blank');
  await open(page, { service: true, auto: false });
  await expect(page.locator('.roster .dirsync-bar')).toContainText('「AD 驗證」的自動更新已關閉，有新進人員時請再讀取一次。');
});

test('finding people, and who can be enabled', async ({ page }) => {
  await open(page);
  expect(await names(page)).toEqual(['林博', '方貓', '吉爾']);
  await expect(row(page, '方貓')).toContainText('訪客，待開通');
  await expect(row(page, '林博')).toContainText('陳安安');                                     // 上級, by name
  await views(page, '全部 8').click();
  expect(await names(page)).toHaveLength(8);
  for (const [who, state] of [['陳安安', '使用者'], ['丁丹', 'AD 已停用'], ['艾利', 'AD 找不到'], ['費伊', '帳號已停用'], ['同名', '本機帳號'], ['吉爾', '尚未開通']]) await expect(row(page, who).locator('.badge')).toHaveText(state);
  await expect(page.locator('.roster-row:not(.roster-head) input:enabled')).toHaveCount(3);
  const search = page.getByLabel('搜尋名冊');
  await search.fill('業務部 貓');
  expect(await names(page)).toEqual(['方貓']);
  await search.fill('BOB@');
  expect(await names(page)).toEqual(['林博']);
  await search.fill('沒有這個人');
  await expect(page.locator('.roster-list')).toContainText('沒有符合的人');
  await search.fill('');
  await page.getByLabel('部門', { exact: true }).selectOption('業務部');
  expect(await names(page)).toEqual(['方貓', '丁丹', '艾利', '費伊', '同名']);
  await page.getByLabel('部門', { exact: true }).selectOption('');
  expect(await names(page)).toEqual(['吉爾']);
});

test('enabling several at once', async ({ page }) => {
  const s = await open(page), bar = page.locator('.roster-bar'), ask = page.getByRole('alertdialog').or(page.getByRole('dialog'));
  await expect(bar).toContainText('勾選要開通的人');
  await row(page, '林博').click();                                                            // anywhere on the row
  await page.getByLabel('搜尋名冊').fill('貓');
  await row(page, '方貓').getByRole('checkbox').check();
  await page.getByLabel('搜尋名冊').fill('');
  await expect(bar).toContainText('已勾選 2 人');                                             // who was ticked before a search stays so
  await views(page, '已勾選 2').click();
  expect(await names(page)).toEqual(['林博', '方貓']);
  await expect(bar.getByRole('combobox')).toHaveValue('user');                               // the lowest level unless one says otherwise
  await expect(bar.getByRole('combobox').locator('option')).toHaveText(['使用者', 'PM', '部門看板管理者（RO）', '部門看板管理者（RW）', '看板總管理者（RO）', '看板總管理者（RW）']);
  await bar.getByRole('combobox').selectOption('pm');
  await expect(bar).toContainText('範圍先是各自的部門');
  await bar.getByRole('button', { name: '開通' }).click();
  await expect(ask).toContainText('開通 2 人為「PM」？');
  await expect(ask).toContainText('林博、方貓');
  await ask.getByRole('button', { name: '取消' }).click();
  expect(s.sent).toEqual([]);
  s.refuse = '權限無效';
  await bar.getByRole('button', { name: '開通' }).click();
  await ask.getByRole('button', { name: '開通' }).click();
  await toast(page, '權限無效');
  await expect(bar).toContainText('已勾選 2 人');                                             // can be tried again
  const before = s.users;
  s.late = ['cat'];                                                                           // disabled in AD meanwhile
  await bar.getByRole('button', { name: '開通' }).click();
  await ask.getByRole('button', { name: '開通' }).click();
  await toast(page, '已開通 1 人：PM');
  await expect(page.getByRole('dialog')).toContainText('1 人沒有開通');
  await expect(page.getByRole('dialog')).toContainText('方貓 AD 已停用這個帳號');
  await page.getByRole('button', { name: '知道了' }).click();
  await expect(bar).toContainText('勾選要開通的人');
  expect(await names(page)).toEqual(['吉爾']);
  expect(s.sent.at(-1)).toEqual(['POST /enable', { usernames: ['bob', 'cat'], role: 'pm' }]);
  await expect.poll(() => s.users).toBeGreaterThan(before);                                   // 「帳號」 shows them, too
});

test('all of a department, the most at a time, and thousands of people', async ({ page }) => {
  await open(page, { people: Array.from({ length: 3000 }, (_, i) => someone(`p${i}`, `人員${i}`, i % 2 ? '工程部' : '業務部')) });
  await expect(page.locator('.roster-row:not(.roster-head)')).toHaveCount(200);
  await page.getByRole('button', { name: '再顯示 200 人（還有 2800 人）' }).click();
  await expect(page.locator('.roster-row:not(.roster-head)')).toHaveCount(400);
  await page.getByLabel('部門', { exact: true }).selectOption('工程部');
  await expect(page.locator('.roster-row:not(.roster-head)')).toHaveCount(200);
  await page.locator('.roster-row').nth(150).click();                                         // far down: the bar comes along
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 850 });
    await page.locator('.roster-row').nth(180).scrollIntoViewIfNeeded();
    await expect(page.locator('.roster-bar').getByRole('button', { name: '開通' })).toBeInViewport({ ratio: 1 });
    await page.locator('.roster-bar').getByRole('button', { name: '開通' }).click({ trial: true });
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.locator('.roster-row').nth(150).click();
  const all = page.locator('.roster-head input'), go = page.locator('.roster-bar').getByRole('button', { name: '開通' });
  await expect(page.locator('.roster-head')).toContainText('全選 1500 人');
  await all.check();
  await expect(page.locator('.roster-bar')).toContainText('已勾選 1500 人');
  await expect(page.locator('.roster-bar')).toContainText('一次最多 500 人');
  await expect(go).toBeDisabled();
  await all.uncheck();
  await expect(page.locator('.roster-bar.on')).toHaveCount(0);
  await page.getByLabel('搜尋名冊').fill('人員12');
  await all.check();
  await expect(go).toBeEnabled();
  await page.getByRole('button', { name: '取消勾選' }).click();
  await expect(all).not.toBeChecked();
});

test('clearing the list', async ({ page }) => {
  const s = await open(page), ask = page.getByRole('alertdialog').or(page.getByRole('dialog'));
  await row(page, '林博').click();
  await page.getByRole('button', { name: '清空名冊' }).click();
  await expect(ask).toContainText('已經開通的帳號不受影響');
  await ask.getByRole('button', { name: '清空' }).click();
  await toast(page, '名冊已清空');
  await expect(page.locator('.roster-none')).toBeVisible();
  await expect(page.locator('.roster-bar.on')).toHaveCount(0);
  expect(s.sent).toEqual([['DELETE', null]]);
});

test('going to the accounts and back keeps what was typed and ticked', async ({ page }) => {
  const s = await open(page);
  await row(page, '林博').click();
  await page.getByLabel('搜尋名冊').fill('林');
  await page.locator('.users-views').getByRole('button', { name: '帳號', exact: true }).click();
  await expect(page.locator('.users-list')).toBeVisible();
  await expect(page.locator('.roster')).toBeHidden();
  await page.locator('.users-views').getByRole('button', { name: 'AD 人員名冊' }).click();
  await expect(page.getByLabel('搜尋名冊')).toHaveValue('林');
  await expect(row(page, '林博').getByRole('checkbox')).toBeChecked();
  s.people.find(p => p.username === 'bob').account = { role: 'user', active: true };          // enabled in 「帳號」 meanwhile
  await page.locator('.users-views').getByRole('button', { name: '帳號', exact: true }).click();
  await page.locator('.users-views').getByRole('button', { name: 'AD 人員名冊' }).click();
  await expect(page.locator('.roster-list')).toContainText('沒有符合的人');
  await expect(page.locator('.roster-bar')).toContainText('勾選要開通的人');
});

test('without AD, or with the page before Vue, there is no list', async ({ page }) => {
  await open(page, { ldap: false });
  await expect(page.locator('.users-list')).toBeVisible();
  await expect(page.locator('.users-views')).toHaveCount(0);
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await page.goto('about:blank');
  await open(page, { vue: false });
  await expect(page.locator('.users-row').nth(1)).toBeVisible();
  await expect(page.locator('.users-views, .roster')).toHaveCount(0);
});

test('at the width of a phone, and in English', async ({ page }) => {
  for (const [width, lang] of [[390, 'zh-TW'], [390, 'en'], [1440, 'en']]) {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await page.goto('about:blank');
    await page.setViewportSize({ width, height: 850 });
    await open(page, { lang, service: true });
    await row(page, '林博').click();
    await expect(page.locator('.roster-bar')).toBeInViewport();
    await page.locator('.roster-row').last().scrollIntoViewIfNeeded();
    await fits(page);
    await page.locator('.roster .dirsync-bar button').first().click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await fits(page);
  }
  await expect(page.getByRole('dialog')).toContainText('5 people found: departments to put on the list');
  await expect(page.getByRole('dialog')).toContainText('2 accounts disabled in AD are left out.');
});
