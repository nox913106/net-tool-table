/* The task window. */
const { test, expect, day, openWindow } = require('./app');

test('name, status, date and a lower subtask are saved', async ({ page, api, name }) => {
  const c = await api.card(name);
  const s = await api.sub(c, '原名');
  const now = async () => (await api.subs(c))[s];
  const win = await openWindow(page, c, s);
  await win.locator('h1.kb-nav-title').click();
  await win.locator('.kb-nav-title-in').fill('新名');
  await win.locator('.kb-nav-title-in').press('Enter');
  await expect.poll(async () => (await now()).title).toBe('新名');
  await win.locator(`[data-k="due_at:${s}"]`).fill(day(6));
  await win.locator(`[data-k="due_at:${s}"]`).press('Tab');
  await expect.poll(async () => ((await now()).due_at || '').slice(0, 10)).toBe(day(6));
  await win.locator(`[data-k="add:detail:${s}"]`).fill('下層');
  await win.locator(`[data-k="add:detail:${s}"]`).press('Enter');
  await expect.poll(async () => Object.values(await api.subs(c)).map(x => x.title)).toEqual(['新名', '下層']);
});

test('a comment is kept as written', async ({ page, api, name }) => {
  const c = await api.card(name);
  const s = await api.sub(c, '子任務');
  const win = await openWindow(page, c, s);
  await win.locator('.ProseMirror').last().click();
  await page.keyboard.type('今天完成 <b>設定</b>');
  await win.locator(`[data-k="cmt:${s}:send"]`).click();
  await expect.poll(async () => (await api.comments(c)).find(x => x.id === s).replies.length).toBe(1);
  await expect(win.getByText('今天完成 <b>設定</b>')).toBeVisible();       // shown as text, never as HTML
});

test('baseline of one subtask: set, then clear', async ({ page, api, name }) => {
  const c = await api.card(name);
  const s = await api.sub(c, '甲', { start_at: day(1), due_at: day(4) });
  const other = await api.sub(c, '乙', { due_at: day(5) });
  const win = await openWindow(page, c, s);
  await win.getByRole('button', { name: '設定基準線' }).click();
  await expect.poll(async () => ((await api.subs(c))[s].base_due || '').slice(0, 10)).toBe(day(4));
  await expect(win.getByLabel('原定到期')).toHaveValue(day(4));
  expect((await api.subs(c))[other].base_due).toBeNull();
  page.on('dialog', d => d.accept());
  await win.locator('.kb-sched').getByRole('button', { name: '清除' }).click();
  await expect.poll(async () => (await api.subs(c))[s].base_due).toBeNull();
});

for (const width of [1920, 1440, 1100, 820, 390, 360]) {
  test(`a long predecessor name stays inside its box at ${width}`, async ({ page, api, name }) => {
    await page.setViewportSize({ width, height: 900 });
    const c = await api.card(name);
    const a = await api.sub(c, '設備到貨與驗收（日期暫定，等廠商回覆確認之後再排）');
    const b = await api.sub(c, 'averyveryverylongsinglewordwithoutanyspaceswhatsoeverinsideit');
    const s = await api.sub(c, '上架', { deps: [{ key: `s:${a}`, lag: 0 }, { key: `s:${b}`, lag: 3 }] });
    const win = await openWindow(page, c, s);
    const toggle = win.locator('[data-k="toggle:kb-nav-sched"]');
    if (await toggle.getAttribute('aria-expanded') === 'false') await toggle.click();
    await expect(win.locator('.kb-dep-chip')).toHaveCount(2);
    const out = await win.locator('.kb-nav-sbox', { has: page.locator('.kb-dep-box') }).evaluate(box => {
      const right = box.getBoundingClientRect().right + 1;
      return [...box.querySelectorAll('*')].filter(x => x.getBoundingClientRect().width && x.getBoundingClientRect().right > right).map(x => x.className);
    });
    expect(out, 'elements sticking out of the box').toEqual([]);
  });
}

test('added by somebody else right after a field was saved here, it shows too', async ({ page, api, name }) => {
  const c = await api.card(name), a = await api.sub(c, '甲');
  await page.route('**/api/sync/wait*', () => {});         // no word from the server: only the board read a second after the save brings it
  const win = await openWindow(page, c, a);
  await page.waitForTimeout(1500);                         // what is read when it opens is over
  const saved = page.waitForResponse(r => r.request().method() === 'PUT' && r.url().endsWith(`/comments/${a}/task`));
  const read = saved.then(() => page.waitForResponse(r => r.request().method() === 'GET' && r.url().endsWith(`/api/tasks/${c}/comments`)));
  await win.locator(`[data-k="est:${a}"]`).fill('2');
  await win.locator(`[data-k="est:${a}"]`).press('Enter');
  await read;
  await api.sub(c, '別人的');
  await expect(win.getByText('別人的').first()).toBeVisible();
});
