/* The administration shows what has changed elsewhere, and keeps what is being typed (ui/src/admin/live.js, app/live.py).
   Only the pages made with Vue do this. */
const { test, expect, startWith } = require('./app');
const { openAdmin, go, later, toast, picture } = require('./admin');

const button = (within, name) => within.getByRole('button', { name, exact: true });
const card = (page, title) => page.locator('.sys-card, .settings-card', { has: page.getByRole('heading', { name: title }) });
const field = (within, name, n = 0) => within.locator('.field', { has: within.page().getByText(name, { exact: true }) }).last().locator('input, select, textarea').nth(n);
const OK = { ok: true };

/** GET /api/system/live as the server answers it. say('users', …): these have changed. */
function news() {
  let n = 1, waiting = [];
  const topics = {}, t = {
    asked: 0, fail: null,
    say(...what) { n++; what.forEach(k => { topics[k] = 'n' + n; }); waiting.forEach(go => go()); waiting = []; },
    async answer(_, url) {
      t.asked++;
      if (t.fail) return t.fail;
      if (url.searchParams.get('seen') === 'v' + n) await new Promise(r => { waiting.push(r); });
      return { v: 'v' + n, topics: { ...topics } };
    },
  };
  return t;
}
/** An administration page with these answers. change(address, what): the server answers this from now on, and says so to the page. */
async function open(page, hash, answers = {}, o) {
  const live = news();
  const s = await openAdmin(page, true, hash, { 'GET /api/system/live': live.answer, ...answers }, o);
  const reads = path => s.asked.filter(a => a.split('?')[0] === path).length;
  return Object.assign(s, { live, say: live.say, reads, change(topic, more) { Object.assign(s.answers, more); live.say(...[topic].flat()); } });
}
/** The real answer of the server of the tests, to be changed a little. */
const real = async (page, path) => (await page.context().request.get(path)).json();

const person = (id, username, display_name, role = 'user', more = {}) => ({ id, username, display_name, department: '工程部', role, source: 'ldap', email: '', active: 1, last_login: null, scope_departments: null, manager_id: null, manager_source: null,
  sys_admin: 0, unit_id: null, created_cards: 0, assigned_cards: 0, manager: null, reports: 0, ...more });
const USERS = (users, more = {}) => ({ users, ad_admins: 1, directory: false, ldap: true, entra: false, roles: [{ key: 'user', label: '使用者' }, { key: 'pm', label: 'PM' }, { key: 'guest', label: '訪客' }], departments: ['工程部'], dirsync: null, ...more });

