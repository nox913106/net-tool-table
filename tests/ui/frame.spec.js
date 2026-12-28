/* What is around every page of the portal: the menu on the left, the bar at the top, the search over the page (Ctrl+K) and the menu of the person.
   Made with Vue (ui/src/frame) and the ones before (portal.js, common.js). */
const { test, expect, startWith, onlyVue, bothVersions, chineseInput, fits, day, focusAfter } = require('./app');
const { TREE, MINE, link, dir, open } = require('./site');

const side = page => page.locator('#sidebar'), menu = page => page.locator('#nav-main');
const row = (page, name) => side(page).locator('.tree-row', { has: page.locator('.tree-label', { hasText: new RegExp(`^${name}$`) }) });
const kids = (page, name) => row(page, name).locator('xpath=following-sibling::*[1]');
const body = (page, cls) => page.evaluate(c => document.body.classList.contains(c), cls);
const go = (page, hash) => page.evaluate(h => { location.hash = h; }, hash);
const live = page => page.evaluate(() => TTPortal.reloadTree('live'));
/** The tree of the server is another one from now on. */
const changed = async (page, tree) => { await page.unroute('**/api/nodes/tree'); await page.route('**/api/nodes/tree', r => r.fulfill({ json: tree })); };
/** What the page wants to keep for the account, from now on */
const kept = page => { const all = {}; page.on('request', q => { if (q.method() === 'PUT' && q.url().endsWith('/api/profile')) Object.assign(all, q.postDataJSON().values); }); return all; };
const box = page => page.locator('#palette'), field = page => page.locator('#palette-input'), items = page => page.locator('#palette .palette-item');
const names = where => where.locator('.palette-item-title').allTextContents();

