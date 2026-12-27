/* The pages of the portal that show links and folders, while these are changed: made with Vue (ui/src/pages/links) and the ones before (portal.js). */
const { test, expect, bothVersions, day } = require('./app');

/** A personal folder with one link in it, opened. */
const folder = async (page, api, name) => {
  const make = body => api.call('POST', '/api/my/nodes', body);
  const box = await make({ name, node_type: 'folder', parent_id: null });
  const link = await make({ name: name + '-甲', node_type: 'link', url: 'https://example.com/a', parent_id: box.id });
  await page.route('**/api/icons/fetch', r => r.fulfill({ json: { icon: '' } }));          // the server does not look for the icon of a site
  await page.goto('/#/f/' + box.id);
  await expect(page.locator('#view')).toContainText(name + '-甲');
  return { box, link, rename: to => api.call('PUT', '/api/my/nodes/' + link.id, { name: to, url: 'https://example.com/a' }) };
};
const live = page => page.evaluate(() => TTPortal.reloadTree('live'));

bothVersions(vue => {
  test('a link that is added is there at once', async ({ page, api, name }) => {
    await folder(page, api, name);
    await page.locator('#view').getByRole('button', { name: '新增連結' }).click();
    const dialog = page.getByRole('dialog', { name: '新增個人連結' });
    await dialog.getByLabel('名稱').fill(name + '-乙');
    await dialog.getByLabel('網址').fill('https://example.com/b');
    await dialog.locator('.modal-foot .btn-primary').click();
    await expect(dialog).toHaveCount(0);
    await expect(page.locator('#view')).toContainText(name + '-乙');
    await expect(page.locator('#sidebar .tree-row.active'), 'the open folder is marked').toContainText(name);
  });

  test('a star changes the menu: the page stays marked in it, and its numbers stay', async ({ page, api, name }) => {
    await api.card(name + '-卡', { due_at: day(0) });
    const f = await folder(page, api, name), menu = page.locator('#nav-main');
    await page.goto('/#/');
    await page.reload();
    await expect(menu.locator('[data-board-badge]')).toBeVisible();
    // other tests add cards at the same time: compared with the bell, not with the number a moment ago
    const number = () => page.evaluate(() => { const b = document.querySelector('#nav-main [data-board-badge]'); return [b.hidden, b.textContent > 0, b.textContent === document.querySelector('#bell-btn .bell-badge').textContent]; });
    await page.evaluate(id => { location.hash = '#/f/' + id; }, f.box.id);
    await page.locator('#view .fav-btn').click();
    await expect(menu.locator('[data-route="#/favorites"] .badge')).toHaveText('1');
    expect(await number()).toEqual([false, true, true]);
    await page.evaluate(() => { location.hash = '#/favorites'; });
    await expect(menu.locator('.active')).toHaveAttribute('data-route', '#/favorites');
    await page.locator('#view .fav-btn').click();
    await expect(menu.locator('[data-route="#/favorites"] .badge')).toHaveCount(0);
    await expect(menu.locator('.active')).toHaveAttribute('data-route', '#/favorites');
  });

  test('a change made elsewhere shows, and the page stays where it was', async ({ page, api, name }) => {
    await page.setViewportSize({ width: 390, height: 500 });
    const f = await folder(page, api, name);
    for (let i = 0; i < 12; i++) await api.call('POST', '/api/my/nodes', { name: `${name}-${i}`, node_type: 'link', url: 'https://example.com/' + i, parent_id: f.box.id });
    await live(page);
    await expect(page.locator('#view')).toContainText(name + '-11');
    await page.evaluate(() => window.scrollTo(0, 300));
    await f.rename(name + '-丙');
    await live(page);
    await expect(page.locator('#view')).toContainText(name + '-丙');
    expect(await page.evaluate(() => window.scrollY)).toBe(300);
  });

  test('the home page: after an edit made here, but not under what is being typed when someone else changes something', async ({ page, api, name }) => {
    const f = await folder(page, api, name);
    await page.goto('/#/');
    await expect(page.locator('#view')).toContainText(name);
    await page.locator('#view > *').first().evaluate(x => { x.mine = true; });
    await api.call('PUT', '/api/my/nodes/' + f.box.id, { name: name + '-改' });
    await live(page);
    await page.waitForTimeout(150);
    expect(await page.locator('#view > *').first().evaluate(x => x.mine)).toBe(true);
    await page.evaluate(() => { window.scrollTo(0, 200); window.was = window.scrollY; return TTPortal.reloadTree(); });
    await expect(page.locator('#view')).toContainText(name + '-改');
    expect(await page.evaluate(() => window.scrollY - window.was)).toBe(0);
  });

  test('on a phone, a link added from the side menu leaves the menu open', async ({ page, api, name }) => {
    await page.setViewportSize({ width: 390, height: 800 });
    await folder(page, api, name);
    await page.getByRole('button', { name: '開啟選單' }).click();
    await page.locator('.sidebar').getByRole('button', { name: '新增個人連結或資料夾' }).click();
    const dialog = page.getByRole('dialog', { name: '新增個人連結' });
    await dialog.getByLabel('名稱').fill(name + '-戊');
    await dialog.getByLabel('網址').fill('https://example.com/c');
    await dialog.locator('.modal-foot .btn-primary').click();
    await expect(dialog).toHaveCount(0);
    await expect(page.locator('.sidebar')).toContainText(name + '-戊');
    expect(await page.evaluate(() => document.body.classList.contains('nav-open'))).toBe(true);
  });

  test('under an open dialog: Vue changes the page in its place, the one before leaves it', async ({ page, api, name }) => {
    const f = await folder(page, api, name);
    await page.locator('#view').getByRole('button', { name: '新增連結' }).click();
    const box = page.getByRole('dialog', { name: '新增個人連結' }).getByLabel('名稱');
    await box.fill('打到一半');
    await f.rename(name + '-丁');
    await live(page);
    await page.waitForTimeout(150);
    await expect(page.locator('#view')).toContainText(name + (vue ? '-丁' : '-甲'));
    await expect(box).toHaveValue('打到一半');
    await expect(page.locator('#sidebar .tree-row.active'), 'the open folder is marked').toContainText(name);
    await expect(box).toBeFocused();
  });

  test('a page without links is not drawn again', async ({ page, api, name }) => {
    const f = await folder(page, api, name);
    for (const [hash, title] of [['#/help', '使用說明'], ['#/mine', '我的工作'], ['#/history', '歷史區'], ['#/weekly', '每週回顧'], ['#/projects', '專案總覽'], ['#/board', '待辦看板']]) {
      await page.evaluate(h => { location.hash = h; }, hash);
      await expect(page.locator('#view h1')).toHaveText(title);                               // the page changes a moment after the address
      await expect(page.locator('#view')).not.toContainText('載入中…');
      await page.locator('#view > *').first().evaluate(x => { x.mine = true; });
      await f.rename(name + hash);
      await live(page);
      await page.waitForTimeout(150);
      expect(await page.locator('#view > *').first().evaluate(x => x.mine), hash).toBe(true);
    }
  });
});