test.describe('lists', () => {
  test('帳號管理: a new account and a changed level appear; the filter stays, and what is typed in it', async ({ page }) => {
    const s = await open(page, '#users', { 'GET /api/users': USERS([person(2, 'chief', '王主任'), person(3, 'ann', '陳安安')]) });
    const rows = page.locator('.users-list .users-row:not(.users-head)');
    await expect(rows).toHaveCount(2);
    await page.getByPlaceholder('篩選帳號、姓名或部門…').fill('an');
    await expect(rows).toHaveCount(1);
    s.change('users', { 'GET /api/users': USERS([person(2, 'chief', '王主任'), person(3, 'ann', '陳安安', 'pm'), person(4, 'dan', '丁單')]) });
    await expect(rows).toHaveCount(2);
    await expect(rows.filter({ hasText: '陳安安' }).locator('select').first()).toHaveValue('pm');
    await expect(page.getByPlaceholder('篩選帳號、姓名或部門…')).toBeFocused();
    expect(s.reads('/api/users')).toBe(2);
  });

  test('帳號管理: a new account does not push the others away from under the mouse', async ({ page }) => {
    const two = [person(2, 'chief', '王主任'), person(3, 'ann', '陳安安')], names = page.locator('.users-list .users-row:not(.users-head) strong');
    const s = await open(page, '#users', { 'GET /api/users': USERS(two) });
    await expect(names).toHaveText(['王主任', '陳安安']);
    await names.first().hover();
    s.change('users', { 'GET /api/users': USERS([...two, person(4, 'dan', '丁單', 'guest')]) });
    await expect(names).toHaveText(['王主任', '陳安安', /^丁單/]);
    await page.mouse.move(5, 5);
    s.change('users', { 'GET /api/users': USERS([...two, person(4, 'dan', '丁單', 'guest'), person(5, 'eve', '戊五', 'guest')]) });
    await expect(names).toHaveText([/^戊五/, '王主任', '陳安安', /^丁單/]);
  });

  test('AD 人員名冊: read again when it is open, and who is ticked stays ticked', async ({ page }) => {
    const p = (username, name, account = null) => ({ username, name, department: '工程部', email: '', manager: '', active: true, gone: false, account });
    const ROSTER = people => ({ saved: '2026-01-05 09:00', people, ldap: true, service: false, auto: false, most: 500, keep_days: 30 });
    const s = await open(page, '#users', { 'GET /api/users': USERS([person(2, 'chief', '王主任')], { ldap: true }), 'GET /api/roster': ROSTER([p('amy', '測試甲'), p('ben', '測試乙')]) });
    await button(page, 'AD 人員名冊').click();
    const rows = page.locator('.roster-row:not(.roster-head)');
    await expect(rows).toHaveCount(2);
    await rows.first().getByRole('checkbox').check();
    s.change(['roster', '_roster'], { 'GET /api/roster': ROSTER([p('amy', '測試甲'), p('ben', '測試乙'), p('eve', '測試丙')]) });
    await expect(rows).toHaveCount(3);
    await expect(rows.first().getByRole('checkbox')).toBeChecked();
    await expect(page.getByText('已勾選 1 人')).toBeVisible();
  });

  test('稽核紀錄: a new line on the first page; conditions that were not sent yet stay and do not count', async ({ page }) => {
    const line = label => ({ at: '2026-01-05 10:00:01', label, ok: true, actor: '王主任', target: 'ann', detail: '內容', ip: '192.0.2.7' });
    let first = '第一筆';
    const AUDIT = (_, url) => ({ filters: { date_from: url.searchParams.get('date_from') || '', date_to: '' }, page: +(url.searchParams.get('page') || 1), pages: 3, total: 120, per_day: [], rows: [line(first)],
      actions: [{ code: 'login', label: '登入' }], actors: [], keep: 366, keep_min: 180, keep_max: 3650, earliest: '2025-12-01' });
    const s = await open(page, '#audit', { 'GET /api/system/audit': AUDIT });
    await expect(page.getByRole('cell', { name: '第一筆' })).toBeVisible();
    const word = field(page.locator('#stage-body'), '內容（包含）'), days = page.locator('.adm-inline input');
    await word.fill('還在打');
    await days.fill('400');
    first = '第二筆';
    s.say('audit');
    await expect(page.getByRole('cell', { name: '第二筆' })).toBeVisible();
    await expect(word).toHaveValue('還在打');
    await expect(days).toHaveValue('400');
    expect(s.asked.at(-1)).not.toContain('q=');

    await button(page, '較舊 →').click();
    await expect.poll(() => s.asked.at(-1)).toContain('page=2');
    const n = s.reads('/api/system/audit');
    first = '第三筆';
    s.say('audit');
    await page.waitForTimeout(700);
    expect(s.reads('/api/system/audit'), 'the lines do not move away from under the reader').toBe(n);
  });

  test('快速連結: the list is read again; a link being edited keeps what is typed', async ({ page }) => {
    const l = (id, name) => ({ id, name, url: `https://${id}.example.com`, region: '', sort_order: id, is_active: true });
    const s = await open(page, '#quick', { 'GET /api/auth-links/all': [l(1, '甲')] });
    await button(page, '編輯').click();
    const name = page.getByRole('dialog').locator('input').first();
    await name.fill('甲甲');
    s.change('auth_links', { 'GET /api/auth-links/all': [l(1, '改過'), l(2, '乙')] });
    await expect(page.locator('.qrow strong')).toHaveText(['改過', '乙']);
    await expect(name).toHaveValue('甲甲');
  });

  test('圖示: one that was uploaded elsewhere', async ({ page }) => {
    await picture(page);
    const s = await open(page, '#icons', { 'GET /api/icons': [{ name: 'a.png', size: 9 }] });
    await expect(page.locator('.icon-card')).toHaveCount(1);
    s.change('icons', { 'GET /api/icons': [{ name: 'a.png', size: 9 }, { name: 'b.png', size: 9 }] });
    await expect(page.locator('.icon-card-name')).toHaveText(['a.png', 'b.png']);
  });

  test('教學影片 and 報表範本', async ({ page }) => {
    const v = (id, title) => ({ id, title, desc: '', seconds: 75, size: 2097152, vtt: true, audience: 'all', updated: '2026-01-05 09:00', missing: false });
    const s = await open(page, '#tutorials', { 'GET /api/tutorials': { items: [v('a', '登入'), v('b', '看板')] }, 'GET /api/reports/template': { exists: false } });
    const titles = page.locator('.settings-card input[maxlength]');
    await expect(page.getByRole('heading', { name: '影片（2）' })).toBeVisible();
    await titles.first().fill('登入系統');
    s.change('tutorials', { 'GET /api/tutorials': { items: [v('a', '登入'), v('b', '看板新版'), v('c', '甘特圖')] } });
    await expect(page.getByRole('heading', { name: '影片（3）' })).toBeVisible();
    await expect(titles.first()).toHaveValue('登入系統');
    await go(page, '#reports');
    await expect(button(page, '上傳範本')).toBeVisible();
    s.change('reports', { 'GET /api/reports/template': { exists: true, size: 20480, updated: '2026-01-05 09:00', problems: [], tags: ['甲案'] } });
    await expect(button(page, '更換範本')).toBeVisible();
  });
});