bothVersions(vue => {
  test('the right version is shown', async ({ page }) => {
    await open(page);
    for (const at of ['.topbar', '#sidebar']) await expect(page.locator(at + '[data-v-app]'), at).toHaveCount(vue ? 1 : 0);
    await page.keyboard.press('Control+k');
    await expect(page.locator('#palette[data-v-app], .vue-page #palette')).toHaveCount(vue ? 1 : 0);
  });

  test.describe('the menu', () => {
    test('its pages, and the open one is marked', async ({ page }) => {
      await open(page);
      const labels = () => menu(page).locator('.nav-label').allTextContents();
      expect((await labels()).filter(t => !/賈維斯|AI|教學影片/.test(t))).toEqual(['首頁', '我的最愛', '最近使用', '我的工作', '待辦看板', '專案總覽', '每週回顧', '歷史區', '使用說明']);
      for (const [hash, label] of [['#/', '首頁'], ['#/favorites', '我的最愛'], ['#/recent', '最近使用'], ['#/mine', '我的工作'], ['#/board', '待辦看板'], ['#/projects', '專案總覽'], ['#/weekly', '每週回顧'], ['#/history', '歷史區'], ['#/help', '使用說明'], ['#/help/board', '使用說明']]) {
        await go(page, hash);
        await expect(menu(page).locator('.nav-item.active'), hash).toHaveText(new RegExp('^\\s*' + label));
      }
      await go(page, '#/f/1');
      await expect(menu(page).locator('.nav-item.active')).toHaveCount(0);
    });

    test('a project marks the overview, one that is history marks the history; a filter of the board marks the board', async ({ page, api, name }) => {
      const [id, old] = [await api.card(name, { kind: 'project' }), await api.card(name + '-old', { kind: 'project' })], active = menu(page).locator('.nav-item.active');
      await page.route(/\/api\/tasks(\?.*)?$/, async r => {
        if (r.request().method() !== 'GET') return r.fallback();
        try {
          const res = await r.fetch(), was = await res.json();
          await new Promise(x => setTimeout(x, 300));                        // the cards are there later than the page
          await r.fulfill({ response: res, json: Array.isArray(was) ? was.map(t => (t.id === old ? { ...t, status: 'complete', history: true } : t)) : was });
        } catch { /* the page went on before it was there */ }
      });
      await open(page, '#/project/' + old);
      await expect(active).toHaveAttribute('href', '#/history');
      await go(page, '#/project/' + id);
      await expect(active).toHaveAttribute('href', '#/projects');
      await go(page, '#/board?tag=' + name);
      await expect(active).toHaveAttribute('href', '#/board');
    });

    test('what the settings turn off is not there', async ({ page }) => {
      await open(page, '#/', { settings: { enable_favorites: false, enable_recent: false, board_enabled: false, show_quick_filters: false } });
      expect((await menu(page).locator('.nav-label').allTextContents()).filter(t => !/教學影片/.test(t))).toEqual(['首頁', '使用說明']);
      await expect(page.locator('#filters-section')).toBeHidden();
      await expect(page.locator('#bell-btn')).toBeHidden();
    });

    test('its numbers', async ({ page, api, name }) => {
      await api.card(name, { due_at: day(0), start_at: day(-1) });
      await api.card(name + '-late', { due_at: day(-2), start_at: day(-3) });
      await open(page, '#/', { prefs: { favorites: [111, 13, 999] } });
      const n = (label, sel = '.badge') => menu(page).locator('.nav-item', { hasText: label }).locator(sel);
      await expect(n('我的最愛')).toHaveText('2');                          // not the one that is gone
      await expect(n('待辦看板', '.badge-alert')).toBeVisible();
      await expect.poll(() => page.evaluate(() => document.querySelector('[data-board-badge]').textContent === document.querySelector('#bell-btn .bell-badge').textContent)).toBe(true);     // read together: other tests add cards that are due
      await expect(n('我的工作', '.badge-alert')).toBeVisible();
      await expect(n('我的工作', '.badge-alert')).toHaveAttribute('title', /^\d+ 項逾期、\d+ 項今天到期$/);
    });
  });

  test.describe('the folders', () => {
    test('unfolded and folded, and that is remembered', async ({ page }) => {
      await open(page);
      const saved = kept(page);
      expect(await page.locator('#tree .tree-label').allTextContents()).toEqual(['網路設備', '交換器', '空的資料夾']);       // folders only
      await expect(page.locator('#tree-title')).toHaveText('公用區');
      await expect(row(page, '網路設備').locator('.tree-count')).toHaveText('3');
      await expect(row(page, '交換器')).toBeHidden();
      await row(page, '網路設備').locator('.tree-caret').click();
      await expect(row(page, '交換器')).toBeVisible();
      await expect(row(page, '網路設備')).toHaveAttribute('aria-expanded', 'true');
      expect(new URL(page.url()).hash, 'the arrow does not open the folder').toBe('#/');
      await expect.poll(() => saved.expanded).toEqual([1]);
      await row(page, '網路設備').locator('.tree-caret').click();
      await expect(row(page, '交換器')).toBeHidden();
      await expect.poll(() => saved.expanded).toEqual([]);
    });

    test('the open one is marked, and those around it unfold', async ({ page }) => {
      await open(page, '#/f/11');
      await expect(side(page).locator('.tree-row.active')).toHaveText(/交換器/);
      await expect(row(page, '交換器')).toBeVisible();
      await row(page, '空的資料夾').click();
      await expect(side(page).locator('.tree-row.active')).toHaveText(/空的資料夾/);
      await expect(page.locator('#view')).toContainText('空的資料夾');
      await go(page, '#/');
      await expect(side(page).locator('.tree-row.active')).toHaveCount(0);
    });

    test('mine: with their links, or how to begin', async ({ page }) => {
      await open(page, '#/', { prefs: { expanded: [5] } });
      expect(await page.locator('#tree-personal .tree-label').allTextContents()).toEqual(['我的資料夾', 'Mine', 'Own']);
      await expect(row(page, 'Own')).toHaveAttribute('target', '_blank');
      await expect(row(page, 'Own')).toHaveAttribute('data-node', '6');
      await changed(page, TREE);
      await live(page);
      await expect(page.locator('#tree-personal')).toHaveText('只有你看得到的連結，按 ＋ 新增');
      await page.locator('#personal-add').click();
      await expect(page.getByRole('dialog', { name: '新增個人連結' })).toBeVisible();
    });

    test('links too, without icons and numbers', async ({ page }) => {
      await open(page, '#/', { settings: { sidebar_show_links: true, sidebar_show_icons: false, sidebar_show_counts: false }, prefs: { expanded: [1, 11] } });
      expect(await page.locator('#tree .tree-label').allTextContents()).toEqual(['網路設備', '交換器', 'Core', 'Edge', 'Firewall', 'Alpha', '空的資料夾', 'Portal', 'Notes']);
      await expect(page.locator('#tree .tree-count')).toHaveCount(0);
      await expect(page.locator('#tree .tree-row > .tile')).toHaveCount(0);
      await expect(page.locator('#tree .rail-only .tile')).toHaveCount(9);
      await expect(row(page, 'Core')).toHaveAttribute('href', TREE[0].children[0].children[0].url);
      await expect(row(page, 'Edge'), 'in the same window').not.toHaveAttribute('target', '_blank');
      await expect(row(page, 'Notes'), 'a program').toHaveAttribute('data-launch', '4');
      await expect(kids(page, 'Core')).toHaveCount(0);
    });

    test('changed elsewhere: shown, and what is folded and scrolled stays', async ({ page }) => {
      const many = Array.from({ length: 40 }, (_, i) => dir(100 + i, 'F' + i));
      await page.setViewportSize({ width: 1440, height: 500 });
      await open(page, '#/f/11', { tree: [...TREE, ...many] });
      await expect(row(page, '交換器')).toBeVisible();
      await row(page, '網路設備').locator('.tree-caret').click();             // folded by hand, though the open folder is in it
      await side(page).evaluate(x => { x.scrollTop = x.scrollHeight; });
      expect(await side(page).evaluate(x => x.scrollTop)).toBeGreaterThan(200);
      const at = await row(page, 'F38').boundingBox();
      await changed(page, [...TREE, ...many.slice(0, 39), dir(139, 'renamed')]);
      await live(page);
      await expect(row(page, 'renamed')).toBeVisible();
      await expect(row(page, '交換器')).toBeHidden();
      expect((await row(page, 'F38').boundingBox()).y).toBeCloseTo(at.y, 0);        // not scrollTop: when a page is added to the menu above, the browser scrolls to keep this where it is
    });

    test('changed elsewhere: the focus stays', async ({ page }) => {
      onlyVue(vue, 'the menu before is drawn again');
      await open(page);
      await row(page, '空的資料夾').focus();
      await changed(page, [dir(9, 'new one'), ...TREE]);
      await live(page);
      await expect(row(page, 'new one')).toBeVisible();
      await expect(row(page, '空的資料夾')).toBeFocused();
    });
  });

  test.describe('the quick filters', () => {
    test('from the links, or from the settings', async ({ page }) => {
      await open(page);
      const chips = page.locator('#filters .filter-chip');
      await expect(page.locator('#filters-title')).toHaveText('快速篩選');
      expect(await chips.evaluateAll(l => l.map(x => x.dataset.icon))).toEqual(['🔌', '🔥']);                 // used at least twice
      await chips.last().click();
      await expect(chips.last()).toHaveClass(/active/);
      await expect(page.locator('#view')).toContainText('Firewall');
      await open(page, '#/icon/%F0%9F%93%9D', { settings: { quick_filters_title: '常用', quick_filters: [{ icon: '📝', label: '筆記' }, { icon: 'cisco_switch-icon.png' }] } });
      await page.reload();
      await expect(page.locator('#filters-title')).toHaveText('常用');
      await expect(chips).toHaveText([/筆記$/, /Cisco Switch$/]);
      await expect(chips.first()).toHaveClass(/active/);
    });
  });

  test.describe('folded to icons', () => {
    test('with the button and Ctrl+B; it opens while one points at it', async ({ page }) => {
      await open(page);
      const saved = kept(page), btn = page.locator('#menu-btn');
      await expect(btn).toHaveAttribute('title', '收合側邊欄（Ctrl+B）');
      await expect(btn).toHaveAttribute('aria-expanded', 'true');
      await btn.click();
      expect(await body(page, 'nav-collapsed')).toBe(true);
      await expect(btn).toHaveAttribute('title', '展開側邊欄（Ctrl+B）');
      await expect(btn).toHaveAttribute('aria-expanded', 'false');
      await expect.poll(() => saved.sidebar).toBe('collapsed');
      await expect(menu(page).locator('.nav-label').first()).toBeHidden();
      await side(page).hover();
      await expect(side(page)).toHaveClass(/peek/);
      await expect(menu(page).locator('.nav-label').first()).toBeVisible();
      await page.mouse.move(900, 400);
      await expect(side(page)).not.toHaveClass(/peek/);
      await menu(page).locator('.nav-item').first().focus();
      await expect(side(page), 'with the keyboard').toHaveClass(/peek/);
      await page.locator('#search-trigger').focus();
      await expect(side(page)).not.toHaveClass(/peek/);
      await page.keyboard.press('Control+b');
      expect(await body(page, 'nav-collapsed')).toBe(false);
      await expect.poll(() => saved.sidebar).toBe('expanded');
    });

    test('it does not open by itself when the settings say so, but a link that is dragged there opens it', async ({ page }) => {
      await open(page, '#/', { settings: { sidebar_default: 'collapsed', sidebar_hover_expand: false } });
      expect(await body(page, 'nav-collapsed')).toBe(true);
      await side(page).hover();
      await page.waitForTimeout(400);
      await expect(side(page)).not.toHaveClass(/peek/);
      const fire = type => side(page).evaluate((x, t) => { const d = new DataTransfer(); d.setData('text/uri-list', 'https://example.com/'); x.dispatchEvent(new DragEvent(t, { bubbles: true, cancelable: true, dataTransfer: d })); }, type);
      await fire('dragenter');
      await expect(side(page)).toHaveClass(/peek/);
      await page.evaluate(() => document.dispatchEvent(new Event('dragend')));
      await expect(side(page)).not.toHaveClass(/peek/);
    });
  });

  test.describe('on a phone', () => {
    test.use({ viewport: { width: 390, height: 780 } });

    test('the menu slides in, and goes away again', async ({ page }) => {
      await open(page);
      const btn = page.locator('#menu-btn'), at = () => side(page).evaluate(x => x.getBoundingClientRect().right);
      await expect(btn).toHaveAttribute('title', '開啟選單');
      await expect(btn).toHaveAttribute('aria-expanded', 'false');
      expect(await at()).toBeLessThanOrEqual(0);
      await btn.click();
      await expect.poll(at).toBeGreaterThan(200);
      await expect(btn).toHaveAttribute('aria-expanded', 'true');
      await page.keyboard.press('Escape');
      await expect.poll(at).toBeLessThanOrEqual(0);
      await expect(btn, 'the button knows').toHaveAttribute('aria-expanded', 'false');
      await btn.click();
      await page.locator('#scrim').click({ position: { x: 380, y: 400 } });
      await expect.poll(at).toBeLessThanOrEqual(0);
      await btn.click();
      await menu(page).locator('[data-route="#/favorites"]').click();
      await expect.poll(at).toBeLessThanOrEqual(0);
      await btn.click();
      await menu(page).locator('[data-route="#/favorites"]').click();
      await expect.poll(at, 'the page that is open already').toBeLessThanOrEqual(0);
    });

    test('nothing is cut off', async ({ page }) => {
      await open(page);
      await fits(page);
      const bar = await page.locator('.topbar').evaluate(x => [...x.querySelectorAll('button, a')].filter(b => b.offsetWidth && (b.getBoundingClientRect().right > innerWidth + 1 || b.getBoundingClientRect().left < -7)).map(b => b.id || b.className));
      expect(bar).toEqual([]);
    });
  });

  test.describe('the bar at the top', () => {
    test('names, search box and buttons from the settings', async ({ page }) => {
      await open(page, '#/', { settings: { site_title: '測試入口', site_subtitle: '副標題', favicon: '🧪', search_placeholder: '找什麼？', theme: 'dark', show_admin_button: true } });
      await expect(page).toHaveTitle('測試入口');
      await expect(page.locator('#brand-title')).toHaveText('測試入口');
      await expect(page.locator('#brand-subtitle')).toHaveText('副標題');
      await expect(page.locator('#brand-mark')).toHaveText('🧪');
      await expect(page.locator('#search-trigger-text')).toHaveText('找什麼？');
      await expect(page.locator('#mod-key')).toHaveText('Ctrl');
      await expect(page.locator('#admin-btn')).toHaveAttribute('href', '/admin');
      await expect(page.locator('#clock .clock-time')).toBeVisible();
      await expect(page.locator('#install-btn')).toBeHidden();
      const theme = page.locator('#theme-btn'), html = page.locator('html');
      await expect(theme).toHaveAttribute('title', '主題：深色（點擊切換）');
      await theme.click();
      await expect(theme).toHaveAttribute('title', '主題：跟隨系統（點擊切換）');
      await theme.click();
      await expect(theme).toHaveAttribute('title', '主題：淺色（點擊切換）');
      await expect(html).toHaveAttribute('data-theme', 'light');
      const perf = page.locator('#perf-btn');
      await expect(perf).toHaveAttribute('title', '一般模式（點擊切換省資源模式）');
      await perf.click();
      await expect(perf).toHaveAttribute('title', '省資源模式（點擊恢復動畫效果）');
      await expect(html).toHaveAttribute('data-perf', 'low');
    });

    test('without subtitle, clock and administration', async ({ page }) => {
      await open(page, '#/', { settings: { site_subtitle: '', show_clock: false, show_admin_button: false } });
      await expect(page.locator('#brand-subtitle')).toBeHidden();
      await expect(page.locator('#clock')).toBeHidden();
      await expect(page.locator('#admin-btn')).toBeHidden();
    });

    test('five quick presses on the clock open the administration', async ({ page }) => {
      await page.route(/:\d+\/admin$/, r => r.fulfill({ contentType: 'text/html', body: '<h1>administration</h1>' }));
      await open(page);
      for (let i = 0; i < 5; i++) await page.locator('#clock').click();
      await expect(page.locator('h1')).toHaveText('administration');
    });

    test('the other language', async ({ page }) => {
      let asked = null;
      await page.route('**/api/auth/lang', r => { asked = r.request().postDataJSON(); return r.fulfill({ json: { ok: true } }); });
      await open(page);
      const b = page.locator('.topbar .lang-btn');
      await expect(b).toHaveText('EN');
      await expect(b).toHaveAttribute('title', 'Switch to English');
      const again = page.waitForEvent('load');
      await b.click();
      await expect.poll(() => asked).toEqual({ lang: 'en' });
      await again;                                                             // ended before that, the page would really change the account as it goes: every test after this one would get it
    });

    test('installed as an app, when the browser offers it', async ({ page }) => {
      await open(page);
      const b = page.locator('#install-btn');
      await page.evaluate(() => { const e = new Event('beforeinstallprompt'); e.prompt = () => { window.asked = true; }; e.userChoice = Promise.resolve({ outcome: 'accepted' }); window.dispatchEvent(e); });
      await expect(b).toBeVisible();
      await b.click();
      expect(await page.evaluate(() => window.asked)).toBe(true);
      await expect(b).toBeHidden();
    });

    test('addresses', async ({ page }) => {
      await page.route('**/api/whoami', r => r.fulfill({ json: { ip: '192.0.2.7' } }));
      await page.route('https://ipinfo.io/json', r => r.fulfill({ json: { ip: '198.51.100.4', city: 'Taipei', country: 'TW' }, headers: { 'Access-Control-Allow-Origin': '*' } }));
      await open(page, '#/', { settings: { show_client_ip: true, show_public_ip: true } });
      await expect(page.locator('#netinfo .net-chip')).toHaveText(['192.0.2.7', /^198\.51\.100\.4 · Taipei, TW$/]);
    });
  });

  test.describe('the person', () => {
    const person = page => page.locator('#user-menu .user-btn'), pop = page => page.locator('.user-pop');

    test('who one is, and where one can go', async ({ page }) => {
      await open(page, '#/favorites');
      await person(page).click();
      await expect(pop(page).locator('.role-badge')).toHaveText('看板總管理者（RW）＋系統管理');
      await expect(pop(page).locator('.menu-item')).toHaveText(['管理後台', '公開進度看板', '登出']);
      const r = await pop(page).boundingBox();
      expect(r.x + r.width).toBeLessThanOrEqual(1440);
      await page.locator('#view h1').click();
      await expect(pop(page)).toHaveCount(0);
      await person(page).click();
      await person(page).click();
      await expect(pop(page)).toHaveCount(0);
    });

    test('signed out', async ({ page }) => {
      let out = 0;
      await page.route('**/api/auth/logout', r => { out++; return r.fulfill({ json: { ok: true } }); });
      await page.route(/\/login$/, r => r.fulfill({ contentType: 'text/html', body: '<h1>sign in</h1>' }));
      await open(page);
      await person(page).click();
      await pop(page).getByText('登出').click();
      await expect(page.locator('h1')).toHaveText('sign in');
      expect(out).toBe(1);
    });

    test('a local account changes its password', async ({ page }) => {
      const sent = [];
      await page.route('**/api/auth/me', async r => { const res = await r.fetch(), was = await res.json(); return r.fulfill({ response: res, json: { ...was, user: { ...was.user, source: 'local' } } }); });
      await page.route('**/api/auth/password', async r => {
        sent.push(r.request().postDataJSON());
        await new Promise(x => setTimeout(x, 150));
        return sent.length === 1 ? r.fulfill({ status: 400, json: { detail: '目前的密碼不正確' } }) : r.fulfill({ json: { ok: true } });
      });
      await open(page);
      await person(page).click();
      expect(await focusAfter(pop(page).getByText('修改密碼'))).toBe('目前的密碼');
      const d = page.getByRole('dialog'), f = d.locator('input'), ok = d.getByRole('button', { name: '變更密碼' });
      await expect(d.locator('h3')).toHaveText('修改本機管理員密碼');
      await expect(f.first()).toBeFocused();
      await f.nth(0).fill('wrong');
      await f.nth(1).fill('A-new-password-1');
      await f.nth(2).fill('A-new-password-2');
      await ok.click();
      await expect(page.locator('.toast').last()).toHaveText(/兩次輸入的新密碼不一樣/);
      expect(sent).toEqual([]);
      await f.nth(2).fill('A-new-password-1');
      await ok.click();
      await expect(page.locator('.toast').last()).toHaveText(/目前的密碼不正確/);
      await f.nth(0).fill('right');
      await ok.dblclick();
      await expect(d).toHaveCount(0);
      await expect(page.locator('.toast').last()).toHaveText(/密碼已變更/);
      await page.waitForTimeout(300);
      expect(sent.length, 'a double click changes it once').toBe(2);
      expect(sent[1]).toEqual({ current: 'right', new: 'A-new-password-1' });
    });
  });

  test.describe('the search over the page', () => {
    test('opened with the button, Ctrl+K and /, not while typing', async ({ page }) => {
      await open(page, '#/f/1');
      await page.locator('#search-trigger').click();
      await expect(field(page)).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(box(page)).toBeHidden();
      await page.keyboard.press('/');
      await expect(field(page)).toBeFocused();
      await expect(field(page)).toHaveValue('');
      await page.keyboard.type('a/b');
      await expect(field(page)).toHaveValue('a/b');
      await box(page).click({ position: { x: 5, y: 5 } });
      await expect(box(page), 'beside it').toBeHidden();
      await page.keyboard.press('Control+k');
      await expect(field(page)).toHaveValue('');
    });

    test('opened and given up at once; the focus goes back', async ({ page }) => {
      await open(page);
      await page.locator('#search-trigger').focus();
      await page.evaluate(() => {
        const key = k => (document.activeElement || document.body).dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...k }));
        key({ key: 'k', ctrlKey: true });
        key({ key: 'Escape' });
      });
      await expect(box(page)).toBeHidden();
      await expect(page.locator('#search-trigger')).toBeFocused();
      expect(await body(page, 'modal-open')).toBe(false);
    });

    test('nothing typed: what was used last, the favourites and the folders', async ({ page }) => {
      await open(page, '#/', { prefs: { favorites: [13, 111], recent: [{ id: 3, t: 1 }, { id: 13, t: 1 }] } });
      await page.keyboard.press('Control+k');
      await expect(page.locator('#palette .palette-group')).toHaveText(['最近使用', '我的最愛', '分類']);
      expect(await names(box(page))).toEqual(['Portal', 'Alpha', 'Core', '網路設備', '空的資料夾', '我的資料夾']);       // each once
      await expect(items(page).first()).toHaveClass(/selected/);
      await expect(items(page).nth(2).locator('.palette-item-sub')).toHaveText('網路設備 › 交換器  ·  core111.example.com');
    });

    test('found with the keys', async ({ page, context }) => {
      await page.route('**/api/tasks/search?*', r => r.fulfill({ json: [] }));                    // cards come a moment later, below: the last one is another then
      await open(page);
      await page.keyboard.press('Control+k');
      await page.keyboard.type('e');
      await expect(page.locator('#palette .palette-group').first()).toHaveText('結果');
      const all = await names(box(page)), at = () => page.locator('#palette .palette-item.selected .palette-item-title').textContent();
      expect(all.length).toBeGreaterThan(2);
      expect(await at()).toBe(all[0]);
      await page.keyboard.press('ArrowDown');
      expect(await at()).toBe(all[1]);
      await page.keyboard.press('ArrowUp');
      await page.keyboard.press('ArrowUp');
      expect(await at(), 'round').toBe((await names(box(page))).at(-1));
      await field(page).fill('網路');
      await page.keyboard.press('Enter');
      await expect(box(page)).toBeHidden();
      await expect(page).toHaveURL(/#\/f\/1$/);
      const saved = kept(page);
      await page.keyboard.press('Control+k');
      await page.keyboard.type('core');
      const [tab] = await Promise.all([context.waitForEvent('page'), page.keyboard.press('Enter')]);
      expect(tab.url()).toBe(TREE[0].children[0].children[0].url);
      await tab.close();
      await expect.poll(() => saved.recent?.[0].id).toBe(111);
      await page.keyboard.press('Control+k');
      await page.keyboard.type('edge');
      const [tab2] = await Promise.all([context.waitForEvent('page'), page.keyboard.press('Control+Enter')]);       // it opens in the same window otherwise
      await tab2.close();
      await page.keyboard.press('Control+k');
      await page.keyboard.type('edge');
      await page.keyboard.press('Enter');
      await expect(page).toHaveURL(TREE[0].children[0].children[1].url);
    });

    test('everything on a page of its own, and nothing found', async ({ page }) => {
      await open(page);
      await page.keyboard.press('Control+k');
      await page.keyboard.type('core');
      await page.keyboard.press('Shift+Enter');
      await expect(page).toHaveURL(/#\/search\/core$/);
      await page.keyboard.press('Control+k');
      await page.keyboard.type('no-such-thing-100%');
      await expect(page.locator('#palette .palette-empty')).toHaveText('找不到「no-such-thing-100%」');
      await page.keyboard.press('Enter');
      await expect(page.locator('#view')).toContainText('「no-such-thing-100%」');
    });

    test('cards of the board', async ({ page, api, name }) => {
      const id = await api.card(name, { due_at: day(3) });
      await open(page);
      await page.keyboard.press('Control+k');
      await page.keyboard.type(name);
      await expect(page.locator('#palette .palette-group')).toHaveText(['看板卡片']);
      await expect(items(page)).toHaveCount(1);
      await expect(items(page).first()).toHaveClass(/selected/);
      await items(page).first().click();
      await expect(box(page)).toBeHidden();
      await expect(page.getByRole('dialog', { name: '編輯卡片' })).toBeVisible();
      expect(id).toBeGreaterThan(0);
    });

    test('with the mouse; Chinese input', async ({ page }) => {
      await open(page);
      await page.keyboard.press('Control+k');
      await items(page).nth(1).hover();
      await expect(items(page).nth(1)).toHaveClass(/selected/);
      const ime = await chineseInput(page, []);
      await ime('the search', field(page));
      await expect(box(page)).toBeHidden();
      await page.keyboard.press('Control+k');
      await items(page).filter({ hasText: '空的資料夾' }).click();
      await expect(page).toHaveURL(/#\/f\/2$/);
    });
  });

  test('an address that cannot be read shows the home page', async ({ page }) => {
    await open(page, '#/search/100%');
    await expect(page.locator('#view > *').first()).toBeVisible();
    await go(page, '#/f/1');
    await expect(page.locator('#view')).toContainText('網路設備');
  });

  test.describe('a guest', () => {
    test('sees the links, and whom to ask', async ({ page }) => {
      await page.route('**/api/auth/me', async r => { const res = await r.fetch(), was = await res.json(); return r.fulfill({ response: res, json: { ...was, guest: true, is_admin: false, contacts: [{ name: '管理員甲', department: '工程部', email: 'admin@example.com' }], user: { ...was.user, role: 'guest' } } }); });
      await open(page, '#/', { tree: TREE });
      await expect(page.locator('#guest-notice')).toContainText('你的帳號目前是「訪客」，尚未開通');
      await expect(page.locator('#guest-notice .guest-contacts li')).toHaveText('管理員甲（工程部）admin@example.com');
      await expect(page.locator('#guest-notice')).toContainText('請提供你的帳號：boss');
      expect((await menu(page).locator('.nav-label').allTextContents()).filter(t => !/教學影片/.test(t))).toEqual(['首頁', '我的最愛', '最近使用', '使用說明']);
      await expect(page.locator('#personal-section')).toBeHidden();
      await expect(page.locator('#tree-title')).toHaveText('分類');
      await expect(page.locator('#admin-btn')).toBeHidden();
    });
  });

  test('in English', async ({ page }) => {
    await startWith(page, { vue_pages: vue, lang: 'en' });
    await open(page, '#/', { tree: [dir(1, 'Network', [link(12, 'Firewall')])] });
    await page.locator('#user-menu .user-btn').click();
    await page.evaluate(() => document.querySelector('#search-trigger').click());
    const left = await page.evaluate(() => [...document.querySelectorAll('.topbar *, #sidebar *, #palette *, .user-pop *')].filter(x => !x.children.length && /[\u3400-\u9fff]/.test([x.textContent, x.title, x.placeholder, x.getAttribute('aria-label')].join(' '))).map(x => x.textContent || x.title));
    expect(left.filter(t => !/測試主管|主管|工程部|中|切換為繁體中文/.test(t))).toEqual([]);
  });
});
