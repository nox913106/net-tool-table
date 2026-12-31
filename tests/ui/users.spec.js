/* 後台「帳號管理」(/admin#users): the same tests for the page made with Vue and for the one before it.
   The accounts are answered here, as the server does it: changing a level signs that account out, and the other tests use the
   accounts of the test server at the same time. The last test uses the real server, with an account of its own. */
const { test, expect, fits, startWith, onlyVue, undisturbed } = require('./app');

const ROLES = [['board_admin', '看板總管理者（RW）'], ['board_viewer', '看板總管理者（RO）'], ['dept_admin', '部門看板管理者（RW）'], ['dept_viewer', '部門看板管理者（RO）'], ['pm', 'PM'], ['user', '使用者'], ['guest', '訪客（未開通）']];
const person = (id, username, display_name, department, role, more = {}) => ({ id, username, display_name, department, role, source: 'ldap', email: `${username}@example.com`, active: 1,
  last_login: '2026-01-05 01:30:00', scope_departments: null, manager_id: null, manager_source: null, sys_admin: 0, unit_id: null, created_cards: 0, assigned_cards: 0, ...more });
const PEOPLE = () => [
  person(1, 'localadmin', '本機管理員', null, 'superadmin', { source: 'local', email: null, last_login: null }),
  person(2, 'chief', '王主任', '工程部', 'board_admin', { sys_admin: 1, created_cards: 3, assigned_cards: 5 }),
  person(3, 'ann', '陳安安', '工程部', 'user', { manager_id: 2, manager_source: 'ad' }),
  person(4, 'bob', '林博', '業務部', 'dept_admin', { manager_id: 2, manager_source: 'manual' }),
  person(5, 'new1', '新同事', '財務部', 'guest', { last_login: null }),
  person(6, 'old1', '舊同事', '', 'user', { active: 0, source: 'demo', manager_id: 4, manager_source: 'org', unit_id: 9 }),
];
const LAST = { at: '2026-01-05 09:00', checked: 5, changed: 1, details: ['陳安安：部門 業務部 → 工程部'] };

/** The list is there, and it is really that version. */
async function shown(page, vue) {
  await expect(page.locator('.users-row').nth(1)).toBeVisible();
  await expect(page.locator('.vue-page')).toHaveCount(vue ? 1 : 0);
}

/** The page with these accounts. s.sent: what the page asked to change; s.refuse: the next change is refused with this;
    s.hold(what) keeps the answers to that request back until the function it returns is called. */
