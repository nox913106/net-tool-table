/* 公開進度看板 (/dashboard): no sign-in, counts only, made for a screen on the wall. */
const { test, expect, bothVersions, onlyVue, fits } = require('./app');

test.use({ who: null });

const SHOWN = ['overdue', 'planning', 'new', 'ongoing', 'pending', 'onhold', 'complete', 'canceled'];
const counts = c => Object.fromEntries(SHOWN.map(s => [s, c[s] || 0]));
const due = (overdue = 0, today = 0, soon = 0, week = 0) => ({ overdue, today, soon, week });
const sum = c => Object.values(c).reduce((a, b) => a + b, 0);
const person = (id, name, c, d = due(), active = true) => ({ id, name, counts: counts(c), total: sum(c), active, due: d });
function dept(department, people, trend = null) {
  const totals = Object.fromEntries(SHOWN.map(s => [s, people.reduce((a, p) => a + p.counts[s], 0)]));
  return { department, label: department, people, totals, total: sum(totals), due: Object.fromEntries(Object.keys(due()).map(k => [k, people.reduce((a, p) => a + p.due[k], 0)])), trend };
}
const rising = Object.fromEntries(SHOWN.map(s => [s, [null, 1, 2, ['new', 'pending', 'complete'].includes(s) ? 5 : 3, 3]]));

/** What the server answers, with two departments and two projects. */
function answer(change = {}) {
  const departments = change.departments || [
    dept('測試一部', [person(1, '測試甲', { ongoing: 3, overdue: 1 }, due(1, 0, 2)), person(2, '測試乙', { complete: 4 }), person(null, '未指派', { new: 2 })], rising),
    dept('測試二部', [person(3, '測試丙', { ongoing: 1, pending: 1 }, due(0, 1)), person(4, '測試丁', { onhold: 1 }, due(), false)]),
  ];
  const projects = [
    { id: 71, label: '專案 A', pct: 40, slip: 3, problems: 2, open: 6, due: '2027-03-05', next: '試車', next_due: '2027-01-09', depts: ['測試一部'] },
    { id: 72, label: '專案 B', pct: 100, slip: 0, problems: 0, open: 0, due: null, next: null, next_due: null, depts: ['測試一部', '測試二部'] },
  ];
  return {
    title: 'IPMS', statuses: SHOWN, today: '2026-12-28', departments,
    totals: Object.fromEntries(SHOWN.map(s => [s, departments.reduce((a, d) => a + d.totals[s], 0)])),
    due: Object.fromEntries(Object.keys(due()).map(k => [k, departments.reduce((a, d) => a + d.due[k], 0)])),
    trend: { weeks: [], all: rising }, scope: 'all', unit: 'card', projects, project_mode: 'anon',
    scopes: [{ key: 'all' }, { key: 'ops' }, { key: 'project:71', label: '專案 A' }, { key: 'project:72', label: '專案 B' }],
    load: { week0: '2026-12-28', limit: 40, people: [{ id: 1, name: '測試甲', dept: '測試一部', hours: [44, 10.5, 0, 0, 35, 0], over: true }, { id: 3, name: '測試丙', dept: '測試二部', hours: [8, 0, 0, 0, 0, 0], over: false }] },
    health: [{ group: '儲存空間', level: 'ok' }, { group: '備份', level: 'warn' }], rotate_seconds: 20, version: 'v1', ...change,
  };
}

/** The page, with what the server answers in s.now (null: the page was closed by an administrator, 'gone': no server). s.asked: the scopes it asked for. */
async function openWall(page, { at = '', now = answer(), clock = false, empty = false } = {}) {
  const s = { now, asked: [] };
  await page.route('**/api/public/dashboard*', async route => {
    const scope = new URL(route.request().url()).searchParams.get('scope');
    s.asked.push(scope);
    if (s.now === 'gone') return route.abort();
    if (!s.now) return route.fulfill({ status: 404, json: { detail: '公開看板已關閉' } });
    const d = typeof s.now === 'function' ? s.now(scope) : s.now;
    return route.fulfill({ json: { ...d, scope: d.scopes.some(o => o.key === scope) ? scope : 'all' } });
  });
  if (clock) await page.clock.install();
  await page.goto('/dashboard' + at);
  if (!empty) await expect(page.locator('.dash-total').first()).toBeVisible();
  await expect(page.locator('#front > .vue-page'), 'made with Vue').toHaveCount(await page.evaluate(() => TTProfile.vuePages) ? 1 : 0);
  s.next = () => (clock ? page.clock.runFor(15000) : page.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))));       // it asks again
  return s;
}
const search = page => decodeURIComponent(new URL(page.url()).search);
const tile = (page, name) => page.locator('.dash-total', { hasText: name });
const deptCard = (page, name) => page.locator('.dash-dept', { hasText: name }).filter({ has: page.locator('h2', { hasText: name }) });