test.describe('組織架構', () => {
  test.use({ viewport: { width: 1440, height: 1400 } });
  const who = (id, name, unit_id) => ({ id, username: 'u' + id, name, active: true, unit_id, unit_source: 'manual', ad_department: null, manager_id: null, manager_source: null, role: 'user' });
  const unit = (id, name) => ({ id, name, parent_id: null, sort_order: id, head_id: null, working_head: null, label: name, path: name });
  const CHART = (units, people) => ({ today: '2026-06-15', units, members: [], people });
  const answers = () => ({ 'GET /api/org': CHART([unit(1, '總處'), unit(2, '工廠')], [who(1, '王一', 1)]), 'GET /api/users': { dirsync: null, users: [] } });
  const units = page => page.locator('.org-uname');

  test('a department that was added or renamed; the name being typed stays', async ({ page }) => {
    const s = await open(page, '#org', answers());
    await expect(units(page)).toHaveText(['總處', '工廠']);
    await units(page).first().click();
    const name = page.locator('.org-detail input').first();
    await name.fill('總管理處');
    s.change('org', { 'GET /api/org': CHART([unit(1, '總處'), unit(2, '一廠'), unit(3, '二廠')], [who(1, '王一', 1), who(2, '李二', 3)]) });
    await expect(units(page)).toHaveText(['總處', '一廠', '二廠']);
    await expect(page.locator('.org-person', { hasText: '李二' })).toBeVisible();
    await expect(name).toHaveValue('總管理處');
  });

  test('nothing moves while somebody is being dragged; after the drop it is shown', async ({ page }) => {
    const s = await open(page, '#org', { ...answers(), 'PUT /api/org/people/1': OK });
    const b = await page.locator('.org-person', { hasText: '王一' }).boundingBox();
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await page.mouse.down();
    await page.mouse.move(b.x + b.width / 2 + 9, b.y + b.height / 2 + 5, { steps: 4 });
    s.change('org', { 'GET /api/org': CHART([unit(1, '總處'), unit(2, '一廠')], [who(1, '王一', 1)]) });
    await page.waitForTimeout(900);
    await expect(units(page)).toHaveText(['總處', '工廠']);
    await page.keyboard.press('Escape');
    await page.mouse.up();
    await expect(units(page)).toHaveText(['總處', '一廠']);
  });
});

test.describe('內容', () => {
  const node = (id, name, more = {}) => ({ id, name, node_type: 'link', url: `https://${id}.example.com/`, description: '', icon: null, color: null, new_tab: true, is_active: true, visible_to: null, launch_args: null, launch_cwd: null, sort_order: id, children: [], ...more });
  const start = (page, tree) => open(page, '#content', { 'GET /api/nodes/tree': tree, 'GET /api/icons': [], 'GET /api/local/status': { enabled: false, allowed: false }, 'GET /api/users': { departments: [], users: [] } });
  const names = page => page.locator('.arow .aname');
  const input = (page, name) => page.locator('#editor .field', { has: page.locator(':scope > .field-label', { hasText: new RegExp(`^${name}$`) }) }).locator('input, textarea').first();

  test('a new item, and one that was changed: what is typed in the open item stays, its other fields follow', async ({ page }) => {
    const s = await start(page, [node(1, '監控'), node(2, '文件')]);
    await names(page).first().click();
    await input(page, '名稱').fill('監控系統');
    s.change('nodes', { 'GET /api/nodes/tree': [node(1, '監控甲', { description: '新的說明' }), node(2, '文件'), node(3, '交換器')] });
    await expect(names(page)).toHaveText(['監控甲', '文件', '交換器']);
    await expect(input(page, '名稱')).toHaveValue('監控系統');
    await expect(input(page, '說明')).toHaveValue('新的說明');
  });

  test('the open item was deleted by somebody else: said, and nothing asks about it any more', async ({ page }) => {
    const s = await start(page, [node(1, '監控'), node(2, '文件')]);
    await names(page).first().click();
    await input(page, '名稱').fill('監控系統');
    s.change('nodes', { 'GET /api/nodes/tree': [node(2, '文件')] });
    await toast(page, '「監控」已被別人刪除');
    await expect(page.locator('.editor-form')).toHaveCount(0);
    await names(page).first().click();
    await expect(input(page, '名稱')).toHaveValue('文件');
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });
});

