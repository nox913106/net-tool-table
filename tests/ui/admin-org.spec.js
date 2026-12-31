/* 後台 組織架構: the same tests for the page made with Vue and for the one before it. People and departments are moved with the
   real mouse: a drag that the browser gives up on is only seen that way. */
const { test, expect, fits, onlyVue } = require('./app');
const { openAdmin, go, later, toast } = require('./admin');

test.use({ viewport: { width: 1440, height: 1400 } });      // the strip under the chart is in sight in every font: the mouse does not get to what is below the window

const button = (within, name) => within.getByRole('button', { name, exact: true });
const dialog = page => page.getByRole('dialog');
const row = (page, name) => page.locator('.org-row', { has: page.locator('.org-uname', { hasText: new RegExp(`^${name}$`) }) });
const node = (page, name) => page.locator('.org-node', { has: page.locator(':scope > .org-row .org-uname', { hasText: new RegExp(`^${name}$`) }) });
const inUnit = (page, unit, name) => node(page, unit).locator('> .org-people .org-person', { hasText: name });
const loose = page => page.locator('.org-loose'), pane = page => page.locator('.org-detail'), root = page => page.locator('.org-root-drop');
const block = (page, title) => pane(page).locator('.org-block', { has: page.locator('h4', { hasText: title }) });
const units = page => page.locator('.org-uname').allTextContents();

const person = (id, name, unit_id = null, more = {}) => ({ id, username: 'u' + id, name, active: true, unit_id, unit_source: 'manual', ad_department: null, manager_id: null, manager_source: null, role: 'user', ...more });
const unit = (id, name, parent_id, sort_order, more = {}) => ({ id, name, parent_id, sort_order, head_id: null, working_head: null, label: name, path: name, ...more });
const member = (unit_id, user_id, role, more = {}) => ({ unit_id, user_id, role, date_from: null, date_to: null, now: true, ...more });
const CHART = (more = {}) => ({ today: '2026-06-15',
  units: [unit(1, '總處', null, 0, { head_id: 1, working_head: 1 }), unit(4, '業務', 1, 1, { path: '總處 / 業務', working_head: 4 }), unit(2, '資訊', 1, 0, { path: '總處 / 資訊', head_id: 2 }),
    unit(3, '網路', 2, 0, { path: '總處 / 資訊 / 網路' }), unit(5, '工廠', null, 1)],
  members: [member(4, 4, 'acting', { date_from: '2026-06-01', date_to: '2026-06-30' }), member(4, 5, 'concurrent', { date_to: '2026-01-31', now: false }), member(2, 4, 'concurrent')],
  people: [person(1, '王一', 1), person(2, '李二', 2, { active: false, manager_id: 1, manager_source: 'org' }), person(3, '張三', 3, { manager_id: 1, manager_source: 'manual' }), person(4, '陳四', 4, { manager_id: 1, manager_source: 'org' }),
    person(5, '林五', 3, { unit_source: 'ad', ad_department: '網管', manager_id: 1, manager_source: 'ad' }), person(6, '吳六', null, { ad_department: '倉庫' }), person(7, '周七')], ...more });
/** The chart with some units or people changed: change(CHART(), { units: { 2: { name } } }) */
const change = (c, { units: u = {}, people: p = {}, members } = {}) => ({ ...c, units: c.units.map(x => ({ ...x, ...u[x.id] })), people: c.people.map(x => ({ ...x, ...p[x.id] })), members: members || c.members });
const SYNC = { available: true, with_password: false, every_minutes: 60, open_minutes: 15, age: 0, last: null };

/** Drags with the mouse: the pointer goes to the name in a row (so not over its 主管), at `y` of the height of `to`. */
async function lift(page, from) {
  await from.hover();
  await page.mouse.down();
  const b = await from.boundingBox();
  await page.mouse.move(b.x + b.width / 2 + 6, b.y + b.height / 2 + 3, { steps: 3 });       // from here on it is a drag
}
async function over(page, to, { y = .5, name = true } = {}) {
  await to.waitFor();
  const b = await to.boundingBox(), x = name && await to.locator('.org-uname').count() ? await to.locator('.org-uname').first().boundingBox() : b;
  for (const d of [2, 0]) await page.mouse.move(x.x + x.width / 2 + d, b.y + b.height * y, { steps: 3 });
}
async function drag(page, from, to, { ctrl, ...where } = {}) {
  await lift(page, from);
  if (ctrl) await page.keyboard.down('Control');
  await over(page, to, where);
  await page.mouse.up();
  if (ctrl) await page.keyboard.up('Control');
}

