/* An account whose level is PM (pat: 業務部 and 財務部): cards in no project as well. Whoever runs one project only: pm.spec.js.
   What the server allows is tested in tests/api/test_pm_level.py. Made with Vue only, but for the menu of the account. */
const { test, expect, day, openBoard, openEditor, openWindow, startWith, sentBy, fits, undisturbed } = require('./app.js');

const button = (at, name) => at.getByRole('button', { name, exact: true });
const told = async (api, text) => (await api.call('GET', '/api/notifications')).filter(n => n.kind === 'plan' && n.text.includes(text));
const card = (page, title) => page.locator('.kb-card', { hasText: title });
test.use({ who: 'pat' });

/** A card of ben's in no project, with one subtask. */
async function plain(as, name) {
  const ben = await as('ben'), c = await ben.card(`${name}-維運`, { start_at: day(1), due_at: day(5) });
  return { ben, c, s: await ben.sub(c, `${name}-一項`, { start_at: day(1), due_at: day(3) }) };
}

for (const vue of [true, false]) {
  test(`the menu says what the account sees (${vue ? 'Vue' : 'before it'})`, async ({ page }) => {
    await startWith(page, { vue_pages: vue });
    await page.goto('/#/board');
    await page.locator('.user-btn').click();
    await expect(page.locator('.user-pop .role-badge')).toHaveText('PM');
    await expect(page.locator('.user-pop')).toContainText('看得到的範圍：業務部、財務部');
  });
}

