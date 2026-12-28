/* A project's PM and members: who runs it, what a PM may change on somebody else's card, asking people in, and the projects from before.
   What the server allows is tested in tests/api/test_pm.py. Made with Vue only: the version before it leaves these cards as they are, to look at. */
const { test, expect, day, openBoard, openEditor, openWindow, startWith, sentBy, fits, nextSave, undisturbed } = require('./app.js');

test.beforeEach(({ page }) => startWith(page, { vue_pages: true }));

const button = (at, name) => at.getByRole('button', { name, exact: true });
const AMY = '測試甲', BEN = '測試乙', EVE = '測試丙';
const notes = async (api, kind, text) => (await api.call('GET', '/api/notifications')).filter(n => n.kind === kind && n.text.includes(text));

/** A project of ben's that amy runs, with a card of ben's and one subtask on it. */
async function work(as, name) {
  const ben = await as('ben');
  const p = await ben.card(`${name}-專案`, { kind: 'project' });
  await ben.call('POST', `/api/tasks/projects/${p}/people`, { username: 'amy', role: 'pm' });
  const c = await ben.card(`${name}-卡片`, { project_id: p, start_at: day(1), due_at: day(5) });
  const s = await ben.sub(c, `${name}-一項`, { start_at: day(1), due_at: day(3) });
  return { ben, p, c, s };
}