for (const vue of [true, false]) {
  test.describe(vue ? 'Vue' : 'before', () => {
    const quick = vue ? {} : { timeout: 1500 };
    const older = () => onlyVue(vue, 'the page before Vue does not');
    const open = (page, more = {}, o) => openAdmin(page, vue, '#org', { 'GET /api/org': CHART(), 'GET /api/users': { dirsync: SYNC, users: [] }, ...more }, o);
    const uname = (page, name) => row(page, name).locator('.org-uname');
    /** The n-th change was sent, and its answer is drawn. */
    const last = async (page, s, n) => { await expect.poll(() => s.sent.length).toBe(n); await page.waitForTimeout(120); };

    test('the chart', async ({ page }) => {
      const s = await open(page);
      await expect(row(page, '總處')).toBeVisible();
      expect(s.asked.sort()).toEqual(['/api/org', '/api/users']);
      expect(await units(page)).toEqual(['總處', '資訊', '網路', '業務', '工廠']);
      expect(await page.locator('.org-row').evaluateAll(x => x.map(r => r.style.getPropertyValue('--d')))).toEqual(['0', '1', '2', '1', '0']);
      expect(await page.locator('.org-row .org-count').allTextContents()).toEqual(['5', '3', '2', '1', '0']);
      await expect(page.locator('.org-stats .badge')).toHaveText(['5 個部門', '已分配 5 / 7 人', '3 個部門主管出缺']);
      await expect(page.locator('.org-notice')).toContainText('1 人的上級是在「帳號管理」手動指定的');
      const chips = where => where.locator('.org-person').evaluateAll(x => x.map(c => [c.querySelector('.org-pname').textContent, ...[...c.querySelectorAll('.org-tag')].map(t => t.textContent)].join(' ')));
      expect(await chips(row(page, '總處'))).toEqual(['王一 主管']);
      expect(await chips(row(page, '資訊'))).toEqual(['李二 主管 停用']);
      await expect(row(page, '資訊').locator('.org-head-slot')).toHaveClass(/vacant/);
      await expect(row(page, '資訊').locator('.org-head-slot > .org-tag')).toHaveText('出缺');
      await expect(row(page, '業務').locator('.org-head-slot')).toHaveText('主管出缺');
      expect(await chips(row(page, '業務'))).toEqual(['陳四 2026-06-01~2026-06-30']);
      expect(await chips(node(page, '網路').locator('> .org-people'))).toEqual(['張三 例外', '林五 AD：網管']);
      expect(await chips(node(page, '業務').locator('> .org-people'))).toEqual(['陳四', '林五 兼任 …~2026-01-31']);
      expect(await chips(node(page, '資訊').locator('> .org-people'))).toEqual(['陳四 兼任']);
      await expect(loose(page).locator('h3')).toContainText('未分配（2）');
      expect(await chips(loose(page))).toEqual(['吳六', '周七']);
      await expect(inUnit(page, '網路', '張三')).toHaveAttribute('title', '張三\nu3\n上級：王一');
      await expect(loose(page).locator('.org-person').first()).toHaveAttribute('title', '吳六\nu6\n沒有上級\nAD 部門：倉庫');
      await expect(pane(page)).toContainText('點一個部門或人員，在這裡設定主管、兼任、代理主管與部門。');
      await expect(page.locator('.dirsync-bar')).toContainText('每 1 小時自動從 AD 更新');
      await expect(row(page, '工廠').locator('.org-toggle')).toHaveText('·');
    });

    test('no chart yet, no answer, and without the accounts', async ({ page }) => {
      const s = await open(page, { 'GET /api/org': CHART({ units: [], members: [], people: CHART().people.map(p => ({ ...p, unit_id: null })) }), 'GET /api/users': { refuse: 'x' } });
      await expect(page.locator('.org-tree')).toContainText('還沒有組織架構');
      await expect(page.locator('.org-stats .badge')).toHaveText(['0 個部門', '已分配 0 / 7 人']);
      await expect(page.locator('.dirsync-bar')).toHaveCount(0);
      await expect(page.locator('.toast')).toHaveCount(0);
      s.answers['GET /api/org'] = { refuse: '讀不到組織' };
      await go(page, '#sysinfo');
      await go(page, '#org');
      await expect(page.locator('#stage-body')).toContainText('讀不到組織');
      await expect(page.locator('.org-node')).toHaveCount(0);
    });

    test('a department is moved: before, into and after another, and to the top', async ({ page }) => {
      const s = await open(page, { 'PUT /api/org/units/5/move': CHART(), 'PUT /api/org/units/4/move': CHART(), 'PUT /api/org/units/2/move': CHART() });
      await drag(page, uname(page, '工廠'), row(page, '業務'), { y: .1 });
      await last(page, s, 1);
      await drag(page, uname(page, '工廠'), row(page, '業務'), { y: .9 });
      await last(page, s, 2);
      await drag(page, uname(page, '業務'), row(page, '資訊'), { y: .1 });
      await last(page, s, 3);
      await drag(page, uname(page, '資訊'), row(page, '業務'), { y: .9 });          // the place is counted without the one that moves
      await last(page, s, 4);
      await drag(page, uname(page, '業務'), row(page, '網路'), { y: .5 });
      await last(page, s, 5);
      await drag(page, uname(page, '業務'), root(page));
      await last(page, s, 6);
      expect(s.sent).toEqual([['PUT /api/org/units/5/move', { parent_id: 1, index: 1 }], ['PUT /api/org/units/5/move', { parent_id: 1, index: 2 }], ['PUT /api/org/units/4/move', { parent_id: 1, index: 0 }],
        ['PUT /api/org/units/2/move', { parent_id: 1, index: 1 }], ['PUT /api/org/units/4/move', { parent_id: 3, index: null }], ['PUT /api/org/units/4/move', { parent_id: null, index: null }]]);
    });

    test('a department does not go into itself or below itself', async ({ page }) => {
      const s = await open(page, { 'PUT /api/org/units/2/move': CHART() });
      await drag(page, uname(page, '資訊'), row(page, '網路'));
      await drag(page, uname(page, '資訊'), row(page, '資訊'));
      await drag(page, uname(page, '資訊'), loose(page));
      await drag(page, uname(page, '資訊'), row(page, '工廠'));
      await expect.poll(() => s.sent).toEqual([['PUT /api/org/units/2/move', { parent_id: 5, index: null }]]);
    });

    test('a person is moved: to a department, into the 主管, with Ctrl, and out', async ({ page }) => {
      const s = await open(page, { 'PUT /api/org/people/7': change(CHART(), { people: { 7: { unit_id: 5 } } }), 'PUT /api/org/people/3': CHART(), 'PUT /api/org/units/4': change(CHART(), { units: { 4: { head_id: 3, working_head: 3 } } }), 'POST /api/org/units/5/members': CHART() });
      await drag(page, inUnit(page, '網路', '張三'), row(page, '網路'));                // already there
      await drag(page, inUnit(page, '網路', '張三'), root(page).or(page.locator('.org-how')).first());
      await drag(page, loose(page).locator('.org-person', { hasText: '周七' }), row(page, '工廠'));
      await toast(page, '周七 → 工廠');
      await expect(inUnit(page, '工廠', '周七')).toBeVisible();
      await expect(loose(page).locator('.org-person')).toHaveText(['吳六吳六']);
      expect(s.sent).toEqual([['PUT /api/org/people/7', { unit_id: 5 }]]);
      await drag(page, inUnit(page, '網路', '張三'), row(page, '業務').locator('.org-head-slot'), { name: false });
      await toast(page, '業務 的主管：張三');
      await expect(row(page, '業務').locator('.org-head-slot')).toContainText('張三');
      await drag(page, inUnit(page, '網路', '張三'), row(page, '工廠'), { ctrl: true });
      await toast(page, '工廠：張三 兼任');
      await drag(page, inUnit(page, '網路', '張三'), loose(page));
      await toast(page, '張三 → 未分配');
      expect(s.sent.slice(1)).toEqual([['PUT /api/org/units/4', { head_id: 3 }], ['POST /api/org/units/5/members', { user_id: 3, role: 'concurrent' }], ['PUT /api/org/people/3', { unit_id: null }]]);
    });

    test('someone who is there 兼任 is moved, or taken out', async ({ page }) => {
      const s = await open(page, { 'DELETE /api/org/units/2/members/4/concurrent': CHART(), 'POST /api/org/units/5/members': CHART() }), four = inUnit(page, '資訊', '陳四');
      await drag(page, four, row(page, '工廠'));
      await toast(page, '工廠：陳四 兼任');
      await drag(page, four, loose(page));
      await last(page, s, 3);
      expect(s.sent).toEqual([['DELETE /api/org/units/2/members/4/concurrent', null], ['POST /api/org/units/5/members', { user_id: 4, role: 'concurrent' }], ['DELETE /api/org/units/2/members/4/concurrent', null]]);
      await expect(row(page, '業務').locator('.org-acting .org-person')).toHaveAttribute('draggable', 'false');
    });

    test('someone who is there 兼任 keeps the dates when dropped where they are', async ({ page }) => {
      older();
      const s = await open(page, { 'DELETE /api/org/units/4/members/5/concurrent': CHART(), 'POST /api/org/units/4/members': CHART(), 'PUT /api/org/people/7': CHART() });
      await drag(page, inUnit(page, '業務', '林五'), row(page, '業務'));
      await drag(page, loose(page).locator('.org-person', { hasText: '周七' }), row(page, '工廠'));
      await expect.poll(() => s.sent.map(x => x[0]), quick).toEqual(['PUT /api/org/people/7']);
    });

    test('兼任 is not added to the next department when it could not be taken away', async ({ page }) => {
      older();
      const s = await open(page, { 'DELETE /api/org/units/2/members/4/concurrent': { refuse: '不行' }, 'POST /api/org/units/5/members': CHART(), 'PUT /api/org/people/7': CHART() });
      await drag(page, inUnit(page, '資訊', '陳四'), row(page, '工廠'));
      await toast(page, '不行');
      await drag(page, loose(page).locator('.org-person', { hasText: '周七' }), row(page, '工廠'));
      await expect.poll(() => s.sent.map(x => x[0]), quick).toEqual(['DELETE /api/org/units/2/members/4/concurrent', 'PUT /api/org/people/7']);
    });

    test('where it would go is shown while it is dragged, and not after', async ({ page }) => {
      const s = await open(page, { 'PUT /api/org/people/7': { refuse: '不行' } }), body = page.locator('body'), marks = page.locator('[class*="org-drop-"], .org-loose.over, .org-root-drop.over'), dragged = /org-dragging/;
      await expect(root(page)).toBeHidden();
      await lift(page, uname(page, '工廠'));
      for (const [y, cls] of [[.1, 'before'], [.5, 'inside'], [.9, 'after']]) {
        await over(page, row(page, '業務'), { y });
        await expect(marks).toHaveCount(1);
        await expect(row(page, '業務')).toHaveClass(new RegExp('org-drop-' + cls));
      }
      await expect(body).toHaveClass(/org-drag-unit/);
      await over(page, root(page));
      await expect(root(page)).toHaveClass(/over/);
      await expect(marks).toHaveCount(1);
      await page.keyboard.press('Escape');
      await page.mouse.up();
      await expect(body).not.toHaveClass(dragged);
      await expect(marks).toHaveCount(0);
      await lift(page, loose(page).locator('.org-person', { hasText: '周七' }));
      await over(page, row(page, '業務'));
      await expect(row(page, '業務')).toHaveClass(/org-drop-inside/);
      await expect(body).toHaveClass(/org-drag-person/);
      await over(page, row(page, '業務').locator('.org-head-slot'), { name: false });
      await expect(row(page, '業務')).toHaveClass(/org-drop-head/);
      await over(page, loose(page));
      await expect(loose(page)).toHaveClass(/over/);
      await expect(marks).toHaveCount(1);
      await over(page, row(page, '工廠'));
      await page.mouse.up();
      await toast(page, '不行');
      await expect(body).not.toHaveClass(dragged);
      await expect(marks).toHaveCount(0);
      expect(s.sent.length).toBe(1);
      await expect(loose(page).locator('.org-person')).toHaveCount(2);
    });

    test('departments are closed and opened, and stay so', async ({ page }) => {
      const s = await open(page, { 'PUT /api/org/units/5/move': CHART(), 'PUT /api/org/people/7': CHART() }), toggle = name => row(page, name).locator('.org-toggle');
      await toggle('資訊').click();
      expect(await units(page)).toEqual(['總處', '資訊', '業務', '工廠']);
      await expect(node(page, '資訊').locator('.org-people')).toHaveCount(0);
      await expect(row(page, '資訊')).toHaveAttribute('aria-expanded', 'false');
      await expect(button(row(page, '資訊'), '展開')).toHaveText('▸');
      await expect(pane(page)).toContainText('點一個部門或人員');                     // not chosen by that
      await go(page, '#sysinfo');
      await go(page, '#org');
      await expect(toggle('資訊')).toHaveText('▸');
      await drag(page, uname(page, '工廠'), row(page, '資訊'));                       // something put into it opens it
      await expect(toggle('資訊')).toHaveText('▾');
      await last(page, s, 1);
      await button(page, '全部收合').click();
      expect(await units(page)).toEqual(['總處', '工廠']);
      expect(await page.evaluate(() => TT.store.get('org-collapsed', []).sort())).toEqual([1, 2, 3, 4, 5]);
      await button(page, '全部展開').click();
      expect((await units(page)).length).toBe(5);
      expect(await page.evaluate(() => TT.store.get('org-collapsed', null))).toEqual([]);
    });

    test('a search finds departments and people, closed or not', async ({ page }) => {
      await open(page);
      const box = page.getByRole('searchbox', { name: '搜尋部門或人員' });
      await button(page, '全部收合').click();
      await box.fill('林五 ');
      expect(await units(page)).toEqual(['總處', '資訊', '網路']);                 // 兼任 is not looked at
      await expect(page.locator('.org-tree .org-person.hit')).toHaveText(['林五林五AD：網管']);
      await expect(loose(page)).toContainText('沒有符合的人');
      await expect(loose(page).locator('h3')).toContainText('未分配（2）');
      await box.fill('U2');
      expect(await units(page)).toEqual(['總處', '資訊']);                          // the 主管 is
      await box.fill('業務');
      await expect(page.locator('.org-row.hit .org-uname')).toHaveText(['業務']);
      await box.fill('zz');
      await expect(page.locator('.org-tree')).toHaveText('沒有符合的部門或人員');
      await box.fill('');
      expect(await units(page)).toEqual(['總處', '工廠']);
    });

    test('a department: its name, 主管 and removal', async ({ page }) => {
      const s = await open(page, { 'PUT /api/org/units/2': change(CHART(), { units: { 2: { name: '資安', path: '總處 / 資安' } } }) }), name = pane(page).getByRole('textbox', { name: '部門名稱' });
      await uname(page, '資訊').click();
      await expect(row(page, '資訊')).toHaveClass(/sel/);
      await expect(pane(page).locator('.org-path')).toHaveText('總處 / 資訊');
      await expect(name).toHaveValue('資訊');
      await name.fill('資訊 ');
      await name.press('Enter');                                                    // the same name
      await name.fill(' 資安 ');
      await name.press('Enter');
      await toast(page, '已改名');
      await expect(row(page, '資安')).toHaveClass(/sel/);
      await expect(name).toHaveValue('資安');
      expect(s.sent).toEqual([['PUT /api/org/units/2', { name: '資安' }]]);
      await expect(block(page, '主管').first()).toContainText('李二停用');
      s.answers['PUT /api/org/units/2'] = change(CHART(), { units: { 2: { head_id: null } } });
      await button(pane(page), '設為出缺').click();
      await toast(page, '資安：主管出缺');
      await expect(block(page, '主管').first()).toContainText('出缺：成員的上級是再上一層部門的主管');
      const pick = pane(page).getByRole('textbox', { name: '指定主管（輸入姓名）' });
      await pick.click();
      await expect(pane(page).locator('.org-pick-row:visible')).toHaveCount(6);       // not the one who is switched off
      await pick.fill('u6');
      await expect(pane(page).locator('.org-pick-row:visible')).toHaveText(['吳六吳六未分配']);
      s.answers['PUT /api/org/units/2'] = change(CHART(), { units: { 2: { head_id: 6, working_head: 6 } } });
      await pick.press('Enter');
      await toast(page, '資訊 的主管：吳六');
      await expect(row(page, '資訊').locator('.org-head-slot')).toContainText('吳六');
      expect(s.sent.slice(1)).toEqual([['PUT /api/org/units/2', { head_id: 0 }], ['PUT /api/org/units/2', { head_id: 6 }]]);
      await expect(block(page, '成員（1）').locator('.org-mrow')).toHaveText(['李二李二上級 王一']);       // no longer the 主管, still in it
      await button(pane(page), '刪除部門').click();
      await expect(dialog(page)).toContainText('刪除「資訊」？');
      await expect(dialog(page)).toContainText('底下的部門與人員會移到上一層');
      await button(dialog(page), '取消').click();
      expect(s.sent.length).toBe(3);
      s.answers['DELETE /api/org/units/2'] = CHART({ units: CHART().units.filter(u => u.id !== 2).map(u => (u.id === 3 ? { ...u, parent_id: 1 } : u)) });
      await button(pane(page), '刪除部門').click();
      await button(dialog(page), '刪除').click();
      await toast(page, '已刪除部門');
      expect(await units(page)).toEqual(['總處', '網路', '業務', '工廠']);
      await expect(pane(page)).toContainText('點一個部門或人員');
    });

    test('a new name is saved for its own department when another one is chosen right away', async ({ page }) => {
      const s = await open(page, { 'PUT /api/org/units/2': change(CHART(), { units: { 2: { name: '資安' } } }) }), name = pane(page).getByRole('textbox', { name: '部門名稱' });
      await uname(page, '資訊').click();
      await name.fill('資安');
      await uname(page, '工廠').click();
      await expect(name).toHaveValue('工廠');
      await expect(uname(page, '資安')).toBeVisible();
      expect(s.sent).toEqual([['PUT /api/org/units/2', { name: '資安' }]]);
      s.answers['PUT /api/org/units/5'] = { refuse: '名稱重複' };
      await name.fill('資安');
      await name.press('Enter');
      await toast(page, '名稱重複');
      await expect(name).toHaveValue('工廠');
      await expect(uname(page, '工廠')).toBeVisible();
    });

    test('兼任 and 代理主管 of a department', async ({ page }) => {
      const s = await open(page, { 'POST /api/org/units/4/members': CHART() }), acting = block(page, '代理主管'), add = page.getByRole('textbox', { name: '＋ 加入（輸入姓名）' });
      await uname(page, '業務').click();
      await expect(block(page, '主管').first()).toContainText('出缺，目前由 陳四 代理');
      await expect(acting.locator('.org-mrow')).toHaveText(['陳四陳四2026-06-01 ~ 2026-06-30']);
      await expect(block(page, '兼任').locator('.org-mrow')).toHaveText(['林五林五… ~ 2026-01-31（不在期間內）']);
      await expect(block(page, '成員（1）').locator('.org-mrow')).toHaveText(['陳四陳四上級 王一']);
      await acting.getByLabel('開始日').fill('2026-07-01');
      await acting.locator(add).fill('周');
      await acting.locator('.org-pick-row:visible').click();
      await toast(page, '業務：周七 代理主管');
      await expect(acting.getByLabel('開始日')).toHaveValue('');                     // not for the next one too
      await expect(acting.locator(add)).toHaveValue('');
      await block(page, '兼任').locator(add).fill('張三');
      await block(page, '兼任').locator(add).press('Enter');
      await toast(page, '業務：張三 兼任');
      s.answers['DELETE /api/org/units/4/members/4/acting'] = change(CHART(), { members: [] });
      await button(acting, '移除').click();
      await expect(acting.locator('.org-mrow')).toHaveCount(0);
      expect(s.sent).toEqual([['POST /api/org/units/4/members', { user_id: 7, role: 'acting', date_from: '2026-07-01', date_to: null }], ['POST /api/org/units/4/members', { user_id: 3, role: 'concurrent', date_from: null, date_to: null }],
        ['DELETE /api/org/units/4/members/4/acting', null]]);
      await uname(page, '資訊').click();
      await expect(block(page, '兼任').locator('.org-mrow')).toHaveCount(0);
      await expect(block(page, '成員（0）')).toContainText('還沒有成員：把人拖到左邊這個部門上。');
    });

    test('the dates stay when someone could not be added', async ({ page }) => {
      older();
      await open(page, { 'POST /api/org/units/4/members': { refuse: '日期不對' } });
      await uname(page, '業務').click();
      const acting = block(page, '代理主管');
      await acting.getByLabel('開始日').fill('2026-07-01');
      await acting.getByRole('textbox', { name: '＋ 加入（輸入姓名）' }).fill('周');
      await acting.locator('.org-pick-row:visible').click();
      await toast(page, '日期不對');
      await expect(acting.getByLabel('開始日')).toHaveValue('2026-07-01', quick);
    });

    test('what is typed stays when AD has been read meanwhile', async ({ page }) => {
      older();
      const wait = later(), s = await open(page, { 'POST /api/users/refresh': () => wait.promise });
      await uname(page, '業務').click();
      await button(page, '立即從 AD 更新').click();
      const acting = block(page, '代理主管'), who = acting.getByRole('textbox', { name: '＋ 加入（輸入姓名）' });
      await acting.getByLabel('結束日').fill('2026-07-01');
      await who.fill('周');
      s.answers['GET /api/org'] = change(CHART(), { people: { 7: { name: '周七七' } } });
      wait.now({ checked: 7, changed: 1, at: '09:00' });
      await expect(loose(page)).toContainText('周七七');
      await expect(who).toHaveValue('周', quick);
      await expect(acting.getByLabel('結束日')).toHaveValue('2026-07-01');
      await expect(who).toBeFocused();
      await expect(acting.locator('.org-pick-row:visible')).toContainText('周七七');
    });

    test('an answer that comes late does not replace a newer one', async ({ page }) => {
      older();
      const slow = later(), both = { 6: { unit_id: 5 }, 7: { unit_id: 5 } }, s = await open(page, { 'PUT /api/org/people/7': () => slow.promise, 'PUT /api/org/people/6': change(CHART(), { people: both }) });
      s.answers['GET /api/org'] = change(CHART(), { people: both });
      await drag(page, loose(page).locator('.org-person', { hasText: '周七' }), row(page, '工廠'));
      await drag(page, loose(page).locator('.org-person', { hasText: '吳六' }), row(page, '工廠'));
      await expect(inUnit(page, '工廠', '吳六')).toBeVisible();
      slow.now(change(CHART(), { people: { 7: { unit_id: 5 } } }));
      await toast(page, '周七 → 工廠');
      await expect(inUnit(page, '工廠', '吳六')).toBeVisible(quick);
      await page.waitForTimeout(vue ? 200 : 0);
      await expect(inUnit(page, '工廠', '吳六')).toBeVisible();
    });

    test('a person: department, 上級 and what they lead', async ({ page }) => {
      const s = await open(page, { 'PUT /api/org/people/3': { refuse: '不能移' } }), where = pane(page).getByRole('combobox', { name: '部門' }), lines = () => pane(page).locator('.org-kv').allTextContents();
      await inUnit(page, '網路', '張三').click();
      await expect(inUnit(page, '網路', '張三')).toHaveClass(/sel/);
      await expect(pane(page).locator('h3')).toContainText('張三');
      expect(await where.locator('option').allTextContents()).toEqual(['（未分配）', ...await page.evaluate(x => x.sort((a, b) => a.localeCompare(b)), ['工廠', '總處', '總處 / 資訊', '總處 / 資訊 / 網路', '總處 / 業務'])]);
      await expect(where).toHaveValue('3');
      expect(await lines()).toEqual(['上級王一（例外：在帳號管理手動指定）']);
      await where.selectOption('5');
      await toast(page, '不能移');
      await expect(where).toHaveValue('3');
      s.answers['PUT /api/org/people/3'] = change(CHART(), { people: { 3: { unit_id: null } } });
      await button(pane(page), '移到未分配').click();
      await toast(page, '張三 → 未分配');
      await expect(where).toHaveValue('');
      await expect(pane(page)).toContainText('還沒放進組織架構：上級與部門依 AD。');
      await expect(button(pane(page), '移到未分配')).toHaveCount(0);
      s.answers['PUT /api/users/3'] = { refuse: '找不到' };
      const auto = button(pane(page), '上級改回依組織架構');
      await auto.click();
      await toast(page, '找不到');
      s.answers['PUT /api/users/3'] = { ok: true };
      s.answers['GET /api/org'] = change(CHART(), { people: { 3: { manager_source: 'org' } } });
      await auto.click();
      await toast(page, '張三 的上級改回依組織架構');
      await expect(auto).toHaveCount(0);
      expect(await lines()).toEqual(['上級王一（依組織架構）']);
      await expect(page.locator('.org-notice')).toHaveCount(0);
      expect(s.sent).toEqual([['PUT /api/org/people/3', { unit_id: 5 }], ['PUT /api/org/people/3', { unit_id: null }], ['PUT /api/users/3', { manager: '@ad' }], ['PUT /api/users/3', { manager: '@ad' }]]);
      await row(page, '業務').locator('.org-acting .org-person').click();
      expect(await lines()).toEqual(['上級王一（依組織架構）', '兼任資訊', '代理主管業務（2026-06-01~2026-06-30）']);
      await row(page, '總處').locator('.org-person').click();
      expect(await lines()).toEqual(['上級沒有上級', '主管總處']);
      await row(page, '資訊').locator('.org-person').click();
      await expect(pane(page).locator('h3')).toContainText('停用');
      await inUnit(page, '網路', '林五').click();
      expect(await lines()).toEqual(['上級王一（依 AD）', '兼任業務', 'AD 部門網管']);
    });

    test('a new department', async ({ page }) => {
      const s = await open(page, { 'POST /api/org/units': { refuse: '名稱重複' } }), d = dialog(page), NEW = { ...CHART(), units: [...CHART().units, unit(9, '新部', 3, 0)], created: 9 };
      await button(page.locator('#stage-actions'), '新增部門').click();
      await expect(d).toContainText('新增最上層部門');
      await expect(d.getByRole('textbox')).toBeFocused();
      await button(d, '新增').click();
      await expect(d.getByRole('textbox')).toBeFocused();
      await d.getByRole('textbox').press('Escape');
      await expect(d).toHaveCount(0);
      expect(s.sent).toEqual([]);
      await row(page, '網路').locator('.org-toggle').click();
      await row(page, '網路').hover();
      await button(row(page, '網路'), '新增下層部門').click();
      await expect(d).toContainText('在「網路」底下新增部門');
      await d.getByRole('textbox').fill(' 新部 ');
      await d.getByRole('textbox').press('Enter');
      await toast(page, '名稱重複');
      await expect(d.getByRole('textbox')).toHaveValue(' 新部 ');
      s.answers['POST /api/org/units'] = NEW;
      await button(d, '新增').click();
      await toast(page, '已新增「新部」');
      await expect(d).toHaveCount(0);
      await expect(row(page, '新部')).toHaveClass(/sel/);
      await expect(pane(page).getByRole('textbox', { name: '部門名稱' })).toHaveValue('新部');
      expect(s.sent).toEqual([['POST /api/org/units', { name: '新部', parent_id: 3 }], ['POST /api/org/units', { name: '新部', parent_id: 3 }]]);
      await button(pane(page), '新增下層部門').click();
      await expect(d).toContainText('在「新部」底下新增部門');
      await page.mouse.click(4, 4);
      await expect(d).toHaveCount(0);
    });

    test('from the departments of AD, and everyone back to the chart, after a question', async ({ page }) => {
      const s = await open(page, { 'POST /api/org/seed': CHART(), 'POST /api/org/auto-managers': change(CHART(), { people: { 3: { manager_source: 'org' } } }) }), d = dialog(page);
      await button(page.locator('#stage-actions'), '從 AD 部門建立').click();
      await expect(d).toContainText('從 AD 部門建立？');
      await button(d, '取消').click();
      expect(s.sent).toEqual([]);
      await button(page.locator('#stage-actions'), '從 AD 部門建立').click();
      await button(d, '建立').click();
      await toast(page, '已從 AD 部門建立');
      await button(page, '全部改回依組織架構').click();
      await expect(d).toContainText('1 人的上級改回依組織架構？');
      await button(d, '全部改回').click();
      await toast(page, '已改回依組織架構');
      await expect(page.locator('.org-notice')).toHaveCount(0);
      expect(s.sent).toEqual([['POST /api/org/seed', {}], ['POST /api/org/auto-managers', null]]);
    });

    test('at the width of a phone, and in English', async ({ page }) => {
      for (const [width, lang] of [[390, 'zh-TW'], [1440, 'en'], [390, 'en']]) {
        await page.unrouteAll({ behavior: 'ignoreErrors' });
        await page.goto('about:blank');
        await page.setViewportSize({ width, height: 850 });
        await open(page, { 'GET /api/org': change(CHART(), { units: { 3: { name: '很長的部門名稱'.repeat(5) } }, people: { 5: { name: 'averyveryveryverylongname'.repeat(2) } } }) }, { lang });
        await expect(row(page, '總處')).toBeVisible();
        if (lang === 'en') await expect(page.locator('.org-stats')).toContainText('5 departments');
        await fits(page);
        await uname(page, '業務').click();
        if (width === 390) await expect(pane(page)).toBeInViewport({ ratio: .3 });       // it is below the tree there
        await fits(page);
        await inUnit(page, '業務', '陳四').first().click();
        await fits(page);
      }
    });
  });
}