test.describe('外觀與設定, 首頁版面', () => {
  const site = async (page, more) => ({ ...await real(page, '/api/settings'), ...more });
  const f = (page, name) => page.locator('.field', { has: page.locator(':scope > .field-label', { hasText: new RegExp(`^${name}$`) }) }).locator('input, textarea').first();

  test('a setting saved by somebody else is shown and not sent back as it was; what is typed stays', async ({ page }) => {
    const one = await site(page, { site_title: '甲站', site_subtitle: '舊副標' });
    let stored = one;
    const s = await open(page, '#settings', { 'GET /api/settings': () => stored, 'PUT /api/settings': ({ values }) => { stored = { ...stored, ...values }; return stored; } });
    await expect(f(page, '網站名稱')).toHaveValue('甲站');
    await f(page, '網站名稱').fill('乙站');
    stored = { ...one, site_subtitle: '新副標' };
    s.say('settings');
    await expect(f(page, '副標題')).toHaveValue('新副標');
    await expect(f(page, '網站名稱')).toHaveValue('乙站');
    await button(page.locator('.savebar'), '儲存變更').click();
    await toast(page, '已儲存');
    expect(s.sent.at(-1)[1].values).toMatchObject({ site_title: '乙站', site_subtitle: '新副標' });
    await expect(page.locator('.savebar')).not.toBeInViewport();
  });

  test('the name of the site at the top of every page', async ({ page }) => {
    const one = await site(page, { site_title: '甲站' });
    const s = await open(page, '#quick', { 'GET /api/settings': one, 'GET /api/auth-links/all': [] });
    await expect(page.locator('.rail')).toContainText('甲站');
    s.change('settings', { 'GET /api/settings': { ...one, site_title: '乙站' } });
    await expect(page.locator('.rail')).toContainText('乙站');
  });

  test('首頁版面: the blocks as somebody else has arranged them, the message being written stays', async ({ page }) => {
    const one = await site(page, { home_message: '', quick_links_title: '快速連結' });
    const s = await open(page, '#home', { 'GET /api/settings': one });
    const text = page.locator('#stage-body textarea').first();
    await text.fill('公告：');
    s.change('settings', { 'GET /api/settings': { ...one, home_message: '別人的公告', quick_links_title: '常用' } });
    await expect.poll(() => page.locator('#stage-body input').evaluateAll(x => x.map(i => i.value))).toContain('常用');
    await expect(text).toHaveValue('公告：');
  });
});

