/* What is around every page of the administration: the menu on the left, the head of the page, and what is said on top of all of them.
   Made with Vue (ui/src/admin/frame) and the ones before (admin.js). */
const { test, expect, startWith, fits } = require('./app');
const { openAdmin, go, later, toast } = require('./admin');

const rail = page => page.locator('#rail'), item = (page, id) => rail(page).locator(`.rail-item[data-panel=${id}]`);
const head = page => page.locator('.stage-head'), body = page => page.locator('#stage-body');
const PANELS = ['content', 'home', 'quick', 'icons', 'settings', 'status', 'auth', 'org', 'users', 'reports', 'tutorials', 'audit', 'backup', 'tls', 'delivery', 'ai', 'sysinfo', 'versions'];
const CHECKED = (...bad) => ({ at: '2026-01-05 09:00', manual: false, counts: { ok: 1, warn: 0, fail: bad.length }, items: [{ group: '服務', name: '網站', level: 'ok', detail: '執行中' }, ...bad.map(name => ({ group: '服務', name, level: 'fail', detail: '停止' }))], jobs: [], install: [] });
const INFO = { sections: [] };
/** Says who it is: the answer of the real server, with changes. */
const as = (page, change) => page.route('**/api/auth/me', async r => { const a = await r.fetch(); await r.fulfill({ response: a, json: change(await a.json()) }); });
const pages = page => page.locator('#stage-body > *').first();

