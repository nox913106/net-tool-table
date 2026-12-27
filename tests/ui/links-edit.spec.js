/* The dialogs that add and change links: my own (個人連結, 個人資料夾), and a link or a program that is dropped on the page.
   Made with Vue (ui/src/pages/links) and the ones before (portal.js). */
const { test, expect, bothVersions, chineseInput, focusAfter } = require('./app');

const view = page => page.locator('#view');
const card = (page, name) => view(page).locator('.card', { has: page.locator('.card-title', { hasText: name }) });
const toast = (page, text) => page.locator('.toast', { hasText: text }).last();
const dialog = page => page.locator('.modal:not([hidden]) [role="dialog"]');
/** A folder of my own with a link in it, open. The links lead nowhere, and no site is asked for its icon. */
async function folder(page, api, name) {
  const make = body => api.call('POST', '/api/my/nodes', body), box = await make({ name, node_type: 'folder', parent_id: null });
  const link = await make({ name: name + '-甲', node_type: 'link', url: 'https://a.example.com/', description: '說明甲', parent_id: box.id });
  await page.route('**/api/icons/fetch', r => r.fulfill({ json: { icon: '' } }));
  await page.goto('/#/f/' + box.id);
  await expect(card(page, name + '-甲')).toBeVisible();
  return { box, link, make };
}
const mine = async (api, id) => { const find = l => { for (const n of l) { if (n.id === id) return n; const x = find(n.children || []); if (x) return x; } return null; }; return find(await api.call('GET', '/api/nodes/tree')); };

