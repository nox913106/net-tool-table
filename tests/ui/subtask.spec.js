/* One subtask has the same fields and the same ⋯ actions in the card editor and in the task window. */
const { test, expect, day, openEditor, openWindow, startWith, onlyVue } = require('./app');

// One after the other: a person has one running timer, and starting it in one test would stop the one of another (they share the account).
test.describe.configure({ mode: 'default' });

/** both windows, showing subtask s of card c; at(key) is the control with that data-k, more() opens ⋯ */
const editor = vue => async (page, title, c, s) => {
  await startWith(page, { vue_pages: vue });
  const ed = await openEditor(page, title);
  await ed.locator(`[data-k="title:${s}"]`).click();
  return { box: ed, at: k => ed.locator(`[data-k="${k}:${s}"]`), more: () => ed.locator(`[data-k="more:${s}"]`).click(), timer: () => ed.locator(`[data-k="timer:${s}"]`) };
};
const taskWindow = vue => async (page, title, c, s) => {
  await startWith(page, { vue_pages: vue });
  const win = await openWindow(page, c, s);
  return { box: win, at: k => win.locator(`[data-k="${k}:${s}"]`), more: () => win.locator('[data-k="more"]').last().click(), timer: () => win.locator(`[data-k="timer:${s}"]`) };
};
const PLACES = {
  'card editor made with Vue': editor(true),
  'card editor before': editor(false),
  'task window made with Vue': taskWindow(true),
  'task window before': taskWindow(false),
};
const item = (page, text) => page.locator('.kb-menu').getByRole('menuitem', { name: text }).or(page.locator('.kb-menu').getByRole('menuitemradio', { name: text }));

