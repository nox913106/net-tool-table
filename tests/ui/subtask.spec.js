/* One subtask has the same fields and the same ⋯ actions in the card editor and in the task window. */
const { test, expect, day, openEditor, openWindow } = require('./app');

/** both windows, showing subtask s of card c; at(key) is the control with that data-k, more() opens ⋯ */
const PLACES = {
  'card editor': async (page, title, c, s) => {
    const ed = await openEditor(page, title);
    await ed.locator(`[data-k="title:${s}"]`).click();
    return { box: ed, at: k => ed.locator(`[data-k="${k}:${s}"]`), more: () => ed.locator(`[data-k="more:${s}"]`).click(), timer: () => ed.locator(`[data-k="timer:${s}"]`) };
  },
  'task window': async (page, title, c, s) => {
    const win = await openWindow(page, c, s);
    return { box: win, at: k => win.locator(`[data-k="${k}:${s}"]`), more: () => win.locator('[data-k="more"]').last().click(), timer: () => win.locator(`[data-k="timer:${s}"]`) };
  },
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
      // KNOWN PROBLEM, not a way to write tests: the fields are drawn again just after a save, and a click at that moment is lost
      // (the same closes the 指派 box). Once that is fixed, this must be a plain click again.
      await expect(async () => {
        if (!/停止/.test(await w.timer().textContent())) await w.timer().click();
        await expect(w.timer()).toContainText('停止', { timeout: 1500 });
      }).toPass({ timeout: 8000 });
      expect((await now()).status).toBe('ongoing');                     // working on it
      await w.timer().click();
      await expect(w.timer()).toContainText('計時');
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

test('a predecessor is found by name and added', async ({ page, api, name }) => {
  const c = await api.card(name);
  const a = await api.sub(c, `${name}-到貨`);
  const s = await api.sub(c, '上架');
  const win = await openWindow(page, c, s);
  await win.locator('.kb-dep-find').fill(`${name}-到貨`);
  await win.locator('.kb-dep-opt').first().click();
  await expect(win.locator('.kb-dep-chip')).toHaveCount(1);
  await expect.poll(async () => ((await api.subs(c))[s].deps || []).map(d => d.key)).toEqual([`s:${a}`]);
});