bothVersions(vue => {
  test('the overview: totals, what is due, projects, departments, load and system state', async ({ page }) => {
    await openWall(page);
    await expect(page.locator('#dash-title')).toHaveText('IPMS · 任務進度');
    await expect(page).toHaveTitle('任務進度 · IPMS');
    await expect(page.locator('.dash-total')).toHaveCount(8);
    await expect(tile(page, '進行中').locator('.dash-total-n')).toHaveText('4');
    await expect(tile(page, '進行中').locator('svg.dash-spark')).toHaveCount(1);
    await expect(tile(page, '新建').locator('.dash-delta')).toHaveText('▼ 比上週 -2');
    await expect(tile(page, '過期未結案').locator('.dash-delta')).toHaveText('與上週持平');
    await expect(tile(page, '待確認').locator('.dash-delta')).toHaveClass(/good/);
    await expect(tile(page, '完成').locator('.dash-delta')).toHaveClass(/bad/);
    await expect(page.locator('.dash-due .dash-due-big strong')).toHaveText(['1', '1', '2', '0']);
    await expect(page.locator('.dash-due .dash-due-row')).toHaveCount(2);
    await expect(page.locator('.dash-project').first()).toContainText('專案 A');
    await expect(page.locator('.dash-project').first().locator('.dash-chip')).toHaveText(['落後 3 天', '2 項問題']);
    await expect(page.locator('.dash-project').first().locator('.dash-project-meta')).toHaveText('下個里程碑 1/9 · 試車預計完成 3/56 項未完成測試一部');
    await expect(page.locator('.dash-project').nth(1).locator('.dash-project-meta')).toHaveText('0 項未完成測試一部、測試二部');
    await expect(page.locator('.dash-proj header')).toContainText('專案名稱已隱藏');
    await expect(page.locator('.dash-dept')).toHaveCount(2);
    await expect(deptCard(page, '測試一部').locator('.badge')).toHaveText('3 人 · 10 張');
    await expect(deptCard(page, '測試一部').locator('.dash-person').first()).toContainText('逾期 1');
    await expect(deptCard(page, '測試二部').locator('.dash-person.is-off')).toHaveCount(1);
    await expect(page.locator('.dash-heat-table tbody tr')).toHaveCount(2);
    await expect(page.locator('.dash-heat-table tbody tr').first().locator('td')).toHaveText(['44', '10.5', '', '', '35', '']);
    await expect(page.locator('.dash-heat-table tbody tr').first().locator('td').first()).toHaveClass(/l4/);
    await expect(page.locator('.dash-heat-table th').nth(2)).toHaveText('1/4');
    await expect(page.locator('.dash-light')).toHaveText(['儲存空間正常', '備份注意']);
    await expect(page.locator('#dash-time')).toHaveText(/^更新於 \d\d:\d\d:\d\d$/);
    await expect(page.locator('#dash-clock')).toHaveText(/^\d\d:\d\d$/);
    await expect(tile(page, '進行中').locator('a')).toHaveAttribute('href', '/login?next=' + encodeURIComponent('/#/board?status=ongoing'));
  });

  test('a status, a department and a project narrow the page, and the address keeps it', async ({ page }) => {
    const s = await openWall(page);
    await tile(page, '進行中').click();
    await expect(tile(page, '進行中')).toHaveClass(/is-pick/);
    expect(search(page)).toBe('?status=ongoing');
    await expect(deptCard(page, '測試一部').locator('.dash-person')).toHaveCount(1);
    await expect(deptCard(page, '測試一部').locator('.dash-legend')).toHaveText('只看「進行中」 ✕');
    await deptCard(page, '測試一部').locator('.dash-legend button').click();
    expect(search(page)).toBe('');
    await expect(deptCard(page, '測試一部').locator('.dash-person')).toHaveCount(3);

    await deptCard(page, '測試二部').getByRole('button', { name: '測試二部', exact: true }).click();
    await expect(page.locator('#dash-title')).toHaveText('IPMS · 測試二部');
    expect(search(page)).toBe('?dept=測試二部');
    await expect(page.locator('.dash-dept')).toHaveCount(1);
    await expect(page.locator('.dash-dept.is-wide')).toHaveCount(1);
    await expect(tile(page, '進行中').locator('.dash-total-n')).toHaveText('1');
    await expect(page.locator('.dash-project')).toHaveCount(1);
    await expect(page.locator('.dash-heat-table tbody tr')).toHaveCount(1);
    await expect(page.locator('.dash-dept-sel')).toHaveValue('測試二部');
    await expect(page.locator('.dash-dept-sel')).toHaveClass(/is-locked/);
    await page.locator('.dash-dept-sel').selectOption('測試一部');
    await expect(page.locator('#dash-title')).toHaveText('IPMS · 測試一部');
    await page.locator('.dash-seg').getByRole('button', { name: '總覽' }).click();
    await expect(page.locator('.dash-dept')).toHaveCount(2);
    expect(search(page)).toBe('');

    await page.locator('.dash-project').first().getByRole('button', { name: '專案 A' }).click();
    await expect(page.locator('#dash-sub')).toHaveText('專案「專案 A」：最下層的工作項目與歸屬這個專案的卡片');
    expect(search(page)).toBe('?scope=project:71');
    expect(s.asked.at(-1)).toBe('project:71');
    await expect(page.locator('.dash-project.is-pick')).toHaveCount(1);
    await expect(tile(page, '進行中').locator('a')).toHaveAttribute('href', /kind%3Dall$/);
    await page.locator('.dash-scope-sel').selectOption('ops');
    await expect(page.locator('#dash-sub')).toContainText('一般維運卡片');
    expect(search(page)).toBe('?scope=ops');
  });

  test('opened at an address with all of it, on the wall', async ({ page }) => {
    await openWall(page, { at: '?dept=' + encodeURIComponent('測試一部') + '&status=overdue&scope=ops&tv=1&sec=5' });
    await expect(page.locator('html')).toHaveClass(/dash-tv/);
    await expect(page.locator('#dash-title')).toHaveText('IPMS · 測試一部');
    await expect(tile(page, '過期未結案')).toHaveClass(/is-pick/);
    await expect(page.locator('.dash-person')).toHaveCount(1);
    await expect(page.locator('.dash-lock')).toHaveCount(0);
    await tile(page, '過期未結案').click();
    expect(search(page)).toBe('?dept=測試一部&sec=5&scope=ops&tv=1');
  });

  test('a status that does not exist in the address is as none', async ({ page }) => {
    await openWall(page, { at: '?status=nothing' });
    await expect(page.locator('.dash-dept')).toHaveCount(2);
    await expect(deptCard(page, '測試一部').locator('.dash-person')).toHaveCount(3);
    await expect(page.locator('.dash-total.is-pick')).toHaveCount(0);
  });

  test('a department without anything, and a project that is gone', async ({ page }) => {
    await openWall(page, { at: '?dept=' + encodeURIComponent('不在的部門') + '&scope=project:9', empty: true });
    await expect(page.locator('#dash-main')).toHaveText('「不在的部門」目前沒有任何卡片');
    expect(search(page)).toBe('?dept=不在的部門');                       // the server answered with everything: the project is no more
  });

  test('the summary of a person', async ({ page }) => {
    await openWall(page);
    await deptCard(page, '測試一部').getByRole('button', { name: '測試甲' }).click();
    const box = page.getByRole('dialog', { name: '測試甲' });
    await expect(box.locator('h2')).toHaveText('測試甲');
    await expect(box.locator('.dash-drawer-row')).toHaveText(['過期未結案1', '進行中3']);
    await expect(box.locator('.dash-due-big strong')).toHaveText(['1', '0', '2', '0']);
    await expect(box.locator('.dash-drawer-weeks .dash-heat')).toHaveCount(6);
    await expect(box.getByRole('link', { name: '在看板查看他的卡片' })).toHaveAttribute('href', '/login?next=' + encodeURIComponent('/#/board?user=1'));
    await expect(box).toContainText('需要登入，依看板權限顯示');
    await page.keyboard.press('Escape');
    await expect(box).toHaveCount(0);
    await page.locator('.dash-heat-table').getByRole('button', { name: '測試丙' }).click();
    const other = page.getByRole('dialog', { name: '測試丙' });
    await other.getByRole('button', { name: '關閉面板' }).click();
    await expect(other).toHaveCount(0);
    await page.locator('.dash-heat-table').getByRole('button', { name: '測試丙' }).click();
    await page.mouse.click(5, 5);                                          // beside it
    await expect(other).toHaveCount(0);
    await page.locator('.dash-heat-table').getByRole('button', { name: '測試丙' }).click();
    await other.getByRole('button', { name: '測試二部' }).click();
    await expect(other).toHaveCount(0);
    await expect(page.locator('#dash-title')).toHaveText('IPMS · 測試二部');
    await expect(page.locator('.dash-person', { hasText: '測試丁' }).locator('button')).toHaveCount(1);
  });

  test('in turn: every page for so many seconds, by hand, and stopped', async ({ page }) => {
    await openWall(page, { at: '?rotate=1&sec=10', clock: true });
    const title = page.locator('#dash-title'), left = page.locator('.dash-rotor-left');
    await expect(title).toHaveText('IPMS · 任務進度');
    await expect(page.locator('.dash-rotor-dot')).toHaveText(['總覽', '測試一部', '測試二部']);
    await expect(left).toContainText('秒後：測試一部');
    await page.clock.runFor(10500);
    await expect(title).toHaveText('IPMS · 測試一部');
    await expect(page.locator('.dash-rotor-dot.on')).toHaveText('測試一部');
    await page.clock.runFor(10500);
    await expect(title).toHaveText('IPMS · 測試二部');
    await page.keyboard.press('ArrowRight');
    await expect(title).toHaveText('IPMS · 任務進度');                       // round again
    await page.keyboard.press('ArrowLeft');
    await expect(title).toHaveText('IPMS · 測試二部');
    await page.keyboard.press(' ');
    await expect(left).toHaveText('已暫停');
    await page.clock.runFor(30000);
    await expect(title).toHaveText('IPMS · 測試二部');
    await page.locator('.dash-rotor').getByTitle('繼續輪播').click();
    await expect(left).toContainText('秒後：總覽');
    await page.locator('.dash-rotor-dot', { hasText: '測試一部' }).click();
    await expect(title).toHaveText('IPMS · 測試一部');
    expect(search(page)).toBe('?rotate=1&sec=10');
    await page.locator('.dash-seg').getByRole('button', { name: '總覽' }).click();
    await expect(page.locator('.dash-rotor')).toBeHidden();
    await page.clock.runFor(30000);
    await expect(title).toHaveText('IPMS · 任務進度');
  });

  test('in turn: a slow press on a button counts, and the keys belong to what has the focus', async ({ page }) => {
    await openWall(page, { at: '?rotate=1&sec=600' });
    const title = page.locator('#dash-title'), left = page.locator('.dash-rotor-left');
    await page.locator('.dash-rotor').getByTitle('下一個').click({ delay: 700 });
    await expect(title, 'the button held for 0.7 s').toHaveText('IPMS · 測試一部');
    await tile(page, '進行中').focus();
    await page.keyboard.press(' ');
    await expect(tile(page, '進行中')).toHaveClass(/is-pick/);
    await expect(left, 'the space bar was for the total').toContainText('秒後');
    await page.locator('.dash-rotor').getByTitle('暫停').focus();
    await page.waitForTimeout(600);
    await expect(page.locator('.dash-rotor').getByTitle('暫停'), 'still where the keyboard is').toBeFocused();
    await page.keyboard.press(' ');
    await expect(left).toHaveText('已暫停');
  });

  test('new numbers arrive, a server that is away, and back', async ({ page }) => {
    const s = await openWall(page);
    await page.evaluate(() => { document.querySelector('.dash-dept').mark = 1; });
    await s.next();
    await expect.poll(() => s.asked.length).toBeGreaterThan(1);
    expect(await page.evaluate(() => document.querySelector('.dash-dept').mark), 'nothing new: the page stays as it is').toBe(1);
    s.now = answer({ version: 'v2', departments: [dept('測試一部', [person(1, '測試甲', { ongoing: 9 })]), dept('測試三部', [person(8, '測試戊', { new: 1 })])] });
    await s.next();
    await expect(tile(page, '進行中').locator('.dash-total-n')).toHaveText('9');
    await expect(page.locator('.dash-dept-sel option')).toHaveText(['鎖定部門…', '測試一部', '測試三部']);
    s.now = 'gone';
    await s.next();
    await expect(page.locator('#dash-live')).toHaveClass(/is-error/);
    await expect(page.locator('#dash-time')).toHaveText('連線中斷，稍後重試');
    await expect(tile(page, '進行中').locator('.dash-total-n'), 'the last numbers stay').toHaveText('9');
    s.now = answer({ version: 'v3' });
    await s.next();
    await expect(page.locator('#dash-live')).not.toHaveClass(/is-error/);
    await expect(tile(page, '進行中').locator('.dash-total-n')).toHaveText('4');
  });

  test('closed by an administrator: nothing is shown any more, also in turn, and it comes back by itself', async ({ page }) => {
    const s = await openWall(page, { at: '?rotate=1&sec=5', clock: true });
    s.now = null;
    await s.next();
    await expect(page.locator('#dash-main')).toContainText('公開進度看板已被管理員關閉');
    await expect(page.locator('#dash-time')).toHaveText('公開看板已關閉');
    await page.clock.runFor(12000);
    await expect(page.locator('.dash-total'), 'the next page of the round does not bring the numbers back').toHaveCount(0);
    await expect(page.locator('#dash-main')).toContainText('公開進度看板已被管理員關閉');
    s.now = answer();                                                      // the same numbers as before
    await s.next();
    await expect(page.locator('.dash-total')).toHaveCount(8);
    await expect(page.locator('.dash-rotor')).toBeVisible();
  });

  test('what somebody is doing stays when new numbers arrive', async ({ page }) => {
    onlyVue(vue, 'the page is drawn again');
    const s = await openWall(page);
    await deptCard(page, '測試一部').getByRole('button', { name: '測試甲' }).focus();
    await page.evaluate(() => { document.querySelector('.dash-dept-sel').mark = 1; });
    s.now = answer({ version: 'v2', departments: [dept('測試一部', [person(1, '測試甲', { ongoing: 9 })])] });
    await s.next();
    await expect(tile(page, '進行中').locator('.dash-total-n')).toHaveText('9');
    await expect(deptCard(page, '測試一部').getByRole('button', { name: '測試甲' })).toBeFocused();
    expect(await page.evaluate(() => document.querySelector('.dash-dept-sel').mark), 'a list that is open stays open').toBe(1);
    await page.keyboard.press('Enter');
    const box = page.getByRole('dialog', { name: '測試甲' });
    await expect(box.locator('.dash-drawer-row')).toHaveText(['進行中9']);
    s.now = answer({ version: 'v3' });
    await s.next();
    await expect(box.locator('.dash-drawer-row'), 'the summary too').toHaveText(['過期未結案1', '進行中3']);
  });

  test('the wall button, the theme, and the page of this server without an account', async ({ page }) => {
    await page.goto('/dashboard');
    await expect(page.locator('.dash-total')).toHaveCount(8);                 // the real answer of the test server
    await expect(page.locator('#dash-login')).toBeVisible();
    await expect(page.locator('#dash-login')).toHaveAttribute('href', '/');
    const was = await page.locator('html').getAttribute('data-theme');
    for (let i = 0; i < 3 && await page.locator('html').getAttribute('data-theme') === was; i++) await page.locator('#theme-btn').click();
    expect(await page.locator('html').getAttribute('data-theme')).not.toBe(was);
    await page.locator('#tv-btn').click();
    await expect(page.locator('html')).toHaveClass(/dash-tv/);
    expect(search(page)).toBe('?tv=1');
    await page.locator('#tv-btn').click();
    await expect(page.locator('html')).not.toHaveClass(/dash-tv/);
  });

  for (const [width, height] of [[1440, 900], [390, 844]]) {
    test(`fits a screen ${width} wide`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await openWall(page, { at: '?rotate=1' });
      await fits(page);
      await page.locator('.dash-heat-table').getByRole('button', { name: '測試甲' }).click();
      await expect(page.getByRole('dialog', { name: '測試甲' })).toBeVisible();
      await fits(page);
    });
  }
});