test.describe('on somebody else’s card, as the PM', () => {
  test.use({ who: 'amy' });

  test('the editor: when it is done, how urgent, new subtasks; nothing else', async ({ page, as, name }) => {
    const w = await work(as, name), ed = await openEditor(page, `${name}-卡片`), sent = sentBy(page);
    await expect(ed.locator('.kb-ed-ro')).toContainText('你是這個專案的 PM');
    await expect(ed.locator('.kb-ed-foot')).toContainText('每個欄位改了就存');
    await expect(ed.locator('.kb-ed-title.can-edit')).toHaveCount(0);
    await expect(ed.locator('.kb-ed-st')).toBeDisabled();
    await expect(ed.locator('.kb-ed-projpm')).toHaveCount(0);                      // who sees it is for the one whose card it is
    await button(ed, '優先：一般').click();
    await page.getByRole('menuitemradio', { name: '高' }).click();
    await expect(button(ed, '優先：高')).toBeVisible();
    await ed.locator('.kb-ed-pv', { hasText: '→' }).click();
    await ed.getByLabel('到期日').fill(day(9));
    await ed.getByLabel('到期日').press('Enter');
    await expect.poll(async () => { const t = await w.ben.get(w.c); return [t.priority, t.due_at, t.title]; }).toEqual(['high', day(9), `${name}-卡片`]);
    await button(ed, '＋ 新增子任務').or(ed.getByRole('button', { name: '新增子任務' })).first().click();
    await page.keyboard.type(`${name}-PM 加的`);
    await page.keyboard.press('Enter');
    await expect.poll(async () => Object.values(await w.ben.subs(w.c)).map(x => x.title)).toContain(`${name}-PM 加的`);
    expect(sent.some(([u, b]) => u === `PUT /api/tasks/${w.c}` && ('status' in b || 'title' in b))).toBe(false);
    await expect.poll(() => notes(w.ben, 'plan', `${name}-卡片`).then(l => l.length)).toBeGreaterThan(0);
  });

  test('the schedule of the card: the plan, not when it was begun, nor the baseline', async ({ page, as, name }) => {
    const w = await work(as, name), ed = await openEditor(page, `${name}-卡片`);
    await ed.locator('.kb-ed-sched-toggle').click();
    const s = ed.locator('.kb-ed-sched');
    await expect(s.locator('input[type=date]')).toHaveCount(0);
    await expect(s.locator('.kb-sched-base')).toHaveText('還沒有設定基準線');
    await expect(s.locator('.kb-sched-btns')).toHaveCount(0);
    await s.getByRole('checkbox').check();
    await expect.poll(async () => (await w.ben.get(w.c)).milestone).toBeTruthy();
  });

  test('the task window: the dates and the priority of a subtask', async ({ page, as, name }) => {
    const w = await work(as, name), d = await openWindow(page, w.c, w.s);
    await expect(d).toContainText('你是這個專案的 PM');
    await expect(d.locator('.kb-nav-saved')).toHaveText('自動儲存');
    await expect(d.locator(`[data-k="est:${w.s}"]`)).toHaveCount(0);
    await d.locator(`[data-k="priority:${w.s}"]`).selectOption('high');
    const due = d.locator(`[data-k="due_at:${w.s}"]`);
    await due.fill(day(4));
    await due.press('Enter');
    await expect.poll(async () => { const x = (await w.ben.subs(w.c))[w.s]; return [x.priority, x.due_at]; }).toEqual(['high', day(4)]);
  });

  test('the Gantt: a bar can be moved, and the panel has the dates and the priority', async ({ page, as, name }) => {
    const w = await work(as, name), plain = await w.ben.card(`${name}-單張`, { project_id: w.p, start_at: day(1), due_at: day(3) });
    await undisturbed(page);
    await page.goto(`/#/project/${w.p}`);
    const bar = page.locator(`.gantt [data-key="t:${plain}"] .g-bar`), at = {};
    await expect(bar).toHaveClass(/can-drag/);
    await expect(async () => {                                                     // it is drawn again as more is read: hold it where it stays
      await bar.scrollIntoViewIfNeeded({ timeout: 500 });
      const b = await bar.boundingBox();
      Object.assign(at, { x: b.x + b.width / 2, y: b.y + b.height / 2 });
      await page.mouse.move(at.x, at.y);
      expect(await page.evaluate(([x, y, k]) => document.elementFromPoint(x, y)?.closest('.g-row')?.dataset.key === k && !!document.elementFromPoint(x, y).closest('.g-bar'), [at.x, at.y, `t:${plain}`])).toBe(true);
    }).toPass();
    await page.mouse.down();
    await page.mouse.move(at.x + 52, at.y, { steps: 6 });
    await page.mouse.up();
    await expect.poll(async () => { const t = await w.ben.get(plain); return [t.start_at, t.due_at].map(d => d.slice(0, 10)); }).toEqual([day(3), day(5)]);
    await page.locator('.gantt').getByText(`${name}-單張`).first().click();
    const side = page.locator('.g-side, .gantt-side').first();
    await expect(side).toContainText('你是這個專案的 PM');
    await expect(side.locator('select')).toHaveCount(1);                           // 優先, not 狀態
    await side.locator('select').selectOption('high');
    await expect.poll(async () => (await w.ben.get(plain)).priority).toBe('high');
  });

  test('taking it out of the project: asked first, then it is out of sight', async ({ page, as, name }) => {
    const w = await work(as, name), ed = await openEditor(page, `${name}-卡片`), chip = ed.locator('.kb-ed-proj');
    await chip.click();
    await expect(page.getByRole('menu').getByRole('menuitem')).toHaveText(['移出這個專案…']);
    await page.getByRole('menuitem').click();
    await button(page.getByRole('alertdialog'), '取消').click();
    expect((await w.ben.get(w.c)).project_id).toBe(w.p);
    await chip.click();
    await page.getByRole('menuitem').click();
    await button(page.getByRole('alertdialog'), '移出專案').click();
    await expect(ed).toHaveCount(0);
    await expect(page.locator('.kb-card', { hasText: `${name}-卡片` })).toHaveCount(0);
    expect((await w.ben.get(w.c)).project_id).toBeNull();
    expect((await notes(w.ben, 'plan', `把「${name}-卡片」移出專案`)).length).toBe(1);
  });

  test('many at once: only out of the project, and somebody else’s do not come back', async ({ page, as, api, name }) => {
    const w = await work(as, name), q = await api.card(`${name}-我的專案`, { kind: 'project' }), own = await api.card(`${name}-自己的`, { project_id: w.p });
    await openBoard(page);
    await page.getByRole('button', { name: '選取／匯出' }).click();
    for (const t of ['卡片', '自己的']) await page.locator('.kb-card', { hasText: `${name}-${t}` }).locator('.kb-select input').check();
    await page.locator('.kb-selbar').getByRole('button', { name: '歸到專案…' }).click();
    const d = page.getByRole('dialog', { name: '歸到專案' });
    await d.getByLabel(`${name}-我的專案`).check();
    await expect(d.locator('.kb-into-rows li', { hasText: `${name}-卡片` })).toContainText('PM 只能把它移出專案');
    await d.getByLabel('移出專案（不歸屬任何專案）').check();
    await button(d, '移出專案').click();
    await expect(d).toContainText('已把 2 張卡片移出專案');
    await expect(d).toContainText('其中 1 張是別人的卡片');
    await button(d, '復原').click();
    await expect(d).toContainText('已復原：1 張卡片');
    expect([(await w.ben.get(w.c)).project_id, (await api.get(own)).project_id, q > 0]).toEqual([null, w.p, true]);
  });
});