bothVersions(vue => {
  test.describe('my own', () => {
    test('a link: added, changed, moved, deleted', async ({ page, api, name }) => {
      const { box, make } = await folder(page, api, name), other = await make({ name: name + '-別處', node_type: 'folder', parent_id: null });
      await page.reload();
      await expect(page.locator('#view > .vue-page')).toHaveCount(vue ? 1 : 0);
      await view(page).getByRole('button', { name: '新增連結' }).click();
      const d = dialog(page);
      await expect(d).toHaveAccessibleName('新增個人連結');
      await expect(d.getByLabel('名稱')).toBeFocused();
      await expect(d.getByLabel('放到資料夾')).toHaveValue('me:' + box.id);
      await d.getByLabel('名稱').fill(name + '-乙');
      await d.getByLabel('網址').fill('https://b.example.com/x');
      await d.getByLabel('說明').fill('  說明乙 ');
      await page.keyboard.press('Enter');
      await expect(toast(page, `已新增「${name}-乙」`)).toBeVisible();
      await expect(d).toHaveCount(0);
      await expect(card(page, name + '-乙')).toContainText('說明乙');

      await card(page, name + '-乙').getByRole('button', { name: `編輯「${name}-乙」` }).click({ timeout: 5000 });          // nothing on top of it: the arrow was
      await expect(d).toHaveAccessibleName('編輯個人連結');
      await expect(d.getByLabel('網址')).toHaveValue('https://b.example.com/x');
      await d.getByLabel('名稱').fill(name + '-丙');
      await d.getByLabel('說明').fill('');
      await d.getByLabel('放到資料夾').selectOption({ value: 'me:' + other.id });
      await d.getByRole('button', { name: '儲存' }).click();
      await expect(toast(page, '已儲存')).toBeVisible();
      await expect(card(page, name + '-乙')).toHaveCount(0);
      await page.evaluate(id => { location.hash = '#/f/' + id; }, other.id);
      await expect(card(page, name + '-丙')).toBeVisible();
      await expect(card(page, name + '-丙').locator('.card-desc')).toHaveCount(0);
      expect((await mine(api, other.id)).children.map(x => [x.name, x.description])).toEqual([[name + '-丙', null]]);

      page.once('dialog', q => { expect(q.message()).toBe(`刪除「${name}-丙」？`); q.accept(); });
      await card(page, name + '-丙').getByRole('button', { name: `編輯「${name}-丙」` }).click();
      await d.getByRole('button', { name: '刪除' }).click();
      await expect(toast(page, '已刪除')).toBeVisible();
      await expect(view(page).locator('.empty')).toBeVisible();
    });

    test('a folder: not into itself, and deleting says how much is in it', async ({ page, api, name }) => {
      const { box, make } = await folder(page, api, name), inner = await make({ name: name + '-內層', node_type: 'folder', parent_id: box.id });
      await page.goto('/#/');
      await page.reload();                                 // for the inner folder
      await card(page, name).getByRole('button', { name: `編輯「${name}」` }).click();
      const d = dialog(page);
      await expect(d).toHaveAccessibleName('編輯個人資料夾');
      await expect(d.getByLabel('網址')).toHaveCount(0);
      const values = await d.getByLabel('放到資料夾').locator('option').evaluateAll(l => l.map(o => o.value));
      expect(values).toContain('me:');
      expect(values).not.toContain('me:' + box.id);
      expect(values).not.toContain('me:' + inner.id);
      page.once('dialog', q => { expect(q.message()).toBe(`刪除「${name}」？\n裡面的 2 個項目也會一起刪除。`); q.dismiss(); });
      await d.getByRole('button', { name: '刪除' }).click();
      await expect(d).toBeVisible();
      expect(await mine(api, box.id)).not.toBeNull();
      await d.getByRole('button', { name: '取消' }).click();
      await expect(d).toHaveCount(0);
      await page.evaluate(id => { location.hash = '#/f/' + id; }, box.id);                   // the folder that is open is deleted: the home page
      await expect(view(page).locator('h1')).toHaveText(name);
      await api.call('DELETE', '/api/my/nodes/' + box.id);
      await page.evaluate(() => TTPortal.reloadTree('live'));
      await expect(view(page).locator('.hero')).toBeVisible();
    });

    test('what is missing or refused: said, and what was typed stays', async ({ page, api, name }) => {
      await folder(page, api, name);
      await view(page).getByRole('button', { name: '新增連結' }).click();
      const d = dialog(page), ok = d.locator('.btn-primary');
      await ok.click();
      await expect(toast(page, '請輸入名稱')).toBeVisible();
      await d.getByLabel('名稱').fill(name + '-乙');
      await d.getByLabel('網址').fill('b.example.com');
      await ok.click();
      await expect(toast(page, '請輸入完整網址')).toBeVisible();
      await d.getByLabel('網址').fill('https://b.example.com');
      await page.route('**/api/my/nodes', r => r.fulfill({ status: 500, json: { detail: '伺服器說不行' } }));
      await ok.click();
      await expect(toast(page, '伺服器說不行')).toBeVisible();
      await expect(d.getByLabel('名稱')).toHaveValue(name + '-乙');
      await expect(ok).toBeEnabled();
    });

    test('closed by Esc, 取消 and a press beside it; the page behind stays where it is', async ({ page, api, name }) => {
      await folder(page, api, name);
      const add = view(page).getByRole('button', { name: '新增資料夾' }), d = dialog(page);
      for (const close of [() => page.keyboard.press('Escape'), () => d.getByRole('button', { name: '取消' }).click(), () => page.mouse.click(5, 450)]) {
        await add.click();
        await expect(d).toHaveAccessibleName('新增個人資料夾');
        await expect(page.locator('body')).toHaveClass(/modal-open/);
        await close();
        await expect(d).toHaveCount(0);
        await expect(page.locator('body')).not.toHaveClass(/modal-open/);
      }
    });

    test('the first field has the focus at once', async ({ page, api, name }) => {
      await folder(page, api, name);
      expect(await focusAfter(view(page).getByRole('button', { name: '新增連結' }))).toBe('名稱');
      await page.keyboard.press('Escape');
      await expect(dialog(page)).toHaveCount(0);
      expect(await focusAfter(card(page, name + '-甲').getByRole('button', { name: `編輯「${name}-甲」` }))).toBe('名稱');
    });

    test('Chinese input: its Enter does not save, its Esc does not close', async ({ page, api, name }) => {
      await folder(page, api, name);
      const sent = [];
      page.on('request', q => { if (q.method() !== 'GET' && new URL(q.url()).pathname.startsWith('/api/my/')) sent.push(q.url()); });
      await view(page).getByRole('button', { name: '新增連結' }).click();
      const d = dialog(page), composing = await chineseInput(page, sent);
      await d.getByLabel('網址').fill('https://b.example.com');
      for (const box of ['名稱', '說明']) { await d.getByLabel(box).focus(); await composing(box, d.getByLabel(box), { esc: false }); }
      await expect(d).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(d).toHaveCount(0);
    });
  });

  test.describe('dropped', () => {
    /** As the browser does it: over the target, then let go. */
    const drop = async (page, target, data) => { await expect(page.locator('.drop-overlay')).toBeAttached(); return page.evaluate(async ([sel, items]) => {          // attached: the page listens
      const dt = new DataTransfer(), at = document.querySelector(sel);
      for (const [type, value] of items) { if (type === 'file') dt.items.add(new File(['x'], value)); else dt.setData(type, value); }
      const fire = type => at.dispatchEvent(new DragEvent(type, { dataTransfer: dt, bubbles: true, cancelable: true }));
      const taken = !fire('dragenter') || !fire('dragover');
      await new Promise(r => { setTimeout(r); });
      const seen = { taken, mark: at.closest('[data-drop-folder]')?.classList.contains('drop-hit'), says: document.querySelector('.drop-title')?.textContent };
      fire('drop');
      return seen;
    }, [target, data]); };
    const LINK = [['text/uri-list', 'https://wiki.example.com/start'], ['text/html', '<a href="https://wiki.example.com/start">維基首頁</a>']];

    test('a link on a folder: its name, its icon and that folder, then it is there', async ({ page, api, name }) => {
      const { box } = await folder(page, api, name);
      await page.unroute('**/api/icons/fetch');
      let answer;
      await page.route('**/api/icons/fetch', r => new Promise(done => { answer = () => done(r.fulfill({ json: { icon: '' } })); }));
      await page.goto('/#/');
      await expect(card(page, name)).toBeVisible();
      expect(await drop(page, `#view .card[data-drop-folder="${box.id}"] .card-title`, LINK)).toEqual({ taken: true, mark: true, says: `放開以新增連結到「${name}」` });
      const d = dialog(page);
      await expect(d).toHaveAccessibleName('新增連結');
      await expect(d.getByLabel('名稱')).toHaveValue('維基首頁');
      await expect(d.getByLabel('網址')).toHaveValue('https://wiki.example.com/start');
      await expect(d.getByLabel('放到資料夾')).toHaveValue('me:' + box.id);
      await expect(d.locator('.drop-preview-text strong')).toHaveText('維基首頁');
      await expect(d.locator('.drop-preview')).toContainText('wiki.example.com');
      await expect(d.locator('.drop-preview-status')).toHaveText('正在取得網站圖示…');
      await d.getByLabel('名稱').fill(name + '-維基');
      await expect(d.locator('.drop-preview-text strong')).toHaveText(name + '-維基');
      await d.locator('.btn-primary').click();
      await expect(d.locator('.btn-primary')).toHaveText('取得圖示中…');                       // not without its icon
      await expect(d.locator('.btn-primary')).toBeDisabled();
      answer();
      await expect(toast(page, `已新增「${name}-維基」`)).toBeVisible();
      await expect(d).toHaveCount(0);
      await expect(view(page).locator('h1')).toHaveText(name);                                // the page of the folder
      await expect(card(page, name + '-維基')).toHaveClass(/just-added/);
      expect(await card(page, name + '-維基').evaluate(x => getComputedStyle(x).animationName), 'it lights up').toBe('just-added');
    });

    test('on the open folder, or beside: checked before it is sent', async ({ page, api, name }) => {
      const { box } = await folder(page, api, name);
      await drop(page, '#view .page-title', LINK);
      const d = dialog(page);
      await expect(d.getByLabel('放到資料夾')).toHaveValue('me:' + box.id);
      expect(await d.getByLabel('放到資料夾').locator('optgroup').evaluateAll(l => l.map(x => x.label))).toEqual(['公用區', '個人區']);
      await d.getByLabel('名稱').fill('');
      await d.locator('.btn-primary').click();
      await expect(toast(page, '請輸入名稱')).toBeVisible();
      await d.getByLabel('名稱').fill(name + '-維基');
      await d.getByLabel('網址').fill('wiki');
      await page.keyboard.press('Enter');
      await expect(toast(page, '請輸入完整網址')).toBeVisible();
      await d.getByRole('button', { name: '關閉視窗' }).click();
      await expect(d).toHaveCount(0);
      await drop(page, '.sidebar', LINK);
      await expect(dialog(page).getByLabel('放到資料夾')).toHaveValue('');                     // the top of the public area
      await page.keyboard.press('Escape');
      await expect(d).toHaveCount(0);
    });

    test('a program, on the computer of the standalone copy', async ({ page, api, name }) => {
      await page.route('**/api/local/status', r => r.fulfill({ json: { enabled: true, allowed: true } }));
      await page.route('**/api/local/resolve', r => r.fulfill({ json: { kind: 'app', found: false, name: 'Tool' } }));
      const asked = [];
      await page.route('**/api/local/inspect', r => { asked.push(r.request().postDataJSON().path); return r.fulfill({ json: { name: 'Inspected', icon: '🛠️' } }); });
      const { box } = await folder(page, api, name);
      await drop(page, '#view .page-title', [['file', 'tool.exe']]);
      const d = dialog(page);
      await expect(d).toHaveAccessibleName('新增程式');
      await expect(d.getByLabel('程式路徑')).toBeFocused();
      await expect(d).toContainText('在電腦上找不到「Tool」的位置');
      await d.locator('.btn-primary').click();
      await expect(toast(page, '請輸入完整路徑')).toBeVisible();
      await d.getByLabel('程式路徑').fill('C:\\Tools\\other.exe');
      await d.getByLabel('啟動參數').fill('--profile work');
      await expect(d.getByLabel('名稱')).toHaveValue('Inspected');
      await expect(d.locator('.drop-preview')).toContainText('本機程式 · other.exe');
      await expect(d.locator('.drop-preview .emoji')).toHaveText('🛠️');
      expect(asked).toEqual(['C:\\Tools\\other.exe']);
      let sent;
      await page.route('**/api/my/nodes', r => { sent = r.request().postDataJSON(); return r.fulfill({ json: { id: 999999, name: 'Inspected' } }); });
      await d.locator('.btn-primary').click();
      await expect(toast(page, '已新增「Inspected」')).toBeVisible();
      expect(sent).toEqual({ parent_id: box.id, name: 'Inspected', node_type: 'link', url: 'C:\\Tools\\other.exe', icon: '🛠️', launch_args: '--profile work', launch_cwd: null });
    });
  });
});
