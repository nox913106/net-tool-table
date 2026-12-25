const { test, expect } = require('./app');

test.use({ who: null });

test('sign in with the form: wrong password, then the right one', async ({ page, context }) => {
  await page.goto('/');
  await expect(page.locator('#login-form')).toBeVisible();            // not signed in: the sign-in page
  await page.goto('/admin');
  await expect(page.locator('input[name=method][value=local]')).toBeChecked();      // no AD here: the local account is chosen by itself
  await expect(page.locator('#login-seg')).toBeHidden();
  await page.fill('#username', 'localadmin');
  await page.fill('#password', 'not-the-password');
  await page.click('#login-btn');
  await expect(page.locator('#login-error')).toBeVisible();
  await page.fill('#password', 'Test-only-password-1');
  await page.click('#login-btn');
  await expect(page.locator('#login-form')).toHaveCount(0);
  await expect.poll(async () => (await context.cookies()).some(c => c.name === 'tt_session')).toBeTruthy();
});