test.describe('who runs it', () => {
  test.use({ who: 'ben' });
  const people = async (page, p) => { await page.goto(`/#/project/${p}`); await button(page, 'PM 與成員').click(); return page.getByRole('dialog', { name: 'PM 與成員' }); };
  const pick = async (page, d, box, account, who) => { await d.getByLabel(box).fill(account); await page.getByRole('option', { name: new RegExp(who) }).click(); };

  test('named, for some days only, and taken off again', async ({ page, api, as, name }) => {
    const p = await api.card(`${name}-專案`, { kind: 'project' }), d = await people(page, p), amy = await as('amy');
    const pms = d.getByRole('region', { name: 'PM' }), line = pms.locator('li[data-person=amy]');
    await expect(pms.locator('li')).toHaveCount(1);                                // whoever made it
    await pick(page, d, '加入 PM', 'amy', AMY);
    await expect(line).toBeVisible();
    await expect(d.getByLabel('加入 PM')).toBeFocused();
    await expect(page.locator('.pj-ppl-line')).toContainText(`PM ${BEN}、${AMY}`);
    const until = line.getByLabel(/結束日/), from = line.getByLabel(/開始日/);
    await until.fill(day(7)); await until.press('Enter');
    await expect.poll(async () => (await api.get(p)).pms.find(x => x.username === 'amy').until).toBe(day(7));
    await expect(until).toBeEnabled();
    await from.fill(day(9)); await from.press('Enter');                            // after its end: refused, and the box shows what is stored
    await expect(page.locator('.toast').last()).toBeVisible();
    await expect(from).toHaveValue('');
    await from.fill(day(2)); await from.press('Enter');
    await expect(line).toContainText('還沒開始');
    await expect(page.locator('.pj-ppl-line')).not.toContainText(AMY);
    expect((await amy.call('GET', '/api/tasks')).some(t => t.id === p)).toBe(false);
    await line.getByRole('button', { name: `移除 ${AMY}` }).click();
    await button(page.getByRole('alertdialog'), '移除').click();
    await expect(line).toHaveCount(0);
    expect((await api.get(p)).pms.map(x => x.username)).toEqual(['ben']);
  });

  test('a member is asked in, and asked again', async ({ page, api, as, name }) => {
    const p = await api.card(`${name}-專案`, { kind: 'project' }), d = await people(page, p), eve = await as('eve');
    const line = d.getByRole('region', { name: '成員' }).locator('li[data-person=eve]');
    await pick(page, d, '邀請成員', 'eve', EVE);
    await expect(line).toBeVisible();
    await expect(page.locator('.pj-ppl-line')).toContainText('成員 1 人');
    const [first] = await notes(eve, 'invite', `${name}-專案`);
    await button(line, '再次邀請').click();
    await expect(page.locator('.toast').last()).toContainText('已再次通知');
    const again = await notes(eve, 'invite', `${name}-專案`);
    expect([again.length, again[0].id > first.id]).toEqual([1, true]);
    await line.getByRole('button', { name: `移除 ${EVE}` }).click();
    await button(page.getByRole('alertdialog'), '移除').click();
    await expect(line).toHaveCount(0);
  });

  test('refused by the server: said, and nothing on the page changes', async ({ page, api, name }) => {
    const p = await api.card(`${name}-專案`, { kind: 'project' }), d = await people(page, p);
    await nextSave(page, { status: 403, json: { detail: '不行' } }, /\/people$/);
    await pick(page, d, '加入 PM', 'amy', AMY);
    await expect(page.locator('.toast').last()).toContainText('不行');
    await expect(d.locator('li')).toHaveCount(1);
  });

  test('the one whose card it is reads who else sees it, also before it is put there', async ({ page, as, api, name }) => {
    const w = await work(as, name), own = await api.card(`${name}-還沒放`), ed = await openEditor(page, `${name}-還沒放`), chip = ed.locator('.kb-ed-proj');
    await chip.click();
    await expect(page.getByRole('menu')).toContainText('PM 會看得到這張卡片');
    await page.getByRole('menuitemradio', { name: `${name}-專案（PM：${AMY}）` }).click();
    await expect(ed.locator('.kb-ed-projpm')).toContainText(`PM ${AMY} 看得到這張卡片`);
    await expect.poll(async () => (await api.get(own)).project_id).toBe(w.p);
  });
});