test.describe('made with Vue', () => {
  test.beforeEach(({ page }) => startWith(page, { vue_pages: true }));

  test('the board: the cards of the departments, in a project or not, and no others', async ({ page, as, boss, name }) => {
    await plain(as, name);
    const other = await boss.card(`${name}-別的部門`);
    await openBoard(page);
    await expect(card(page, `${name}-維運`)).toBeVisible();
    await expect(card(page, `${name}-別的部門`)).toHaveCount(0);
    expect(other).toBeGreaterThan(0);
    await expect(page.locator('.board-who option').first()).toHaveText('我看得到的全部');
  });

  test('the editor: when it is done and which project it is in; nothing else', async ({ page, as, api, name }) => {
    const w = await plain(as, name), p = await api.card(`${name}-專案`, { kind: 'project' }), ed = await openEditor(page, `${name}-維運`), sent = sentBy(page);
    await expect(ed.locator('.kb-ed-ro')).toContainText('你是 PM：可以調整日期、排程與優先順序，也可以把卡片歸到專案');
    await expect(ed.locator('.kb-ed-title.can-edit')).toHaveCount(0);
    await expect(ed.locator('.kb-ed-st')).toBeDisabled();
    await expect(ed.locator('.kb-ed-addsub')).toHaveCount(0);
    await button(ed, '優先：一般').click();
    await page.getByRole('menuitemradio', { name: '高' }).click();
    await ed.locator('.kb-ed-pv', { hasText: '→' }).click();
    await ed.getByLabel('到期日').fill(day(9));
    await ed.getByLabel('到期日').press('Enter');
    await expect.poll(async () => { const t = await w.ben.get(w.c); return [t.priority, t.due_at]; }).toEqual(['high', day(9)]);
    await button(ed, '歸屬專案：無').click();
    await page.getByRole('menuitemradio', { name: `${name}-專案`, exact: true }).click();
    await expect(button(ed, `歸屬專案：${name}-專案`)).toBeVisible();
    await expect.poll(async () => (await w.ben.get(w.c)).project_id).toBe(p);
    await expect.poll(async () => (await told(w.ben, `把「${name}-維運」歸到專案「其他專案」`)).length).toBe(1);       // ben may not open it
    await expect(ed.locator('.kb-ed-addsub')).toHaveCount(1);                          // now in a project of one's own: new work as well
    await button(ed, `歸屬專案：${name}-專案`).click();
    await page.getByRole('menuitemradio', { name: '不歸屬任何專案' }).click();
    await expect.poll(async () => (await w.ben.get(w.c)).project_id).toBeNull();
    await expect(button(ed, '歸屬專案：無')).toBeVisible();                             // still in sight
    expect(sent.filter(([u]) => u === `PUT /api/tasks/${w.c}`).flatMap(([, b]) => Object.keys(b)).filter(k => ['title', 'status', 'description'].includes(k))).toEqual([]);
  });

  test('the task window: the dates and the priority, no new items', async ({ page, as, name }) => {
    const w = await plain(as, name), d = await openWindow(page, w.c, w.s);
    await expect(d).toContainText('你是 PM：可以調整日期、排程與優先順序；其他內容由負責人修改。');
    await expect(d.getByRole('button', { name: /新增/ })).toHaveCount(0);
    await d.locator(`[data-k="priority:${w.s}"]`).selectOption('high');
    await expect.poll(async () => (await w.ben.subs(w.c))[w.s].priority).toBe('high');
  });

  test('many at once: into a project without asking, and back', async ({ page, as, api, name }) => {
    const w = await plain(as, name), two = await w.ben.card(`${name}-第二張`), own = await api.card(`${name}-自己的`), p = await api.card(`${name}-專案`, { kind: 'project' });
    await openBoard(page);
    await page.getByRole('button', { name: '選取／匯出' }).click();
    for (const t of ['維運', '第二張', '自己的']) await card(page, `${name}-${t}`).locator('.kb-select input').check();
    await page.locator('.kb-selbar').getByRole('button', { name: '歸到專案…' }).click();
    const d = page.getByRole('dialog', { name: '歸到專案' });
    await d.getByLabel(`${name}-專案`).check();
    await expect(d).toContainText('會移動 3 張');
    await expect(d).toContainText('其中 2 張是別人的卡片，負責人會收到通知。');
    await button(d, '歸到專案').click();
    await expect(d).toContainText(`已把 3 張卡片歸到「${name}-專案」`);
    const at = async () => [(await w.ben.get(w.c)).project_id, (await w.ben.get(two)).project_id, (await api.get(own)).project_id];
    expect(await at()).toEqual([p, p, p]);
    expect((await told(w.ben, name)).map(n => n.text.includes('你的 2 張卡片歸到專案'))).toEqual([true]);
    await button(d, '復原').click();
    await expect(d).toContainText('已復原：3 張卡片');
    expect(await at()).toEqual([null, null, null]);
  });

  test('the Gantt: the panel has the dates and the priority of a card in no project', async ({ page, as, name }) => {
    const w = await plain(as, name);
    await undisturbed(page);
    await startWith(page, { vue_pages: true, prefs: { 'board-layout': 'gantt' } });
    await page.goto('/#/board');
    await page.locator(`.gantt-host .g-row[data-key="t:${w.c}"] .g-name`).first().click();
    const side = page.locator('.gantt-side');
    await expect(side).toContainText('你是 PM：可以調整日期與優先順序');
    await expect(side.locator('select')).toHaveCount(1);                           // 優先, not 狀態
    await side.locator('select').selectOption('high');
    await expect.poll(async () => (await w.ben.get(w.c)).priority).toBe('high');
  });

  test('somebody else’s project: seen, but its people are for those who run it', async ({ page, as, name }) => {
    const ben = await as('ben'), p = await ben.card(`${name}-專案`, { kind: 'project' });
    await page.goto(`/#/project/${p}`);
    await button(page, 'PM 與成員').click();
    const d = page.getByRole('dialog', { name: 'PM 與成員' });
    await expect(d.locator('li')).toHaveCount(1);
    await expect(d.getByLabel('加入 PM')).toHaveCount(0);
    await expect(d.getByLabel('邀請成員')).toHaveCount(0);
  });

  for (const [state, text] of [['ask', '裡面有你看不到的卡片：要先由看板總管理者（RW）'], ['no', '看板總管理者確認過，這個專案先不設 PM']]) {
    test(`a project from before, of one's own (${state}): why no PM can be named`, async ({ page, api, name }) => {
      const p = await api.card(`${name}-舊專案`, { kind: 'project' });
      await undisturbed(page);
      await page.route(u => new URL(u).pathname === '/api/tasks', async r => {
        if (r.request().method() !== 'GET') return r.fallback();
        const got = await r.fetch(), l = await got.json();
        return r.fulfill({ response: got, json: l.map(t => (t.id === p ? { ...t, pms: [], can_pm: false, pm_wait: state } : t)) });
      });
      await page.goto(`/#/project/${p}`);
      await button(page, 'PM 與成員').click();
      const d = page.getByRole('dialog', { name: 'PM 與成員' });
      await expect(d).toContainText(text);
      await expect(d.getByLabel('加入 PM')).toHaveCount(0);
    });
  }

  for (const lang of ['zh-TW', 'en']) {
    test(`on a phone, ${lang}: nothing sticks out`, async ({ page, as, name }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await startWith(page, { vue_pages: true, lang });
      await plain(as, name);
      await openBoard(page);
      await card(page, `${name}-維運`).locator('.kb-card-title').click();
      const ed = page.locator('.kb-ed');
      await expect(ed.locator('.kb-ed-ro')).toContainText(lang === 'en' ? 'You are a PM' : '你是 PM');
      await fits(page);
    });
  }
});
