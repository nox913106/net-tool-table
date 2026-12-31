/* What holds for every page made with Vue (ui/), whatever it shows. */
const fs = require('fs');
const path = require('path');
const { test, expect, startWith } = require('./app');

test('leaving a page ends it, and the next one is drawn', async ({ page, api, name }) => {
  const id = await api.card(name, { kind: 'project' });
  await page.goto('/#/help');
  await expect(page.locator('.vue-page .help-sec').first()).toBeVisible();
  for (const [hash, title] of [['#/favorites', '我的最愛'], ['#/help/start', '使用說明'], ['#/tutorials', '教學影片'], ['#/projects', '專案總覽'], ['#/mine', '我的工作'], ['#/history', '歷史區'], [`#/project/${id}`, name], ['#/help', '使用說明'], ['#/weekly', '每週回顧'], ['#/favorites', '我的最愛']]) {
    await page.evaluate(h => { location.hash = h; }, hash);
    await expect(page.locator('#view h1')).toHaveText(title);
    await expect(page.locator('#view > .vue-page')).toHaveCount(1);
  }
  expect(await page.evaluate(() => { const box = document.querySelector('#view').firstElementChild; TTVue.leave(); return box.isConnected; })).toBe(true);   // nothing left to end
});

test('an error inside a page is a script error like any other', async ({ context, baseURL }) => {
  await context.addCookies([{ name: 'tt_session', value: 'tok-boss', url: baseURL }]);
  const page = await context.newPage(), errors = [];                                     // not the page of app.js: that one allows no error
  page.on('pageerror', e => errors.push(e.message));
  await page.goto('/#/help');
  await expect(page.locator('.help-sec').first()).toBeVisible();
  expect(errors).toEqual([]);
  await page.evaluate(() => TTVue.show(document.querySelector('#view'), 'help', { sections: [{ id: 'x', title: 'x', items: [null] }] }));
  await expect.poll(() => errors.length).toBeGreaterThan(0);
  await page.evaluate(() => { location.hash = '#/favorites'; });                          // and the portal goes on
  await expect(page.locator('#view h1')).toHaveText('我的最愛');
});

test('a page the file does not have yet: the script is told, and draws its own', async ({ page }) => {      // read while the server was being upgraded
  await page.goto('/#/help');
  await expect(page.locator('.vue-page .help-sec').first()).toBeVisible();
  expect(await page.evaluate(() => TTVue.open('not-yet', {}))).toBe(false);
  await expect(page.locator('#view > .vue-page')).toHaveCount(1);
  expect(await page.evaluate(() => TTVue.show(document.getElementById('view'), 'not-yet', {}))).toBe(false);
  await page.evaluate(() => { for (const f of ['show', 'open']) { const was = TTVue[f]; TTVue[f] = (...a) => was(...a.map(x => (x === 'links' ? 'not-yet' : x))); } location.hash = '#/favorites'; });
  await expect(page.locator('#view h1')).toHaveText('我的最愛');
  await expect(page.locator('#view > .vue-page')).toHaveCount(0);
});

test('the file of the version before, which cannot be asked: the pages and dialogs of links are the ones before', async ({ page }) => {
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto('/#/help');
  await expect(page.locator('.vue-page .help-sec').first()).toBeVisible();
  await page.evaluate(() => { delete TTVue.has; for (const f of ['show', 'open']) TTVue[f] = () => { throw new Error('asked for a page it does not have'); }; location.hash = '#/'; });
  await expect(page.locator('#view .hero')).toBeVisible();
  await page.locator('.sidebar').getByRole('button', { name: '新增個人連結或資料夾' }).click();
  await expect(page.getByRole('dialog', { name: '新增個人連結' })).toBeVisible();
  await expect(page.locator('#view > .vue-page')).toHaveCount(0);
  expect(errors).toEqual([]);
});

/* nginx sends this rule with every page; the server of these tests is not behind nginx. What it forbids (a template
   compiled in the browser needs eval) would only fail on the real server. */
test('the pages keep to the content rules of nginx', async ({ page, api, name }) => {
  const id = await api.card(name, { kind: 'project' });
  await api.sub(id, `${name}-A`);
  const conf = fs.readFileSync(path.join(__dirname, '../../deploy/nginx/tool-table.conf'), 'utf8');
  const csp = /add_header Content-Security-Policy "(default-src 'self';[^"]+)"/.exec(conf)[1];
  expect(csp).toContain("script-src 'self';");
  await page.route(/^[^#?]*:\d+\/(admin|login|link|dashboard)?(\?.*)?$/, async route => {
    const res = await route.fetch();
    await route.fulfill({ response: res, headers: { ...res.headers(), 'content-security-policy': csp } });
  });
  await page.addInitScript(() => { window.refused = []; document.addEventListener('securitypolicyviolation', e => window.refused.push(`${e.violatedDirective} ${e.blockedURI} ${e.sourceFile}`)); });
  await startWith(page, { vue_pages: true });
  await page.goto('/#/help');
  await expect(page.locator('.vue-page .help-sec').first()).toBeVisible();
  for (const hash of ['#/tutorials', '#/', '#/board', '#/projects', '#/weekly', '#/mine', '#/history']) {
    await page.evaluate(h => { location.hash = h; }, hash);
    await expect(page.locator('#view')).not.toContainText('載入中…');
    await expect(page.locator('#view > *').first()).toBeVisible();
  }
  await page.evaluate(h => { location.hash = h; }, `#/project/${id}`);
  for (const [tab, what] of [['甘特圖', '.g-row'], ['專案看板', '.pj-item'], ['清單', '.pj-row']]) { await page.getByRole('tab', { name: tab }).click(); await expect(page.locator(`.pj-pane ${what}`).first()).toBeVisible(); }
  expect(await page.evaluate(() => window.refused)).toEqual([]);
  await page.goto('/admin#users');
  await expect(page.locator('.vue-page .users-row').nth(1)).toBeVisible();
  expect(await page.evaluate(() => window.refused)).toEqual([]);
  await page.goto('/dashboard?rotate=1');
  await expect(page.locator('#front > .vue-page .dash-total')).toHaveCount(8);
  expect(await page.evaluate(() => window.refused)).toEqual([]);
  await page.goto('/link?code=NONE');
  await expect(page.locator('#front > .vue-page .login-brand h1')).toHaveText('無法連結');
  expect(await page.evaluate(() => window.refused)).toEqual([]);
  await page.context().clearCookies();
  await page.goto('/login');
  await expect(page.locator('#front > .vue-page #login-hint')).toBeVisible();
  expect(await page.evaluate(() => window.refused)).toEqual([]);
  // the rule is really on. Later, by the page itself: what page.evaluate runs directly is exempt
  expect(await page.evaluate(() => new Promise(done => { setTimeout(() => { try { new Function(''); done('allowed'); } catch { done('refused'); } }); }))).toBe('refused');
});
