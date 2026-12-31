/* 後台 AD 驗證, HTTPS 憑證, 發送與通知: the same tests for the pages made with Vue and for those before them. */
const { test, expect, fits, onlyVue } = require('./app');
const { openAdmin, go, later, toast } = require('./admin');

const file = (name, text) => ({ name, mimeType: 'application/octet-stream', buffer: Buffer.from(text) });
const card = (page, title) => page.locator('.sys-card', { has: page.getByRole('heading', { name: title, exact: true }) });
const button = (within, name) => within.getByRole('button', { name, exact: true });
const confirm = (page, name) => button(page.getByRole('dialog'), name).click();
/** The control under that name. */
const field = (within, name, n = 0) => within.locator('.field', { has: within.page().getByText(name, { exact: true }) }).last().locator('input, select, textarea').nth(n);
const flip = (within, name) => within.locator('.switch', { hasText: name }).click();
const steps = within => within.locator('.sys-step');

const LDAP = (more = {}) => ({ enabled: false, url: 'ldaps://dc1.x', base_dn: 'DC=x', bind_dn: 'CN=svc', domain: 'x', user_filter: '', login_attr: 'sAMAccountName', name_attr: 'displayName', dept_attr: 'department', mail_attr: 'mail',
  manager_attr: 'manager', sync_manager: true, dept_source: 'ou', refresh_minutes: 360, starttls: false, tls_verify: true, ca_pem: '', timeout: 6, bind_password_set: true, ca_subjects: [], ...more });
const LDAP_SENT = (more = {}) => { const { bind_password_set, ca_subjects, ...d } = LDAP(); return { ...d, bind_password: null, ...more }; };
const ENTRA = (more = {}) => ({ enabled: true, tenant_id: 't-1', client_id: 'c-1', redirect_uri: '', allowed_groups: 'g1\ng2', sync_profile: true, directory: false, button_label: '', client_secret_set: true, default_redirect_uri: 'https://x/api/auth/entra/callback', ...more });
const ENTRA_SENT = (more = {}) => { const { client_secret_set, default_redirect_uri, ...d } = ENTRA(); return { ...d, client_secret: null, ...more }; };
const SECURITY = { session_hours: 12, session_max_days: 7, lock_attempts: 8, lock_minutes: 15, ip_attempts: 20 };

const CERT = (more = {}) => ({ self_signed: false, days_left: 200, subject: 'CN=x', issuer: 'CN=Office CA', names: ['x', 'www.x'], not_after: '2027-06-01T00:00:00', ...more });
const TLS = cert => ({ helper: true, pending: false, cert });
const NETWORK = { https_port: 8443, http_port: 80, fqdn: '', helper: true, app_port: 8080 };
const NETS = (more = {}) => ({ lan: ['10.0.0.0/8'], vpn: [], max: 50, you: '10.1.2.3', you_are: 'lan', ...more });

const channel = (id, name, more = {}) => ({ id, name, enabled: true, events: ['changes', 'system'], scope: 'projects', projects: [], url_set: true, url_host: 'hooks.x', ...more });
const TEAMS = (more = {}) => ({ channels: [channel('a1', '網管部'), channel('b2', '專案群組', { scope: 'chosen', projects: [7], enabled: false, events: ['health'] })], lang: 'zh-TW', site_url: '', quiet_seconds: 60, health_times: '08:30', health_only_abnormal: false, repeat_hours: 6,
  disk_warn: 80, disk_fail: 90, mem_warn: 15, mem_fail: 5, load_warn: 1.5, load_fail: 3, temp_warn: 80, temp_fail: 90, cert_warn: 30, cert_fail: 7, backup_hours: 30, last_result: '09:00 成功', default_site_url: 'https://x', ...more });
const sentChannel = c => { const { url_set, url_host, ...d } = c; return { url: null, ...d }; };
const TEAMS_SENT = (more = {}) => { const { last_result, default_site_url, ...d } = TEAMS(); return { ...d, channels: d.channels.map(sentChannel), ...more }; };
const TASKS = [{ id: 7, kind: 'project', title: '搬遷' }, { id: 8, kind: 'project', title: '擴充' }, { id: 9, kind: 'ops', title: '日常' }];
const MONITOR = { items: [{ key: 'disk', group: '儲存空間', name: '資料磁碟', level: 'ok', detail: '剩 10 GB' }, { key: 'mem', group: '硬體', name: '記憶體', level: 'fail', detail: '可用 1%' }] };

