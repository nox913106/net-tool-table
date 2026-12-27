/* 使用說明 (#/help): the same tests for the page made with Vue and for the one before it. */
const { test, expect, fits, startWith, withoutJarvis } = require('./app');

for (const vue of [true, false]) {
  test.describe(vue ? 'Vue' : 'before', () => {
    const shown = page => page.locator('.help-item:visible');
    const open = async (page, hash = '#/help', o = {}) => {
      await startWith(page, { vue_pages: vue, ...o });
      await page.goto('/' + hash);
      await expect(page.locator('.help-sec').first()).toBeVisible();
      await expect(page.locator('#view > .vue-page')).toHaveCount(vue ? 1 : 0);                  // really that version
    };

    test('every section is listed and open', async ({ page }) => {
      await open(page);
      const secs = await page.locator('.help-sec').count();
      expect(secs).toBeGreaterThan(15);
      await expect(page.locator('.help-toc-item')).toHaveCount(secs);
      await expect(page.locator('.help-item:not([open])')).toHaveCount(0);
      await expect(page.locator('.help-toc-item').first()).toHaveText('開始使用');
      await expect(page.locator('.help-sec').first().locator('h2')).toHaveText('開始使用');
      await expect(page.locator('.help-text code').first()).toBeVisible();              // the texts are HTML, not shown as tags
      await expect(page).toHaveURL(/#\/help$/);
    });

    test('search finds items and sections, and opens what it finds', async ({ page }) => {
      await open(page);
      const all = await shown(page).count();
      await page.getByRole('button', { name: '全部收合' }).click();
      await page.getByLabel('搜尋說明').fill('登入  訪客');                             // every word, in any order
      await expect.poll(() => shown(page).count()).toBeLessThan(all);
      const n = await shown(page).count();
      expect(n).toBeGreaterThan(0);
      for (const t of await shown(page).evaluateAll(l => l.map(d => [d.open, d.closest('.help-sec').textContent]))) {
        expect(t[0], 'opened').toBe(true);
        expect(t[1]).toMatch(/登入[\s\S]*訪客|訪客[\s\S]*登入/);
      }
      await expect(page.locator('.help-toc-item:visible')).toHaveCount(await page.locator('.help-sec:visible').count());
      const title = await page.locator('.help-sec h2').nth(3).textContent();             // a section's name shows all of that section
      await page.getByLabel('搜尋說明').fill(title);
      await expect(page.locator('.help-sec').nth(3).locator('.help-item[hidden]')).toHaveCount(0);
      await page.getByLabel('搜尋說明').fill('沒有這種說明xyz');
      await expect(page.getByText('找不到符合的說明。')).toBeVisible();
      await expect(shown(page)).toHaveCount(0);
      await page.getByLabel('搜尋說明').fill('');
      await expect(shown(page)).toHaveCount(all);
      await expect(page.getByText('找不到符合的說明。')).toBeHidden();
    });

    test('open all, close all, and items opened by hand', async ({ page }) => {
      await open(page);
      const isOpen = () => page.locator('.help-item[open]').count();
      const all = await isOpen();
      await page.getByRole('button', { name: '全部收合' }).click();
      expect(await isOpen()).toBe(0);
      await page.locator('.help-item summary').nth(1).click();
      await expect.poll(isOpen).toBe(1);
      await page.getByRole('button', { name: '全部收合' }).click();                      // also the one opened by hand
      await expect.poll(isOpen).toBe(0);
      await page.getByRole('button', { name: '全部展開' }).click();
      await expect.poll(isOpen).toBe(all);
      await page.locator('.help-item summary').nth(1).click();
      await expect.poll(isOpen).toBe(all - 1);
      await page.getByRole('button', { name: '全部展開' }).click();
      await expect.poll(isOpen).toBe(all);
    });

    test('the list of sections, and a link to one', async ({ page }) => {
      await open(page);
      const id = (await page.locator('.help-sec').nth(6).getAttribute('id')).replace('help-', '');
      await page.getByRole('button', { name: '全部收合' }).click();
      await page.locator('.help-toc-item').nth(6).click();
      await expect(page).toHaveURL(new RegExp(`#/help/${id}$`));
      await expect(page.locator(`#help-${id}`)).toBeInViewport();
      await expect(page.locator(`#help-${id} .help-item:not([open])`)).toHaveCount(0);
      expect(await page.locator('.help-item[open]').count()).toBe(await page.locator(`#help-${id} .help-item`).count());
      await page.goto('about:blank');
      await page.goto(`/#/help/${id}`);
      await expect(page.locator(`#help-${id}`)).toBeInViewport();
      expect(await page.evaluate(() => scrollY)).toBeGreaterThan(200);
      await page.evaluate(() => { location.hash = '#/help'; });                          // the page again, from the top
      await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
    });

    test('in English', async ({ page }) => {
      await open(page, '#/help', { lang: 'en' });
      await expect(page.getByRole('heading', { level: 1 })).toHaveText('Help');
      await expect(page.locator('#view')).not.toContainText(/[\u4e00-\u9fff]{12,}/);
      await page.setViewportSize({ width: 390, height: 850 });
      await fits(page);
    });

    test('a standalone copy says nothing about 賈維斯', async ({ page }) => {
      await open(page);
      await expect(page.locator('#view')).toContainText('賈維斯');
      const all = await page.locator('.help-sec').count();
      await withoutJarvis(page);
      await page.reload();
      await expect(page.locator('.help-sec').first()).toBeVisible();
      expect(await page.evaluate(() => !!window.TTAIPM)).toBe(false);
      await expect(page.locator('#view')).not.toContainText('賈維斯');
      expect(await page.locator('.help-sec').count()).toBeLessThan(all);
      await page.getByLabel('搜尋說明').fill('賈維斯');
      await expect(page.getByText('找不到符合的說明。')).toBeVisible();
    });
  });
}