test.describe('系統', () => {
  test('系統狀態, and the warning at the top of every page', async ({ page }) => {
    const it = (level, detail) => ({ key: 'disk', group: '儲存空間', name: '資料磁碟', level, detail, hint: '' });
    const STATUS = i => ({ at: '2026-01-05 09:00', manual: false, counts: { ok: 0, warn: 0, fail: 0, [i.level]: 1 }, env: {}, items: [i], jobs: [], install: [] });
    const s = await open(page, '#status', { 'GET /api/system/status': STATUS(it('ok', '剩 30 GB')) });
    await expect(page.getByText('剩 30 GB')).toBeVisible();
    s.change('_health_last', { 'GET /api/system/status': STATUS(it('fail', '剩 0 GB')) });
    await expect(page.getByText('剩 0 GB')).toBeVisible();
    await go(page, '#quick');
    await expect(page.locator('.health-banner, .admin-health, .stage-warn, .notice-bar').filter({ hasText: '資料磁碟' })).toBeVisible();
  });

  test('版本紀錄: an upgrade that somebody else has started is followed here too', async ({ page }) => {
    const V = { current: { version: '1.2.3', commit: 'abc1234' }, counts: { X: 1, Y: 2, Z: 3 }, remote: 'def5678', up_to_date: false, waiting: '', new: [], available: true, server: true, status: { pending: false, log: '' }, cmd: '', repo: 'example/repo', rows: [] };
    const s = await open(page, '#versions', { 'GET /api/system/versions': V, 'GET /api/system/upgrade/status': { running_version: '1.2.3', pending: false, log: '' } });
    await expect(button(page, '升級到最新版')).toBeEnabled();
    s.change('upgrade', { 'GET /api/system/upgrade/status': { running_version: '1.2.3', pending: true, log: '下載新版' } });
    await expect(page.getByText('下載新版')).toBeVisible();
    await expect(button(page, '升級到最新版')).toBeDisabled();
  });

  test('備份還原: a new backup appears, and the plan being changed stays', async ({ page }) => {
    const copy = name => ({ name, size: 2062810, created: '2026-01-05T03:30:00', kind: '完整', type: 'full', files: 46, added: 46, total: 2739768, check: '附件全部對得上', check_ok: true, chain: [], complete: true, needed_by: 0 });
    const B = (more = {}) => ({ enabled: true, time: '03:30', full_days: [6], inc_enabled: true, inc_every_hours: 6, keep_days: 14, last_run: '2026-01-05T03:30:00', last_result: '成功', dir: '/x', backups: [copy('a.tar.gz')], ...more });
    const s = await open(page, '#backup', { 'GET /api/system/backup': B(), 'GET /api/system/demo': { loaded: false, people: 0, tasks: 0 } });
    const box = page.locator('.auto-backup');
    await field(box, '保留天數').fill('30');
    s.change(['_sys_backup', 'backups'], { 'GET /api/system/backup': B({ time: '04:15', keep_days: 7, backups: [copy('b.tar.gz'), copy('a.tar.gz')] }) });
    await expect(box.locator('.bk-row')).toHaveCount(2);
    await expect(field(box, '時間')).toHaveValue('04:15');
    await expect(field(box, '保留天數')).toHaveValue('30');
    s.change('_demo_data', { 'GET /api/system/demo': { loaded: true, built: true, people: 10, tasks: 42, departments: [] } });
    await expect(page.locator('#stage-body')).toContainText('42');
  });

  test('AD 驗證: every field follows the server until it is touched; saving sends what is shown', async ({ page }) => {
    const L = { ...await real(page, '/api/system/ldap'), url: 'ldaps://dc1.x', base_dn: 'DC=x' }, S = await real(page, '/api/system/security'), E = await real(page, '/api/system/entra');
    const s = await open(page, '#auth', { 'GET /api/system/ldap': L, 'GET /api/system/entra': E, 'GET /api/system/security': S,
      'PUT /api/system/ldap': b => ({ ...L, ...b, bind_password_set: false, ca_subjects: [] }), 'PUT /api/system/security': b => b });
    const ad = card(page, 'AD 登入（LDAP）'), ms = card(page, 'Microsoft Entra ID 登入'), safe = card(page, '登入安全');
    await field(ad, '伺服器').fill('ldaps://dc9.x');
    await field(safe, '最長登入天數').fill('3');
    s.change(['_sys_ldap', '_sys_entra', '_sys_security'], { 'GET /api/system/ldap': { ...L, url: 'ldaps://dc2.x', base_dn: 'DC=y' }, 'GET /api/system/entra': { ...E, tenant_id: 't-9' }, 'GET /api/system/security': { ...S, session_max_days: 9, lock_attempts: 5 } });
    await expect(field(ad, 'Base DN（搜尋起點）')).toHaveValue('DC=y');
    await expect(field(ad, '伺服器')).toHaveValue('ldaps://dc9.x');
    await expect(field(ms, '租用戶（Tenant）ID')).toHaveValue('t-9');
    await expect(field(safe, '同一帳號連續錯幾次就鎖定')).toHaveValue('5');
    await expect(field(safe, '最長登入天數')).toHaveValue('3');
    await button(ad, '儲存 AD 設定').click();
    await expect.poll(() => s.sent.length).toBe(1);
    expect(s.sent[0][1]).toMatchObject({ url: 'ldaps://dc9.x', base_dn: 'DC=y' });
    // saved: from now on it follows again
    s.change('_sys_ldap', { 'GET /api/system/ldap': { ...L, url: 'ldaps://dc3.x', base_dn: 'DC=y' } });
    await expect(field(ad, '伺服器')).toHaveValue('ldaps://dc3.x');
  });

  test('HTTPS 憑證: the certificate, the ports and the networks', async ({ page }) => {
    const CERT = { self_signed: false, days_left: 200, subject: 'CN=x', issuer: 'CN=Office CA', names: ['x'], not_after: '2027-06-01T00:00:00' };
    const NET = { https_port: 8443, http_port: 80, fqdn: '', helper: true, app_port: 8080 }, NETS = { lan: ['10.0.0.0/8'], vpn: [], max: 50, you: '10.1.2.3', you_are: 'lan' };
    const s = await open(page, '#tls', { 'GET /api/system/tls': { helper: true, pending: false, cert: CERT }, 'GET /api/system/network': NET, 'GET /api/system/sync-nets': NETS });
    const ports = card(page, '連線埠與名稱');
    await field(ports, 'HTTP 埠（0 = 不開，只用 HTTPS）').fill('0');
    s.change(['tls', '_sys_syncnets'], { 'GET /api/system/tls': { helper: true, pending: false, cert: { ...CERT, issuer: 'CN=New CA' } }, 'GET /api/system/network': { ...NET, https_port: 9443, http_port: 8081 }, 'GET /api/system/sync-nets': { ...NETS, lan: ['172.16.0.0/12'] } });
    await expect(page.getByText('CN=New CA')).toBeVisible();
    await expect(field(ports, 'HTTPS 埠')).toHaveValue('9443');
    await expect(field(ports, 'HTTP 埠（0 = 不開，只用 HTTPS）')).toHaveValue('0');
    await expect.poll(() => page.locator('#stage-body textarea').evaluateAll(x => x.map(i => i.value))).toContain('172.16.0.0/12');
  });

  test('發送與通知: channels that were not touched follow, one being changed and a new one stay', async ({ page }) => {
    const T = await real(page, '/api/system/teams'), ch = (id, name, more = {}) => ({ id, name, enabled: true, events: ['changes'], scope: 'projects', projects: [], url_set: true, url_host: 'hooks.x', ...more });
    const s = await open(page, '#delivery', { 'GET /api/system/teams': { ...T, quiet_seconds: 60, channels: [ch('a', '甲'), ch('b', '乙'), ch('c', '丙')] }, 'GET /api/system/monitor': { items: [] } });
    const names = () => page.locator('.tm-channels').getByPlaceholder(/^頻道名稱/).evaluateAll(x => x.map(i => i.value));
    await expect.poll(names).toEqual(['甲', '乙', '丙']);
    const name = n => page.locator('.tm-channels').getByPlaceholder(/^頻道名稱/).nth(n);
    await name(0).fill('甲（改）');
    await button(page, '新增頻道').click();
    await name(3).fill('新的');
    s.change('_sys_teams', { 'GET /api/system/teams': { ...T, quiet_seconds: 90, channels: [ch('a', '甲二'), ch('b', '乙二'), ch('d', '丁')] } });
    await expect.poll(names).toEqual(['甲（改）', '乙二', '新的', '丁']);
    await expect.poll(() => page.locator('#stage-body input').evaluateAll(x => x.map(i => i.value))).toContain('90');
  });

  test('AI 接入點: a service that was added; the settings being changed stay', async ({ page }) => {
    const A = await real(page, '/api/ai'), one = (id, name) => ({ id, name, preset: '', kind: 'openai', location: 'onprem', base_url: 'http://ai/v1', model: 'm1', deployment: '', enabled: 1, vision: 0, priority: 10, billing: 'self_hosted', price_in: 0, price_out: 0, currency: 'USD',
      monthly_budget: 0, monthly_fee: 0, monthly_token_quota: 0, reset_day: 1, note: '', key_set: false, blocked: '', usage: { calls: 0, ok: 0, tokens: 0, cost: 0 } });
    const s = await open(page, '#ai', { 'GET /api/ai': { ...A, settings: { ...A.settings, timeout: 120, system_prompt: '簡潔' }, providers: [one(1, '主機甲')] }, 'GET /api/ai/usage': [] });
    await page.locator('#stage-body textarea').first().fill('還在寫');
    s.change(['ai', '_ai'], { 'GET /api/ai': { ...A, settings: { ...A.settings, timeout: 45, system_prompt: '別人的' }, providers: [one(1, '主機甲'), one(2, '主機乙')] } });
    await expect(page.getByText('主機乙').first()).toBeVisible();
    await expect(page.locator('#stage-body textarea').first()).toHaveValue('還在寫');
    await expect.poll(() => page.locator('#stage-body input').evaluateAll(x => x.map(i => i.value))).toContain('45');
  });
});

