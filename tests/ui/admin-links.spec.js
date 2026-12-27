/* 後台 圖示 and 快速連結: the same tests for the pages made with Vue and for the ones before them. */
const { test, expect, fits, onlyVue } = require('./app');
const { openAdmin, later, toast, drawn, dropOn, picture } = require('./admin');

const button = (within, name) => within.getByRole('button', { name, exact: true });
const dialog = page => page.getByRole('dialog');
const field = (within, name) => within.locator('.field', { has: within.page().locator(':scope > .field-label', { hasText: new RegExp(`^${name}$`) }) }).locator('input').first();
const png = name => ({ name, mimeType: 'image/png', buffer: Buffer.from('x') });
const OK = { ok: true };

const ICONS = [{ name: 'a.png', size: 2048 }, { name: 'B 圖.svg', size: 30720 }];
const TREE = [{ id: 1, name: '網路', node_type: 'folder', icon: 'a.png', is_active: true, children: [{ id: 2, name: '監控', node_type: 'link', url: 'https://m.example.com', icon: 'a.png', is_active: true, children: [] }] }];
const link = (id, name, region, more = {}) => ({ id, name, region, url: `https://q${id}.example.com`, sort_order: 0, is_active: true, ...more });
const LINKS = [link(1, '甲', 'B 區'), link(2, '乙', null, { is_active: false }), link(3, '丙', 'A 區', { sort_order: 3 }), link(4, '丁', 'B 區')];