test.describe('asked in', () => {
  test.use({ who: 'eve' });

  test('the notification opens the choice of my cards; none is taken that I did not choose', async ({ page, as, api, name }) => {
    const w = await work(as, name), one = await api.card(`${name}-丙一`), two = await api.card(`${name}-丙二`), done = await api.card(`${name}-丙完成`, { status: 'complete' });
    await w.ben.call('POST', `/api/tasks/projects/${w.p}/people`, { username: 'eve', role: 'member' });
    await openBoard(page);
    await page.locator('#bell-btn').click();
    await page.locator('.bell-note', { hasText: `${name}-專案` }).click();
    const d = page.getByRole('dialog', { name: '歸到專案' });
    await expect(d).toContainText(`把我的卡片放進「${name}-專案」`);
    await expect(d.locator('.kb-into-pm')).toContainText(AMY);
    await expect(d.locator('input:checked')).toHaveCount(0);
    await expect(button(d, '放進專案')).toBeDisabled();
    if (await d.getByLabel('找卡片').count()) await d.getByLabel('找卡片').fill(name);
    await expect(d.locator('.kb-into-rows li')).toHaveCount(2);                    // what is done stays out of it
    await d.getByLabel(`${name}-丙一`).check();
    await button(d, '放進專案').click();
    await expect(d).toContainText('已把 1 張卡片歸到');
    await button(d, '完成').click();
    const all = await Promise.all([one, two, done].map(i => api.get(i)));
    expect(all.map(t => t.project_id)).toEqual([w.p, null, null]);
    expect((await (await as('amy')).get(one)).can_plan).toBe(true);
  });

  test('a member may leave; the project is gone from the page then', async ({ page, as, name }) => {
    const w = await work(as, name);
    await w.ben.call('POST', `/api/tasks/projects/${w.p}/people`, { username: 'eve', role: 'member' });
    await page.goto(`/#/project/${w.p}`);
    await button(page, 'PM 與成員').click();
    const d = page.getByRole('dialog', { name: 'PM 與成員' });
    await expect(d.getByLabel('加入 PM')).toHaveCount(0);
    await expect(d.getByLabel('邀請成員')).toHaveCount(0);
    await button(d, '離開專案').click();
    await button(page.getByRole('alertdialog'), '離開專案').click();
    await expect(page).toHaveURL(/#\/projects$/);
    await expect(d).toHaveCount(0);
  });
});

test.describe('the projects from before there were PMs', () => {
  const LIST = [{ id: 1, title: '舊專案甲', cards: 5, new: 3, able: true, owner: { id: 9, username: 'ben', name: BEN, department: '業務部' } },
    { id: 2, title: '舊專案乙', cards: 2, new: 0, able: true, owner: { id: 9, username: 'ben', name: BEN, department: '業務部' } },
    { id: 3, title: '舊專案丙', cards: 1, new: 0, able: false, owner: null }];

  test('an administrator says which creators become PM', async ({ page }) => {
    let answered = null;
    await page.route('**/api/tasks/projects/waiting', async r => {
      if (r.request().method() === 'GET') return r.fulfill({ json: answered ? [] : LIST });
      answered = r.request().postDataJSON();
      return r.fulfill({ json: { yes: answered.yes.length, no: answered.no.length } });
    });
    await page.goto('/#/projects');
    await expect(page.locator('.pj-wait')).toContainText('有 3 個原有的專案還沒有 PM');
    await button(page, '檢視並確認…').click();
    const d = page.getByRole('dialog', { name: '確認原有專案的 PM' });
    await expect(d.locator('li', { hasText: '舊專案甲' })).toContainText('其中 3 張建立者現在看不到');
    await expect(d.getByLabel(/舊專案丙/)).toBeDisabled();
    await expect(d.locator('.kb-into-pm')).toContainText('多看到共 3 張');
    await d.getByLabel(/舊專案乙/).uncheck();
    await button(d, '確認').click();
    await expect(d).toHaveCount(0);
    expect(answered).toEqual({ yes: [1], no: [2, 3] });
    await expect(page.locator('.pj-wait')).toHaveCount(0);
  });

  test.describe('somebody else', () => {
    test.use({ who: 'amy' });
    test('is not asked', async ({ page }) => {
      const asked = [];
      page.on('request', q => { if (q.url().includes('/projects/waiting')) asked.push(q.url()); });
      await page.goto('/#/projects');
      await expect(page.locator('.pj-over')).not.toContainText('載入中');
      expect(asked).toEqual([]);
      await expect(page.locator('.pj-wait')).toHaveCount(0);
    });
  });
});

for (const lang of ['zh-TW', 'en']) {
  test(`on a phone, ${lang}: nothing sticks out`, async ({ page, as, api, name }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await startWith(page, { vue_pages: true, lang });
    const w = await work(as, name);
    await w.ben.call('POST', `/api/tasks/projects/${w.p}/people`, { username: 'eve', role: 'member' });
    await page.goto(`/#/project/${w.p}`);
    await page.locator('.pj-ppl-line button').click();
    const d = page.locator('.pj-ppl');
    await expect(d.locator('li')).toHaveCount(3);
    await fits(page);
    for (const box of await d.locator('input, button, li').all()) { const b = await box.boundingBox(); expect(b.x >= 0 && b.x + b.width <= 390, 'inside the screen').toBe(true); }
    expect(await api.get(w.p)).toBeTruthy();
  });
}
