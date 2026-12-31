/* 後台 系統狀態, 稽核紀錄, 系統資訊, 版本紀錄: the same tests for the pages made with Vue and for those before them. */
const { test, expect, day, fits, onlyVue } = require('./app');
const { openAdmin, go, later, toast } = require('./admin');

const card = (page, title) => page.locator('.settings-card', { has: page.getByRole('heading', { name: title }) });
const texts = l => l.evaluateAll(x => x.map(y => y.textContent));

const item = (group, name, level, detail, hint) => ({ key: name, group, name, level, detail, hint });
const STATUS = (more = {}) => ({ at: '2026-01-05 09:00', manual: false, counts: { ok: 2, warn: 1, fail: 0 }, env: {},
  items: [item('儲存空間', '資料磁碟', 'ok', '剩 30 GB'), item('服務', '備份', 'warn', '昨天沒有備份', '到「備份還原」立即備份'), item('儲存空間', '備份磁碟', 'ok', '剩 20 GB')],
  jobs: [{ at: '2026-01-05 03:00', what: '完整備份', ok: true, detail: 'a.tar.gz' }, { at: '2026-01-04 03:00', what: '升級', ok: false, detail: null }],
  install: [['版本', 'v1.2.3'], ['資料目錄', '/var/lib/x', '安裝時決定']], ...more });
const FAIL = { items: [item('服務', '資料庫', 'fail', '損毀', '還原備份')], counts: { ok: 0, warn: 0, fail: 1 } };

const line = (at, label, more = {}) => ({ at, label, ok: true, actor: '王主任', target: 'ann', detail: '內容', ip: '192.0.2.7', ...more });
const AUDIT = (url, more = {}) => {
  const q = Object.fromEntries(url.searchParams), page = +(q.page || 1);
  return { filters: { date_from: q.date_from, date_to: q.date_to }, page, pages: 3, total: 120, per_day: [['2026-01-05', 70], ['2026-01-04', 50]],
    rows: [line('2026-01-05 10:00:01', `第 ${page} 頁`), line('2026-01-05 09:00:00', '登入失敗', { ok: false, actor: null, target: null, detail: null, ip: null }), line('2026-01-04 08:00:00', '登入')],
    actions: [{ code: 'login', label: '登入' }, { code: 'login_fail', label: '登入失敗' }], actors: [{ id: 2, name: '王主任' }], keep: 366, keep_min: 180, keep_max: 3650, earliest: '2025-12-01', ...more };
};

const pack = (name, more = {}) => ({ name, version: '1.0', summary: `${name} 的說明`, direct: true, required: '>=1', mismatch: false, ...more });
const INFO = (more = {}) => ({ generated: '2026-01-05 09:00:00', elapsed: '0.2', hardware: [['CPU', '4 核', '說明']], os: [['核心', '6.1']], runtime: [['Python', '3.12']],
  filesystems: [{ label: '程式', path: '/opt/x', mount: '/', device: '/dev/a', fstype: 'ext4', total: '100 GB', free: '5 GB', used_pct: 95 }, { label: '資料', path: '/var/x', mount: '/', device: '/dev/a', fstype: 'ext4', total: '100 GB', free: '15 GB', used_pct: 85, dup: true }, { label: '', path: '/boot', used_pct: 1 }],
  services: [{ unit: 'tool-table.service', state: 'active', enabled: 'enabled', pid: 12, since: '09:00', memory: '80 MB', restarts: 0, ok: true }, { unit: 'nginx.service', state: 'failed', ok: false }, { unit: 'tool-table-apply.path', state: '未安裝', ok: false }],
  system_packages: [{ name: 'nginx', version: '1.24', summary: 'web', installed: true }, { name: 'python3-venv', version: '未安裝', summary: '', installed: false }], system_packages_total: 800,
  python_packages: [pack('fastapi'), pack('pillow', { mismatch: true, required: '==2.0' }), pack('idna', { direct: false, required: '' })], ...more });