for (const vue of [true, false]) {
  test.describe(vue ? 'Vue' : 'before', () => {
    const older = () => onlyVue(vue, 'the page before Vue does not');

    test.describe('圖示', () => {
      const open = async (page, more = {}, o) => { await picture(page); return openAdmin(page, vue, '#icons', { 'GET /api/nodes/tree': TREE, 'GET /api/icons': ICONS, 'GET /api/local/status': { enabled: false, allowed: false }, ...more }, o); };
      const card = (page, name) => page.locator('.icon-card', { has: page.locator('.icon-card-name', { hasText: name }) });

      test('the pictures, and which of them are used', async ({ page }) => {
        await open(page);
        await expect(page.locator('.icon-card-name')).toHaveText(['a.png', 'B 圖.svg']);
        await expect(page.locator('.icon-card-meta')).toHaveText(['2.0 KB使用中 2', '30 KB未使用']);
        await expect(card(page, 'B 圖').locator('img')).toHaveAttribute('src', '/resource/icon/B%20%E5%9C%96.svg');
        await expect(card(page, 'a.png').locator('.icon-btn.danger')).toBeDisabled();
        await expect(card(page, 'a.png').locator('.icon-btn.danger')).toHaveAttribute('title', '使用中（2）無法刪除');
        const count = page.locator('.gallery-tools .hint'), q = page.getByPlaceholder('搜尋檔名…');
        await expect(count).toHaveText('2 / 2 個');
        await q.fill(' SVG');
        await expect(page.locator('.icon-card-name')).toHaveText(['B 圖.svg']);
        await expect(count).toHaveText('1 / 2 個');
      });

      test('uploaded: chosen, or dropped on the field', async ({ page }) => {
        const s = await open(page, { 'POST /api/icons': body => (body[0][1] === 'bad.png' ? { refuse: '不是圖片' } : { filename: body[0][1] }) });
        s.answers['GET /api/icons'] = [...ICONS, { name: 'n.png', size: 10 }];
        const chooser = page.waitForEvent('filechooser');
        await button(page, '上傳圖示').click();
        await (await chooser).setFiles([png('n.png'), png('bad.png')]);
        await toast(page, 'bad.png：不是圖片');
        await toast(page, '已上傳 1 個圖示');
        await expect(page.locator('.icon-card')).toHaveCount(3);
        expect(s.sent).toEqual([['POST /api/icons', [['file', 'n.png']]], ['POST /api/icons', [['file', 'bad.png']]]]);
        await dropOn(page.locator('.dropzone'), { file: 'd.png' });
        await expect.poll(() => s.sent.length).toBe(3);
        await drawn(page);
        await expect(page.locator('.dropzone')).not.toHaveClass(/over/);
        await expect(page.locator('.toast', { hasText: '拖曳程式' })).toHaveCount(0);           // it is not about programs here
      });

      test('another name', async ({ page }) => {
        const s = await open(page, { 'PUT /api/icons/B%20%E5%9C%96.svg': { refuse: '已經有了' } }), d = dialog(page);
        await card(page, 'B 圖').getByTitle('重新命名').click();
        await expect(field(d, '新檔名（含副檔名）')).toBeFocused();
        await button(d, '重新命名').click();                                        // the same: nothing to do
        await expect(d).toHaveCount(0);
        await card(page, 'B 圖').getByTitle('重新命名').click();
        await expect(field(d, '新檔名（含副檔名）')).toBeFocused();
        await field(d, '新檔名（含副檔名）').fill(' c&d.svg ');
        await button(d, '重新命名').click();
        await toast(page, '已經有了');
        s.answers['PUT /api/icons/B%20%E5%9C%96.svg'] = (body, url) => { s.to = url.search; return OK; };
        s.answers['GET /api/icons'] = [ICONS[0], { name: 'c&d.svg', size: 1 }];
        await button(d, '重新命名').click();
        await toast(page, '已重新命名');
        await expect(d).toHaveCount(0);
        await expect(page.locator('.icon-card-name')).toHaveText(['a.png', 'c&d.svg']);
        expect(s.to).toBe('?new_name=c%26d.svg');
        expect(s.asked.filter(x => x.startsWith('/api/nodes/tree')).length).toBe(2);
      });

      test('deleted, after a question', async ({ page }) => {
        const s = await open(page, { 'DELETE /api/icons/B%20%E5%9C%96.svg': { refuse: '刪不掉' } }), d = dialog(page), del = card(page, 'B 圖').locator('.icon-btn.danger');
        await del.click();
        await expect(d).toContainText('刪除圖示「B 圖.svg」？');
        await button(d, '取消').click();
        expect(s.sent).toEqual([]);
        await del.click();
        await button(d, '刪除').click();
        await toast(page, '刪不掉');
        s.answers['DELETE /api/icons/B%20%E5%9C%96.svg'] = OK;
        s.answers['GET /api/icons'] = [ICONS[0]];
        await del.click();
        await button(d, '刪除').click();
        await toast(page, '已刪除');
        await expect(page.locator('.icon-card')).toHaveCount(1);
      });

      test('at the width of a phone, and in English', async ({ page }) => {
        await page.setViewportSize({ width: 390, height: 844 });
        await open(page, { 'GET /api/icons': [{ name: 'averyveryverylongnameofapicture'.repeat(3) + '.png', size: 1 }, ...ICONS] }, { lang: 'en' });
        await expect(page.locator('.icon-card')).toHaveCount(3);
        await fits(page);
      });
    });

    test.describe('快速連結', () => {
      const open = (page, more = {}, o) => openAdmin(page, vue, '#quick', { 'GET /api/auth-links/all': LINKS, 'GET /api/local/status': { enabled: false, allowed: false }, ...more }, o);
      const row = (page, name) => page.locator('.qrow', { hasText: name });

      test('in groups', async ({ page }) => {
        await open(page);
        await expect(page.locator('.quick-group-head')).toHaveText(['A 區1', 'B 區2', '未分群組1']);
        await expect(page.locator('.qrow strong')).toHaveText(['丙', '甲', '丁', '乙']);
        await expect(row(page, '乙')).toHaveClass(/inactive/);
        await expect(row(page, '乙').locator('.atag')).toHaveCount(1);
        await expect(row(page, '甲').locator('a')).toHaveAttribute('href', 'https://q1.example.com');
      });

      test('none yet; and the word for a group', async ({ page }) => {
        await page.route('**/api/settings', async r => { const a = await r.fetch(); await r.fulfill({ json: { ...await a.json(), quick_links_group_label: '廠區' } }); });
        const s = await open(page, { 'GET /api/auth-links/all': [] });
        await expect(page.locator('.quick-admin')).toContainText('還沒有快速連結');
        await button(page, '新增連結').click();
        await expect(field(dialog(page), '廠區')).toBeVisible();
        expect(s.sent).toEqual([]);
      });

      test('added and changed', async ({ page }) => {
        const s = await open(page, { 'POST /api/auth-links': { refuse: '不行' }, 'PUT /api/auth-links/3': OK }), d = dialog(page);
        await button(page, '新增連結').click();
        await expect(d.getByRole('heading')).toHaveText('新增快速連結');
        await expect(field(d, '名稱')).toBeFocused();
        await field(d, '名稱').fill(' 新 ');
        await button(d, '儲存').click();
        await toast(page, '請填寫名稱與網址');
        await field(d, '網址').fill('https://n.example.com');
        await button(d, '儲存').click();
        await toast(page, '不行');
        await expect(field(d, '名稱')).toHaveValue(' 新 ');
        s.answers['POST /api/auth-links'] = OK;
        s.answers['GET /api/auth-links/all'] = [LINKS[2]];
        await button(d, '儲存').click();
        await toast(page, '已儲存');
        await expect(d).toHaveCount(0);
        await expect(page.locator('.qrow')).toHaveCount(1);
        await row(page, '丙').getByTitle('編輯').click();
        await expect(d.getByRole('heading')).toHaveText('編輯快速連結');
        await expect(field(d, '名稱')).toBeFocused();
        await expect(field(d, '排序')).toHaveValue('3');
        expect(await d.locator('datalist option').evaluateAll(x => x.map(o => o.value))).toEqual(['A 區']);
        await field(d, '排序').fill('');
        await field(d, '群組').fill('');
        await d.locator('.switch').click();
        await button(d, '儲存').click();
        await expect(d).toHaveCount(0);
        expect(s.sent.slice(1)).toEqual([['POST /api/auth-links', { region: '', name: '新', url: 'https://n.example.com', sort_order: 0, is_active: true }],
          ['PUT /api/auth-links/3', { region: '', name: '丙', url: 'https://q3.example.com', sort_order: 0, is_active: false }]]);
      });

      test('closed while it is being saved: the list shows it all the same, and what was opened meanwhile stays', async ({ page }) => {
        const wait = later(), s = await open(page, { 'PUT /api/auth-links/3': () => wait.promise }), d = dialog(page);
        await row(page, '丙').getByTitle('編輯').click();
        await field(d, '名稱').fill('丙二');
        await button(d, '儲存').click();
        await page.keyboard.press('Escape');
        await expect(d).toHaveCount(0);
        await button(page, '新增連結').click();
        await field(d, '名稱').fill('另一個');
        s.answers['GET /api/auth-links/all'] = [{ ...LINKS[2], name: '丙二' }];
        wait.now(OK);
        await toast(page, '已儲存');
        await expect(row(page, '丙二')).toBeVisible();
        await expect(field(d, '名稱')).toHaveValue('另一個');
      });

      test('two clicks make one', async ({ page }) => {
        older();
        const wait = later(), s = await open(page, { 'POST /api/auth-links': () => wait.promise }), d = dialog(page);
        await button(page, '新增連結').click();
        await field(d, '名稱').fill('新');
        await field(d, '網址').fill('https://n.example.com');
        await button(d, '儲存').evaluate(b => { b.click(); setTimeout(() => b.click(), 60); });
        await expect.poll(() => s.sent.length).toBe(1);
        await page.waitForTimeout(150);
        expect(s.sent.length).toBe(1);
        wait.now(OK);
        await toast(page, '已儲存');
      });

      test('deleted, after a question', async ({ page }) => {
        const s = await open(page, { 'DELETE /api/auth-links/1': { refuse: '刪不掉' } }), d = dialog(page);
        await row(page, '甲').getByTitle('刪除').click();
        await expect(d).toContainText('刪除「甲」？');
        await expect(d).toContainText('https://q1.example.com');
        await button(d, '刪除').click();
        await toast(page, '刪不掉');
        s.answers['DELETE /api/auth-links/1'] = OK;
        s.answers['GET /api/auth-links/all'] = LINKS.slice(1);
        await row(page, '甲').getByTitle('刪除').click();
        await button(d, '刪除').click();
        await toast(page, '已刪除');
        await expect(page.locator('.qrow')).toHaveCount(3);
      });

      test('a link from the browser is dropped, anywhere on the page', async ({ page }) => {
        const s = await open(page, { 'GET /api/auth-links/all': LINKS.slice(0, 1) }), d = dialog(page), stage = page.locator('#stage-body');
        await expect(page.locator('.qrow')).toHaveCount(1);
        await dropOn(stage, { url: 'https://vpn.example.com/', title: '遠端' });
        await expect(field(d, '名稱')).toHaveValue('遠端');
        await expect(field(d, '網址')).toHaveValue('https://vpn.example.com/');
        await button(d, '取消').click();
        await dropOn(stage, { file: 'x.exe' });
        await toast(page, '快速連結只能放網址；程式請拖到「內容」');
        await dropOn(stage, { url: 'ftp://x' });
        await toast(page, '沒有讀到可用的網址');
        await expect(d).toHaveCount(0);
        await expect(page.locator('.toast', { hasText: '請先切到' })).toHaveCount(0);
        expect(s.sent).toEqual([]);
      });

      test('at the width of a phone, and in English', async ({ page }) => {
        await page.setViewportSize({ width: 390, height: 844 });
        await open(page, { 'GET /api/auth-links/all': [link(9, '很長的名稱'.repeat(12), '很長的群組'.repeat(9), { url: 'https://example.com/' + 'x'.repeat(120), is_active: false })] }, { lang: 'en' });
        await expect(page.locator('.qrow')).toHaveCount(1);
        await fits(page);
        await page.locator('.qrow').getByTitle('Edit').click();
        await expect(dialog(page).getByRole('heading')).toHaveText('Edit quick link');
        await fits(page);
      });
    });
  });
}
