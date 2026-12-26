const { test, expect, day, openBoard } = require('./app');

test.use({ who: 'lee' });                      // the chosen view stays with the account

test('the Gantt view: rows, and the detail panel of one', async ({ page, api, name }) => {
  const c = await api.card(name, { start_at: day(0), due_at: day(12) });
  const s = await api.sub(c, `${name}-甲`, { start_at: day(1), due_at: day(4) });
  await openBoard(page);
  await page.locator('.page-head, .kb-tools, main').getByRole('button', { name: '甘特圖', exact: true }).or(page.getByRole('tab', { name: '甘特圖', exact: true })).first().click();
  const chart = page.locator('.gantt-main');
  await expect(chart).toBeVisible();
  await expect(chart.locator(`[data-toggle="t:${c}"]`).first()).toBeVisible();        // the subtasks arrive after the cards: before that there is nothing to unfold
  await page.getByRole('button', { name: '全部展開' }).click();
  await chart.getByText(`${name}-甲`).first().click();
  const side = page.locator('.gantt-side');
  await expect(side.locator('.gs-title').locator('input, textarea')).toHaveValue(`${name}-甲`);
  await side.getByRole('button', { name: '設定基準線' }).click();
  await expect.poll(async () => ((await api.subs(c))[s].base_due || '').slice(0, 10)).toBe(day(4));
  await expect(side.getByRole('button', { name: '重設基準線' })).toBeVisible();
});
