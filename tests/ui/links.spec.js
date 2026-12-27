/* The pages with links and folders: 首頁, a folder, the search, an icon, 我的最愛, 最近使用, and the dialogs that add and change them.
   Made with Vue (ui/src/pages/links) and the ones before (portal.js). */
const { test, expect, startWith, onlyVue, bothVersions, chineseInput, day } = require('./app');

/** A made-up tree: what is in the public area is the same for all tests, so they must not really change it. */
const link = (id, name, f = {}) => ({ id, name, node_type: 'link', url: `https://${name.toLowerCase().replace(/[^a-z]/g, '') || 'site'}${id}.example.com/start`, icon: null, color: null, description: null, new_tab: null, children: [], ...f });
const dir = (id, name, children = [], f = {}) => ({ id, name, node_type: 'folder', url: null, icon: null, color: null, description: null, new_tab: null, children, ...f });
const TREE = [
  dir(1, '網路設備', [
    dir(11, '交換器', [link(111, 'Core', { icon: '🔌', description: '核心交換器' }), link(112, 'Edge', { icon: '🔌', new_tab: false })], { icon: '🧰' }),
    link(12, 'Firewall', { icon: '🔥', description: '防火牆管理' }), link(13, 'Alpha', { color: '#22c55e' }),
  ], { color: '#3b82f6', description: '所有網路設備' }),
  dir(2, '空的資料夾'),
  link(3, 'Portal', { icon: '🔥' }),
  link(4, 'Notes', { url: 'file:///C:/Tools/notes.exe', icon: '📝' }),
];
const MINE = [dir(5, '我的資料夾', [link(51, 'Mine', { personal: true })], { personal: true }), link(6, 'Own', { personal: true })];

/** The page with that tree, and with settings of the site of the test's own. */
async function open(page, hash = '#/', { tree = [...TREE, ...MINE], settings = {}, quick = [], prefs = {} } = {}) {
  await page.route('**/api/nodes/tree', r => r.fulfill({ json: tree }));
  await page.route('**/api/auth-links', r => r.fulfill({ json: quick }));
  await page.route('**/api/settings', async r => { const res = await r.fetch(); await r.fulfill({ response: res, json: { ...await res.json(), ...settings } }); });
  await page.context().route(u => u.hostname.endsWith('example.com'), r => r.fulfill({ contentType: 'text/html', body: 'elsewhere' }));
  await page.addInitScript(p => { if (!sessionStorage.getItem('set')) { sessionStorage.setItem('set', '1'); for (const [k, v] of Object.entries(p)) localStorage.setItem('tt:' + k, JSON.stringify(v)); } }, prefs);
  await page.goto('/' + hash);
  await expect(page.locator('#view > *').first()).toBeAttached();
}
const view = page => page.locator('#view');
const card = (page, name) => view(page).locator('.card', { has: page.locator('.card-title', { hasText: new RegExp(`^${name}$`) }) });
const titles = where => where.locator('.card-title').allTextContents();
const toast = (page, text) => page.locator('.toast', { hasText: text }).last();           // others may come at the same time, such as a card of another test that is due