for (const [place, open] of Object.entries(PLACES)) {
  test.describe(place, () => {
    test('estimate and person are saved, the timer starts and stops', async ({ page, api, name }) => {
      const c = await api.card(name);
      const s = await api.sub(c, '子任務');
      const now = async () => (await api.subs(c))[s];
      const w = await open(page, name, c, s);
      await w.at('assign').click();
      await w.at('pick').fill('測試乙');
      await page.locator('.mention-item:visible', { hasText: '測試乙' }).click();
      await expect.poll(async () => (await now()).assignee?.username).toBe('ben');
      await w.at('est').fill('1.5');
      await w.at('est').press('Tab');
      await expect.poll(async () => (await now()).estimate_minutes).toBe(90);
      await w.timer().click();
      await expect(w.timer()).toContainText('停止');
      expect((await now()).status).toBe('ongoing');                     // working on it
      await w.timer().click();
      await expect(w.timer()).toContainText('計時');
    });

    test('the first press on 指派 and on the timer counts, also right after a change', async ({ page, api, name }) => {
      const c = await api.card(name);
      const s = await api.sub(c, '甲');
      const w = await open(page, name, c, s);
      const press = async box => {                                      // held as long as a person holds it
        await box.scrollIntoViewIfNeeded();
        const q = await box.boundingBox();
        await page.mouse.move(q.x + q.width / 2, q.y + q.height / 2);
        await page.mouse.down();
        await page.waitForTimeout(80);
        await page.mouse.up();
      };
      // while it is being saved; with the fields waiting to be drawn again; a date is saved by the press itself (its box is left)
      for (const [field, v, wait] of [['est', '1', 100], ['est', '2', 500], ['due_at', day(4), 100]]) {
        await w.at(field).fill(v);
        await w.at(field).press('Tab');
        await page.waitForTimeout(wait);
        await press(w.at('assign'));
        await w.at('pick').pressSequentially('測');
        await page.waitForTimeout(1500);                                // the board's reload has come by
        await expect(w.at('pick')).toBeFocused();
        await expect(w.at('pick')).toHaveValue('測');
        await page.keyboard.press('Escape');                            // the list of people
        await expect(page.locator('.mention-item:visible')).toHaveCount(0);
        await page.keyboard.press('Escape');                            // the box
        await expect(w.at('assign')).toBeVisible();
      }
      await w.at('est').fill('3');
      await w.at('est').press('Tab');
      await page.waitForTimeout(500);
      await press(w.timer());
      await expect(w.timer()).toContainText('停止');
    });

    test('a second press on the timer does not log the time twice', async ({ page, api, name }) => {
      const c = await api.card(name);
      const s = await api.sub(c, '甲');
      const w = await open(page, name, c, s);
      const entries = async () => (await api.comments(c)).find(x => x.id === s).task.entries || [];
      await page.route('**/api/tasks/**', async r => { await new Promise(z => setTimeout(z, 300)); await r.continue().catch(() => {}); });   // a slow network
      await w.at('est').fill('1');
      await w.at('est').press('Tab');
      await page.waitForTimeout(1600);                                  // saved, the fields wait to be drawn again
      const q = await w.timer().boundingBox();
      for (let i = 0; i < 2; i++) { await page.mouse.click(q.x + q.width / 2, q.y + q.height / 2, { delay: 60 }); await page.waitForTimeout(120); }
      await expect(w.timer()).toContainText('停止');
      await expect(w.timer()).toBeEnabled();
      expect((await entries()).length).toBe(1);
      await page.unrouteAll({ behavior: 'ignoreErrors' });
    });

    test('moved below another item, with a question when its dates would follow', async ({ page, api, name }) => {
      const c = await api.card(name);
      const a = await api.sub(c, '甲', { start_at: day(1), due_at: day(2) });
      const s = await api.sub(c, '乙', { due_at: day(9) });
      const w = await open(page, name, c, s);
      const parent = async () => (await api.comments(c)).find(x => x.id === s).task_parent_id || null;
      const move = async () => { await w.more(); await item(page, /移到其他主項/).click(); await item(page, /甲/).click(); };
      const ask = page.getByRole('alertdialog');
      await move();
      await ask.getByRole('button', { name: '取消' }).click();
      expect(await parent()).toBeNull();
      await move();
      await ask.getByRole('button', { name: '移過去' }).click();
      await expect.poll(parent).toBe(a);
      await expect.poll(async () => (await api.subs(c))[a].due_at?.slice(0, 10)).toBe(day(9));
    });

    test('turned into a card, with what is below it', async ({ page, api, name }) => {
      const c = await api.card(name);
      const s = await api.sub(c, `${name}-新卡`);
      await api.sub(c, '下層', { parent: s });
      const w = await open(page, name, c, s);
      await w.more();
      await item(page, '轉成卡片').click();
      await page.getByRole('alertdialog').getByRole('button', { name: '轉成卡片' }).click();
      const made = async () => (await api.call('GET', '/api/tasks')).find(t => t.title === `${name}-新卡`);
      await expect.poll(async () => !!(await made())).toBe(true);
      expect(Object.values(await api.subs((await made()).id)).map(x => x.title)).toEqual(['下層']);
      expect(await api.subs(c)).toEqual({});
    });

    test('deleted only after the word is typed when something is below it', async ({ page, api, name }) => {
      const c = await api.card(name);
      const s = await api.sub(c, '要刪的');
      await api.sub(c, '下層', { parent: s });
      await api.sub(c, '留著');
      const w = await open(page, name, c, s);
      await w.more();
      await item(page, /刪除/).click();
      const ask = page.getByRole('alertdialog');
      await expect(ask.locator('.tt-danger-go')).toBeDisabled();
      await ask.getByRole('textbox').fill('刪除');
      await ask.locator('.tt-danger-go').click();
      await expect.poll(async () => Object.values(await api.subs(c)).map(x => x.title)).toEqual(['留著']);
    });
  });
}