test.describe('how it asks', () => {
  const L = (...names) => names.map((name, i) => ({ id: i + 1, name, url: 'https://x.example.com', region: '', sort_order: i, is_active: true }));
  const start = (page, more) => open(page, '#quick', { 'GET /api/auth-links/all': L('甲'), ...more });
  const shown = page => page.locator('.qrow strong');
  const PATH = '/api/auth-links/all';

  test('several changes one after the other are read once; a change of something else is not read', async ({ page }) => {
    const s = await start(page);
    await expect(shown(page)).toHaveText(['甲']);
    const n = s.reads(PATH);
    for (let i = 0; i < 6; i++) { s.say('auth_links'); await page.waitForTimeout(60); }
    s.change('auth_links', { ['GET ' + PATH]: L('甲', '乙') });
    await expect(shown(page)).toHaveText(['甲', '乙']);
    await page.waitForTimeout(600);
    expect(s.reads(PATH) - n).toBe(1);
    s.say('users', '_sys_teams', 'backups');
    await page.waitForTimeout(700);
    expect(s.reads(PATH) - n).toBe(1);
  });

  test('changes without a pause: read every two seconds or so', async ({ page }) => {
    const s = await start(page);
    await expect(shown(page)).toHaveText(['甲']);
    const n = s.reads(PATH), end = Date.now() + 5000;
    while (Date.now() < end) { s.say('auth_links'); await page.waitForTimeout(100); }
    const got = s.reads(PATH) - n;
    expect(got).toBeGreaterThanOrEqual(2);
    expect(got).toBeLessThanOrEqual(4);
  });

  test('a page that is not in sight does not ask; when it is shown again, it catches up', async ({ page }) => {
    const s = await start(page);
    await expect(shown(page)).toHaveText(['甲']);
    const hide = v => page.evaluate(x => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => x }); document.dispatchEvent(new Event('visibilitychange')); }, v);
    await hide(true);
    s.change('auth_links', { ['GET ' + PATH]: L('甲', '乙') });         // the question that was open is answered
    await expect(shown(page)).toHaveText(['甲', '乙']);
    const n = s.live.asked;
    s.change('auth_links', { ['GET ' + PATH]: L('甲', '乙', '丙') });
    await page.waitForTimeout(900);
    expect(s.live.asked).toBe(n);
    await expect(shown(page)).toHaveText(['甲', '乙']);
    await hide(false);
    await expect(shown(page)).toHaveText(['甲', '乙', '丙']);
  });

  test('the service was started again: what has changed meanwhile is shown', async ({ page }) => {
    const s = await start(page);
    await expect(shown(page)).toHaveText(['甲']);
    s.live.fail = { refuse: '啟動中' };
    s.change('auth_links', { ['GET ' + PATH]: L('甲', '乙') });
    await page.waitForTimeout(500);
    s.live.fail = null;
    await expect(shown(page)).toHaveText(['甲', '乙']);
  });

  test('it cannot be read just then: what is shown stays, and what is typed', async ({ page }) => {
    const v = (id, title) => ({ id, title, desc: '', seconds: 75, size: 2097152, vtt: true, audience: 'all', updated: '2026-01-05 09:00', missing: false }), NO = { refuse: '啟動中' };
    const STATUS = { at: '2026-01-05 09:00', manual: false, counts: { ok: 1, warn: 0, fail: 0 }, env: {}, items: [{ key: 'disk', group: '儲存空間', name: '資料磁碟', level: 'ok', detail: '剩 30 GB', hint: '' }], jobs: [], install: [] };
    const s = await open(page, '#tutorials', { 'GET /api/tutorials': { items: [v('a', '登入')] }, 'GET /api/reports/template': { exists: true, size: 20480, updated: '2026-01-05 09:00', problems: [], tags: [] }, 'GET /api/system/status': STATUS });
    const title = page.locator('.settings-card input[maxlength]').first();
    await title.fill('登入系統');
    s.change('tutorials', { 'GET /api/tutorials': NO });
    await toast(page, '啟動中');
    await expect(title).toHaveValue('登入系統');
    await go(page, '#reports');
    await expect(button(page, '更換範本')).toBeVisible();
    s.change('reports', { 'GET /api/reports/template': NO });
    await expect.poll(() => s.reads('/api/reports/template')).toBe(2);
    await expect(button(page, '更換範本')).toBeVisible();
    await go(page, '#status');
    await expect(page.getByText('剩 30 GB')).toBeVisible();
    const n = s.reads('/api/system/status');
    s.change('_health_last', { 'GET /api/system/status': NO });
    await expect.poll(() => s.reads('/api/system/status')).toBeGreaterThan(n + 1);        // by this page, and for the line at the top
    await expect(page.getByText('剩 30 GB')).toBeVisible();
  });

  test('opened in a tab behind: what has changed before it is looked at is shown then', async ({ page }) => {
    await page.addInitScript(() => { window.behind = true; Object.defineProperty(document, 'hidden', { configurable: true, get: () => window.behind }); });
    const s = await start(page);
    await expect(shown(page)).toHaveText(['甲']);
    await expect.poll(() => s.live.asked).toBe(1);
    s.change('auth_links', { ['GET ' + PATH]: L('甲', '乙') });
    await page.waitForTimeout(500);
    await page.evaluate(() => { window.behind = false; document.dispatchEvent(new Event('visibilitychange')); });
    await expect(shown(page)).toHaveText(['甲', '乙']);
  });

  test('another database is in its place after a restore: everything is read again', async ({ page }) => {
    const s = await start(page);
    await expect(shown(page)).toHaveText(['甲']);
    s.change('db', { ['GET ' + PATH]: L('還原的') });
    await expect(shown(page)).toHaveText(['還原的']);
  });

  test('an answer from before never replaces a later one', async ({ page }) => {
    const slow = later();
    let n = 0;
    const s = await start(page, { ['GET ' + PATH]: () => (++n === 2 ? slow.promise : L(n === 1 ? '甲' : '最新')) });
    await expect(shown(page)).toHaveText(['甲']);
    s.say('auth_links');
    await expect.poll(() => n).toBe(2);
    s.say('auth_links');
    await expect(shown(page)).toHaveText(['最新']);
    slow.now(L('過時'));
    await page.waitForTimeout(400);
    await expect(shown(page)).toHaveText(['最新']);
  });

  test('a page that is not open any more is not read', async ({ page }) => {
    const s = await start(page, { 'GET /api/icons': [] });
    await expect(shown(page)).toHaveText(['甲']);
    await go(page, '#icons');
    await expect(page.locator('.dropzone')).toBeVisible();
    const n = s.reads(PATH);
    s.say('auth_links');
    await page.waitForTimeout(700);
    expect(s.reads(PATH)).toBe(n);
  });

  test('what a page reads by itself while nobody is there is marked: it does not keep the session alive', async ({ page }) => {
    const s = await start(page), marked = [];
    page.on('request', r => { if (new URL(r.url()).pathname === PATH) marked.push(r.headers()['x-unattended'] || ''); });
    await expect(shown(page)).toHaveText(['甲']);
    s.say('auth_links');
    await expect.poll(() => marked).toEqual(['']);
    await page.evaluate(() => { const now = Date.now; window.later = 61000; Date.now = () => now() + window.later; });
    s.say('auth_links');
    await expect.poll(() => marked).toEqual(['', '1']);
    await page.mouse.move(300, 300);
    s.say('auth_links');
    await expect.poll(() => marked).toEqual(['', '1', '']);
  });

  test('signed out: to the login page', async ({ page }) => {
    const s = await start(page);
    await expect(shown(page)).toHaveText(['甲']);
    await page.route('**/api/system/live*', r => r.fulfill({ status: 401, json: { detail: '請先登入' } }));
    s.say('users');
    await expect(page).toHaveURL(/\/login\?next=%2Fadmin%23quick/);
  });
});

