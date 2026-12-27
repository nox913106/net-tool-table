/* Every main page opens without a script error and fits the screen, on a computer and on a phone. */
const { test, expect, day, fits } = require('./app');

// true = the page lists the test's own project or its late subtask, so it has really been drawn when that is there
const PAGES = [['首頁', '/#/', false], ['我的工作', '/#/mine', true], ['待辦看板', '/#/board', true], ['專案總覽', '/#/projects', true],
  ['每週回顧', '/#/weekly', true], ['歷史區', '/#/history', false], ['使用說明', '/#/help', false]];

for (const width of [1440, 390]) {
  for (const [title, url, lists] of PAGES) {
    test(`${title} at ${width}`, async ({ page, api, name }) => {
      await page.setViewportSize({ width, height: 850 });
      const p = await api.card(`${name} 名稱很長的專案，用來確認手機上會換行而不是超出螢幕`, { kind: 'project', due_at: day(20) });
      await api.sub(p, `${name}-averyveryverylongsinglewordwithoutanyspaces`, { due_at: day(-1), assignee: 'boss' });
      await page.goto(url);
      const view = page.locator('#view');
      await expect(view).not.toBeEmpty();
      if (title === '每週回顧') {                                            // on a Monday and a Tuesday it opens with the week before
        const next = view.getByRole('button', { name: '下一週' });
        await expect(next).toBeVisible();
        if (await next.isEnabled()) await next.click();
      }
      if (lists) await expect(view.getByText(name).first()).toBeAttached();
      else if (title !== '首頁') await expect(view.locator('h1')).toContainText(title);
      await expect(view).not.toContainText('載入中…');
      await fits(page);
    });
  }

  test(`project page at ${width}`, async ({ page, api, name }) => {
    await page.setViewportSize({ width, height: 850 });
    const p = await api.card(name, { kind: 'project', start_at: day(0), due_at: day(20) });
    await api.sub(p, `${name}-階段一`, { start_at: day(1), due_at: day(4) });
    await page.goto(`/#/project/${p}`);
    await expect(page.getByText(`${name}-階段一`).first()).toBeVisible();
    await fits(page);
  });

  test(`administration at ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 850 });
    await page.goto('/admin');
    await expect(page.getByRole('heading').first()).toBeVisible();
    await fits(page);
  });
}

test.describe('language', () => {
  test.use({ who: 'kim' });
  test('the interface in English', async ({ page, context }) => {
    await context.setExtraHTTPHeaders({ 'Accept-Language': 'en-US' });
    await page.goto('/#/board');
    await expect(page.locator('.lang-btn').first()).toBeVisible();
    await page.locator('.lang-btn').first().click();
    await expect(page.getByRole('button', { name: 'New card' }).first()).toBeVisible();
    await page.locator('.lang-btn').first().click();
    await expect(page.getByRole('button', { name: '新增卡片' }).first()).toBeVisible();
  });
});