bothVersions(vue => {
  test('the right version is shown', async ({ page }) => {
    for (const hash of ['#/', '#/f/1', '#/favorites', '#/recent', '#/search/core', '#/icon/%F0%9F%94%A5']) {
      await open(page, hash);
      await expect(page.locator('#view > .vue-page'), hash).toHaveCount(vue ? 1 : 0);
    }
  });

  test.describe('home', () => {
    const SECTIONS = [{ type: 'message', title: '公告' }, { type: 'quick_links' }, { type: 'favorites', limit: 2 }, { type: 'recent', limit: 1 }, { type: 'roots', style: 'compact' },
      { type: 'folder', node_id: 11, title: '常用設備' }, { type: 'folder', node_id: 2 }, { type: 'folder', node_id: 999 }, { type: 'no-such-thing' }];

    test('its sections, in the order of the settings', async ({ page }) => {
      await open(page, '#/', { settings: { site_title: '測試入口', site_subtitle: '一句話', home_message: '今晚維護', home_sections: SECTIONS, quick_links_title: '登入點', enable_favorites: true, enable_recent: true },
        quick: [{ region: '南部', items: [{ name: 'S1', url: 'https://s1.example.com' }] }, { region: '', items: [{ name: 'N1', url: 'https://n1.example.com' }, { name: 'N2', url: 'https://n2.example.com' }] }],
        prefs: { favorites: [111, 999, 12, 3], recent: [{ id: 13, t: 1 }, { id: 3, t: 0 }] } });
      const v = view(page);
      await expect(v.locator('h1')).toHaveText('測試入口');
      await expect(v.locator('.hero-sub')).toHaveText('一句話');
      await expect(v.locator('.callout')).toContainText('公告今晚維護');
      expect((await v.locator('.section-title').allTextContents()).map(x => x.trim())).toEqual(['登入點', '我的最愛', '最近使用', '公用區', '常用設備', '空的資料夾', '個人區'].map(x => expect.stringContaining(x)));
      const part = title => v.locator('.section', { has: page.locator('.section-title', { hasText: title }) });
      expect(await part('登入點').locator('.chip').allTextContents()).toEqual(['S1', 'N1', 'N2']);                 // without a region last
      await expect(part('登入點').locator('.quick-group-label')).toHaveText('南部');
      expect(await titles(part('我的最愛'))).toEqual(['Core', 'Firewall']);                                        // two at most; what is gone is left out
      await expect(part('我的最愛').getByRole('link', { name: '全部' })).toHaveAttribute('href', '#/favorites');
      expect(await titles(part('最近使用'))).toEqual(['Alpha']);
      expect(await titles(part('公用區'))).toEqual(['網路設備', '空的資料夾', 'Portal', 'Notes']);
      await expect(part('公用區').locator('.cards')).toHaveClass(/cards-compact/);
      expect(await titles(part('常用設備'))).toEqual(['Core', 'Edge']);
      await expect(part('常用設備').getByRole('link', { name: '開啟' })).toHaveAttribute('href', '#/f/11');
      await expect(part('空的資料夾')).toContainText('這個資料夾目前沒有項目');
      expect(await titles(part('個人區'))).toEqual(['我的資料夾', 'Own']);
    });

    test('what is empty: a hint for the favourites, nothing for the rest', async ({ page }) => {
      await open(page, '#/', { tree: [], settings: { home_message: '', home_sections: SECTIONS, enable_favorites: true, enable_recent: true } });
      expect((await view(page).locator('.section-title').allTextContents()).map(x => x.trim())).toEqual(['我的最愛', '個人區'].map(x => expect.stringContaining(x)));
      await expect(view(page).locator('.hint-card').first()).toContainText('在任何連結卡片上點 ☆');
      await expect(view(page).locator('.hint-card').last()).toContainText('這裡只有你看得到');
    });

    test('what the settings turn off is not there', async ({ page }) => {
      await open(page, '#/', { settings: { home_sections: SECTIONS, home_message: '', enable_favorites: false, enable_recent: false }, prefs: { favorites: [3], recent: [{ id: 3, t: 0 }] } });
      await expect(card(page, 'Portal')).toHaveCount(1);
      await expect(view(page)).not.toContainText('我的最愛');
      await expect(view(page)).not.toContainText('最近使用');
      await expect(view(page).locator('.fav-btn')).toHaveCount(0);
    });

    test.describe('a guest', () => {
      test.use({ who: 'gus' });
      test('has no 個人區, and is told when there is nothing yet', async ({ page }) => {
        await open(page, '#/', { tree: TREE, settings: { home_sections: [{ type: 'roots' }] } });
        await expect(view(page).locator('.section-title')).toHaveText(/所有分類/);
        await open(page, '#/', { tree: [] });
        await page.reload();
        await expect(view(page).locator('.empty')).toContainText('管理員還沒有在入口加入連結');
      });
    });

    test('the board: its cards, a new one, and one that is opened', async ({ page, api, name }) => {
      await api.card(name, { due_at: day(3) });
      const project = await api.card(name + '-專案', { kind: 'project' });
      await open(page, '#/', { settings: { home_sections: [{ type: 'board', title: '團隊看板', hide_closed: true }] } });
      const board = view(page).locator('.section-board');
      await expect(board.locator('.section-title')).toHaveText(/團隊看板/);
      await expect(board.getByRole('link', { name: '開啟' })).toHaveAttribute('href', '#/board');
      const one = board.locator(`.kb-card[data-id="${project}"]`);
      await expect(one).toBeVisible();
      expect(await board.locator('.kb-col').evaluateAll(l => l.map(x => x.dataset.status))).not.toContain('complete');
      await expect(board.locator('.kb-people-bar, .kb-pp')).toHaveCount(0);
      await one.locator('.kb-card-title').click();                                          // the card, also of a project: its page is one press further
      await expect(page.getByRole('dialog', { name: '編輯卡片' })).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog', { name: '編輯卡片' })).toHaveCount(0);
      await board.locator('.section-head').getByRole('button', { name: '新增' }).click();
      await expect(page.getByRole('dialog', { name: '新增卡片' })).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog', { name: '新增卡片' })).toHaveCount(0);
      if (!vue) await page.evaluate(() => { TTBoard.refresh = () => {}; });                  // the board before Vue takes the box away when a card changes somewhere, as in the tests that run beside this one
      await board.locator('.kb-col[data-status="ongoing"] .kb-add').click();
      await board.locator('input.kb-quick').fill(name + '-快速');
      await page.keyboard.press('Enter');
      await expect(board.locator('.kb-card', { hasText: name + '-快速' })).toBeVisible();
    });

    test('a card is dragged to another column', async ({ page, api, name }) => {
      const id = await api.card(name, { status: 'new' });
      await api.card(name + '-乙', { status: 'pending' });
      await open(page, '#/', { settings: { home_sections: [{ type: 'board' }] } });
      const col = s => view(page).locator(`.kb-col[data-status="${s}"]`);
      await expect(col('new').locator(`.kb-card[data-id="${id}"]`)).toBeVisible();
      await col('new').locator(`.kb-card[data-id="${id}"]`).dragTo(col('pending').locator('.kb-list'));
      await expect.poll(async () => (await api.get(id)).status).toBe('pending');
      await expect(col('pending').locator(`.kb-card[data-id="${id}"]`)).toBeVisible();
    });

    test('what is typed on the board stays when a link is added elsewhere', async ({ page, api, name }) => {
      onlyVue(vue, 'the page before draws the whole home page again after an edit made on it');
      await api.card(name, { status: 'ongoing' });
      await open(page, '#/', { settings: { home_sections: [{ type: 'board' }, { type: 'roots' }] } });
      await view(page).locator('.kb-col[data-status="ongoing"] .kb-add').click();
      const box = view(page).locator('input.kb-quick');
      await box.fill('打到一半');
      await page.unroute('**/api/nodes/tree');
      await page.route('**/api/nodes/tree', r => r.fulfill({ json: [...TREE, link(7, 'Later')] }));
      await page.evaluate(() => TTPortal.reloadTree());
      await expect(card(page, 'Later')).toBeVisible();
      await expect(box).toHaveValue('打到一半');
      await expect(box).toBeFocused();
    });
  });

  test.describe('a folder', () => {
    test('where it is, what it holds, and what a card says', async ({ page }) => {
      await open(page, '#/f/1', { settings: { show_descriptions: true, show_link_host: true, open_links_in_new_tab: true } });
      const v = view(page);
      await expect(v.locator('h1')).toHaveText('網路設備');
      await expect(v.locator('.page-desc')).toHaveText('所有網路設備');
      await expect(v.locator('.page-meta')).toHaveText('1 個資料夾 · 2 個連結');
      expect(await titles(v.locator('.section').nth(0))).toEqual(['交換器']);
      expect(await titles(v.locator('.section').nth(1))).toEqual(['Firewall', 'Alpha']);
      await expect(card(page, '交換器')).toHaveAttribute('href', '#/f/11');
      await expect(card(page, '交換器')).toContainText('2 個連結');
      await expect(card(page, '交換器').locator('.card-preview .tile')).toHaveCount(2);
      const wall = card(page, 'Firewall');
      await expect(wall).toHaveAttribute('href', 'https://firewall12.example.com/start');
      await expect(wall).toHaveAttribute('target', '_blank');
      await expect(wall).toHaveAttribute('rel', 'noopener');
      await expect(wall).toHaveAttribute('title', 'Firewall\n防火牆管理\nhttps://firewall12.example.com/start');
      await expect(wall.locator('.card-desc')).toHaveText('防火牆管理');
      await expect(wall.locator('.card-meta')).toHaveText('firewall12.example.com');
      expect(await wall.evaluate(x => x.style.getPropertyValue('--card-color'))).toBe('#3b82f6');       // of the folder
      expect(await card(page, 'Alpha').evaluate(x => x.style.getPropertyValue('--card-color'))).toBe('#22c55e');
      await card(page, '交換器').click();
      await expect(v.locator('h1')).toHaveText('交換器');
      await expect(card(page, 'Edge')).not.toHaveAttribute('target', '_blank');                         // of its own
      expect((await v.locator('.crumbs').textContent()).trim()).toBe('首頁網路設備交換器');
      await v.locator('.crumbs').getByRole('link', { name: '網路設備' }).click();
      await expect(v.locator('h1')).toHaveText('網路設備');
    });

    test('descriptions and addresses can be left out', async ({ page }) => {
      await open(page, '#/f/1', { settings: { show_descriptions: false, show_link_host: false } });
      await expect(card(page, 'Firewall')).toBeVisible();
      await expect(view(page).locator('.card.is-link .card-meta, .card-desc')).toHaveCount(0);
      expect((await view(page).locator('.page-desc').allTextContents()).join('')).toBe('');
    });

    test('as a list, and that is remembered', async ({ page }) => {
      await open(page, '#/f/1');
      await expect(view(page).locator('.cards-grid')).toHaveCount(2);
      await view(page).getByRole('button', { name: '清單' }).click();
      await expect(view(page).locator('.cards-list')).toHaveCount(2);
      await expect(view(page).getByRole('button', { name: '清單' })).toHaveAttribute('aria-pressed', 'true');
      await expect(view(page).locator('.card-preview')).toHaveCount(0);
      await page.evaluate(() => { location.hash = '#/f/11'; });
      await expect(view(page).locator('h1')).toHaveText('交換器');
      await expect(view(page).locator('.cards-list')).toHaveCount(1);
    });

    test('empty ones, and one that is not there', async ({ page }) => {
      await open(page, '#/f/2');
      await expect(view(page).locator('.empty')).toContainText('到管理後台為這個資料夾新增項目');
      await expect(view(page).getByRole('button', { name: '清單' })).toHaveCount(0);
      await open(page, '#/f/8', { tree: [dir(8, '空的', [], { personal: true })] });
      await page.reload();
      await expect(view(page).locator('.empty')).toContainText('用右上角的按鈕新增連結或資料夾');
      await expect(view(page).getByRole('button', { name: '新增資料夾' })).toBeVisible();
      await page.evaluate(() => { location.hash = '#/f/77777'; });
      await expect(view(page).locator('.hero')).toBeVisible();                                          // the home page
    });

    test('a program is started, not opened', async ({ page }) => {
      await page.route('**/api/local/status', r => r.fulfill({ json: { enabled: true, allowed: true } }));
      const asked = [];
      await page.route('**/api/launch/*', r => { asked.push(new URL(r.request().url()).pathname); return r.fulfill({ json: { ok: true } }); });
      await open(page, '#/', { settings: { home_sections: [{ type: 'roots' }], show_link_host: true } });
      const prog = card(page, 'Notes');
      await expect(prog).toHaveClass(/is-program/);
      await expect(prog.locator('.card-meta')).toHaveText('本機程式 · notes.exe');
      await prog.click();
      await expect(toast(page, '已啟動「Notes」')).toBeVisible();
      expect(asked).toEqual(['/api/launch/4']);
      expect(new URL(page.url()).hash).toBe('#/');
    });

    test('the place on the page stays when something changes elsewhere', async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 420 });
      const many = n => [dir(1, '很多', Array.from({ length: n }, (_, i) => link(100 + i, `L${String.fromCharCode(65 + i)}`)))];
      await open(page, '#/f/1', { tree: many(14) });
      await card(page, 'LF').scrollIntoViewIfNeeded();
      await card(page, 'LF').focus();
      const y = await page.evaluate(() => window.scrollY);
      await page.unroute('**/api/nodes/tree');
      await page.route('**/api/nodes/tree', r => r.fulfill({ json: many(15) }));
      await page.evaluate(() => TTPortal.reloadTree('live'));
      await expect(card(page, 'LO')).toBeAttached();
      expect(await page.evaluate(() => window.scrollY)).toBe(y);
      if (vue) await expect(card(page, 'LF')).toBeFocused();                                             // the page before loses it
    });
  });

  test.describe('favourites and what was opened', () => {
    test('a star on a card, everywhere it is shown', async ({ page }) => {
      await open(page, '#/f/1');
      const star = card(page, 'Firewall').getByRole('button', { name: '加入或移除最愛' });
      await star.click();
      await expect(toast(page, '已加入最愛')).toBeVisible();
      await expect(star).toHaveClass(/\bon\b/);
      await expect(page.locator('#nav-main [data-route="#/favorites"] .badge')).toHaveText('1');
      expect(new URL(page.url()).hash).toBe('#/f/1');                                                    // the link itself is not opened
      await page.evaluate(() => { location.hash = '#/favorites'; });
      await expect(view(page).locator('.page-meta')).toHaveText('1 個項目 · 只存在這個瀏覽器');
      await expect(card(page, 'Firewall').locator('.card-meta')).toHaveText('網路設備');                 // where it is
      await card(page, 'Firewall').getByRole('button', { name: '加入或移除最愛' }).click();
      await expect(toast(page, '已從最愛移除')).toBeVisible();
      await expect(view(page).locator('.empty')).toContainText('還沒有最愛');
    });

    test('on the home page: the star shows at once', async ({ page }) => {
      await open(page, '#/', { settings: { home_sections: [{ type: 'favorites' }, { type: 'roots' }], enable_favorites: true } });
      await card(page, 'Portal').getByRole('button', { name: '加入或移除最愛' }).click();
      await expect(card(page, 'Portal')).toHaveCount(2);
      await card(page, 'Portal').first().getByRole('button', { name: '加入或移除最愛' }).click();
      await expect(card(page, 'Portal')).toHaveCount(1);
      await expect(card(page, 'Portal').locator('.fav-btn')).not.toHaveClass(/\bon\b/);
    });

    test('what was opened comes first, and can be cleared', async ({ page, context }) => {
      await open(page, '#/recent');
      await expect(view(page).locator('.empty')).toContainText('還沒有使用紀錄');
      await page.evaluate(() => { location.hash = '#/f/1'; });
      for (const name of ['Alpha', 'Firewall']) {
        const [other] = await Promise.all([context.waitForEvent('page'), card(page, name).click()]);
        await other.close();
      }
      await page.evaluate(() => { location.hash = '#/recent'; });
      await expect(view(page).locator('h1')).toHaveText('最近使用');
      expect(await titles(view(page))).toEqual(['Firewall', 'Alpha']);
      await view(page).getByRole('button', { name: '清除紀錄' }).click();
      await expect(view(page).locator('.empty')).toBeVisible();
      await expect(view(page).getByRole('button', { name: '清除紀錄' })).toHaveCount(0);
    });
  });

  test.describe('looked for', () => {
    test('by name first, then what only mentions it', async ({ page }) => {
      await page.route('**/api/tasks/search?*', r => r.fulfill({ json: [] }));                  // other tests have cards that mention it
      await open(page, '#/search/' + encodeURIComponent('網路設備'));
      await expect(view(page).locator('h1')).toHaveText('「網路設備」');
      expect(await titles(view(page))).toEqual(['網路設備', 'Alpha', 'Core', 'Edge', 'Firewall', '交換器']);
      await expect(card(page, 'Core').locator('.card-meta')).toHaveText('網路設備 › 交換器');
      await expect(view(page).locator('.page-meta')).toHaveText('6 筆結果');
    });

    test('cards of the board too', async ({ page, api, name }) => {
      const id = await api.card(name + ' firewall');
      await open(page, '#/search/' + encodeURIComponent('firewall'));
      const hit = view(page).locator('.kb-hit', { hasText: name });
      await expect(hit).toBeVisible();
      await expect(view(page).locator('.section-title')).toContainText('看板卡片（');
      await expect(view(page).locator('.kb-hits-links')).toHaveText('連結（1）');
      await expect(view(page).locator('.page-meta')).toHaveText(/^1 個連結 · \d+ 張卡片$/);
      await hit.focus();
      await page.keyboard.press('Enter');
      await expect(page.getByRole('dialog', { name: '編輯卡片' })).toBeVisible();
      expect(await page.evaluate(() => document.querySelector('.kb-ed-modal').cardId())).toBe(id);
    });

    test('only on the board, and nowhere', async ({ page, api, name }) => {
      await api.card(name);
      await open(page, '#/search/' + encodeURIComponent(name));
      await expect(view(page).locator('.kb-hit')).toHaveCount(1);
      await expect(view(page).locator('.empty')).toHaveCount(0);
      await page.evaluate(() => { location.hash = '#/search/' + encodeURIComponent('沒有這種東西'); });
      await expect(view(page).locator('h1')).toHaveText('「沒有這種東西」');
      await expect(view(page).locator('.empty')).toContainText('找不到符合的項目');
      await expect(view(page).getByRole('button', { name: '清單' })).toHaveCount(0);
    });

    test('by an icon', async ({ page }) => {
      await open(page, '#/', { settings: { show_quick_filters: true, quick_filters: [], quick_filters_title: '類型' } });
      await page.locator('#filters .filter-chip', { hasText: '🔥' }).click();
      await expect(view(page).locator('h1')).toHaveText('🔥');
      await expect(view(page).locator('.page-meta')).toHaveText('2 個連結');
      expect(await titles(view(page))).toEqual(['Firewall', 'Portal']);
      await page.evaluate(() => { location.hash = '#/icon/' + encodeURIComponent('🛸'); });
      await expect(view(page).locator('.empty')).toContainText('沒有符合的連結');
    });
  });
});
