/* 後台 內容: the same tests for the page made with Vue and for the one before it. */
const { test, expect, fits, onlyVue, focusAfter } = require('./app');
const { openAdmin, go, later, toast, drawn, dropOn, picture } = require('./admin');

test.use({ viewport: { width: 1440, height: 1400 } });      // everything a drag goes to is in sight in every font

const button = (within, name) => within.getByRole('button', { name, exact: true });
const dialog = page => page.getByRole('dialog');
const row = (page, name) => page.locator('.arow', { has: page.locator('.aname', { hasText: new RegExp(`^${name}$`) }) });
const names = page => page.locator('.arow .aname').allTextContents();
const editor = page => page.locator('#editor');
const field = (within, name) => within.locator('.field', { has: within.page().locator(':scope > .field-label', { hasText: new RegExp(`^${name}$`) }) }).locator('input, textarea, select').first();
const flip = (within, name) => within.locator('.switch', { hasText: name }).click();

const node = (id, name, more = {}) => ({ id, name, node_type: 'link', url: null, description: null, icon: null, color: null, new_tab: true, is_active: true, visible_to: null, launch_args: null, launch_cwd: null, sort_order: 0, children: [], ...more });
const folder = (id, name, children = [], more = {}) => node(id, name, { node_type: 'folder', children, ...more });
const MON = { url: 'https://mon.example.com/', icon: 'b.png', description: '圖表' }, TOOL = { url: 'file:///C:/Tools/x.exe', launch_args: '-a', launch_cwd: 'C:\\Tools' }, SEEN = { departments: ['工程部'], users: ['amy'] };
const TREE = () => [folder(1, '網路', [node(2, '監控', MON), folder(3, '設備', [node(4, '交換器', { url: 'http://sw.example.com', is_active: false })], { visible_to: SEEN })], { color: '#10B981' }), folder(5, '文件'), node(6, '工具', TOOL)];
const ICONS = [{ name: 'b.png', size: 2048 }, { name: 'grafana_icon.png', size: 20480 }];
const PEOPLE = { departments: ['工程部', '業務部'], users: [{ username: 'amy', display_name: '測試甲', department: '工程部', active: 1 }, { username: 'ben', display_name: '', department: '', active: 1 }, { username: 'off', active: 0 }, { username: 'root', active: 1, local_admin: 1 }] };
const OK = { ok: true };
const LINK = (more = {}) => ({ name: '監控', node_type: 'link', url: 'https://mon.example.com/', description: '圖表', icon: 'b.png', color: '', new_tab: true, is_active: true, visible_to: null, ...more });

async function lift(page, from) {
  await from.hover();
  const b = await from.boundingBox();
  await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2 + 6, b.y + b.height / 2 + 2, { steps: 3 });
}
async function over(page, to, y = .5) {
  await to.waitFor();
  const b = await to.boundingBox();
  for (const d of [2, 0]) await page.mouse.move(b.x + b.width / 2 + d, b.y + b.height * y, { steps: 3 });
}
async function drag(page, from, to, y) {
  await lift(page, from);
  await over(page, to, y);
  await page.mouse.up();
}