for (const vue of [true, false]) {
  test(`task window ${vue ? 'made with Vue' : 'before'}: a predecessor is found by name and added`, async ({ page, api, name }) => {
    await startWith(page, { vue_pages: vue });
    const c = await api.card(name);
    const a = await api.sub(c, `${name}-到貨`);
    const s = await api.sub(c, '上架');
    const win = await openWindow(page, c, s);
    await win.locator('.kb-dep-find').fill(`${name}-到貨`);
    await win.locator('.kb-dep-opt').first().click();
    await expect(win.locator('.kb-dep-chip')).toHaveCount(1);
    await expect.poll(async () => ((await api.subs(c))[s].deps || []).map(d => d.key)).toEqual([`s:${a}`]);
  });

  test(`card editor ${vue ? 'made with Vue' : 'before'}: a status chosen from the opened list shows at once, also where no pointer-up follows`, async ({ page, api, name }) => {
    await startWith(page, { vue_pages: vue });
    await page.addInitScript(() => { const later = setTimeout; window.setTimeout = (f, ms, ...a) => (ms === 1500 ? 0 : later(f, ms, ...a)); });      // the page would draw 1.5 s after a press that never ends (board-core.js): it must not need that
    const c = await api.card(name);
    const s = await api.sub(c, '甲');
    const ed = await openEditor(page, name);
    await page.locator(`[data-k="title:${s}"]`).click();
    const box = page.locator(`[data-k="status:${s}"]`), q = await box.boundingBox();
    await page.mouse.move(q.x + 9, q.y + 9);
    await page.mouse.down();                                            // as some systems leave it once the list is open
    await box.selectOption('ongoing');
    await expect(ed.locator(`.kb-ed-trow[data-id="${s}"] .kb-ed-tst`)).toHaveText('進行中');
    await expect(box).toHaveValue('ongoing');
    await page.mouse.up();
  });

  test(`card editor ${vue ? 'made with Vue' : 'before'}: after a stop the time is asked about, and stored`, async ({ page, api, name }) => {
    await startWith(page, { vue_pages: vue });
    const c = await api.card(name);
    const s = await api.sub(c, '甲');
    const ed = await openEditor(page, name);
    const at = k => ed.locator(`[data-k="${k}:${s}"]`);
    const log = async () => ((await api.subs(c))[s].entries || []).map(e => [e.minutes, e.note || '']);
    await at('title').click();
    await at('timer').click();
    await expect(ed.locator('.kb-sf-clock')).toBeVisible();
    await expect(at('timer')).toContainText('停止');
    await at('timer').click();
    const form = ed.locator('.kb-time-form');
    await expect(form).toContainText('計時已停止');
    await expect(form.getByLabel('做了什麼')).toBeFocused();
    await expect(ed.locator('.kb-sf-clock')).toHaveCount(0);
    await form.getByLabel('做了什麼').fill('接線');
    await form.getByLabel('小時').fill('1');
    await form.getByLabel('分鐘').fill('30');
    await form.getByRole('button', { name: '儲存' }).click();
    await expect(form).toHaveCount(0);
    await expect.poll(log).toEqual([[90, '接線']]);
    await expect(ed.locator('.kb-ed-tile', { hasText: '工時' })).toContainText('1h 30m');
  });

  test(`card editor ${vue ? 'made with Vue' : 'before'}: the time being filled in stays while another field is saved`, async ({ page, api, name }) => {
    onlyVue(vue, 'the one before draws the row anew, and only the note is put back');
    await startWith(page, { vue_pages: vue });
    const c = await api.card(name);
    const s = await api.sub(c, '甲');
    const ed = await openEditor(page, name);
    const at = k => ed.locator(`[data-k="${k}:${s}"]`), form = ed.locator('.kb-time-form');
    await at('title').click();
    await at('timer').click();
    await expect(at('timer')).toContainText('停止');
    await at('timer').click();
    await expect(form.getByLabel('做了什麼')).toBeFocused();
    await form.getByLabel('做了什麼').fill('接線');
    await form.getByLabel('小時').fill('1');
    await form.getByLabel('分鐘').fill('30');
    await at('est').fill('4');
    await at('est').press('Tab');
    await expect.poll(async () => (await api.subs(c))[s].estimate_minutes).toBe(240);
    await ed.locator('.kb-ed-label').click();
    await page.waitForTimeout(500);
    await expect(form.getByLabel('做了什麼')).toHaveValue('接線');
    await expect(form.getByLabel('小時')).toHaveValue('1');
    await expect(form.getByLabel('分鐘')).toHaveValue('30');
  });
}