async function open(page, vue, { lang, people = PEOPLE(), hash = '#users', sync = {}, ...info } = {}) {
  const s = { people, sent: [], refuse: null, reads: 0, held: {}, refreshed: { ...LAST, changed: 0 }, onRefresh: () => {} };
  s.hold = what => { let go; s.held[what] = new Promise(r => { go = r; }); return () => { delete s.held[what]; go(); }; };
  const by = f => (a, b) => (f(a) < f(b) ? -1 : f(a) > f(b) ? 1 : 0);                       // ORDER BY of the server
  const inOrder = () => [...s.people].sort((a, b) => by(u => u.role !== 'superadmin')(a, b) || by(u => u.department || '')(a, b) || by(u => u.display_name)(a, b));
  const list = () => ({ users: inOrder().map(u => { const m = s.people.find(x => x.id === u.manager_id); return { ...u, manager: m ? { id: m.id, username: m.username, name: m.display_name } : null, reports: s.people.filter(x => x.manager_id === u.id).length }; }),
    ad_admins: s.people.filter(u => u.source === 'ldap' && u.sys_admin && u.active && u.role !== 'guest').length, directory: true, ldap: true, entra: false, roles: ROLES.map(([key, label]) => ({ key, label })),
    departments: ['工程部', '業務部', '財務部'], ...info, dirsync: { available: true, with_password: false, last: LAST, age: 60, every_minutes: 60, open_minutes: 15, me: '', ...sync } });
  await startWith(page, { vue_pages: vue, lang });
  await undisturbed(page);
  await page.route(/\/api\/(users|people)\b/, async route => {
    const r = route.request(), u = new URL(r.url()), id = +u.pathname.split('/')[3], body = r.postDataJSON?.() ?? null, what = `${r.method()} ${u.pathname}`;
    const no = detail => route.fulfill({ status: 400, json: { detail } });
    if (u.pathname === '/api/people') {
      const q = u.searchParams.get('q');
      return route.fulfill({ json: s.people.filter(p => p.id > 1 && (p.username.includes(q) || p.display_name.includes(q))).map(({ id, username, display_name, department }) => ({ id, username, display_name, department, relation: username === 'chief' ? '上級' : null, known: true })) });
    }
    if (r.method() === 'GET') { s.reads++; const now = s.error ? null : list(); await s.held[what]; return now ? route.fulfill({ json: now }) : route.fulfill({ status: 500, json: { detail: s.error } }); }
    s.sent.push([what.replace('/api/users', ''), body]);
    const refuse = s.refuse;
    s.refuse = null;
    await s.held[what];
    if (refuse) return no(refuse);
    if (u.pathname.endsWith('/refresh') || u.pathname.endsWith('/refresh-if-stale')) { s.onRefresh(); return route.fulfill({ json: s.refreshed }); }
    if (r.method() === 'POST') { const p = person(100 + s.people.length, body.username, body.username.toUpperCase(), '財務部', 'guest'); s.people.push(p); return route.fulfill({ json: p }); }
    const { manager, ...change } = body, p = s.people.find(x => x.id === id);
    Object.assign(p, change, 'active' in change ? { active: +change.active } : {}, 'sys_admin' in change ? { sys_admin: +change.sys_admin } : {});
    if (p.role === 'guest') p.sys_admin = 0;
    if (manager !== undefined) Object.assign(p, manager === '@ad' ? { manager_source: null } : { manager_id: s.people.find(x => x.username === manager)?.id ?? null, manager_source: 'manual' });
    const { created_cards, assigned_cards, ...answer } = p;                              // as the real one: without the cards, 上級 and 下級
    return route.fulfill({ json: answer });
  });
  await page.goto('/admin' + hash);
  if (hash === '#users') await shown(page, vue);
  return s;
}
const row = (page, name) => page.locator('.users-row:not(.users-head)', { hasText: name });
const names = page => page.locator('.users-row:not(.users-head) .users-who strong').evaluateAll(l => l.map(x => x.firstChild.textContent));
const toast = (page, text) => expect(page.locator('.toast', { hasText: text })).toBeVisible();
const filterBox = page => page.getByPlaceholder('篩選帳號、姓名或部門…');
const addBox = page => page.locator('.users-add input');
const found = page => page.locator('.mention-pop:visible .mention-item');
const bossBox = page => page.locator('.boss-cell input');