const NEW = [{ version: 'v1.3.0', date: '2026-01-06', type: 'Y', text: '新功能' }, { version: 'v2.0.0', date: '2026-01-07', type: 'X', text: '大改版' }];
const VERSIONS = (more = {}) => ({ current: { version: '1.2.3', commit: 'abc1234' }, counts: { X: 1, Y: 2, Z: 3 }, remote: 'def5678', up_to_date: false, waiting: '', new: NEW, available: true, server: true,
  status: { pending: false, log: '' }, cmd: 'sudo bash upgrade', repo: 'example/repo',
  rows: [{ version: 'v1.2.3', date: '2026-01-05', commit: '（本版）', type: 'Z', text: '修正 <b>不是標籤</b>' }, { version: 'v1.2.2', date: '2026-01-04', commit: '1111111', type: 'X', text: '前一版' }, { version: 'v1.0.0', date: '2026-01-01', commit: '（多個）', type: '—', text: '第一版' }], ...more });

for (const vue of [true, false]) {
  test.describe(vue ? 'Vue' : 'before', () => {
    const quick = vue ? {} : { timeout: 1500 };
    const older = () => onlyVue(vue, 'the page before Vue does not');

    test.describe('系統狀態', () => {
      test('the checks, the maintenance and what was decided at installation', async ({ page }) => {
        await openAdmin(page, vue, '#status', { 'GET /api/system/status': STATUS() });
        const health = card(page, '健康檢查');
        await expect(health.locator('.adm-card-head')).toContainText('2026-01-05 09:00（自動）');
        expect(await texts(health.locator('.adm-card-head .tm-lv'))).toEqual(['正常 2', '注意 1']);                          // no 失敗 0
        expect(await texts(health.locator('tr td:first-child'))).toEqual(['儲存空間', '正常', '正常', '服務', '注意']);      // by group
        await expect(health.locator('.lv-row-warn')).toContainText('→ 到「備份還原」立即備份');
        expect(await texts(card(page, '最近的維護工作').locator('td'))).toEqual(['2026-01-05 03:00', '正常', '完整備份', 'a.tar.gz', '2026-01-04 03:00', '失敗', '升級', '']);
        await expect(card(page, '安裝時決定的項目').locator('tr').nth(1)).toHaveText('資料目錄/var/lib/x安裝時決定');
        await expect(page.locator('.health-bar')).toHaveCount(0);
      });

      test('nothing done yet, and a check that cannot be read', async ({ page }) => {
        const s = await openAdmin(page, vue, '#status', { 'GET /api/system/status': STATUS({ jobs: [], install: null }) });
        await expect(card(page, '最近的維護工作')).toContainText('還沒有維護紀錄');
        s.answers['GET /api/system/status'] = { refuse: '讀不到狀態' };
        await go(page, '#sysinfo');
        await go(page, '#status');
        await expect(page.locator('#stage-body')).toContainText('讀不到狀態');
        await expect(page.locator('#stage-body')).not.toContainText('讀取中…');
      });

      test('checked again now', async ({ page }) => {
        const s = await openAdmin(page, vue, '#status', { 'GET /api/system/status': STATUS(), 'POST /api/system/status/check': { refuse: '檢查服務沒有回應' } });
        const again = page.locator('#stage-actions button');
        await again.click();
        await toast(page, '檢查服務沒有回應');
        await expect(again).toHaveText('立即檢查');
        await expect(again).toBeEnabled();
        const wait = later();
        s.answers['POST /api/system/status/check'] = () => wait.promise;
        await again.click();
        await expect(again).toHaveText('檢查中…');
        await expect(again).toBeDisabled();
        s.answers['GET /api/system/status'] = STATUS({ manual: true, ...FAIL });
        wait.now({ ok: true });
        await expect(page.locator('.toast.error', { hasText: '健康檢查完成：正常 0、注意 0、失敗 1。' })).toBeVisible();
        await expect(card(page, '健康檢查')).toContainText('（手動）');
        await expect(page.locator('.health-bar')).toContainText('健康檢查有 1 個失敗項目');
        await expect(again).toBeEnabled();
      });

      test('the result of a check is said on whatever page is open by then', async ({ page }) => {
        const wait = later();
        const s = await openAdmin(page, vue, '#status', { 'GET /api/system/status': STATUS(), 'POST /api/system/status/check': () => wait.promise, 'GET /api/system/sysinfo': INFO() });
        await page.locator('#stage-actions button').click();
        await go(page, '#sysinfo');
        await expect(card(page, '硬體')).toBeVisible();
        s.answers['GET /api/system/status'] = STATUS(FAIL);
        wait.now({ ok: true });
        await toast(page, '健康檢查完成');
        await expect(page.locator('.health-bar')).toBeVisible();
        await expect(card(page, '硬體')).toBeVisible();
        await expect(page.locator('#stage-actions button')).toHaveCount(1);
      });
    });

    test.describe('稽核紀錄', () => {
      const from = page => page.getByLabel('起日'), to = page => page.getByLabel('迄日'), run = page => page.getByRole('button', { name: '查詢' });
      const rows = page => page.locator('table.audit tbody tr'), csv = page => page.getByRole('link', { name: '匯出 CSV' });
      const last = s => Object.fromEntries(new URLSearchParams(s.asked.at(-1).split('?')[1]));
      const open = (page, more) => openAdmin(page, vue, '#audit', { 'GET /api/system/audit': (_, u) => AUDIT(u, more) });

      test('the last seven days, by day', async ({ page }) => {
        const s = await open(page);
        await expect(rows(page)).toHaveCount(5);
        expect(last(s)).toEqual({ date_from: day(-6), date_to: day(0), page: '1' });
        expect(await texts(page.locator('table.audit .grp'))).toEqual(['2026-01-05（一）', '2026-01-04（日）']);
        expect(await texts(rows(page).nth(1).locator('td'))).toEqual(['10:00:01', '第 1 頁', '王主任', 'ann', '內容', '192.0.2.7']);
        expect(await texts(rows(page).nth(2).locator('td'))).toEqual(['09:00:00', '登入失敗', '—', '', '', '']);
        await expect(rows(page).nth(2)).toHaveClass(/lv-row-fail/);
        await expect(card(page, '共 120 筆')).toBeVisible();
        await expect(page.locator('#stage-body')).toContainText('每天筆數：01-05（70）、01-04（50）');
        await expect(page.locator('#stage-body')).toContainText('第 1 / 3 頁');
        await expect(page.locator('#stage-body')).toContainText('至少 180 天、最多 3650 天。');
        expect(await texts(page.getByLabel('動作').locator('option'))).toEqual(['（全部）', '登入', '登入失敗']);
        expect(await texts(page.getByLabel('操作者').locator('option'))).toEqual(['（全部）', '王主任', '未登入／系統']);
      });

      test('the conditions count when they are sent, not while they are chosen', async ({ page }) => {
        const s = await open(page);
        await expect(rows(page)).toHaveCount(5);
        const was = await csv(page).getAttribute('href');
        await from(page).fill('2026-01-01');
        await to(page).fill('2026-01-31');
        await page.getByLabel('動作').selectOption('login');
        await page.getByLabel('操作者').selectOption('-');
        await page.getByLabel('對象').fill(' ann ');
        await page.getByLabel('內容').fill('備份');
        await page.getByText('只看失敗').click();
        await page.waitForTimeout(200);
        expect(s.asked).toHaveLength(1);
        expect(await csv(page).getAttribute('href')).toBe(was);                              // the file is what the page shows
        await run(page).click();
        await expect.poll(() => s.asked.length).toBe(2);
        const want = { date_from: '2026-01-01', date_to: '2026-01-31', action: 'login', actor: '-', target: 'ann', q: '備份', failed: 'true', page: '1' };
        expect(last(s)).toEqual(want);
        await expect(csv(page)).toHaveAttribute('href', `/api/system/audit.csv?${s.asked[1].split('?')[1]}`);
        await page.getByLabel('內容').fill('還原');
        await page.getByLabel('內容').press('Enter');
        await expect.poll(() => s.asked.length).toBe(3);
        expect(last(s).q).toBe('還原');
        await page.getByRole('button', { name: '清除條件' }).click();
        await expect.poll(() => s.asked.length).toBe(4);
        expect(last(s)).toEqual({ date_from: day(-6), date_to: day(0), page: '1' });
        await expect(page.getByLabel('對象')).toHaveValue('');
        await expect(page.getByLabel('只看失敗')).not.toBeChecked();
      });

      test('other days and pages with one click', async ({ page }) => {
        const s = await open(page), next = page.getByRole('button', { name: '較舊 →' }), back = page.getByRole('button', { name: '← 較新' });
        await expect(rows(page)).toHaveCount(5);
        await expect(back).toHaveCount(0);
        await next.click();
        await expect(rows(page).nth(1)).toContainText('第 2 頁');
        await next.click();
        await expect(rows(page).nth(1)).toContainText('第 3 頁');
        await expect(next).toHaveCount(0);
        await back.click();
        await expect(rows(page).nth(1)).toContainText('第 2 頁');
        await page.getByText('昨天', { exact: true }).click();
        await expect(rows(page).nth(1)).toContainText('第 1 頁');
        expect(last(s)).toEqual({ date_from: day(-1), date_to: day(-1), page: '1' });
        await expect(from(page)).toHaveValue(day(-1));
        await page.getByText('本月', { exact: true }).click();
        await expect.poll(() => last(s).date_from).toBe(day(0).slice(0, 8) + '01');
        await page.getByText('01-04（50）').click();
        await expect.poll(() => last(s).date_from).toBe('2026-01-04');
        expect(last(s).date_to).toBe('2026-01-04');
        expect(new URL(page.url()).hash).toBe('#audit');
      });

      test('nothing found, one day, and an error', async ({ page }) => {
        const s = await open(page, { rows: [], total: 0, pages: 1, per_day: [], earliest: '' });
        await expect(page.locator('table.audit')).toContainText('這個條件沒有稽核紀錄。');
        await expect(page.getByRole('button', { name: '較舊 →' })).toHaveCount(0);
        await expect(page.locator('#stage-body')).toContainText('目前最早一筆是 —');
        await page.getByText('今天', { exact: true }).click();
        await expect(card(page, `${day(0)}：共 0 筆`)).toBeVisible();
        s.answers['GET /api/system/audit'] = { refuse: '最多 366 天' };
        await run(page).click();
        await expect(page.locator('#stage-body')).toContainText('最多 366 天');
        await expect(page.locator('table.audit')).toHaveCount(0);
        await expect(from(page)).toHaveValue(day(0));
      });

      test('how long the log is kept', async ({ page }) => {
        const s = await open(page), days = page.locator('input[type=number]'), save = page.getByRole('button', { name: '儲存' });
        await expect(days).toHaveValue('366');
        await expect(days).toHaveAttribute('min', '180');
        await expect(days).toHaveAttribute('max', '3650');
        s.answers['PUT /api/system/audit/retention'] = { refuse: '至少 180 天' };
        await days.fill('5');
        await save.click();
        await toast(page, '至少 180 天');
        await expect(days).toHaveValue('5');
        s.answers['PUT /api/system/audit/retention'] = b => ({ keep: b.days });
        await days.fill('400');
        await save.click();
        await toast(page, '稽核紀錄保存天數已改為 400 天。');
        await expect(days).toHaveValue('400');
        expect(s.sent.map(x => x[1])).toEqual([{ days: 5 }, { days: 400 }]);
        await expect.poll(() => s.asked.length).toBe(2);                                     // the change is a line of the log
      });

      test('an answer that comes late does not replace a newer one', async ({ page }) => {
        older();
        const s = await open(page), slow = later();
        await expect(rows(page)).toHaveCount(5);
        s.answers['GET /api/system/audit'] = async (_, u) => { if (u.searchParams.get('date_from') === day(-29)) await slow.promise; return AUDIT(u); };
        await page.getByText('近 30 天', { exact: true }).click();
        await page.getByText('今天', { exact: true }).click();
        await expect(card(page, `${day(0)}：共 120 筆`)).toBeVisible();
        const come = page.waitForResponse(r => r.url().includes(`date_from=${day(-29)}`));
        slow.now();
        await come;
        await page.waitForTimeout(200);
        await expect(card(page, `${day(0)}：共 120 筆`)).toBeVisible(quick);
        await expect(from(page)).toHaveValue(day(0), quick);
      });

      test('a date chosen while the page still reads', async ({ page }) => {
        older();
        const slow = later();
        await openAdmin(page, vue, '#audit', { 'GET /api/system/audit': async (_, u) => { await slow.promise; return AUDIT(u); } });
        await from(page).fill('2026-01-01');
        slow.now();
        await expect(rows(page)).toHaveCount(5);
        await expect(from(page)).toHaveValue('2026-01-01', quick);
      });
    });

    test.describe('系統資訊', () => {
      const open = (page, more) => openAdmin(page, vue, '#sysinfo', { 'GET /api/system/sysinfo': INFO(more) });

      test('of a server', async ({ page }) => {
        await open(page);
        await expect(page.locator('#stage-body')).toContainText('讀取時間 2026-01-05 09:00:00（0.2 秒）');
        await expect(card(page, '硬體').locator('tr')).toHaveText('CPU4 核說明');
        const disks = card(page, '檔案系統').locator('tbody tr');
        expect(await texts(disks.nth(1).locator('td'))).toEqual(['資料', '/var/x', '（同上）', '/dev/a', 'ext4', '100 GB', '15 GB', '85%']);
        await expect(disks).toHaveCount(2);                                                  // only those with a purpose
        await expect(disks.nth(0)).toHaveClass(/lv-row-fail/);
        await expect(disks.nth(1)).toHaveClass(/lv-row-warn/);
        const units = card(page, '服務').locator('tbody tr');
        expect(await units.evaluateAll(l => l.map(x => x.className))).toEqual(['', 'lv-row-fail', '']);      // not installed is no failure
        await expect(card(page, '系統套件').getByRole('heading')).toContainText('主機共 800 個套件');
        await expect(card(page, '系統套件').locator('.lv-row-warn')).toContainText('python3-venv');
        const py = card(page, 'Python 套件');
        await expect(py.getByRole('heading')).toHaveText('Python 套件（3，其中直接相依 2）');
        await expect(py.locator('.lv-row-warn')).toContainText('需要 ==2.0');
        await expect(py.getByText('idna', { exact: true })).toBeHidden();
        await py.getByText('其他 1 個（間接相依）').click();
        await expect(py.getByText('idna', { exact: true })).toBeVisible();
        await expect(page.getByRole('link', { name: '下載 JSON' })).toHaveAttribute('href', '/api/system/sysinfo.json');
      });

      test('of a computer without services and packages', async ({ page }) => {
        await open(page, { filesystems: [], services: [], system_packages: null, python_packages: [pack('fastapi')] });
        await expect(card(page, '服務')).toContainText('不是以 systemd 執行');
        await expect(card(page, '檔案系統')).toHaveCount(0);
        await expect(card(page, '系統套件')).toHaveCount(0);
        await expect(page.locator('#stage-body details')).toHaveCount(0);
      });

      test('read again, and an error', async ({ page }) => {
        const s = await open(page), again = page.getByRole('button', { name: '重新讀取' });
        await expect(card(page, '硬體')).toBeVisible();
        s.answers['GET /api/system/sysinfo'] = INFO({ generated: '2026-01-05 09:30:00' });
        await again.click();
        await expect(page.locator('#stage-body')).toContainText('讀取時間 2026-01-05 09:30:00');
        s.answers['GET /api/system/sysinfo'] = { refuse: '讀不到' };
        await again.click();
        await expect(page.locator('#stage-body')).toHaveText(/讀不到/);
        await expect(card(page, '硬體')).toHaveCount(0);
        await expect(page.locator('#stage-actions .btn')).toHaveCount(2);
      });

      test('what is open stays open when it is read again', async ({ page }) => {
        older();
        const s = await open(page);
        await page.getByText('其他 1 個（間接相依）').click();
        s.answers['GET /api/system/sysinfo'] = INFO({ generated: '2026-01-05 09:30:00' });
        await page.getByRole('button', { name: '重新讀取' }).click();
        await expect(page.locator('#stage-body')).toContainText('09:30:00');
        await expect(page.getByText('idna', { exact: true })).toBeVisible(quick);
      });
    });

    test.describe('版本紀錄', () => {
      const open = (page, more, answers = {}) => openAdmin(page, vue, '#versions', { 'GET /api/system/versions': VERSIONS(more), ...answers });
      const up = page => page.locator('.upgrade-card'), button = page => page.getByRole('button', { name: '升級到最新版' });
      const log = page => up(page).locator('details');

      test('this version and all of them', async ({ page }) => {
        await open(page);
        await expect(card(page, '目前版本：v1.2.3').getByRole('heading')).toHaveText('目前版本：v1.2.3 commit abc1234');
        await expect(card(page, '目前版本：v1.2.3').locator('li').nth(2)).toContainText('共 3 次');
        const rows = card(page, '全部版本（3）').locator('tbody tr');
        expect(await texts(rows.nth(0).locator('td'))).toEqual(['v1.2.3目前', '2026-01-05', 'abc1234', 'Z 修正', '修正 <b>不是標籤</b>']);
        await expect(rows.nth(0)).toHaveClass(/current/);
        await expect(rows.nth(1)).toHaveClass(/major/);
        await expect(rows.nth(1).getByRole('link')).toHaveAttribute('href', 'https://github.com/example/repo/commit/1111111');
        await expect(rows.nth(2)).toContainText('（多個）');
        await expect(rows.nth(2)).toContainText('— 初版');
        await expect(rows.nth(2).getByRole('link')).toHaveCount(0);
      });

      test('what can be upgraded to', async ({ page }) => {
        const s = await open(page);
        const see = async more => { s.answers['GET /api/system/versions'] = VERSIONS(more); await go(page, '#sysinfo'); await expect(card(page, '全部版本')).toHaveCount(0); await go(page, '#versions'); await expect(card(page, '全部版本')).toBeVisible(); return up(page); };
        await expect(up(page)).toContainText('GitHub 上有新版 def5678，共 2 個版本：');
        expect(await texts(up(page).locator('li'))).toEqual(['v1.3.0 Y 功能 2026-01-06新功能', 'v2.0.0 X 核心架構 2026-01-07大改版']);
        await expect(button(page)).toBeEnabled();
        await expect(await see({ new: [] })).toContainText('（這次的更新沒有新的版本號，例如只改文件）');
        await expect(await see({ new: null })).toContainText('（無法讀取新版的版本紀錄）');
        await expect(await see({ available: false })).toContainText('主機尚未安裝升級服務，這次請在主機執行：sudo bash upgrade');
        await expect(button(page)).toHaveCount(0);
        await expect(await see({ up_to_date: true, new: [] })).toContainText('已是最新版 GitHub def5678');
        await expect(button(page)).toHaveCount(0);
        await expect(await see({ remote: '', waiting: '' })).toContainText('無法連線到 GitHub 檢查新版');
        const waits = await see({ remote: '', waiting: 'fff0000' });
        await expect(waits).toContainText('還在測試或沒有通過自動測試，通過後才能升級：fff0000');
        await expect(waits).not.toContainText('無法連線到 GitHub');
        const copy = await see({ server: false });
        await expect(copy).toContainText('單機版不在這裡升級');
        await expect(copy.getByRole('button')).toHaveCount(0);
      });

      test('looked for again, no list, an error', async ({ page }) => {
        const s = await open(page);
        s.answers['GET /api/system/versions'] = VERSIONS({ up_to_date: true, rows: [] });
        await page.getByRole('button', { name: '重新檢查' }).click();
        await expect(up(page)).toContainText('已是最新版');
        expect(s.asked.at(-1)).toBe('/api/system/versions?refresh=1');
        await expect(card(page, '全部版本（0）')).toContainText('找不到 CHANGELOG.md。');
        s.answers['GET /api/system/versions'] = { refuse: '讀不到版本' };
        await page.getByRole('button', { name: '重新檢查' }).click();
        await expect(page.locator('#stage-body')).toHaveText(/讀不到版本/);
      });

      /** The page while the server upgrades: every step is what the server says from then on, three seconds later. */
      const upgrading = async (page, more, answers) => {
        await page.clock.install();
        let loads = 0;
        page.on('load', () => { loads++; });
        const s = await open(page, more, { 'POST /api/system/upgrade': { ok: true }, 'GET /api/system/upgrade/status': { refuse: '還沒' }, ...answers });
        const step = async answer => {
          const n = s.asked.filter(x => x.endsWith('/upgrade/status')).length;
          s.answers['GET /api/system/upgrade/status'] = answer;
          await page.clock.runFor(3000);
          await expect.poll(() => s.asked.filter(x => x.endsWith('/upgrade/status')).length).toBeGreaterThan(n);
        };
        return { s, step, loads: () => loads };
      };
      const RUN = (text, more) => ({ pending: false, state: 'running', at: '09:00', log: text, running_version: '1.2.3', ...more });

      test('an upgrade, until the page loads itself again', async ({ page }) => {
        const { s, step, loads } = await upgrading(page);
        await expect(up(page).locator('.upgrade-progress')).toBeHidden();
        await button(page).click();
        const ask = page.getByRole('dialog');
        await expect(ask).toContainText('升級到 GitHub 上的最新版？');
        await ask.getByRole('button', { name: '取消' }).click();
        expect(s.sent).toEqual([]);
        await button(page).click();
        await ask.getByRole('button', { name: '升級' }).click();
        await toast(page, '已開始升級');
        await expect(up(page)).toContainText('已送出升級要求，等待主機開始…');
        await expect(button(page)).toBeDisabled();
        await step(RUN('備份…'));
        await expect(up(page)).toContainText('升級中（09:00 開始）…');
        await expect(log(page).locator('pre')).toHaveText('備份…');
        await expect(log(page).locator('pre')).toBeVisible();
        await step({ refuse: '502' });
        await expect(up(page)).toContainText('服務重新啟動中…');
        await step(RUN('備份…\n完成', { state: 'done', from: '1.2.3', to: '1.3.0', running_version: '1.3.0' }));
        await toast(page, '升級完成，重新載入…');
        expect(loads()).toBe(1);
        s.answers['GET /api/system/versions'] = VERSIONS({ current: { version: '1.3.0', commit: 'def5678' }, up_to_date: true, status: { state: 'done', at: '09:02', from: '1.2.3', to: '1.3.0', log: 'x' } });
        await page.clock.runFor(1600);
        await expect(up(page)).toContainText('上次升級：09:02 完成，v1.2.3 → v1.3.0');
        await expect(log(page).locator('pre')).toBeHidden();
        await page.clock.runFor(9000);
        expect(loads()).toBe(2);
        expect(s.sent).toEqual([['POST /api/system/upgrade', null]]);
      });

      test('an upgrade that is refused, and one that fails', async ({ page }) => {
        const { s, step, loads } = await upgrading(page, {}, { 'POST /api/system/upgrade': { refuse: '已經在升級' } });
        const start = async () => { await button(page).click(); await page.getByRole('dialog').getByRole('button', { name: '升級' }).click(); };
        await start();
        await toast(page, '已經在升級');
        await expect(button(page)).toBeEnabled();
        s.answers['POST /api/system/upgrade'] = { ok: true };
        await start();
        await step(RUN('git 失敗', { state: 'error' }));
        await expect(up(page)).toContainText('上次升級失敗（09:00），請看下方記錄');
        await expect(log(page).locator('pre')).toBeVisible();
        await expect(button(page)).toBeEnabled();
        await page.clock.runFor(9000);
        expect(loads()).toBe(1);
      });

      test('opened while an upgrade runs, and left', async ({ page }) => {
        const { s, step } = await upgrading(page, { status: { state: 'running', at: '08:59', log: '…' } });
        await expect(up(page)).toContainText('升級中（08:59 開始）…');
        await expect(button(page)).toBeDisabled();
        await step(RUN('備份…'));
        await go(page, '#sysinfo');
        await expect(up(page)).toHaveCount(0);
        await page.clock.runFor(4000);
        await page.waitForTimeout(200);                                                      // the question on its way when the page was left
        const n = s.asked.filter(x => x.endsWith('/upgrade/status')).length;
        await page.clock.runFor(12000);
        await page.waitForTimeout(200);
        expect(s.asked.filter(x => x.endsWith('/upgrade/status'))).toHaveLength(n);
      });

      test('left, or looked at again, before the server has taken the upgrade', async ({ page }) => {
        const wait = later(), more = later();
        const { s, loads } = await upgrading(page, {}, { 'POST /api/system/upgrade': () => wait.promise, 'GET /api/system/upgrade/status': RUN('完成', { state: 'done', from: '1.2.3', to: '1.3.0', running_version: '1.3.0' }) });
        const start = async () => { await button(page).click(); await page.getByRole('dialog').getByRole('button', { name: '升級' }).click(); await expect.poll(() => s.sent.length).toBeGreaterThan(0); };
        const asked = () => s.asked.filter(x => x.endsWith('/upgrade/status')).length;
        await start();
        await go(page, '#sysinfo');
        await expect(up(page)).toHaveCount(0);
        wait.now({ ok: true });
        await toast(page, '已開始升級');
        for (let i = 0; i < 3; i++) { await page.clock.runFor(3000); await page.waitForTimeout(100); }
        expect([asked(), loads()]).toEqual([0, 1]);                                          // the page that is open now is not loaded again
        s.sent.length = 0;
        s.answers['POST /api/system/upgrade'] = () => more.promise;
        await go(page, '#versions');
        await start();
        await page.getByRole('button', { name: '重新檢查' }).click();
        await expect(button(page)).toBeEnabled();
        s.answers['GET /api/system/versions'] = VERSIONS({ status: { state: 'running', at: '09:05', log: '…' } });
        more.now({ ok: true });
        await page.waitForTimeout(200);
        await expect(card(page, '全部版本')).toBeVisible();
        if (vue) await expect(up(page)).toContainText('升級中（09:05 開始）…');
      });

      test('the log stays closed when it was closed', async ({ page }) => {
        older();
        const { step } = await upgrading(page, { status: { state: 'running', at: '08:59', log: '…' } });
        await log(page).locator('summary').click();
        await expect(log(page).locator('pre')).toBeHidden();
        await step(RUN('更多'));
        await page.waitForTimeout(200);
        await expect(log(page).locator('pre')).toBeHidden(quick);
      });

      test('asked once every three seconds, also after looking again', async ({ page }) => {
        older();
        const { s } = await upgrading(page, { status: { state: 'running', at: '08:59', log: '…' } }, { 'GET /api/system/upgrade/status': RUN('…') });
        const again = page.getByRole('button', { name: '重新檢查' }), asked = what => s.asked.filter(x => x.endsWith(what)).length;
        await again.click();
        await expect.poll(() => asked('?refresh=1')).toBe(1);
        await expect(up(page)).toBeVisible();
        await page.clock.runFor(3100);
        await page.waitForTimeout(150);
        const n = asked('/upgrade/status');
        for (let i = 0; i < 3; i++) { await page.clock.runFor(3000); await page.waitForTimeout(150); }
        expect(asked('/upgrade/status') - n).toBeLessThanOrEqual(3);
      });
    });

    test('at the width of a phone, in English, and with what the real server says', async ({ page }) => {
      const answers = { 'GET /api/system/status': STATUS(), 'GET /api/system/audit': (_, u) => AUDIT(u), 'GET /api/system/sysinfo': INFO(), 'GET /api/system/versions': VERSIONS() };
      const heads = { status: 'System status', audit: 'Audit log', sysinfo: 'System info', versions: 'Versions' };
      for (const [width, lang, a] of [[390, 'zh-TW', answers], [1440, 'en', answers], [390, 'en', {}], [1440, 'zh-TW', {}]]) {
        await page.unrouteAll({ behavior: 'ignoreErrors' });
        await page.goto('about:blank');
        await page.setViewportSize({ width, height: 850 });
        await openAdmin(page, vue, '#status', a, { lang });
        for (const id of ['status', 'audit', 'sysinfo', 'versions']) {
          await go(page, '#' + id);
          await expect(page.locator(`.rail-item.active[data-panel=${id}]`)).toBeAttached();
          await expect(page.locator('#stage-body table').first()).toBeAttached();
          if (lang === 'en') await expect(page.locator('h1')).toHaveText(heads[id]);
          await fits(page);
        }
      }
    });
  });
}
