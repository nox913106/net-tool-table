/* 過期未結案提醒: opens by itself, once a day (serve.py sets its time to 00:00, so at any hour). */
const { test, expect, day, openBoard } = require('./app');

test.use({ who: 'amy', reminded: false });     // an account no other browser test uses

test('cards past their due date are shown once a day', async ({ page, api, name }) => {
  const c = await api.card(name, { due_at: day(-1) });
  await openBoard(page);
  const box = page.getByRole('alertdialog', { name: '過期未結案提醒' });
  await expect(box).toContainText(name);
  await page.keyboard.press('Escape');
  await expect(box).toBeHidden();
  await page.waitForTimeout(800);                                       // the account keeps that it was shown
  await openBoard(page);
  await expect(page.locator('.kb-card', { hasText: name })).toBeVisible();
  await page.waitForTimeout(1500);
  await expect(box).toBeHidden();
  await api.call('PUT', `/api/tasks/${c}`, { status: 'complete' });
});