for (const vue of [true, false]) {
  test.describe(vue ? 'Vue' : 'before', () => {
    test('the list, and filtering it', async ({ page }) => {
      await open(page, vue);
      expect(await names(page)).toEqual(['新同事', '本機管理員', '舊同事', '王主任', '陳安安', '林博']);      // waiting for a level: first
      await expect(page.locator('.users-summary .badge')).toHaveText(['6 個帳號', '1 位 AD 系統管理', '1 位訪客待開通']);
      await expect(row(page, '新同事')).toHaveClass(/is-guest/);
      await expect(row(page, '新同事')).toContainText('待開通');
      await expect(row(page, '新同事')).toContainText('尚未登入');
      await expect(row(page, '舊同事')).toHaveClass(/is-off/);
      await expect(row(page, '舊同事').locator('.users-who small')).toHaveText('old1 · 示範帳號 · old1@example.com');
      await expect(row(page, '舊同事').locator('.boss-btn')).toHaveText(/林博\s*組織/);
      await expect(row(page, '本機管理員')).toContainText('本機最高管理員');
      await expect(row(page, '本機管理員').locator('select, input, button')).toHaveCount(0);
      const chief = row(page, '王主任').filter({ hasText: 'chief' });
      await expect(chief).toContainText('建 3 · 負責 5');
      await expect(chief).toContainText('2026-01-05 09:30');
      await expect(chief).toContainText('下級 2 人');
      await expect(chief.locator('.role-select')).toHaveValue('board_admin');
      await expect(chief.locator('.sa-toggle input')).toBeChecked();
      await expect(row(page, '新同事').locator('.sa-toggle input')).toBeDisabled();
      await expect(row(page, '林博').filter({ hasText: 'bob' }).locator('.scope-chip')).toHaveText(['工程部', '業務部', '財務部']);
      await expect(row(page, '林博').filter({ hasText: 'bob' }).locator('.scope-chip[aria-pressed=true]')).toHaveText(['業務部']);
      await filterBox(page).fill('ANN');
      expect(await names(page)).toEqual(['陳安安']);
      await filterBox(page).fill('工程');
      expect(await names(page)).toEqual(['王主任', '陳安安']);
      await filterBox(page).fill('');
      expect(await names(page)).toHaveLength(6);
      await expect(page.locator('.role-table tbody tr')).toHaveCount(9);
      await expect(page.locator('.stage-body')).toContainText('本機最高管理員（localadmin）只在緊急時使用');
    });

    test('a PM: some departments, or the whole company', async ({ page }) => {
      const s = await open(page, vue), ann = page.locator('.users-row').filter({ hasText: 'ann ·' }), on = ann.locator('.scope-chip[aria-pressed=true]');
      await expect(ann.locator('.scope-box')).toBeHidden();
      await ann.locator('.role-select').selectOption('pm');
      await toast(page, '陳安安 → PM');
      await expect(ann.locator('.scope-label')).toHaveText('看得到的範圍：');
      await expect(ann.locator('.scope-chip')).toHaveText(['全公司', '工程部', '業務部', '財務部']);
      await expect(on).toHaveText(['工程部']);
      await ann.getByRole('button', { name: '業務部' }).click();
      await expect(on).toHaveText(['工程部', '業務部']);
      await ann.getByRole('button', { name: '全公司' }).click();
      await expect(on).toHaveText(['全公司']);
      await ann.getByRole('button', { name: '財務部' }).click();                               // from all of it to this one
      await expect(on).toHaveText(['財務部']);
      await ann.getByRole('button', { name: '全公司' }).click();
      await expect(on).toHaveText(['全公司']);
      await ann.getByRole('button', { name: '全公司' }).click();                               // … or to one's own department
      await expect(on).toHaveText(['工程部']);
      expect(s.sent).toEqual([['PUT /3', { role: 'pm' }], ['PUT /3', { scope_departments: ['工程部', '業務部'] }], ['PUT /3', { scope_departments: ['*'] }], ['PUT /3', { scope_departments: ['財務部'] }],
        ['PUT /3', { scope_departments: ['*'] }], ['PUT /3', { scope_departments: [] }]]);
      await expect(page.locator('.users-row').filter({ hasText: 'bob ·' }).locator('.scope-chip')).toHaveText(['工程部', '業務部', '財務部']);      // no other level has it
      await expect(page.locator('.role-table')).toContainText('範圍內（指定的部門或全公司）的所有卡片');
    });

    test('the level, 系統管理 and the departments', async ({ page }) => {
      const s = await open(page, vue);
      const gus = page.locator('.users-row').filter({ hasText: 'new1' }), level = gus.locator('.role-select'), admin = gus.locator('.sa-toggle input');
      await expect(gus.locator('.scope-box')).toBeHidden();
      await level.selectOption('dept_viewer');
      await toast(page, '新同事 → 部門看板管理者（RO）');
      expect((await names(page))[0]).toBe('新同事');                                        // it stays where it is: the next click is meant for it
      await expect(gus.locator('.scope-box')).toBeVisible();
      await expect(gus.locator('.scope-chip[aria-pressed=true]')).toHaveText(['財務部']);
      await gus.getByRole('button', { name: '工程部' }).click();
      await expect(gus.locator('.scope-chip[aria-pressed=true]')).toHaveText(['工程部', '財務部']);
      await gus.getByRole('button', { name: '財務部' }).click();
      await expect(gus.locator('.scope-chip[aria-pressed=true]')).toHaveText(['工程部']);
      await expect(admin).toBeEnabled();
      await gus.locator('.sa-toggle').click();
      await toast(page, '新同事：已賦予系統管理');
      await expect(gus.locator('.sa-toggle')).toHaveClass(/\bon\b/);
      await gus.locator('.sa-toggle').click();
      await toast(page, '新同事：已移除系統管理');
      await expect(gus.locator('.sa-toggle')).not.toHaveClass(/\bon\b/);
      await level.selectOption('guest');
      await expect(admin).toBeDisabled();
      await expect(gus.locator('.scope-box')).toBeHidden();
      expect(s.sent).toEqual([['PUT /5', { role: 'dept_viewer' }], ['PUT /5', { scope_departments: ['財務部', '工程部'] }], ['PUT /5', { scope_departments: ['工程部'] }],
        ['PUT /5', { sys_admin: true }], ['PUT /5', { sys_admin: false }], ['PUT /5', { role: 'guest' }]]);
    });

    test('a change the server refuses is taken back on the screen', async ({ page }) => {
      const s = await open(page, vue);
      const chief = page.locator('.users-row').filter({ hasText: 'chief' }), last = '至少要保留一個 AD 帳號是系統管理';
      s.refuse = last;
      await chief.locator('.role-select').selectOption('user');
      await toast(page, last);
      await expect(chief.locator('.role-select')).toHaveValue('board_admin');
      s.refuse = `${last}。`;
      await chief.locator('.sa-toggle').click();
      await toast(page, `${last}。`);
      await expect(chief.locator('.sa-toggle input')).toBeChecked();
      s.refuse = '不能取消自己的系統管理或停用自己';
      await chief.locator('.switch').click();
      await toast(page, '不能取消自己的系統管理或停用自己');
      await expect(chief.locator('.switch input')).toBeChecked();
      await expect(chief).not.toHaveClass(/is-off/);
      s.refuse = '資料庫忙碌中';
      await page.locator('.users-row').filter({ hasText: 'bob' }).getByRole('button', { name: '工程部' }).click();
      await toast(page, '資料庫忙碌中');
      await expect(page.locator('.users-row').filter({ hasText: 'bob@' }).locator('.scope-chip[aria-pressed=true]')).toHaveText(['業務部']);
      await expect(page.locator('.toast.error')).not.toHaveCount(0);
    });

    test('switched off and on', async ({ page }) => {
      const s = await open(page, vue);
      const ann = page.locator('.users-row').filter({ hasText: 'ann@' });
      await ann.locator('.switch').click();
      await toast(page, '已停用（已登出）');
      await ann.locator('.switch').click();
      await toast(page, '已啟用');
      expect(s.sent).toEqual([['PUT /3', { active: false }], ['PUT /3', { active: true }]]);
    });

    test('上級: found by name, none, and back to automatic', async ({ page }) => {
      const s = await open(page, vue);
      const ann = page.locator('.users-row').filter({ hasText: 'ann@' });
      await expect(ann.locator('.boss-btn')).toHaveText(/王主任\s*AD/);
      await ann.locator('.boss-btn').click();
      await expect(bossBox(page)).toBeFocused();
      await expect(ann.getByRole('button', { name: '改回依' })).toHaveCount(0);                // it is automatic already
      await bossBox(page).pressSequentially('o');
      await expect(found(page)).toHaveCount(2);
      await expect(found(page).first()).toContainText('林博');
      await expect(found(page).first()).toHaveClass(/active/);
      await bossBox(page).press('ArrowDown');
      await expect(found(page).nth(1)).toHaveClass(/active/);
      await bossBox(page).press('Escape');                                               // the first closes the list, the second the box
      await expect(found(page)).toHaveCount(0);
      await expect(bossBox(page)).toHaveValue('o');
      await bossBox(page).press('Escape');
      await expect(bossBox(page)).toHaveCount(0);
      await ann.locator('.boss-btn').click();
      await bossBox(page).pressSequentially('林');
      await expect(found(page)).toHaveCount(1);
      await bossBox(page).press('Enter');
      await toast(page, '陳安安 的上級：林博');
      await expect(ann.locator('.boss-btn')).toHaveText(/林博\s*手動/);
      await expect(page.locator('.users-row').filter({ hasText: 'bob@' })).toContainText('下級 2 人');
      await ann.locator('.boss-btn').click();
      await bossBox(page).pressSequentially('chi');
      await expect(found(page).locator('.mention-rel')).toHaveText('上級');
      await found(page).first().click();
      await expect(ann.locator('.boss-btn')).toHaveText(/王主任\s*手動/);
      await ann.locator('.boss-btn').click();
      await ann.getByRole('button', { name: '無上級' }).click();
      await expect(ann.locator('.boss-btn')).toHaveText(/（無）\s*手動/);
      await ann.locator('.boss-btn').click();
      await ann.getByRole('button', { name: '改回依 AD' }).click();
      await toast(page, '下次登入時依 AD 更新');
      await expect(ann.locator('.boss-btn')).toHaveText(/^\s*（無）\s*$/);
      expect(s.sent).toEqual([['PUT /3', { manager: 'bob' }], ['PUT /3', { manager: 'chief' }], ['PUT /3', { manager: '' }], ['PUT /3', { manager: '@ad' }]]);
      s.refuse = '不能把自己或自己的下級設為上級';
      await ann.locator('.boss-btn').click();
      await bossBox(page).pressSequentially('ann');
      await expect(found(page)).toHaveCount(1);
      await bossBox(page).press('Tab');                                                  // as Enter
      await toast(page, '不能把自己或自己的下級設為上級');
      await ann.locator('.boss-btn').click();
      await page.locator('h1').click();                                                  // a click elsewhere closes it
      await expect(bossBox(page)).toHaveCount(0);
    });

    test('an account is added before its first sign-in', async ({ page }) => {
      const s = await open(page, vue);
      const add = page.locator('.users-add').getByRole('button', { name: '加入' });
      await add.click();                                                                 // nothing typed: nothing sent
      await addBox(page).pressSequentially('bob');
      await page.waitForTimeout(400);
      await expect(found(page)).toHaveCount(0);                                          // the search starts with @
      await addBox(page).fill('');
      await addBox(page).pressSequentially('@bo');
      await found(page).first().click();
      await expect(addBox(page)).toHaveValue('@bob ');
      await addBox(page).fill('@zoe');
      s.refuse = '在 AD 找不到這個帳號（或未設定 AD 服務帳號）';
      await add.click();
      await toast(page, '在 AD 找不到這個帳號');
      await expect(addBox(page)).toHaveValue('@zoe');
      await add.click();
      await toast(page, '已加入 zoe');
      await expect(row(page, 'ZOE')).toContainText('待開通');
      await expect(addBox(page)).toHaveValue('');
      expect(s.sent).toEqual([['POST ', { username: 'zoe' }], ['POST ', { username: 'zoe' }]]);
    });

    test('without a directory to search', async ({ page }) => {
      await open(page, vue, { directory: false, sync: { available: false } });
      await expect(page.locator('.users-add')).toContainText(vue ? '可以先從上面的「AD 人員名冊」開通' : 'AD 帳號在第一次登入後才會出現在這裡');
      await expect(page.locator('.dirsync-bar')).toContainText('沒有設定 AD 服務帳號：姓名、部門與上級只在本人登入時更新。');
      await expect(page.getByRole('button', { name: '立即從 AD 更新' })).toBeDisabled();
      await page.unrouteAll({ behavior: 'ignoreErrors' });
      await page.goto('about:blank');
      await open(page, vue, { directory: false, ldap: false });
      await expect(page.locator('.users-add')).toContainText('尚未設定 AD 連線');
      await expect(addBox(page)).toHaveCount(0);
    });

    test('the accounts are read from AD again', async ({ page }) => {
      const s = await open(page, vue);
      const bar = page.locator('.dirsync-bar'), again = bar.getByRole('button');
      await expect(bar.locator('.hint')).toHaveText('每 1 小時自動從 AD 更新；上次 2026-01-05 09:00：檢查 5 人，變動 1 人');
      await expect(bar.locator('.hint')).toHaveAttribute('title', '陳安安：部門 業務部 → 工程部');
      const go = s.hold('POST /api/users/refresh');
      s.refreshed = { at: '2026-01-05 10:00', checked: 5, changed: 1, missing: 2 };
      s.onRefresh = () => { s.people[2].department = '研發部'; };
      await again.click();
      await expect(again).toHaveText('更新中…');
      await expect(again).toBeDisabled();
      go();
      await toast(page, '已從 AD 更新：檢查 5 人，變動 1 人');
      await expect(page.locator('.toast.error')).toHaveCount(0);                         // good news does not look like an error
      await expect(row(page, '陳安安')).toContainText('研發部');
      await expect(again).toBeEnabled();
      s.refuse = '連不到網域控制站';
      await again.click();
      await toast(page, '連不到網域控制站');
      await expect(again).toHaveText('立即從 AD 更新');
      expect(s.sent).toEqual([['POST /refresh', null], ['POST /refresh', null]]);         // read a minute ago: not by itself
    });

    test('the result of reading AD is said on whatever page is open by then', async ({ page }) => {
      const s = await open(page, vue);
      for (const refuse of ['連不到網域控制站', null]) {
        const go = s.hold('POST /api/users/refresh');
        s.refuse = refuse;
        await page.locator('.dirsync-bar button').click();
        await expect.poll(() => s.sent.length).toBe(refuse ? 1 : 2);
        await page.evaluate(() => { location.hash = '#audit'; });
        await expect(page.locator('.dirsync-bar')).toHaveCount(0);
        go();
        await toast(page, refuse || '已從 AD 更新：檢查 5 人，變動 0 人');
        await expect(page.locator('.users-row')).toHaveCount(0);
        await page.evaluate(() => { location.hash = '#users'; });
        await shown(page, vue);
      }
    });

    test('a Chinese name filters while it is being typed', async ({ page, context }) => {
      await open(page, vue);
      await filterBox(page).focus();
      const keys = await context.newCDPSession(page);                                   // as an input method does: the text is there, not yet confirmed
      await keys.send('Input.imeSetComposition', { text: '陳', selectionStart: 1, selectionEnd: 1 });
      await expect(filterBox(page)).toHaveValue('陳');
      await expect(page.locator('.users-row:not(.users-head)')).toHaveCount(1);
      await keys.send('Input.insertText', { text: '陳安' });
      await expect(filterBox(page)).toHaveValue('陳安');
      expect(await names(page)).toEqual(['陳安安']);
    });

    test('the list cannot be read', async ({ page }) => {
      const s = await open(page, vue, { hash: '#home' });
      s.error = '資料庫忙碌中';
      await page.evaluate(() => { location.hash = '#users'; });
      await expect(page.locator('.stage-body')).toContainText('資料庫忙碌中');
      await expect(page.locator('h1')).toHaveText('帳號管理');
      await expect(page.locator('.stage-body .panel, .stage-body input')).toHaveCount(0);
      s.error = null;
      await page.evaluate(() => { location.hash = '#home'; });
      await expect(page.locator('h1')).not.toHaveText('帳號管理');
      await page.evaluate(() => { location.hash = '#users'; });
      await shown(page, vue);
    });

    test('without a service account: read once with my own password', async ({ page }) => {
      const s = await open(page, vue, { directory: false, sync: { available: false, with_password: true, me: 'chief', last: null } });
      const dialog = page.getByRole('dialog'), again = page.locator('.dirsync-bar button');
      await expect(page.locator('.dirsync-bar .hint')).toContainText('按左邊按鈕輸入你的 AD 帳號密碼');
      for (const close of [() => dialog.getByRole('button', { name: '取消' }).click(), () => page.keyboard.press('Escape'), () => page.mouse.click(5, 5)]) {
        await again.click();
        await expect(dialog.getByLabel('AD 帳號')).toHaveValue('chief');
        await expect(dialog.getByLabel('密碼')).toBeFocused();
        await close();
        await expect(dialog).toHaveCount(0);
      }
      await again.click();
      await dialog.getByRole('button', { name: '讀取' }).click();                            // no password: the box waits for it
      await expect(dialog.getByLabel('密碼')).toBeFocused();
      await dialog.getByLabel('密碼').fill('not-a-real-password');
      await page.keyboard.press('Enter');
      await expect(dialog).toHaveCount(0);
      await toast(page, '已從 AD 更新：檢查 5 人，變動 0 人');
      expect(s.sent).toEqual([['POST /refresh', { username: 'chief', password: 'not-a-real-password' }]]);
    });

    test('opened long after the last read: AD is read first, once', async ({ page }) => {
      const s = await open(page, vue, { sync: { age: 3600 } });
      await expect(page.locator('.dirsync-bar .hint')).toContainText('每 1 小時自動從 AD 更新');
      await expect(page.locator('.dirsync-bar button')).toBeEnabled();
      expect(s.sent).toEqual([['POST /refresh-if-stale', null]]);
      await expect(page.locator('.toast')).toHaveCount(0);                               // nobody changed: nothing said
    });

    test('on the real server: every change is there after a reload', async ({ page }) => {
      const id = vue ? 'mia' : 'ned', who = page.locator('.users-row').filter({ hasText: `${id} ·` });
      const again = async () => {
        await startWith(page, { vue_pages: vue });
        await page.goto('/admin#users');
        await page.reload();
        await shown(page, vue);
        await filterBox(page).fill(id);
        await expect(who).toBeVisible();
      };
      await again();
      await expect(who).toContainText('待開通');
      await who.locator('.role-select').selectOption('dept_admin');
      await expect(who.locator('.scope-box')).toBeVisible();
      await who.getByRole('button', { name: '業務部' }).click();
      await expect(who.locator('.scope-chip[aria-pressed=true]')).toHaveCount(2);
      await who.locator('.sa-toggle').click();
      await toast(page, '已賦予系統管理');
      await who.locator('.boss-btn').click();
      await bossBox(page).pressSequentially('kim');
      await expect(found(page)).toHaveCount(1);
      await found(page).click();
      await expect(who.locator('.boss-src')).toHaveText('手動');
      await who.locator('.switch').click();
      await toast(page, '已停用（已登出）');
      await again();
      await expect(who).toHaveClass(/is-off/);
      await expect(who.locator('.role-select')).toHaveValue('dept_admin');
      expect((await who.locator('.scope-chip[aria-pressed=true]').allTextContents()).sort()).toEqual(['法務部', '業務部'].sort());
      await expect(who.locator('.sa-toggle input')).toBeChecked();
      await expect(who.locator('.boss-src')).toHaveText('手動');
      const boss = page.locator('.users-row').filter({ hasText: 'boss ·' });                // the last word is the server's: not oneself
      await filterBox(page).fill('boss');
      await boss.locator('.switch').click();
      await toast(page, '不能取消自己的系統管理或停用自己');
      await expect(boss.locator('.switch input')).toBeChecked();
    });

    test('at the width of a phone, and in English', async ({ page }) => {
      for (const [width, lang] of [[390, 'zh-TW'], [390, 'en'], [1440, 'en']]) {
        await page.unrouteAll({ behavior: 'ignoreErrors' });
        await page.goto('about:blank');
        await page.setViewportSize({ width, height: 850 });
        await open(page, vue, { lang });
        await fits(page);
        await expect(page.locator('h1')).toHaveText(lang === 'en' ? 'Accounts' : '帳號管理');
      }
      await expect(page.locator('.users-head')).toContainText('Department');
      await expect(page.locator('.users-add').getByRole('button')).toHaveText('Add');
    });

    /* What somebody is doing survives what the page does meanwhile. The page before Vue drew everything again, so there these fail
       (expected: when one passes there, Playwright says so). */
    test.describe('nothing is lost', () => {
      const quick = vue ? {} : { timeout: 1500 };                                        // there is no need to wait long for what will not come
      const older = () => onlyVue(vue, 'the page before Vue loses it');
      /** AD is read when the page opens; this happens before the answer comes, which has a new department for somebody. */
      const meanwhile = async (page, act) => {
        const s = await open(page, vue, { sync: { age: null, last: null }, hash: '#home' }), go = s.hold('POST /api/users/refresh-if-stale');
        await page.evaluate(() => { location.hash = '#users'; });
        await shown(page, vue);
        await expect(page.locator('.dirsync-bar .hint')).toHaveText('正在從 AD 讀取最新資料…');
        await act();
        s.refreshed = { ...LAST, changed: 1 };
        s.onRefresh = () => { s.people[2].department = '研發部'; };
        go();
        await toast(page, '已從 AD 更新：檢查 5 人，變動 1 人');
        await expect(row(page, '陳安安')).toContainText('研發部');                            // drawn again
        return s;
      };

      test('the filter, when AD has been read', async ({ page }) => {
        older();
        await meanwhile(page, () => filterBox(page).fill('陳'));
        await expect(filterBox(page)).toHaveValue('陳', quick);
        expect(await names(page)).toEqual(['陳安安']);
      });

      test('the name being typed to add, when AD has been read', async ({ page }) => {
        older();
        await meanwhile(page, () => addBox(page).fill('@zoe'));
        await expect(addBox(page)).toHaveValue('@zoe', quick);
      });

      test('the search for a 上級, when AD has been read', async ({ page }) => {
        older();
        await meanwhile(page, async () => { await row(page, '陳安安').locator('.boss-btn').click(); await bossBox(page).pressSequentially('林'); await expect(found(page)).toHaveCount(1); });
        await expect(bossBox(page)).toBeFocused(quick);
        await expect(bossBox(page)).toHaveValue('林');
        await expect(found(page)).toHaveCount(1);
        expect(await names(page)).toEqual(['新同事', '本機管理員', '舊同事', '王主任', '陳安安', '林博']);      // nobody moved, though 研發部 sorts later
        await filterBox(page).fill('部');
        expect(await names(page)).toEqual(['新同事', '王主任', '林博', '陳安安']);
      });

      test('settings changed on another page, when AD has been read', async ({ page }) => {
        const title = page.locator('.settings-card input.input').first();
        const s = await open(page, vue, { sync: { age: null, last: null }, hash: '#home' }), go = s.hold('POST /api/users/refresh-if-stale');
        await page.evaluate(() => { location.hash = '#users'; });
        await shown(page, vue);
        await expect(page.locator('.dirsync-bar .hint')).toHaveText('正在從 AD 讀取最新資料…');
        await page.evaluate(() => { location.hash = '#settings'; });
        await title.fill('還沒儲存的名稱');
        s.refreshed = { ...LAST, changed: 1 };
        const answered = page.waitForResponse('**/api/users/refresh-if-stale');
        go();
        await answered;
        await page.waitForTimeout(400);
        await expect(title).toHaveValue('還沒儲存的名稱');
      });

      test('the filter, when an account is added', async ({ page }) => {
        older();
        await open(page, vue);
        await filterBox(page).fill('財務');
        await addBox(page).fill('@zoe');
        await page.locator('.users-add').getByRole('button', { name: '加入' }).click();
        await toast(page, '已加入 zoe');
        await expect(row(page, 'ZOE')).toBeVisible();
        await expect(filterBox(page)).toHaveValue('財務', quick);
      });

      test('the number of guests, when a level changes', async ({ page }) => {
        older();
        await open(page, vue, { people: [...PEOPLE(), person(7, 'new2', '另一位', '財務部', 'guest')] });
        await row(page, '新同事').locator('.role-select').selectOption('user');
        await toast(page, '新同事 → 使用者');
        await expect(page.locator('.users-summary .badge')).toHaveText(['7 個帳號', '1 位 AD 系統管理', '1 位訪客待開通'], quick);
      });

      test('the marks of a row, when it changes', async ({ page }) => {
        older();
        await open(page, vue);
        const who = page.locator('.users-row').filter({ hasText: 'new1' });
        await who.locator('.role-select').selectOption('user');
        await expect(who).not.toContainText('待開通', quick);
        await expect(who).not.toHaveClass(/is-guest/, quick);
        await who.locator('.switch').click();
        await expect(who).toHaveClass(/is-off/, quick);
      });

      test('a change still being saved while filtering', async ({ page }) => {
        older();
        const s = await open(page, vue), go = s.hold('PUT /api/users/3');
        await row(page, '陳安安').locator('.role-select').selectOption('board_viewer');
        await filterBox(page).fill('陳');
        go();
        await toast(page, '陳安安 → 看板總管理者（RO）');
        await expect(row(page, '陳安安').locator('.role-select')).toHaveValue('board_viewer', quick);
      });

      test('a change saved while the filter hides its row', async ({ page }) => {
        older();
        const s = await open(page, vue), go = s.hold('PUT /api/users/3');
        await row(page, '陳安安').locator('.role-select').selectOption('board_viewer');
        await filterBox(page).fill('財務');
        await filterBox(page).fill('');
        await expect(row(page, '陳安安').locator('.role-select')).toHaveValue('board_viewer', quick);     // on its way
        await filterBox(page).fill('財務');
        go();
        await toast(page, '陳安安 → 看板總管理者（RO）');
        await filterBox(page).fill('陳');
        await expect(row(page, '陳安安').locator('.role-select')).toHaveValue('board_viewer', quick);
      });

      test('an account switched off after another one changed', async ({ page }) => {
        older();
        await open(page, vue);
        const again = page.waitForResponse(r => /\/api\/users$/.test(r.url()) && r.request().method() === 'GET');
        await row(page, '陳安安').locator('.role-select').selectOption('board_viewer');
        await toast(page, '陳安安 → 看板總管理者（RO）');
        await again;
        await page.waitForTimeout(200);
        const bob = page.locator('.users-row').filter({ hasText: 'bob@' });
        await bob.locator('.switch').click();
        await toast(page, '已停用（已登出）');
        await filterBox(page).fill('業務');
        await expect(bob.locator('.switch input')).not.toBeChecked(quick);
      });

      test('系統管理, when 訪客 is refused', async ({ page }) => {
        older();
        const s = await open(page, vue), chief = page.locator('.users-row').filter({ hasText: 'chief' });
        s.refuse = '至少要保留一個 AD 帳號是系統管理';
        await chief.locator('.role-select').selectOption('guest');
        await toast(page, '至少要保留一個 AD 帳號是系統管理');
        await expect(chief.locator('.sa-toggle input')).toBeChecked(quick);
        await expect(chief.locator('.sa-toggle input')).toBeEnabled();
      });

      test('the first of two departments chosen quickly', async ({ page }) => {
        older();
        const s = await open(page, vue), go = s.hold('PUT /api/users/4'), bob = page.locator('.users-row').filter({ hasText: 'bob@' });
        await bob.getByRole('button', { name: '工程部' }).click();
        await bob.getByRole('button', { name: '財務部' }).click();
        go();
        await expect.poll(() => s.people.find(p => p.id === 4).scope_departments?.length, quick).toBe(3);
        await expect(bob.locator('.scope-chip[aria-pressed=true]')).toHaveCount(3, quick);
      });
    });
  });
}
