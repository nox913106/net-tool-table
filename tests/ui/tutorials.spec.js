/* 教學影片 (#/tutorials): the same tests for the page made with Vue and for the one before it.
   The videos are made up: the list is answered here, and a video never finishes loading. */
const { test, expect, fits, startWith } = require('./app');

const item = (n, title, more = {}) => ({ id: `${n}`.repeat(12), title, desc: '', seconds: 60 * n + 5, size: 3 * 1048576, sha: '0'.repeat(64), vtt: true, srt: true, rev: 'abcdef012345', here: true, ...more });
const THREE = [item(1, '登入與導覽', { desc: '第一行\n第二行' }), item(2, '看板 Kanban', { srt: false, vtt: false }), item(3, '甘特圖')];

for (const vue of [true, false]) {
  test.describe(vue ? 'Vue' : 'before', () => {
    /** The page with this list. on: answers for /api/tutorials/<id>/<what>, else a video or subtitle that never comes. */
    const open = async (page, list, { hash = '#/tutorials', on = {}, lang } = {}) => {
      const asked = [];
      await startWith(page, { vue_pages: vue, lang });
      await page.route(/\/api\/tutorials/, async route => {
        const u = new URL(route.request().url()), [, , , id, what] = u.pathname.split('/');
        asked.push(`${route.request().method()} ${u.pathname}${u.search}`);
        if (!id) return list instanceof Error ? route.fulfill({ status: 500, json: { detail: list.message } }) : route.fulfill({ json: { manage: false, linked: true, offline: false, ...list } });
        return on[what] ? on[what](route, id) : undefined;
      });
      await page.goto('/' + hash);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(lang === 'en' ? 'Tutorial videos' : '教學影片');
      await expect(page.locator('#view > .vue-page')).toHaveCount(vue ? 1 : 0);                   // really that version
      return asked;
    };
    const now = page => page.locator('.tut-item[aria-current=true]');

    test('the list, the player and the way through it', async ({ page }) => {
      await open(page, { items: THREE });
      await expect(page.locator('.tut-item')).toHaveText([/01\s*登入與導覽\s*1:05/, /02\s*看板 Kanban\s*2:05/, /03\s*甘特圖\s*3:05/]);
      await expect(page).toHaveURL(/#\/tutorials$/);                                     // opened without one: the first, not started
      await expect(now(page)).toContainText('登入與導覽');
      const v = page.locator('.tut-video video');
      await expect(v).toHaveAttribute('src', '/api/tutorials/111111111111/video?v=abcdef012345');
      await expect(v).toHaveAttribute('controls', '');
      expect(await v.evaluate(x => [x.autoplay, x.playsInline, x.preload, x.getAttribute('aria-label')])).toEqual([false, true, 'metadata', '登入與導覽']);
      await expect(page.locator('.tut-title')).toHaveText('登入與導覽');
      await expect(page.locator('.tut-desc')).toHaveText('第一行\n第二行', { useInnerText: true });
      await expect(page.getByRole('button', { name: '上一支' })).toBeDisabled();
      expect(await page.locator('.tut-dl a').evaluateAll(l => l.map(a => [a.textContent, a.getAttribute('href'), a.hasAttribute('download')]))).toEqual([
        ['下載影片', '/api/tutorials/111111111111/video?download=1', true], ['下載字幕檔', '/api/tutorials/111111111111/srt?download=1', true]]);
      await page.getByRole('button', { name: '下一支' }).click();
      await expect(now(page)).toContainText('看板 Kanban');
      await expect(page).toHaveURL(/#\/tutorials\/222222222222$/);
      expect(await v.evaluate(x => [x.autoplay, x.querySelectorAll('track').length])).toEqual([true, 0]);
      await expect(page.locator('.tut-desc')).toHaveCount(0);
      await expect(page.locator('.tut-dl a')).toHaveCount(1);
      await page.locator('.tut-item').nth(2).click();
      await expect(page).toHaveURL(/#\/tutorials\/333333333333$/);
      await expect(page.locator('.tut-title')).toHaveText('甘特圖');
      await expect(page.getByRole('button', { name: '下一支' })).toBeDisabled();
      await page.getByRole('button', { name: '上一支' }).click();
      await expect(page.locator('.tut-title')).toHaveText('看板 Kanban');
      await page.setViewportSize({ width: 390, height: 850 });
      await fits(page);
      await page.locator('.tut-item').nth(0).click();                                    // on a phone the player is above the list
      await expect(page.locator('.tut-video')).toBeInViewport({ ratio: 1 });
    });

    test('a link to one video, and to one that is gone', async ({ page }) => {
      await open(page, { items: THREE }, { hash: '#/tutorials/333333333333' });
      await expect(now(page)).toContainText('甘特圖');
      await expect(page).toHaveURL(/#\/tutorials\/333333333333$/);
      await page.evaluate(() => { location.hash = '#/tutorials/999999999999'; });
      await expect(now(page)).toContainText('登入與導覽');
      await expect(page).toHaveURL(/#\/tutorials$/);
    });

    test('search in titles and descriptions', async ({ page }) => {
      await open(page, { items: THREE });
      const q = page.getByLabel('搜尋影片'), names = page.locator('.tut-item:visible .tut-name');
      await q.fill('ＫＡＮban');                                                          // full width, upper case
      await expect(names).toHaveText(['看板 Kanban']);
      await q.fill('第二行 登入');
      await expect(names).toHaveText(['登入與導覽']);
      await q.fill('沒有');
      await expect(page.getByText('找不到符合的影片。')).toBeVisible();
      await q.fill('');
      await expect(names).toHaveCount(3);
      await expect(page.getByText('找不到符合的影片。')).toBeHidden();
    });

    test('subtitles: off at first, then as chosen last', async ({ page }) => {
      const saved = [];                                                                  // the choice each time it is saved (other choices may go with it)
      page.on('request', r => { const v = r.method() === 'PUT' && r.url().endsWith('/api/profile') && r.postDataJSON().values; if (v && 'tut-cc' in v) saved.push(v['tut-cc']); });
      await open(page, { items: THREE });
      const v = page.locator('.tut-video video'), mode = () => v.evaluate(x => x.textTracks[0].mode);
      await expect(v.locator('track')).toHaveAttribute('src', '/api/tutorials/111111111111/vtt?v=abcdef012345');
      expect(await v.locator('track').evaluate(t => [t.kind, t.srclang, t.label])).toEqual(['subtitles', 'zh-Hant', '中文字幕']);
      expect(await mode()).toBe('disabled');
      await v.evaluate(x => { x.textTracks[0].mode = 'showing'; });
      await expect.poll(() => saved).toEqual([true]);
      await page.locator('.tut-item').nth(2).click();
      await expect(page.locator('.tut-title')).toHaveText('甘特圖');
      expect(await mode()).toBe('showing');
      await v.evaluate(x => { x.textTracks[0].mode = 'disabled'; });
      await expect.poll(() => saved).toEqual([true, false]);
    });

    test('a video that cannot be played says so', async ({ page }) => {
      await open(page, { items: THREE }, { on: { video: r => r.fulfill({ status: 404, json: {} }) } });
      await expect(page.locator('.tut-video')).toHaveText('無法播放這支影片，請重新整理頁面再試一次。');
      await expect(page.locator('.tut-video video')).toHaveCount(0);
      await expect(page.locator('.tut-title')).toHaveText('登入與導覽');
    });

    test('nothing to show: for a viewer, an administrator, a copy without a server, an error', async ({ page }) => {
      for (const [list, text] of [[{ items: [] }, '還沒有教學影片。'], [{ items: [], manage: true }, '還沒有影片：請到後台「教學影片」上傳。'],
        [{ items: [], linked: false }, '連線到伺服器後，這裡會顯示伺服器的教學影片。'], [new Error('資料庫忙碌中'), '資料庫忙碌中']]) {
        await page.unrouteAll({ behavior: 'ignoreErrors' });
        await page.goto('about:blank');
        await open(page, list);
        await expect(page.locator('.tut-wrap')).toHaveText(text);
        await expect(page.getByRole('link', { name: '管理影片' })).toBeVisible({ visible: !!list.manage });
      }
    });

    test('a standalone copy downloads a video once, then plays it', async ({ page }) => {
      let state = { state: 'active', done: 1048576 };                                    // what the copy answers until the test changes it
      const asked = await open(page, { offline: true, items: [item(1, '甲', { here: false }), item(2, '乙')] }, { on: {
        fetch: r => r.fulfill({ json: { state: 'active', done: 0 } }),
        state: r => r.fulfill({ json: state }),
      } });
      await expect(page.locator('.tut-note')).toHaveText('目前連不到伺服器：已下載過的影片仍可以看。');
      await expect(page.locator('.tut-dl a')).toHaveCount(0);
      await page.getByRole('button', { name: '播放（先從伺服器下載，3.0 MB）' }).click();
      await expect(page.locator('.tut-msg')).toHaveText('正在從伺服器下載… 33%');
      expect(await page.locator('.tut-msg progress').evaluate(b => [b.value, b.max])).toEqual([1048576, 3 * 1048576]);
      state = { state: 'error', error: '連線中斷' };
      await expect(page.locator('.tut-msg p')).toHaveText('下載沒有完成：連線中斷');
      state = { state: 'active', done: 2 * 1048576 };
      await page.getByRole('button', { name: '重試' }).click();
      await expect(page.locator('.tut-msg')).toHaveText('正在從伺服器下載… 66%');
      state = { state: 'done' };
      const v = page.locator('.tut-video video');
      await expect(v).toHaveAttribute('src', /111111111111/);
      expect(await v.evaluate(x => x.autoplay)).toBe(true);
      await expect(page.locator('.tut-dl a')).toHaveCount(2);
      await page.locator('.tut-item').nth(1).click();
      await expect(v).toHaveAttribute('src', /222222222222/);
      await page.locator('.tut-item').nth(0).click();                                    // now it is here: no second download
      await expect(v).toHaveAttribute('src', /111111111111/);
      expect(asked.filter(a => a.startsWith('POST'))).toHaveLength(2);
    });

    test('leaving during a download stops asking', async ({ page }) => {
      const asked = await open(page, { items: [item(1, '甲', { here: false }), item(2, '乙')] }, { on: {
        fetch: r => r.fulfill({ json: { state: 'active', done: 0 } }), state: r => r.fulfill({ json: { state: 'active', done: 5 } }) } });
      const states = () => asked.filter(a => a.endsWith('/state')).length;
      const start = page.getByRole('button', { name: /^播放/ });
      for (const leave of [() => page.locator('.tut-item').nth(1).click(), () => page.evaluate(() => { location.hash = '#/help'; })]) {
        await page.locator('.tut-item').nth(0).click();                                  // chosen by hand: starts at once
        await expect.poll(states).toBeGreaterThan(0);
        await leave();
        await expect(page.locator('.tut-msg')).toHaveCount(0);
        await page.waitForTimeout(500);                                                  // the question already on its way
        const n = states();
        await page.waitForTimeout(1000);
        expect(states()).toBe(n);
        asked.length = 0;
      }
      await expect(page.getByRole('heading', { level: 1 })).toHaveText('使用說明');
      await expect(start).toHaveCount(0);
    });

    test('in English', async ({ page }) => {
      await open(page, { items: THREE, manage: true }, { lang: 'en' });
      await expect(page.getByRole('link', { name: 'Manage videos' })).toHaveAttribute('href', '/admin#tutorials');
      await expect(page.getByLabel('Search videos')).toBeVisible();
      await expect(page.getByRole('button', { name: 'Next' })).toBeVisible();
    });
  });
}