for (const vue of [true, false]) {
  test.describe(vue ? 'Vue' : 'before', () => {
    const quick = vue ? {} : { timeout: 1500 };
    const older = () => onlyVue(vue, 'the page before Vue does not');
    const open = async (page, more = {}, { all = true, ...o } = {}) => {
      await picture(page);
      const s = await openAdmin(page, vue, '#content', { 'GET /api/nodes/tree': TREE(), 'GET /api/icons': ICONS, 'GET /api/users': PEOPLE, 'GET /api/local/status': { enabled: false, allowed: false }, ...more }, o);
      if (all) await button(page, '全部展開').click();
      return s;
    };
    const save = page => button(editor(page), '儲存'), choose = (page, name) => row(page, name).click();
    /** The tree was read again n times since the page was opened, and is drawn. */
    const again = async (page, s, n) => { await expect.poll(() => s.asked.filter(x => x.startsWith('/api/nodes/tree')).length).toBe(n + 1); await drawn(page); };

    test('the tree', async ({ page }) => {
      const s = await open(page, {}, { all: false });
      expect(await names(page)).toEqual(['網路', '文件', '工具']);
      await expect(row(page, '網路').locator('.acount')).toHaveText('2');
      await expect(row(page, '工具').locator('.akind')).toHaveAttribute('title', '本機程式');
      await row(page, '網路').locator('.acaret').click();
      expect(await names(page)).toEqual(['網路', '監控', '設備', '文件', '工具']);
      await expect(editor(page)).toContainText('選擇左邊的項目來編輯');                 // not chosen by that
      await expect(row(page, '設備').locator('.atag-lock')).toHaveAttribute('title', '限定可見：工程部、amy');
      await go(page, '#sysinfo');
      await go(page, '#content');
      expect(await names(page)).toEqual(['網路', '監控', '設備', '文件', '工具']);
      await button(page, '全部展開').click();
      expect(await page.locator('.arow').evaluateAll(x => x.map(r => [r.style.getPropertyValue('--depth'), r.querySelector('.aname').textContent, r.classList.contains('inactive')].join(' ')))).toEqual(['0 網路 false', '1 監控 false', '1 設備 false', '2 交換器 true', '0 文件 false', '0 工具 false']);
      await button(page, '全部收合').click();
      expect(await names(page)).toEqual(['網路', '文件', '工具']);
      const filter = page.getByPlaceholder('篩選名稱或網址…');
      await filter.fill('SW.example ');
      expect(await names(page)).toEqual(['網路', '設備', '交換器']);
      await expect(page.locator('.arow.match .aname')).toHaveText(['交換器']);
      await go(page, '#sysinfo');
      await go(page, '#content');
      await expect(filter).toHaveValue('SW.example ');                                // as it was left
      await filter.fill('');
      expect(await names(page)).toEqual(['網路', '文件', '工具']);
      expect(s.asked.filter(x => x.startsWith('/api/nodes/tree'))).toEqual(['/api/nodes/tree?include_inactive=true']);
      expect(await page.evaluate(() => TT.store.get('admin-expanded', null))).toEqual([]);
    });

    test('nothing in it yet', async ({ page }) => {
      await open(page, { 'GET /api/nodes/tree': [] });
      await expect(page.locator('#atree')).toContainText('從第一個資料夾開始');
    });

    test('a link', async ({ page }) => {
      const s = await open(page, { 'PUT /api/nodes/2': OK }), e = editor(page);
      await choose(page, '監控');
      await expect(row(page, '監控')).toHaveClass(/selected/);
      await expect(e.locator('.editor-title')).toHaveText('監控網路');
      await expect(e.locator('.editor-head .badge')).toHaveText('連結');
      await expect(save(page)).toBeDisabled();
      await expect(button(e, '新增子項目')).toBeHidden();
      await expect(field(e, '啟動參數')).toBeHidden();
      expect(await field(e, '所屬資料夾').locator('option').allTextContents()).toEqual(['（最上層）', '網路', '　設備', '文件']);
      await field(e, '名稱').fill(' 監看 ');
      await expect(save(page)).toBeEnabled();
      await field(e, '網址或程式路徑').fill('mon');
      await save(page).click();
      await toast(page, '請輸入完整網址');
      await field(e, '網址或程式路徑').fill(' https://m2.example.com ');
      await field(e, '說明').fill('');
      await flip(e, '在新分頁開啟');
      await flip(e, '在入口顯示');
      s.answers['PUT /api/nodes/2'] = { refuse: '名稱重複' };
      await save(page).click();
      await toast(page, '名稱重複');
      await expect(save(page)).toBeEnabled();
      expect(s.sent).toEqual([['PUT /api/nodes/2', LINK({ name: '監看', url: 'https://m2.example.com', description: null, new_tab: false, is_active: false })]]);
      s.answers['PUT /api/nodes/2'] = OK;
      s.answers['GET /api/nodes/tree'] = [folder(1, '網路', [node(2, '監看', { ...MON, url: 'https://m2.example.com/' })])];
      await field(e, '名稱').press('Control+s');
      await toast(page, '已儲存');
      await expect(save(page)).toBeDisabled();
      await expect(e.locator('.editor-title h2')).toHaveText('監看');
      await expect(field(e, '名稱')).toHaveValue('監看');
      await expect(field(e, '網址或程式路徑')).toHaveValue('https://m2.example.com/');
      expect(await names(page)).toEqual(['網路', '監看']);
      expect(s.sent.length).toBe(2);
      await field(e, '名稱').fill(' ');
      await save(page).click();
      await toast(page, '請輸入名稱');
    });

    test('a program', async ({ page }) => {
      const s = await open(page, { 'PUT /api/nodes/6': OK, 'GET /api/local/status': { enabled: true, allowed: true } }), e = editor(page);
      await choose(page, '工具');
      await expect(field(e, '網址或程式路徑')).toHaveValue('C:\\Tools\\x.exe');
      await expect(e).toContainText('程式只能在執行單機版的這台電腦上啟動');
      await expect(e.locator('.switch', { hasText: '在新分頁開啟' })).toBeHidden();
      await expect(field(e, '工作資料夾')).toHaveValue('C:\\Tools');
      await field(e, '啟動參數').fill(' -b ');
      await field(e, '工作資料夾').fill('');
      await save(page).click();
      await toast(page, '已儲存');
      const was = { name: '工具', node_type: 'link', description: null, icon: null, color: '', new_tab: true, is_active: true, visible_to: null };
      expect(s.sent[0]).toEqual(['PUT /api/nodes/6', { ...was, url: 'C:\\Tools\\x.exe', launch_args: '-b', launch_cwd: null }]);
      await field(e, '網址或程式路徑').fill('https://x.example.com');
      await expect(field(e, '啟動參數')).toBeHidden();
      await save(page).click();
      await expect.poll(() => s.sent.length).toBe(2);
      expect(s.sent[1]).toEqual(['PUT /api/nodes/6', { ...was, url: 'https://x.example.com' }]);
    });

    test('a folder, and another place for it', async ({ page }) => {
      const s = await open(page, { 'PUT /api/nodes/3': OK, 'PUT /api/nodes/3/move': OK }), e = editor(page), type = n => e.locator('.segmented').first().getByRole('button', { name: n });
      await choose(page, '設備');
      await expect(e.locator('.editor-head .badge')).toHaveText('資料夾');
      await expect(field(e, '網址或程式路徑')).toBeHidden();
      expect(await field(e, '所屬資料夾').locator('option').allTextContents()).toEqual(['（最上層）', '網路', '文件']);        // not into itself
      await type('連結').click();
      await toast(page, '這個資料夾裡還有項目，無法改成連結');
      await expect(type('資料夾')).toHaveAttribute('aria-pressed', 'true');
      await expect(save(page)).toBeDisabled();
      await field(e, '所屬資料夾').selectOption('5');
      await save(page).click();
      await toast(page, '已儲存');
      expect(s.sent).toEqual([['PUT /api/nodes/3/move', { new_parent_id: 5 }], ['PUT /api/nodes/3', { name: '設備', node_type: 'folder', url: null, description: null, icon: null, color: '', new_tab: true, is_active: true, visible_to: SEEN }]]);
      await choose(page, '文件');
      await type('連結').click();                                                    // an empty one can be
      await field(e, '網址或程式路徑').fill('https://d.example.com');
      s.answers['PUT /api/nodes/5'] = OK;
      await save(page).click();
      await expect.poll(() => s.sent.length).toBe(3);
      expect(s.sent[2][1]).toMatchObject({ node_type: 'link', url: 'https://d.example.com' });
    });

    test('who sees it', async ({ page }) => {
      const s = await open(page, { 'PUT /api/nodes/4': OK, 'PUT /api/nodes/3': OK }), e = editor(page), box = e.locator('.vis-box'), mode = n => box.getByRole('button', { name: n, exact: true }), chip = n => box.locator('.scope-chip', { hasText: new RegExp('^' + n) });
      await choose(page, '交換器');
      await expect(box).toContainText('上層「設備」已限定可見範圍');
      await expect(box).toContainText('所有登入的人都看得到（除非上層有限定）');
      expect(s.asked).not.toContain('/api/users');
      await mode('指定部門或人員').click();
      await expect(box).toContainText('尚未選擇：儲存後等同所有人');
      expect(await box.locator('select option').allTextContents()).toEqual(['＋ 加入人員…', '測試甲（amy） · 工程部', 'ben（ben）']);
      await save(page).click();
      await toast(page, '已儲存');
      expect(s.sent[0][1].visible_to).toBe(null);
      await choose(page, '設備');
      await expect(chip('工程部')).toHaveAttribute('aria-pressed', 'true');
      await expect(chip('測試甲')).toHaveText('測試甲 · 工程部 ✕');
      await chip('業務部').click();
      await chip('工程部').click();
      await box.locator('select').selectOption('ben');
      await expect(box.locator('select')).toHaveValue('');
      await box.locator('select').selectOption('ben');                               // not twice
      await chip('測試甲').click();
      await expect(box).toContainText('看得到：1 個部門、1 位人員（系統管理員一律看得到）');
      await save(page).click();
      await expect.poll(() => s.sent.length).toBe(2);
      expect(s.sent[1][1].visible_to).toEqual({ departments: ['業務部'], users: ['ben'] });
      expect(s.asked.filter(x => x === '/api/users').length).toBe(1);
      await choose(page, '設備');
      await mode('所有人').click();
      await expect(box).toContainText('所有登入的人都看得到這個資料夾');
      await mode('指定部門或人員').click();
      await expect(box).toContainText('尚未選擇');                                    // chosen anew, not what was there
    });

    test('an icon and a colour', async ({ page }) => {
      const s = await open(page, { 'PUT /api/nodes/2': OK, 'POST /api/icons/fetch': { icon: 'site.png' }, 'POST /api/icons': { filename: 'new.png' } }), e = editor(page), d = dialog(page), icon = e.locator('.icon-field');
      await choose(page, '監控');
      await expect(icon).toContainText('b.png');
      await button(icon, '更換…').click();
      await expect(d.locator('.picker-item')).toHaveText(['b', 'grafana_icon']);
      await expect(d.locator('.picker-item.on')).toHaveText(['b']);
      await d.getByPlaceholder('搜尋圖示…').fill('zz');
      await expect(d).toContainText('沒有符合的圖示');
      await d.getByPlaceholder('搜尋圖示…').fill('GRAF');
      await d.locator('.picker-item').click();
      await expect(d).toHaveCount(0);
      await expect(icon).toContainText('grafana_icon.png');
      await expect(save(page)).toBeEnabled();
      await button(icon, '更換…').click();
      await d.getByRole('button', { name: 'Emoji' }).click();
      await d.locator('.emoji-input').fill('🌐 ');
      await d.locator('.emoji-input').press('Enter');
      await expect(icon).toContainText('Emoji：🌐');
      await expect(e.locator('.editor-preview')).toHaveText('🌐');
      await button(icon, '更換…').click();
      await expect(d.locator('.emoji-input')).toHaveValue('🌐');
      await button(d, '不使用圖示').click();
      await expect(icon).toContainText('未設定');
      await expect(icon).toContainText('顯示名稱縮寫');
      await button(icon, '更換…').click();
      await button(d, '取消').click();
      await expect(icon).toContainText('未設定');
      await button(icon, '更換…').click();
      s.answers['GET /api/icons'] = [...ICONS, { name: 'new.png', size: 1 }];
      await d.locator('input[type=file]').setInputFiles({ name: 'q.png', mimeType: 'image/png', buffer: Buffer.from('x') });
      await toast(page, '已上傳 1 個圖示');
      await expect(d).toHaveCount(0);                                                // one picture: it is the one
      await expect(icon).toContainText('new.png');
      await button(icon, '自動').click();
      await toast(page, '已取得圖示');
      await expect(icon).toContainText('site.png');
      await e.locator('.swatch[data-c="#ef4444"], .swatch[title="#ef4444"]').first().click();
      await expect(e.locator('.swatch.on')).toHaveAttribute('title', '#ef4444');
      await save(page).click();
      await toast(page, '已儲存');
      expect(s.sent.map(x => x[0])).toEqual(['POST /api/icons', 'POST /api/icons/fetch', 'PUT /api/nodes/2']);
      expect(s.sent[1][1]).toEqual({ url: 'https://mon.example.com/' });
      expect(s.sent[2][1]).toEqual(LINK({ icon: 'site.png', color: '#ef4444' }));
      s.answers['POST /api/icons/fetch'] = { icon: '' };
      await button(icon, '自動').click();
      await toast(page, '這個網站沒有可用的圖示');
    });

    test('an icon that is found late belongs to the item it was asked for', async ({ page }) => {
      older();
      const wait = later(), s = await open(page, { 'POST /api/icons/fetch': () => wait.promise });
      await choose(page, '監控');
      await button(editor(page).locator('.icon-field'), '自動').click();
      await choose(page, '文件');
      const answered = page.waitForResponse('**/api/icons/fetch');
      wait.now({ icon: 'site.png' });
      await answered;
      await drawn(page);
      await choose(page, '工具');
      await expect(editor(page).locator('.editor-title h2')).toHaveText('工具', quick);       // no question about changes
      await expect(dialog(page)).toHaveCount(0);
      expect(s.sent.length).toBe(1);
    });

    test('deleted, after a question', async ({ page }) => {
      const s = await open(page, { 'DELETE /api/nodes/1': { refuse: '刪不掉' } }), e = editor(page), d = dialog(page);
      await choose(page, '文件');
      await button(e, '刪除').click();
      await expect(d).toContainText('刪除「文件」？');
      await expect(d).toContainText('刪除後無法復原。');
      await button(d, '取消').click();
      await choose(page, '網路');
      await button(e, '刪除').click();
      await expect(d).toContainText('裡面的 3 個項目也會一起刪除，無法復原。');
      await button(d, '刪除').click();
      await toast(page, '刪不掉');
      s.answers['DELETE /api/nodes/1'] = OK;
      s.answers['GET /api/nodes/tree'] = TREE().slice(1);
      await button(e, '刪除').click();
      await button(d, '刪除').click();
      await toast(page, '已刪除');
      expect(await names(page)).toEqual(['文件', '工具']);
      await expect(e).toContainText('選擇左邊的項目來編輯');
    });

    test('changes that are not saved are not lost without a question', async ({ page }) => {
      const s = await open(page), e = editor(page), d = dialog(page);
      await choose(page, '監控');
      await field(e, '名稱').fill('監');
      await choose(page, '監控');                                                   // the same one
      await choose(page, '文件');
      await expect(d).toContainText('目前編輯的項目還沒儲存。');
      await button(d, '取消').click();
      await expect(row(page, '監控')).toHaveClass(/selected/);
      await go(page, '#sysinfo');
      await expect(d).toContainText('這一頁有尚未儲存的修改。');
      await button(d, '取消').click();
      expect(new URL(page.url()).hash).toBe('#content');
      await expect(field(e, '名稱')).toHaveValue('監');
      await choose(page, '文件');
      await button(d, '放棄變更').click();
      await expect(e.locator('.editor-title h2')).toHaveText('文件');
      await choose(page, '監控');
      await expect(field(e, '名稱')).toHaveValue('監控');
      await go(page, '#sysinfo');
      await expect(page.locator('h1')).toHaveText('系統資訊');
      await go(page, '#content');
      await expect(e.locator('.editor-title h2')).toHaveText('監控');                  // still chosen
      expect(s.sent).toEqual([]);
    });

    test('dragged: before, after, into a folder and to the top', async ({ page }) => {
      const s = await open(page, { 'PUT /api/nodes/reorder': OK, 'PUT /api/nodes/5/move': OK, 'PUT /api/nodes/2/move': OK, 'PUT /api/nodes/6/move': OK }), order = (...ids) => ['PUT /api/nodes/reorder', { items: ids.map((id, i) => ({ id, sort_order: i })) }];
      await drag(page, row(page, '工具'), row(page, '網路'), .1);
      await toast(page, '已更新順序');
      await again(page, s, 1);
      await drag(page, row(page, '文件'), row(page, '網路'), .5);
      await toast(page, '已移到「網路」');
      await again(page, s, 2);
      await drag(page, row(page, '工具'), row(page, '監控'), .8);
      await again(page, s, 3);
      await drag(page, row(page, '監控'), page.locator('.atree-root-drop'));
      await again(page, s, 4);
      expect(s.sent).toEqual([order(6, 1, 5), ['PUT /api/nodes/5/move', { new_parent_id: 1 }], order(2, 3, 5), ['PUT /api/nodes/6/move', { new_parent_id: 1 }], order(2, 6, 3), ['PUT /api/nodes/2/move', { new_parent_id: null }], order(1, 5, 6, 2)]);
      await drag(page, row(page, '網路'), row(page, '設備'));                           // not into itself
      await drag(page, row(page, '網路'), row(page, '網路'));
      s.answers['PUT /api/nodes/reorder'] = { refuse: '不行' };
      await drag(page, row(page, '工具'), row(page, '文件'), .1);
      await toast(page, '不行');
      await again(page, s, 5);
      expect(s.sent.length).toBe(8);
      expect(await names(page)).toEqual(['網路', '監控', '設備', '交換器', '文件', '工具']);
    });

    test('where it would go is shown while it is dragged, and not after', async ({ page }) => {
      const s = await open(page), marks = page.locator('.drop-before, .drop-after, .drop-inside, .atree-root-drop.over'), root = page.locator('.atree-root-drop');
      await expect(root).toBeHidden();
      await lift(page, row(page, '工具'));
      await expect(root).toHaveText('拖到這裡：移到最上層');
      await expect(row(page, '工具')).toHaveClass(/dragging/);
      for (const [name, y, cls] of [['文件', .1, 'before'], ['文件', .5, 'inside'], ['文件', .9, 'after'], ['監控', .3, 'before'], ['監控', .7, 'after']]) {
        await over(page, row(page, name), y);
        await expect(marks).toHaveCount(1);
        await expect(row(page, name)).toHaveClass(new RegExp('drop-' + cls));
      }
      await over(page, root);
      await expect(root).toHaveClass(/over/);
      await page.keyboard.press('Escape');
      await page.mouse.up();
      await expect(root).toBeHidden();
      await expect(row(page, '工具')).not.toHaveClass(/dragging/);
      await expect(page.locator('.drop-before, .drop-after, .drop-inside')).toHaveCount(0);
      expect(s.sent).toEqual([]);
    });

    test('one move after the other, each from where the one before left it', async ({ page }) => {
      older();
      const first = later(), s = await open(page, { 'PUT /api/nodes/5/move': () => first.promise, 'PUT /api/nodes/reorder': OK, 'PUT /api/nodes/6/move': OK });
      await drag(page, row(page, '文件'), row(page, '網路'));                            // slow
      await drag(page, row(page, '工具'), row(page, '網路'), .1);
      s.answers['GET /api/nodes/tree'] = [folder(1, '網路', [node(2, '監控', MON), folder(3, '設備'), folder(5, '文件')]), node(6, '工具', TOOL)];
      first.now(OK);
      await expect.poll(() => s.sent.at(-1)[1], quick).toEqual({ items: [{ id: 6, sort_order: 0 }, { id: 1, sort_order: 1 }] });       // 文件 is not at the top any more
      expect(s.sent.map(x => x[0])).toEqual(['PUT /api/nodes/5/move', 'PUT /api/nodes/reorder', 'PUT /api/nodes/reorder']);
    });

    test('what is being changed stays when something is dragged, and is saved where it is now', async ({ page }) => {
      older();
      const s = await open(page, { 'PUT /api/nodes/reorder': OK, 'PUT /api/nodes/6/move': OK, 'PUT /api/nodes/6': OK }), e = editor(page);
      await choose(page, '工具');
      await field(e, '名稱').fill('工具箱');
      s.answers['GET /api/nodes/tree'] = [TREE()[0], folder(5, '文件', [node(6, '工具', TOOL)])];
      await drag(page, row(page, '工具'), row(page, '文件'));
      await again(page, s, 1);
      await expect(field(e, '名稱')).toHaveValue('工具箱', quick);
      await expect(field(e, '所屬資料夾')).toHaveValue('5');
      await expect(e.locator('.editor-title .hint')).toHaveText('文件');
      await save(page).click();
      await toast(page, '已儲存');
      expect(s.sent.map(x => x[0])).toEqual(['PUT /api/nodes/6/move', 'PUT /api/nodes/reorder', 'PUT /api/nodes/6']);        // not moved back
      expect(s.sent[2][1].name).toBe('工具箱');
    });

    test('what is typed while it is being saved stays', async ({ page }) => {
      older();
      const wait = later(), s = await open(page, { 'PUT /api/nodes/2': () => wait.promise }), e = editor(page);
      await choose(page, '監控');
      await field(e, '名稱').fill('監看');
      await save(page).click();
      await expect(save(page)).toBeDisabled();
      await field(e, '說明').fill('新的');
      s.answers['GET /api/nodes/tree'] = [folder(1, '網路', [node(2, '監看', MON)])];
      wait.now(OK);
      await toast(page, '已儲存');
      await expect(field(e, '說明')).toHaveValue('新的', quick);
      await expect(save(page)).toBeEnabled();
      await choose(page, '網路');
      await expect(dialog(page)).toContainText('目前編輯的項目還沒儲存。');
    });

    test('a refused change does not count for the item that is chosen by then', async ({ page }) => {
      const wait = later(), s = await open(page, { 'PUT /api/nodes/2': () => wait.promise }), e = editor(page);
      await choose(page, '監控');
      await field(e, '名稱').fill('監看');
      await save(page).click();
      await choose(page, '文件');                                                   // it is not known yet whether it was saved
      await button(dialog(page), '放棄變更').click();
      wait.now({ refuse: '名稱重複' });
      await toast(page, '名稱重複');
      await choose(page, '工具');
      await expect(e.locator('.editor-title h2')).toHaveText('工具');
      expect(s.sent.length).toBe(1);
    });

    test('something new', async ({ page }) => {
      const s = await open(page, { 'POST /api/nodes': { refuse: '名稱重複' } }), d = dialog(page), add = button(page.locator('#stage-actions'), '新增');
      expect(await focusAfter(add)).toBe('名稱');
      await expect(d.getByRole('heading')).toHaveText('新增到「最上層」');
      await expect(field(d, '名稱')).toBeFocused();
      await button(d, '建立').click();
      await toast(page, '請輸入名稱');
      await field(d, '名稱').fill(' 新 ');
      await field(d, '網址或程式路徑').fill('x');
      await field(d, '名稱').press('Enter');
      await toast(page, '請輸入完整網址');
      await field(d, '網址或程式路徑').fill('https://n.example.com');
      await field(d, '說明').fill('d ');
      await button(d, '建立').click();
      await toast(page, '名稱重複');
      expect(s.sent).toEqual([['POST /api/nodes', { parent_id: null, name: '新', node_type: 'link', url: 'https://n.example.com', icon: null, description: 'd' }]]);
      await page.keyboard.press('Escape');
      await expect(d).toHaveCount(0);
      await button(page, '全部收合').click();
      await choose(page, '文件');
      await add.click();
      await expect(d.getByRole('heading')).toHaveText('新增到「文件」');
      await expect(field(d, '名稱')).toBeFocused();
      await d.getByRole('button', { name: '資料夾', exact: true }).click();
      await expect(field(d, '網址或程式路徑')).toBeHidden();
      await field(d, '名稱').fill('圖');
      s.answers['POST /api/nodes'] = { id: 9 };
      s.answers['GET /api/nodes/tree'] = [folder(5, '文件', [folder(9, '圖')])];
      await field(d, '名稱').press('Enter');
      await toast(page, '已建立');
      await expect(d).toHaveCount(0);
      await expect(row(page, '圖')).toHaveClass(/selected/);
      await expect(editor(page).locator('.editor-title')).toHaveText('圖文件');
      expect(s.sent[1]).toEqual(['POST /api/nodes', { parent_id: 5, name: '圖', node_type: 'folder', url: null, icon: null, description: null }]);
      await button(editor(page), '新增子項目').click();
      await expect(d.getByRole('heading')).toHaveText('新增到「圖」');
    });

    test('Enter twice makes one', async ({ page }) => {
      older();
      const wait = later(), s = await open(page, { 'POST /api/nodes': () => wait.promise }), d = dialog(page);
      await button(page.locator('#stage-actions'), '新增').click();
      await field(d, '名稱').fill('新');
      await field(d, '網址或程式路徑').fill('https://n.example.com');
      await field(d, '名稱').press('Enter');
      await field(d, '名稱').press('Enter');
      await expect.poll(() => s.sent.length).toBe(1);
      await drawn(page);
      expect(s.sent.length).toBe(1);
      wait.now({ id: 6 });
      await toast(page, '已建立');
    });

    test('Esc closes the icons, not the item behind them', async ({ page }) => {
      older();
      await open(page);
      const d = dialog(page);
      await button(page.locator('#stage-actions'), '新增').click();
      await field(d, '名稱').fill('新');
      await button(d, '更換…').click();
      await expect(d).toHaveCount(2);
      await page.keyboard.press('Escape');
      await expect(d).toHaveCount(1, quick);
      await expect(field(d, '名稱')).toHaveValue('新');
      await page.keyboard.press('Escape');
      await expect(d).toHaveCount(0);
    });

    test('a link from the browser is dropped', async ({ page }) => {
      const s = await open(page, { 'POST /api/icons/fetch': { icon: '' }, 'POST /api/nodes': { id: 2 } }), d = dialog(page), title = d.getByRole('heading'), a = { url: 'https://grafana.example.com/d', title: '儀表板' };
      await dropOn(row(page, '文件'), a);
      await expect(title).toHaveText('把網址新增到「文件」');
      await expect(field(d, '名稱')).toHaveValue('儀表板');
      await expect(field(d, '網址或程式路徑')).toHaveValue(a.url);
      await expect(d.locator('.icon-field')).toContainText('grafana_icon.png');       // one that fits is in the library
      expect(s.sent).toEqual([]);
      await button(d, '取消').click();
      await dropOn(row(page, '監控'), a);
      await expect(title).toHaveText('把網址新增到「網路」');
      await button(d, '取消').click();
      for (const to of [page.locator('.atree-root-drop'), page.locator('.tree-panel')]) {
        await dropOn(to, a);
        await expect(title).toHaveText('把網址新增到「最上層」');
        await button(d, '取消').click();
      }
      await dropOn(row(page, '文件'), { text: 'x' });
      await expect(page.locator('body')).not.toHaveClass(/link-dragging/);
      await dropOn(row(page, '文件'), { url: 'ftp://x' });
      await toast(page, '沒有讀到可用的網址');
      await expect(d).toHaveCount(0);
      const wait = later();                                                          // else the icon of the site, which is waited for
      s.answers['POST /api/icons/fetch'] = () => wait.promise;
      await dropOn(row(page, '文件'), { url: 'https://zz.example.com/', title: '' });
      await expect(field(d, '名稱')).toHaveValue('Zz');
      await button(d, '建立').click();
      await expect(button(d, '取得圖示中…')).toBeDisabled();
      wait.now({ icon: 'zz.png' });
      await toast(page, '已建立');
      expect(s.sent).toEqual([['POST /api/icons/fetch', { url: 'https://zz.example.com/' }], ['POST /api/nodes', { parent_id: 5, name: 'Zz', node_type: 'link', url: 'https://zz.example.com/', icon: 'zz.png', description: null }]]);
      await expect(page.locator('.toast', { hasText: '請先切到' })).toHaveCount(0);
      await expect(page.locator('.drop-before, .drop-after, .drop-inside')).toHaveCount(0);
    });

    test('a program is dropped', async ({ page }) => {
      const s = await open(page), d = dialog(page);
      await dropOn(row(page, '文件'), { file: 'x.exe' });
      await toast(page, '拖曳程式需要 Windows 單機版');
      await expect(d).toHaveCount(0);
      expect(s.sent).toEqual([]);
    });

    test('a program is dropped, on the computer of the standalone copy', async ({ page }) => {
      const s = await open(page, { 'GET /api/local/status': { enabled: true, allowed: true }, 'POST /api/local/resolve': { kind: 'app', name: 'putty', found: false },
        'POST /api/local/inspect': { name: 'PuTTY', icon: 'putty.png' }, 'POST /api/nodes': { id: 6 } }), d = dialog(page);
      await dropOn(row(page, '文件'), { file: 'readme.txt' });
      await toast(page, '請拖曳程式的捷徑');
      await dropOn(row(page, '文件'), { file: 'putty.exe' });
      await expect(d.getByRole('heading')).toHaveText('把程式新增到「文件」');
      await expect(d).toContainText('在電腦上找不到「putty」');
      await expect(field(d, '網址或程式路徑')).toBeFocused();
      await field(d, '網址或程式路徑').fill('C:\\putty.exe');
      await field(d, '啟動參數').fill('-load x');
      await expect(d.locator('.icon-field')).toContainText('putty.png');
      await button(d, '建立').click();
      await toast(page, '已建立');
      expect(s.sent.slice(1)).toEqual([['POST /api/local/inspect', { path: 'C:\\putty.exe' }], ['POST /api/nodes', { parent_id: 5, name: 'putty', node_type: 'link', url: 'C:\\putty.exe', icon: 'putty.png', description: null, launch_args: '-load x', launch_cwd: null }]]);
      s.answers['POST /api/local/shortcut'] = { kind: 'app', name: '記事本', url: 'file:///C:/n.exe', icon: 'n.png', args: '/a', cwd: 'C:\\' };
      await dropOn(row(page, '監控'), { file: 'n.lnk' });
      await expect(field(d, '網址或程式路徑')).toHaveValue('C:\\n.exe');
      await expect(field(d, '啟動參數')).toHaveValue('/a');
      await button(d, '建立').click();
      await expect.poll(() => s.sent.at(-1)[1]).toEqual({ parent_id: 1, name: '記事本', node_type: 'link', url: 'C:\\n.exe', icon: 'n.png', description: null, launch_args: '/a', launch_cwd: 'C:\\' });
    });

    test('at the width of a phone, and in English', async ({ page }) => {
      for (const [width, lang] of [[390, 'zh-TW'], [1440, 'en'], [390, 'en']]) {
        await page.unrouteAll({ behavior: 'ignoreErrors' });
        await page.goto('about:blank');
        await page.setViewportSize({ width, height: 850 });
        await open(page, { 'GET /api/nodes/tree': [folder(5, '很長的資料夾名稱'.repeat(6), [node(2, 'averyveryverylongname'.repeat(3), { ...MON, visible_to: SEEN })])] }, { lang, all: false });
        await page.locator('.panel-tools .icon-btn').first().click();
        await fits(page);
        await page.locator('.arow').nth(1).click();
        if (width === 390) await expect(editor(page)).toBeInViewport({ ratio: .3 });       // it is below the tree there
        await fits(page);
        await page.locator('#stage-actions .btn').click();
        await expect(dialog(page).getByRole('heading')).toContainText(lang === 'en' ? 'Add to' : '新增到');
        await fits(page);
      }
    });
  });
}