test.describe('with the real server', () => {
  test('what another administrator does is seen within a moment', async ({ page, api, name }) => {
    await startWith(page, { vue_pages: true });
    await page.goto('/admin#org');
    await expect(button(page, '新增部門')).toBeVisible();
    const add = async n => { await api.call('POST', '/api/org/units', { name: n, parent_id: null }); return (await api.call('GET', '/api/org')).units.find(x => x.name === n).id; };
    const u = await add(name);
    const row = page.locator('.org-uname', { hasText: name });
    await expect(row).toBeVisible({ timeout: 4000 });
    await api.call('PUT', `/api/org/units/${u}`, { name: name + '改' });
    await expect(row).toHaveText(name + '改', { timeout: 4000 });
    await api.call('DELETE', `/api/org/units/${u}`);
    await expect(row).toHaveCount(0, { timeout: 4000 });

    await go(page, '#content');
    const n = await api.call('POST', '/api/nodes', { name, node_type: 'folder' });
    await expect(page.locator('.arow', { hasText: name })).toBeVisible({ timeout: 4000 });
    await api.call('DELETE', `/api/nodes/${n.id}`);
    await expect(page.locator('.arow', { hasText: name })).toHaveCount(0, { timeout: 4000 });

    await go(page, '#audit');
    await expect(page.locator('.adm-filter')).toBeVisible();
    const again = await add(name + '稽核');
    await expect(page.locator('td', { hasText: name + '稽核' }).first()).toBeVisible({ timeout: 4000 });
    await api.call('DELETE', `/api/org/units/${again}`);
  });
});