for (const vue of [true, false]) {
  test.describe(vue ? 'Vue' : 'before', () => {
    const quick = vue ? {} : { timeout: 1500 };
    const older = () => onlyVue(vue, 'the page before Vue does not');

    test.describe('AD 驗證', () => {
      const open = (page, more = {}) => openAdmin(page, vue, '#auth', { 'GET /api/system/ldap': LDAP(), 'GET /api/system/entra': ENTRA(), 'GET /api/system/security': SECURITY, ...more });
      const ad = page => card(page, 'AD 登入（LDAP）'), ms = page => card(page, 'Microsoft Entra ID 登入'), safe = page => card(page, '登入安全');
      const KEPT = '••••••••（已設定；留空 = 不變）', password = page => field(ad(page), '服務帳號密碼'), saveAd = page => button(ad(page), '儲存 AD 設定').click();

      test('what is stored; a stored password is not shown', async ({ page }) => {
        const s = await open(page, { 'GET /api/system/ldap': LDAP({ ca_subjects: ['CN=A', 'CN=B'], ca_pem: 'PEM' }) });
        await expect(safe(page)).toBeVisible();
        expect(s.asked).toEqual(['/api/system/ldap', '/api/system/entra', '/api/system/security']);
        await expect(page.locator('.sys-card h3')).toHaveText(['AD 登入（LDAP）', 'Microsoft Entra ID 登入', '登入安全']);
        await expect(ad(page).locator('.sys-intro b')).toHaveText(['ldaps://', 'ldap://']);
        await expect(field(ad(page), '伺服器')).toHaveValue('ldaps://dc1.x');
        await expect(password(page)).toHaveValue('');
        await expect(password(page)).toHaveAttribute('placeholder', KEPT);
        await expect(field(ad(page), '部門來源')).toHaveValue('ou');
        await expect(field(ad(page), '自動從 AD 更新')).toHaveValue('360');
        await expect(field(ad(page), '帳號屬性')).toBeHidden();
        await ad(page).getByText('進階：屬性名稱、TLS、逾時').click();
        await expect(field(ad(page), '帳號屬性')).toHaveValue('sAMAccountName');
        await expect(ad(page)).toContainText('目前信任：CN=A；CN=B');
        await expect(field(ms(page), '用戶端密碼（Client secret）')).toHaveAttribute('placeholder', KEPT);
        await expect(field(ms(page), '重新導向 URI')).toHaveAttribute('placeholder', 'https://x/api/auth/entra/callback');
        await expect(field(ms(page), '只允許這些群組登入（選填）')).toHaveValue('g1\ng2');
        await expect(field(safe(page), '最長登入天數')).toHaveValue('7');
      });

      test('AD is saved', async ({ page }) => {
        const s = await open(page), sent = () => s.sent.at(-1);
        s.answers['PUT /api/system/ldap'] = b => LDAP({ enabled: b.enabled });
        await saveAd(page);
        await toast(page, 'AD 設定已儲存（未啟用）');
        expect(s.sent).toEqual([['PUT /api/system/ldap', LDAP_SENT()]]);
        await flip(ad(page), '啟用 AD 登入');
        await field(ad(page), '伺服器').fill(' ldap://dc2.x ');
        await field(ad(page), '部門來源').selectOption('attr_ou');
        await field(ad(page), '自動從 AD 更新').selectOption('0');
        await ad(page).getByText('進階：屬性名稱、TLS、逾時').click();
        await field(ad(page), '上級屬性').fill(' ');
        await field(ad(page), '逾時（秒）').fill('');
        await field(ad(page), '內部 CA 憑證（PEM）').fill('PEM\n');
        for (const x of ['從 AD 同步上級', 'ldap:// 時使用 StartTLS 加密', '驗證網域控制站憑證（建議）']) await flip(ad(page), x);
        await password(page).fill(' s3 ');
        await saveAd(page);
        await toast(page, 'AD 設定已儲存並啟用');
        expect(sent()[1]).toEqual(LDAP_SENT({ enabled: true, url: 'ldap://dc2.x', dept_source: 'attr_ou', refresh_minutes: 0, manager_attr: 'manager', timeout: 6, ca_pem: 'PEM\n', sync_manager: false, starttls: true, tls_verify: false, bind_password: ' s3 ' }));
        await expect(password(page)).toHaveValue('');
        await expect(password(page)).toHaveAttribute('placeholder', KEPT);
        s.answers['PUT /api/system/ldap'] = { refuse: '伺服器格式不對' };
        await password(page).fill('again');
        await saveAd(page);
        await toast(page, '伺服器格式不對');
        await expect(password(page)).toHaveValue('again');                                   // nothing is lost
      });

      test('the stored password can be removed; one that is typed counts more', async ({ page }) => {
        const s = await open(page), clear = button(ad(page), '清除已存的密碼');
        s.answers['PUT /api/system/ldap'] = LDAP({ bind_password_set: false });
        await clear.click();
        await toast(page, '儲存後會清除服務帳號密碼');
        await expect(password(page)).toHaveAttribute('placeholder', '（儲存後清除）');
        expect(s.sent).toEqual([]);
        await saveAd(page);
        await expect(password(page)).toHaveAttribute('placeholder', '服務帳號密碼');
        expect(s.sent[0][1].bind_password).toBe('');
        await saveAd(page);
        await expect.poll(() => s.sent[1]?.[1].bind_password).toBe(null);
        await go(page, '#sysinfo');
        await go(page, '#auth');
        await clear.click();
        await password(page).fill('new');
        await saveAd(page);
        await expect.poll(() => s.sent[2]?.[1].bind_password).toBe('new');
      });

      test('an interval that is not on the list', async ({ page }) => {
        const s = await open(page, { 'GET /api/system/ldap': LDAP({ refresh_minutes: 45, dept_source: 'zz' }), 'PUT /api/system/ldap': LDAP() });
        await expect(field(ad(page), '自動從 AD 更新')).toHaveValue('15');
        await expect(field(ad(page), '部門來源')).toHaveValue('attr');
        await saveAd(page);
        await expect.poll(() => s.sent[0]?.[1]).toEqual(LDAP_SENT({ refresh_minutes: 15, dept_source: 'attr' }));
      });

      test('a test with what is in the form', async ({ page }) => {
        const s = await open(page), wait = later(), row = ad(page).locator('.sys-test-row'), run = button(row, '測試');
        await expect(steps(ad(page))).toHaveCount(0);
        s.answers['POST /api/system/ldap/test'] = () => wait.promise;
        await field(ad(page), '網域（UPN 後綴）').fill('y');
        await row.locator('input').nth(0).fill(' ann ');
        await row.locator('input').nth(1).fill('pw ');
        await row.locator('input').nth(2).fill('王 ');
        await run.click();
        await expect(steps(ad(page))).toHaveText(['連線中…']);
        await expect(run).toBeDisabled();
        wait.now({ ok: false, steps: [{ status: 'ok', text: '已連線' }, { status: 'info', text: '沒有 <b>CA</b>' }, { status: 'fail', text: '密碼錯誤' }] });
        await expect(steps(ad(page))).toHaveText(['已連線', '沒有 <b>CA</b>', '密碼錯誤']);
        expect(await steps(ad(page)).evaluateAll(x => x.map(y => y.className))).toEqual(['sys-step is-ok', 'sys-step is-info', 'sys-step is-fail']);
        await expect(run).toBeEnabled();
        expect(s.sent).toEqual([['POST /api/system/ldap/test', LDAP_SENT({ domain: 'y', username: 'ann', password: 'pw ', search: '王' })]]);
        s.answers['POST /api/system/ldap/test'] = { refuse: '沒有網址' };
        await run.click();
        await expect(steps(ad(page))).toHaveText(['沒有網址']);
      });

      test('Entra ID is saved and tested', async ({ page, context }) => {
        const s = await open(page), secret = field(ms(page), '用戶端密碼（Client secret）'), save = button(ms(page), '儲存 Microsoft 登入設定');
        await context.grantPermissions(['clipboard-read', 'clipboard-write']);
        const copied = () => page.evaluate(() => navigator.clipboard.readText());
        await button(ms(page), '複製').click();
        await toast(page, '已複製');
        expect(await copied()).toBe('https://x/api/auth/entra/callback');
        s.answers['PUT /api/system/entra'] = b => ENTRA({ enabled: b.enabled });
        await save.click();
        await toast(page, 'Microsoft 登入已儲存並啟用');
        expect(s.sent).toEqual([['PUT /api/system/entra', ENTRA_SENT()]]);
        await flip(ms(page), '啟用 Microsoft 帳號登入');
        await flip(ms(page), '登入時從 Entra 更新姓名');
        await flip(ms(page), '看板 @ 與指派可以搜尋 Entra 目錄');
        await secret.fill('zz');
        await field(ms(page), '重新導向 URI').fill('https://y/cb ');
        await button(ms(page), '複製').click();
        await expect.poll(copied).toBe('https://y/cb');
        s.answers['POST /api/system/entra/test'] = { ok: true, steps: [{ status: 'ok', text: '設定正確' }] };
        await button(ms(page), '測試').click();
        await expect(steps(ms(page))).toHaveText(['設定正確']);
        await save.click();
        await toast(page, 'Microsoft 登入設定已儲存（未啟用）');
        const want = ENTRA_SENT({ enabled: false, sync_profile: false, directory: true, client_secret: 'zz', redirect_uri: 'https://y/cb' });
        expect(s.sent.slice(1)).toEqual([['POST /api/system/entra/test', want], ['PUT /api/system/entra', want]]);
        await expect(secret).toHaveValue('');
      });

      test('how long somebody stays signed in', async ({ page }) => {
        const s = await open(page), save = button(safe(page), '儲存');
        s.answers['PUT /api/system/security'] = { refuse: '太短' };
        await field(safe(page), '閒置多久自動登出（小時）').fill('0.5');
        await save.click();
        await toast(page, '太短');
        s.answers['PUT /api/system/security'] = { ok: true };
        await save.click();
        await toast(page, '已儲存');
        expect(s.sent.at(-1)).toEqual(['PUT /api/system/security', { ...SECURITY, session_hours: 0.5 }]);
      });

      test('a part that cannot be read', async ({ page }) => {
        const s = await open(page, { 'GET /api/system/ldap': { refuse: '讀不到 AD' } });
        await expect(page.locator('#stage-body')).toContainText('讀不到 AD');
        await expect(page.locator('.sys-card')).toHaveCount(0);
        s.answers['GET /api/system/ldap'] = LDAP();
        s.answers['GET /api/system/entra'] = { refuse: 'x' };
        await go(page, '#sysinfo');
        await go(page, '#auth');
        await expect(page.locator('.sys-card h3')).toHaveText(['AD 登入（LDAP）', '登入安全']);
      });

      test('a password typed while the form is saved stays', async ({ page }) => {
        older();
        const s = await open(page), wait = later();
        s.answers['PUT /api/system/ldap'] = () => wait.promise;
        await saveAd(page);
        await expect.poll(() => s.sent.length).toBe(1);
        await password(page).fill('typed');
        wait.now(LDAP());
        await toast(page, 'AD 設定已儲存');
        await expect(password(page)).toHaveValue('typed', quick);
      });
    });

    test.describe('HTTPS 憑證', () => {
      const open = (page, more = {}) => openAdmin(page, vue, '#tls', { 'GET /api/system/tls': TLS(CERT()), 'GET /api/system/network': NETWORK, 'GET /api/system/sync-nets': NETS(), ...more });
      const cert = page => card(page, 'HTTPS 憑證'), ports = page => card(page, '連線埠與名稱'), nets = page => card(page, '單機版：內網／VPN 網段');
      const crt = page => field(cert(page), '憑證（fullchain）'), key = page => field(cert(page), '私鑰');

      test('the certificate', async ({ page }) => {
        const s = await open(page);
        await expect(nets(page)).toBeVisible();
        await expect(page.locator('.sys-card h3')).toHaveText(['HTTPS 憑證', '連線埠與名稱', '單機版：內網／VPN 網段']);
        await expect(cert(page).locator('.cert-info > *')).toHaveText(['正式憑證剩 200 天', '主旨：CN=x', '簽發者：CN=Office CA', '名稱：x、www.x', '到期：2027-06-01']);
        await expect(cert(page).locator('.badge')).not.toHaveClass(/badge-alert/);
        await expect(ports(page)).toContainText('服務本身只聽 127.0.0.1:8080');
        s.answers['GET /api/system/tls'] = TLS(CERT({ self_signed: true, days_left: 29, names: [] }));
        await go(page, '#sysinfo');
        await go(page, '#tls');
        await expect(cert(page).locator('.cert-info > *')).toHaveText(['自簽憑證剩 29 天', '主旨：CN=x', '名稱：—', '到期：2027-06-01']);
        await expect(cert(page).locator('.badge')).toHaveClass(/badge-alert/);
        s.answers['GET /api/system/tls'] = TLS(null);
        await go(page, '#sysinfo');
        await go(page, '#tls');
        await expect(cert(page)).toContainText('讀不到目前的憑證');
      });

      test('without nginx', async ({ page }) => {
        const s = await open(page, { 'GET /api/system/tls': { helper: false } });
        await expect(nets(page)).toBeVisible();
        await expect(page.locator('.sys-card h3')).toHaveText(['HTTPS 憑證與連線埠', '單機版：內網／VPN 網段']);
        expect(s.asked).toEqual(['/api/system/tls', '/api/system/sync-nets']);
        s.answers['GET /api/system/tls'] = { refuse: 'x' };
        s.answers['GET /api/system/sync-nets'] = { refuse: 'x' };
        await go(page, '#sysinfo');
        await go(page, '#tls');
        await expect(page.locator('.sys-card h3')).toHaveText(['HTTPS 憑證與連線埠']);
      });

      test('a new certificate from two files', async ({ page }) => {
        const s = await open(page), pick = async (n, f) => { const c = page.waitForEvent('filechooser'); await button(cert(page), '從檔案讀取').nth(n).click(); await (await c).setFiles([f]); };
        await pick(0, file('a.crt', 'CERT'));
        await pick(1, file('a.key', 'KEY'));
        await expect(crt(page)).toHaveValue('CERT');
        await expect(key(page)).toHaveValue('KEY');
        s.answers['POST /api/system/tls'] = { refuse: '不成對' };
        await button(cert(page), '套用新憑證').click();
        await toast(page, '不成對');
        await expect(crt(page)).toHaveValue('CERT');
        await page.clock.install();
        s.answers['POST /api/system/tls'] = { id: 'j1' };
        s.answers['GET /api/system/apply/j1'] = { pending: true };
        await button(cert(page), '套用新憑證').click();
        await expect(steps(cert(page))).toHaveText(['套用中…（由伺服器的管理服務執行，通常幾秒內完成）']);
        await expect(crt(page)).toHaveValue('');
        await expect(key(page)).toHaveValue('');
        await page.clock.runFor(1600);
        await expect.poll(() => s.asked.filter(x => x.includes('/apply/')).length).toBe(1);
        s.answers['GET /api/system/apply/j1'] = { refuse: 'nginx is loading' };               // not the end of it
        await page.clock.runFor(1600);
        await expect.poll(() => s.asked.filter(x => x.includes('/apply/')).length).toBe(2);
        s.answers['GET /api/system/apply/j1'] = { ok: true, message: '已換上新憑證' };
        s.answers['GET /api/system/tls'] = TLS(CERT({ subject: 'CN=new' }));
        await page.clock.runFor(1600);
        await expect(steps(cert(page))).toHaveText(['已換上新憑證']);
        await page.clock.runFor(1300);
        await expect(cert(page)).toContainText('主旨：CN=new');
        expect(s.sent).toEqual([['POST /api/system/tls', { cert_pem: 'CERT', key_pem: 'KEY' }], ['POST /api/system/tls', { cert_pem: 'CERT', key_pem: 'KEY' }]]);
      });

      test('one made by the server, after a question; it does not work, or nobody answers', async ({ page }) => {
        const s = await open(page, { 'POST /api/system/tls': { id: 'j2' }, 'GET /api/system/apply/j2': { ok: false, message: 'nginx 不接受' } });
        await page.clock.install();
        const make = button(cert(page), '重新產生自簽憑證');
        await make.click();
        await expect(page.getByRole('dialog')).toContainText('會換掉目前使用中的憑證');
        await confirm(page, '取消');
        expect(s.sent).toEqual([]);
        await make.click();
        await confirm(page, '產生');
        await expect(steps(cert(page))).toContainText('套用中…');
        await page.clock.runFor(1600);
        await expect(steps(cert(page))).toHaveText(['nginx 不接受']);
        expect(s.sent).toEqual([['POST /api/system/tls', { selfsigned: true }]]);
        s.answers['GET /api/system/apply/j2'] = { pending: true };
        await make.click();
        await confirm(page, '產生');
        await expect(steps(cert(page))).toContainText('套用中…');
        for (let i = 0, was = s.asked.length; i < 40; i++) {
          await page.clock.runFor(1500);
          await expect.poll(() => s.asked.length).toBe(was + i + 1);
        }
        await expect(steps(cert(page))).toContainText('等候逾時');
      });

      test('ports that are not saved yet stay when the certificate is new', async ({ page }) => {
        older();
        const s = await open(page, { 'POST /api/system/tls': { id: 'j3' }, 'GET /api/system/apply/j3': { ok: true, message: '好了' } });
        await field(ports(page), 'HTTPS 埠').fill('9443');
        await field(nets(page), 'VPN 網段').fill('10.9.0.0/16');
        s.answers['GET /api/system/tls'] = TLS(CERT({ subject: 'CN=new' }));
        await button(cert(page), '套用新憑證').click();
        await expect(cert(page)).toContainText('主旨：CN=new', { timeout: 8000 });
        await expect(field(nets(page), 'VPN 網段')).toHaveValue('10.9.0.0/16', quick);
        await expect(field(ports(page), 'HTTPS 埠')).toHaveValue('9443', quick);
      });

      test('the certificate stays in sight when the browser does not know the new one yet', async ({ page }) => {
        older();
        const s = await open(page, { 'POST /api/system/tls': { id: 'j3' }, 'GET /api/system/apply/j3': { ok: true, message: '好了' } });
        await button(cert(page), '套用新憑證').click();
        await expect.poll(() => s.sent.length).toBe(1);
        const was = s.asked.length;
        s.answers['GET /api/system/tls'] = { refuse: 'x' };
        await expect.poll(() => s.asked.slice(was).includes('/api/system/tls'), { timeout: 8000 }).toBe(true);
        await page.waitForTimeout(300);
        await expect(cert(page)).toContainText('主旨：CN=x', quick);
      });

      test('another page that is open by then is left alone', async ({ page }) => {
        older();
        const s = await open(page, { 'POST /api/system/tls': { id: 'j3' }, 'GET /api/system/apply/j3': { ok: true, message: '好了' }, 'GET /api/system/backup': { enabled: true, time: '03:30', full_days: [6], keep_days: 14, backups: [] }, 'GET /api/system/demo': {} });
        await page.clock.install();
        await button(cert(page), '套用新憑證').click();
        await expect(steps(cert(page))).toContainText('套用中…');
        await go(page, '#backup');
        const time = page.locator('.auto-backup input[type=time]');
        await time.fill('02:15');
        await page.clock.runFor(1600);
        await page.waitForTimeout(300);
        await page.clock.runFor(1600);
        await page.waitForTimeout(300);
        await expect(time).toHaveValue('02:15', quick);
        expect(s.sent.length).toBe(1);
      });

      test('ports and name', async ({ page }) => {
        const s = await open(page), save = button(ports(page), '套用'), link = ports(page).getByRole('link');
        await field(ports(page), 'HTTPS 埠').fill('9443');
        await field(ports(page), 'HTTP 埠（0 = 不開，只用 HTTPS）').fill('');
        await field(ports(page), '伺服器名稱（FQDN）').fill(' portal.x ');
        await save.click();
        await expect(page.getByRole('dialog')).toContainText('套用後網址會變成 https://portal.x:9443/');
        await confirm(page, '取消');
        expect(s.sent).toEqual([]);
        s.answers['PUT /api/system/network'] = { refuse: '埠號被占用' };
        await save.click();
        await confirm(page, '套用');
        await toast(page, '埠號被占用');
        s.answers['PUT /api/system/network'] = { id: 'n1' };
        s.answers['GET /api/system/apply/n1'] = { ok: true, message: '已套用' };
        await save.click();
        await confirm(page, '套用');
        await expect(steps(ports(page))).toHaveText(['已套用'], { timeout: 8000 });
        await expect(link).toHaveText('前往新網址 https://portal.x:9443/');
        await expect(link).toHaveAttribute('href', 'https://portal.x:9443/admin#tls');
        expect(s.sent.at(-1)).toEqual(['PUT /api/system/network', { https_port: 9443, http_port: 0, fqdn: 'portal.x' }]);
        s.answers['GET /api/system/apply/n1'] = { ok: false, message: '已還原' };
        await save.click();
        await confirm(page, '套用');
        await expect(steps(ports(page))).toHaveText(['已還原'], { timeout: 8000 });
        await expect(link).toHaveCount(0);
      });

      test('the network ranges', async ({ page }) => {
        const s = await open(page), lan = field(nets(page), '內網網段'), vpn = field(nets(page), 'VPN 網段'), save = button(nets(page), '儲存網段'), wrong = nets(page).getByRole('alert');
        await expect(lan).toHaveValue('10.0.0.0/8');
        await expect(nets(page)).toContainText('10.1.2.3 → 內網網段');
        await vpn.fill('zz');
        s.answers['PUT /api/system/sync-nets'] = { refuse: { list: 'vpn', msg: 'zz 不是網段' } };
        await save.click();
        await expect(wrong).toHaveText(['zz 不是網段']);
        await expect(vpn).toBeFocused();
        await expect(vpn).toHaveAttribute('aria-invalid', 'true');
        await vpn.fill('10.1.0.0/16\n\n10.3.0.1');
        await expect(wrong).toHaveCount(0);
        await expect(vpn).not.toHaveAttribute('aria-invalid', 'true');
        s.answers['PUT /api/system/sync-nets'] = { refuse: '太多筆' };
        await save.click();
        await toast(page, '太多筆');
        s.answers['PUT /api/system/sync-nets'] = NETS({ vpn: ['10.1.0.0/16', '10.3.0.1'], you_are: 'vpn' });
        await save.click();
        await toast(page, '已儲存');
        await expect(vpn).toHaveValue('10.1.0.0/16\n10.3.0.1');
        await expect(nets(page)).toContainText('10.1.2.3 → VPN 網段');
        expect(s.sent.at(-1)).toEqual(['PUT /api/system/sync-nets', { lan: ['10.0.0.0/8'], vpn: ['10.1.0.0/16', '', '10.3.0.1'] }]);
      });
    });

    test.describe('發送與通知', () => {
      const open = (page, more = {}) => openAdmin(page, vue, '#delivery', { 'GET /api/system/teams': TEAMS(), 'GET /api/tasks': TASKS, 'GET /api/system/monitor': MONITOR, ...more });
      const teams = page => card(page, 'Microsoft Teams 通知'), channels = page => page.locator('.tm-channel'), row = (page, n) => channels(page).nth(n), name = (page, n) => row(page, n).locator('.tm-row').nth(0).locator('.input'), address = (page, n) => row(page, n).locator('.tm-row').nth(1).locator('.input');
      const tick = (page, n, text) => row(page, n).getByRole('checkbox', { name: text, exact: true });
      const save = page => button(teams(page), '儲存 Teams 設定').click();

      test('the channels; a stored address is not shown', async ({ page }) => {
        await open(page);
        await expect(channels(page)).toHaveCount(2);
        await expect(name(page, 0)).toHaveValue('網管部');
        await expect(address(page, 0)).toHaveValue('');
        await expect(address(page, 0)).toHaveAttribute('placeholder', '已設定：hooks.x（留空 = 不變）');
        await expect(tick(page, 0, '啟用')).toBeChecked();
        await expect(tick(page, 0, '卡片與專案的變更')).toBeChecked();
        await expect(tick(page, 0, '每日專案事件')).not.toBeChecked();
        await expect(row(page, 0).locator('.tm-projects')).toBeHidden();
        await expect(row(page, 1).locator('.tm-projects .tm-check')).toHaveText(['搬遷', '擴充']);
        await expect(tick(page, 1, '搬遷')).toBeChecked();
        await expect(teams(page)).toContainText('最近一次傳送：09:00 成功');
        await expect(teams(page).locator('.tm-table tr')).toHaveText(['正常儲存空間 / 資料磁碟剩 10 GB', '告警硬體 / 記憶體可用 1%']);
        await expect(field(teams(page), '磁碟使用率（%）')).toBeHidden();
      });

      test('everything is saved at once', async ({ page }) => {
        const s = await open(page, { 'PUT /api/system/teams': TEAMS() });
        await expect(row(page, 1).locator('.tm-projects .tm-check')).toHaveCount(2);
        await save(page);
        await toast(page, 'Teams 設定已儲存');
        expect(s.sent).toEqual([['PUT /api/system/teams', TEAMS_SENT()]]);
        await name(page, 0).fill('網管 A');
        await tick(page, 0, '卡片與專案的變更').click();
        await tick(page, 0, '每日專案事件').click();
        await row(page, 0).locator('select').selectOption('chosen');
        await expect(row(page, 0).locator('.tm-projects')).toBeVisible();
        await tick(page, 0, '擴充').click();
        await tick(page, 1, '啟用').click();
        await tick(page, 1, '搬遷').click();
        await address(page, 1).fill(' https://hooks.y/z ');
        await field(teams(page), '訊息語言').selectOption('en');
        await field(teams(page), '網站網址（訊息裡的連結）').fill('https://y ');
        await field(teams(page), '狀態報告時間').fill('09:00 ');
        await flip(teams(page), '全部正常時不送報告');
        await teams(page).getByText('告警門檻（注意 / 告警）').click();
        await field(teams(page), 'CPU 負載（每核 5 分鐘平均）', 1).fill('2.5');
        await field(teams(page), '超過幾小時沒有成功的自動備份').fill('');
        s.answers['PUT /api/system/teams'] = { refuse: '門檻不合理' };
        await save(page);
        await toast(page, '門檻不合理');
        await expect(address(page, 1)).not.toHaveValue('');
        const a = sentChannel(channel('a1', '網管 A', { events: ['system', 'project'], scope: 'chosen', projects: [8] })), b = sentChannel(channel('b2', '專案群組', { url: 'https://hooks.y/z', scope: 'chosen', projects: [], events: ['health'] }));
        expect(s.sent.at(-1)[1]).toEqual(TEAMS_SENT({ channels: [a, b], lang: 'en', site_url: 'https://y', health_times: '09:00', health_only_abnormal: true, load_fail: 2.5, backup_hours: 0 }));
      });

      test('a channel is added, gets its number, and is removed', async ({ page }) => {
        const s = await open(page);
        await button(teams(page), '新增頻道').click();
        await expect(channels(page)).toHaveCount(3);
        await name(page, 2).fill('新的');
        await address(page, 2).fill('https://hooks.z/1');
        await row(page, 0).getByRole('button', { name: '刪除這個頻道' }).click();
        await expect(channels(page)).toHaveCount(2);
        await expect(name(page, 1)).toHaveValue('新的');
        const added = { url: 'https://hooks.z/1', id: '', name: '新的', enabled: true, events: ['changes', 'project', 'system'], scope: 'projects', projects: [] };
        s.answers['PUT /api/system/teams'] = TEAMS({ channels: [TEAMS().channels[1], channel('c3', '新的', { events: ['changes', 'project', 'system'], url_host: 'hooks.z' })] });
        await save(page);
        await toast(page, 'Teams 設定已儲存');
        if (vue) expect(s.sent[0][1].channels).toEqual([sentChannel(TEAMS().channels[1]), added]);       // the old page sent it only where it was still in the box
        await expect(address(page, 1)).toHaveValue('');
        await expect(address(page, 1)).toHaveAttribute('placeholder', '已設定：hooks.z（留空 = 不變）');
        await save(page);
        await expect.poll(() => s.sent[1]?.[1].channels[1]).toEqual({ ...added, id: 'c3', url: null });
      });

      test('an address that was typed stays when a channel is added or removed, or the projects come late', async ({ page }) => {
        older();
        const wait = later(), s = await open(page, { 'GET /api/tasks': () => wait.promise });
        await address(page, 1).fill('https://hooks.y/z');
        wait.now(TASKS);
        await expect(row(page, 1).locator('.tm-projects .tm-check')).toHaveCount(2);
        await expect(address(page, 1)).toHaveValue('https://hooks.y/z', quick);
        await button(teams(page), '新增頻道').click();
        await expect(address(page, 1)).toHaveValue('https://hooks.y/z');
        await row(page, 0).getByRole('button', { name: '刪除這個頻道' }).click();
        await expect(address(page, 0)).toHaveValue('https://hooks.y/z');
        expect(s.sent).toEqual([]);
      });

      test('what is typed while it is saved stays', async ({ page }) => {
        older();
        const s = await open(page), wait = later();
        s.answers['PUT /api/system/teams'] = () => wait.promise;
        await save(page);
        await expect.poll(() => s.sent.length).toBe(1);
        await name(page, 0).fill('另一個名稱');
        wait.now(TEAMS());
        await toast(page, 'Teams 設定已儲存');
        await expect(name(page, 0)).toHaveValue('另一個名稱', quick);
      });

      test('a test message', async ({ page }) => {
        const s = await open(page, { 'POST /api/system/teams/test': { ok: true, steps: [{ status: 'ok', text: '已送出' }] } });
        await button(row(page, 0), '測試').click();
        await expect(steps(row(page, 0))).toHaveText(['已送出']);
        await address(page, 0).fill('https://hooks.y/z');
        s.answers['POST /api/system/teams/test'] = { refuse: '沒有回應' };
        await button(row(page, 0), '測試').click();
        await expect(steps(row(page, 0))).toHaveText(['沒有回應']);
        expect(s.sent).toEqual([['POST /api/system/teams/test', { id: 'a1', url: null }], ['POST /api/system/teams/test', { id: 'a1', url: 'https://hooks.y/z' }]]);
        await expect(steps(row(page, 1))).toHaveCount(0);
      });

      test('the state of the system, and a report of it', async ({ page }) => {
        const s = await open(page, { 'GET /api/system/monitor': { refuse: '檢查失敗' } }), again = button(teams(page), '重新檢查'), status = teams(page).locator('.tm-status');
        await expect(status).toHaveText('檢查失敗');
        s.answers['GET /api/system/monitor'] = MONITOR;
        await again.click();
        await expect(status.locator('tr')).toHaveCount(2);
        s.answers['POST /api/system/teams/report'] = { queued: 2 };
        await button(teams(page), '立即送出狀態報告').click();
        await toast(page, '已排入 2 個頻道');
        s.answers['POST /api/system/teams/report'] = { refuse: '沒有頻道訂閱' };
        await button(teams(page), '立即送出狀態報告').click();
        await toast(page, '沒有頻道訂閱');
      });

      test('a check that comes late does not replace a newer one', async ({ page }) => {
        older();
        const s = await open(page), again = button(teams(page), '重新檢查'), late = later(), rows = teams(page).locator('.tm-table tr');
        await expect(rows).toHaveCount(2);
        s.answers['GET /api/system/monitor'] = () => late.promise;
        await again.click();
        await expect.poll(() => s.asked.filter(x => x.endsWith('/monitor')).length).toBe(2);
        s.answers['GET /api/system/monitor'] = { items: MONITOR.items.slice(0, 1) };
        await again.click();
        await expect(rows).toHaveCount(1);
        late.now(MONITOR);
        await page.waitForTimeout(300);
        await expect(rows).toHaveCount(1, quick);
      });

      test('no channels, and an error', async ({ page }) => {
        const s = await open(page, { 'GET /api/system/teams': TEAMS({ channels: [], last_result: '' }), 'GET /api/tasks': [] });
        await expect(button(teams(page), '新增頻道')).toBeVisible();
        await expect(channels(page)).toHaveCount(0);
        await button(teams(page), '新增頻道').click();
        await row(page, 0).locator('select').selectOption('chosen');
        await expect(row(page, 0)).toContainText('還沒有專案');
        s.answers['GET /api/system/teams'] = { refuse: '讀不到設定' };
        await go(page, '#sysinfo');
        await go(page, '#delivery');
        await expect(page.locator('#stage-body')).toHaveText('讀不到設定');
      });
    });

    test('at the width of a phone, and in English', async ({ page }) => {
      const answers = { 'GET /api/system/ldap': LDAP(), 'GET /api/system/entra': ENTRA(), 'GET /api/system/security': SECURITY, 'GET /api/system/tls': TLS(CERT()), 'GET /api/system/network': NETWORK, 'GET /api/system/sync-nets': NETS(),
        'GET /api/system/teams': TEAMS(), 'GET /api/tasks': TASKS, 'GET /api/system/monitor': MONITOR };
      const heads = { auth: 'AD sign-in', tls: 'HTTPS certificate', delivery: 'Notifications' };
      for (const [width, lang] of [[390, 'zh-TW'], [1440, 'en'], [390, 'en']]) {
        await page.unrouteAll({ behavior: 'ignoreErrors' });
        await page.goto('about:blank');
        await page.setViewportSize({ width, height: 850 });
        await openAdmin(page, vue, '#auth', answers, { lang });
        for (const [id, n] of [['auth', 3], ['tls', 3], ['delivery', 1]]) {
          await go(page, '#' + id);
          await expect(page.locator('.sys-card')).toHaveCount(n);
          for (const x of await page.locator('.sys-advanced > summary').all()) await x.click();
          if (lang === 'en') await expect(page.locator('h1')).toHaveText(heads[id]);
          await fits(page);
        }
      }
    });
  });
}