for (const vue of [true, false]) {
  test.describe(vue ? 'Vue' : 'before', () => {
    const open = async (page, hash = '#status', answers = {}, o) => {
      const s = await openAdmin(page, vue, hash, { 'GET /api/system/status': CHECKED(), 'GET /api/system/sysinfo': INFO, ...answers }, o);
      await expect(page.locator('.shell > .vue-page, .shell[data-v-app]')).toHaveCount(vue ? 1 : 0);          // really that version
      return s;
    };

    test('the menu: the site, its groups and pages, and the way back', async ({ page }) => {
      await page.route('**/api/settings', async r => { const a = await r.fetch(); await r.fulfill({ response: a, json: { ...await a.json(), site_title: '維運站', favicon: '🔧' } }); });
      await open(page);
      await expect(page).toHaveTitle('維運站 · 管理後台');
      await expect(rail(page).locator('.rail-brand')).toHaveAttribute('href', '#content');
      await expect(page.locator('#rail-title')).toHaveText('維運站');
      await expect(rail(page).locator('.rail-brand small')).toHaveText('管理後台');
      await expect(page.locator('#rail-mark')).toHaveText('🔧');
      const nav = page.getByRole('navigation', { name: '管理功能' });
      expect(await nav.locator('.rail-item').evaluateAll(l => l.map(x => x.dataset.panel))).toEqual(PANELS);
      expect(await nav.locator('.rail-group').allTextContents()).toEqual(['入口網站', '系統設定']);
      expect(await nav.locator('> *').evaluateAll(l => l.findIndex((x, i) => i && x.matches('.rail-group')))).toBe(6);
      await expect(item(page, 'tls')).toHaveAttribute('href', '#tls');
      await expect(item(page, 'tls').locator('.rail-icon svg')).toBeVisible();
      await expect(rail(page).getByRole('link', { name: '返回入口' })).toHaveAttribute('href', '/');
    });

    test('a page is opened: its name, what it is for, its place in the menu; the keys stay in the menu', async ({ page }) => {
      await open(page);
      await expect(head(page).locator('h1')).toHaveText('系統狀態');
      await expect(head(page).locator('p')).toContainText('健康檢查、最近的維護工作與安裝時決定的項目。');
      await expect(rail(page).locator('.rail-item.active')).toHaveText('系統狀態');
      await expect(page.locator('#stage-actions button')).toHaveText('立即檢查');
      await item(page, 'users').focus();
      await page.keyboard.press('Enter');
      await expect(head(page).locator('h1')).toHaveText('帳號管理');
      await expect(rail(page).locator('.rail-item.active')).toHaveText('帳號管理');
      await expect(page.locator('#stage-actions > *')).toHaveCount(0);        // the button of the page before is gone
      await expect(item(page, 'users')).toBeFocused();
      await page.goBack();
      await expect(head(page).locator('h1')).toHaveText('系統狀態');
      await expect(page.locator('#stage-actions button')).toHaveCount(1);
    });

    test('every page, one after the other', async ({ page }) => {
      await open(page);
      for (const id of PANELS) {
        await item(page, id).click();
        await expect(rail(page).locator('.rail-item.active')).toHaveAttribute('data-panel', id);
        await expect(head(page).locator('h1')).toHaveText(await item(page, id).textContent());
        await expect(pages(page)).toBeAttached();
        await expect(body(page).locator('.vue-page')).toHaveCount(vue ? 1 : 0);
        await expect(head(page)).toHaveCount(1);
      }
    });

    test('an old address, one that is not there, and one with more behind it', async ({ page }) => {
      await open(page, '#system');
      await expect(head(page).locator('h1')).toHaveText('系統狀態');
      expect(new URL(page.url()).hash).toBe('#status');
      await go(page, '#nothing');
      await expect(rail(page).locator('.rail-item.active')).toHaveAttribute('data-panel', 'content');
      await go(page, '#users/12');
      await expect(rail(page).locator('.rail-item.active')).toHaveAttribute('data-panel', 'users');
    });

    test('pressed quickly one after the other: the last one is there, once', async ({ page }) => {
      await open(page);
      await page.evaluate(() => { for (const x of ['sysinfo', 'icons', 'sysinfo', 'users']) document.querySelector(`.rail-item[data-panel=${x}]`).click(); });
      await expect(head(page).locator('h1')).toHaveText('帳號管理');
      await expect(body(page)).toHaveCount(1);
      await expect(page.locator('#stage-actions > *')).toHaveCount(0);
      if (vue) await expect(body(page).locator('.vue-page')).toHaveCount(1);
    });

    test('another page starts at its top', async ({ page }) => {
      await page.setViewportSize({ width: 1200, height: 500 });
      await open(page, '#settings');
      await expect(body(page).locator('.settings-card').nth(2)).toBeAttached();
      await page.evaluate(() => scrollTo(0, 900));
      expect(await page.evaluate(() => scrollY)).toBeGreaterThan(400);
      await go(page, '#backup');
      await expect(head(page).locator('h1')).toHaveText('備份還原');
      await expect(pages(page)).toBeAttached();
      expect(await page.evaluate(() => scrollY)).toBe(0);
    });

    test('changes that are not saved: asked first, and one can stay', async ({ page }) => {
      await open(page, '#settings');
      const name = body(page).locator('input.input').first();
      await name.fill('改過');
      await item(page, 'users').click();
      const d = page.getByRole('dialog');
      await expect(d).toContainText('放棄未儲存的變更？');
      await d.getByRole('button', { name: '取消' }).click();
      await expect(rail(page).locator('.rail-item.active')).toHaveAttribute('data-panel', 'settings');
      expect(new URL(page.url()).hash).toBe('#settings');
      await expect(name).toHaveValue('改過');
      await item(page, 'users').click();
      await d.getByRole('button', { name: '放棄變更' }).click();
      await expect(head(page).locator('h1')).toHaveText('帳號管理');
      await item(page, 'sysinfo').click();
      await expect(head(page).locator('h1')).toHaveText('系統資訊');           // not asked any more
    });

    test('what the last check found is said on top of every page', async ({ page }) => {
      const s = await open(page, '#sysinfo', { 'GET /api/system/status': CHECKED('備份', '<b>磁碟</b>') }), bar = page.locator('.health-bar');
      await expect(bar).toHaveText('健康檢查有 2 個失敗項目（2026-01-05 09:00）：備份、<b>磁碟</b>。查看與修正方式');
      expect(await page.locator('#stage').evaluate(x => [...x.querySelectorAll('.health-bar, .stage-head, #stage-body')].map(e => e.className.split(' ').at(-1)))).toEqual(['health-bar', 'stage-head', 'stage-body']);
      await go(page, '#users');
      await expect(head(page).locator('h1')).toHaveText('帳號管理');
      await expect(bar).toHaveCount(1);
      s.answers['GET /api/system/status'] = CHECKED();
      s.answers['POST /api/system/status/check'] = { ok: true };
      await bar.click();
      await expect(head(page).locator('h1')).toHaveText('系統狀態');
      await page.locator('#stage-actions button').click();
      await toast(page, '健康檢查完成');
      await expect(bar).toHaveCount(0);
    });

    test('the check that cannot be read, or comes late', async ({ page }) => {
      const wait = later();
      let n = 0;
      await open(page, '#sysinfo', { 'GET /api/system/status': () => (++n === 1 ? wait.promise : { refuse: '讀不到' }) });
      await expect(head(page).locator('h1')).toHaveText('系統資訊');
      await go(page, '#users');
      await expect(head(page).locator('h1')).toHaveText('帳號管理');
      wait.now(CHECKED('備份'));
      await expect(page.locator('.health-bar')).toContainText('備份');
      await expect(head(page).locator('h1')).toHaveText('帳號管理');
      await expect(page.locator('#stage > :first-child, #stage > .vue-page > :first-child').first()).toHaveClass(/health-bar/);
    });

    test('no administrator from AD yet: it is said, with the way there', async ({ page }) => {
      await as(page, me => ({ ...me, needs_ad_admin: true }));
      await open(page);
      const bar = page.locator('.admin-notice');
      await expect(bar).toHaveText('還沒有任何 AD 帳號是管理員。請到「帳號管理」至少指定一位 AD 管理員；本機管理員帳號只留作緊急使用。');
      await expect(bar).toHaveCSS('position', 'fixed');
      await bar.click();
      await expect(head(page).locator('h1')).toHaveText('帳號管理');
      await expect(bar).toBeVisible();
    });

    test('who is signed in, and the menu', async ({ page }) => {
      await open(page);
      const who = rail(page).locator('.user-btn');
      await expect(who).toContainText(/\S/);
      await who.click();
      const pop = page.getByRole('menu');
      expect(await pop.locator('.menu-item').allTextContents()).toEqual(['回到入口', '公開進度看板', '登出']);          // not 管理後台: this is it
      const [a, b] = [await pop.boundingBox(), await who.boundingBox()];
      expect(a.y + a.height).toBeLessThanOrEqual(b.y);                                           // above the button, which is at the bottom
      await head(page).locator('h1').click();
      await expect(pop).toHaveCount(0);
      expect(await rail(page).evaluate(x => { const all = [...x.querySelectorAll('.rail-nav, #rail-user, .rail-foot')]; return all.map(e => e.id || e.className); })).toEqual(['rail-nav', 'rail-user', 'rail-foot']);
    });

    test('a standalone copy: nobody signs in, and what is for accounts is not there', async ({ page }) => {
      await as(page, () => ({ auth: false, is_admin: true, user: null }));
      await open(page, '#auth');
      await expect(rail(page).locator('.rail-item.active')).toHaveAttribute('data-panel', 'content');
      const shown = await rail(page).locator('.rail-item').evaluateAll(l => l.map(x => x.dataset.panel));
      expect(shown).not.toContain('auth');
      expect(shown).not.toContain('delivery');
      expect(shown).toContain('backup');
      await expect(rail(page).locator('.user-btn, #rail-user')).toHaveCount(0);
    });

    test('light, dark, and the language', async ({ page }) => {
      await open(page);
      const theme = page.locator('#theme-btn'), names = [];
      for (let i = 0; i < 3; i++) { await expect(theme).toHaveAttribute('title', /^主題：(跟隨系統|淺色|深色)$/); names.push(await theme.getAttribute('title')); await theme.click(); }
      expect(new Set(names).size).toBe(3);
      await expect(theme).toHaveAttribute('title', names[0]);
      expect(await rail(page).locator('.rail-foot > *').evaluateAll(l => l.filter(x => !x.hidden).map(x => x.id || x.className))).toEqual(['open-portal', ...await page.locator('#api-docs:visible').count() ? ['api-docs'] : [], 'icon-btn lang-btn', 'theme-btn']);
      const sent = page.waitForRequest(r => r.url().endsWith('/api/auth/lang') && r.method() === 'PUT');
      const again = page.waitForEvent('load');
      await rail(page).getByRole('button', { name: 'Switch to English' }).click();
      expect((await sent).postDataJSON()).toEqual({ lang: 'en' });
      await again;                                                             // as in frame.spec.js: not left half way
    });

    for (const [name, status] of [['is served', 200], ['is not served', 404]]) {
      test('the description of the interfaces ' + name, async ({ page }) => {
        await page.route('**/docs', r => r.fulfill({ status, body: '' }));
        const asked = page.waitForResponse('**/docs');
        await open(page);
        await asked;
        await expect(page.getByRole('link', { name: 'API 文件（Swagger UI）' })).toHaveCount(status === 200 ? 1 : 0);
      });
    }

    test('the server cannot be reached', async ({ page }) => {
      await startWith(page, { vue_pages: vue });
      await page.route('**/api/settings/defaults', r => r.fulfill({ status: 500, json: { detail: '資料庫沒有回應' } }));
      await page.goto('/admin');
      await expect(page.locator('#stage')).toContainText('無法連線到後端');
      await expect(page.locator('#stage')).toContainText('資料庫沒有回應');
      await expect(rail(page).locator('small')).toHaveText('管理後台');
    });

    test('at the width of a phone, and in English', async ({ page }) => {
      await as(page, me => ({ ...me, needs_ad_admin: true, user: { ...me.user, display_name: 'Boss', department: 'IT' } }));
      for (const [width, lang] of [[390, 'zh-TW'], [390, 'en'], [1440, 'en']]) {
        await page.goto('about:blank');
        await page.setViewportSize({ width, height: 800 });
        await open(page, '#status', { 'GET /api/system/status': CHECKED('X') }, { lang });
        await expect(page.locator('.health-bar')).toBeVisible();
        await fits(page);
        if (width === 390) {
          const y = (await rail(page).boundingBox()).height;
          expect(y).toBeLessThan(80);                                        // a bar at the top, which can be moved sideways
          await item(page, 'versions').scrollIntoViewIfNeeded();
          const at = await rail(page).evaluate(x => x.scrollLeft);
          await item(page, 'versions').click();
          await expect(item(page, 'versions')).toHaveClass(/active/);
          expect(await rail(page).evaluate(x => x.scrollLeft)).toBe(at);     // it stays where it was moved to
        }
        if (lang === 'en') expect(await page.evaluate(() => [...document.querySelectorAll('.rail, .stage-head, .health-bar, .admin-notice')].flatMap(x => [x.innerText, ...[...x.querySelectorAll('[title], [aria-label]')].flatMap(e => [e.title, e.getAttribute('aria-label')])]).filter(t => /[\u4e00-\u9fff]/.test((t || '').replace(/^中$|切換為繁體中文/gm, ''))))).toEqual([]);
      }
    });
  });
}
