/* The card editor: every field saves by itself. */
const { test, expect, openBoard, openEditor } = require('./app');

test('a new card is made on the board and is still there after a reload', async ({ page, name }) => {
  await openBoard(page);
  await page.locator('.page-head').getByRole('button', { name: '新增卡片' }).click();
  const ed = page.getByRole('dialog', { name: '新增卡片' });
  await ed.getByRole('textbox', { name: '標題' }).fill(name);
  await ed.getByRole('textbox', { name: '標題' }).press('Enter');
  await expect(page.locator('.kb-card', { hasText: name })).toHaveCount(1);
  await page.reload();
  await expect(page.locator('.kb-card', { hasText: name })).toHaveCount(1);
});

test('the title saves by itself', async ({ page, api, name }) => {
  const c = await api.card(name);
  const ed = await openEditor(page, name);
  await ed.locator('h1.kb-ed-title').click();
  await ed.getByRole('textbox', { name: '標題' }).fill(`${name}-改`);
  await ed.getByRole('textbox', { name: '標題' }).press('Enter');
  await expect.poll(async () => (await api.get(c)).title).toBe(`${name}-改`);
  await page.keyboard.press('Escape');
  await expect(page.locator('.kb-card', { hasText: `${name}-改` })).toBeVisible();
});

test('completing a card asks first, then closes its open subtasks', async ({ page, api, name }) => {
  const c = await api.card(name);
  const a = await api.sub(c, '上層');
  const b = await api.sub(c, '下層', { parent: a });
  const complete = async answer => {
    page.once('dialog', d => (answer ? d.accept() : d.dismiss()));
    await ed.locator('.kb-ed-st').click();
    const asked = page.waitForEvent('dialog');
    await page.getByRole('menuitemradio', { name: /完成/ }).or(page.getByRole('option', { name: /完成/ })).or(page.getByRole('menuitem', { name: /完成/ })).first().click();
    expect((await asked).message()).toContain('2');
  };
  const ed = await openEditor(page, name);
  await complete(false);
  expect((await api.subs(c))[b].status).toBe('new');
  await complete(true);
  await expect.poll(async () => Object.values(await api.subs(c)).map(s => s.status)).toEqual(['complete', 'complete']);
  expect((await api.get(c)).status).toBe('complete');
});

test('a subtask is added in the editor', async ({ page, api, name }) => {
  const c = await api.card(name);
  const ed = await openEditor(page, name);
  await ed.locator('[data-k="addtop"]').click();
  await page.keyboard.type('編輯視窗加的');
  await page.keyboard.press('Enter');
  await expect.poll(async () => Object.values(await api.subs(c)).map(s => s.title)).toEqual(['編輯視窗加的']);
  await expect(ed.locator('.kb-ed-ttitle', { hasText: '編輯視窗加的' })).toBeVisible();
});
