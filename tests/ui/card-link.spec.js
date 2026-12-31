/* A card that is open has an address of its own (TT.cardAt in common.js): it can be sent to somebody, a reload opens it again, Back closes it,
   and the page behind stays as it was. */
const { test, expect, openBoard, openEditor, fits, startWith, bothVersions, rightVersion } = require('./app');

const hash = page => page.evaluate(() => location.hash);
const nowAt = (page, h) => expect.poll(() => hash(page), 'the address').toBe(h);
const editor = page => page.getByRole('dialog', { name: '編輯卡片' });
const win = page => page.locator('.kb-nav');
const h1 = page => win(page).locator('[data-k="h1"]');
const close = box => box.getByRole('button', { name: '關閉視窗' }).last().click();
const ask = page => page.getByRole('alertdialog');
/** The page behind is drawn once more: a mark on what is there now is gone then. */
const mark = page => page.evaluate(() => { document.querySelector('#view').firstElementChild.dataset.mark = '1'; });
const same = page => expect(page.locator('#view > [data-mark]'), 'the page behind was not drawn again').toHaveCount(1);
const steps = page => page.evaluate(() => history.length);

bothVersions(vue => {
  test('the address is the card\'s while it is open, and the page\'s again afterwards', async ({ page, api, name }) => {
    const c = await api.card(name);
    const ed = await openEditor(page, name);
    await nowAt(page, `#/card/${c}`);
    await mark(page);
    await expect(page.locator('.nav-item.active, .vs-item.active').first()).toHaveAttribute('href', '#/board');
    await close(ed);
    await expect(ed).toHaveCount(0);
    await nowAt(page, '#/board');
    await same(page);
    const n = await steps(page);
    for (let i = 0; i < 3; i++) {                                          // the history does not grow with every card that is looked at
      await page.locator('.kb-card', { hasText: name }).locator('.kb-card-title').click();
      await nowAt(page, `#/card/${c}`);
      await page.keyboard.press('Escape');
      await expect(ed).toHaveCount(0);
      await nowAt(page, '#/board');
    }
    expect(await steps(page)).toBe(n);
    await same(page);
  });

  test('Back closes the card and leaves the page alone; Forward opens it again', async ({ page, api, name }) => {
    const c = await api.card(name);
    const ed = await openEditor(page, name);
    await nowAt(page, `#/card/${c}`);
    await mark(page);
    await page.goBack();
    await expect(ed).toHaveCount(0);
    await nowAt(page, '#/board');
    await same(page);
    await page.goForward();
    await expect(ed).toBeVisible();
    await nowAt(page, `#/card/${c}`);
    await same(page);
    await close(ed);
    await nowAt(page, '#/board');
    await same(page);
  });

  test('Back with something not sent asks first; the card stays open, with its address', async ({ page, api, name }) => {
    const c = await api.card(name), s = await api.sub(c, '甲');
    await openBoard(page);
    await page.evaluate(x => { location.hash = `#/card/${x[0]}/s/${x[1]}`; }, [c, s]);
    await expect(h1(page)).toHaveText('甲');
    await rightVersion(page, '.kb-nav-modal');
    const box = win(page).locator('.kb-nav-cmts .ProseMirror');
    await box.click();
    await page.keyboard.type('還沒寫完');
    await page.goBack();
    await expect(ask(page)).toBeVisible();
    await ask(page).getByRole('button', { name: '取消' }).click();
    await expect(win(page)).toBeVisible();
    await expect(box).toHaveText('還沒寫完');
    await nowAt(page, `#/card/${c}/s/${s}`);
    await page.goBack();
    await ask(page).getByRole('button', { name: '仍要關閉' }).click();
    await expect(win(page)).toHaveCount(0);
    await nowAt(page, '#/board');
  });

  test('the task window: every item has its address, and the editor takes it over and gives it back', async ({ page, api, name }) => {
    const c = await api.card(name), a = await api.sub(c, '甲'), b = await api.sub(c, '乙');
    const ed = await openEditor(page, name);
    await mark(page);
    await ed.getByRole('button', { name: '在任務視窗開啟' }).first().click();
    await expect(win(page)).toBeVisible();
    await nowAt(page, `#/card/${c}`);
    await win(page).locator(`[data-k="row:${a}"]`).click();
    await nowAt(page, `#/card/${c}/s/${a}`);
    await win(page).locator(`[data-k="row:${b}"]`).click();
    await nowAt(page, `#/card/${c}/s/${b}`);
    await win(page).getByRole('button', { name: '完整編輯' }).click();
    await expect(ed).toBeVisible();
    await nowAt(page, `#/card/${c}`);
    await page.goBack();                                                   // one step for all of it
    await expect(ed).toHaveCount(0);
    await nowAt(page, '#/board');
    await same(page);
  });

  test('a reload opens the same item again, over the page it was opened from', async ({ page, api, name }) => {
    const p = await api.card(name, { kind: 'project' }), c = await api.card(name + ' 卡', { project_id: p }), s = await api.sub(c, '甲');
    await page.goto(`/#/project/${p}`);
    await expect(page.locator('#view h1').first()).toContainText(name);
    await page.evaluate(x => TTBoard.openTaskWindow(...x), [c, s]);
    await nowAt(page, `#/card/${c}/s/${s}`);
    await page.reload();
    await expect(h1(page)).toHaveText('甲');
    await expect(page.locator('#view h1').first()).toContainText(name);
    await nowAt(page, `#/card/${c}/s/${s}`);
    await close(win(page));
    await nowAt(page, `#/project/${p}`);
    await expect(page.locator('#view h1').first()).toContainText(name);
  });

  test('a link that was sent: the board with the card over it; closed, the address is the board\'s', async ({ page, api, name }) => {
    const c = await api.card(name), s = await api.sub(c, '甲');
    await page.goto(`/#/card/${c}`);
    await expect(editor(page)).toBeVisible();
    await rightVersion(page);
    await expect(page.locator('.board-page')).toBeVisible();
    await nowAt(page, `#/card/${c}`);
    await close(editor(page));
    await expect(editor(page)).toHaveCount(0);
    await nowAt(page, '#/board');
    await mark(page);
    await page.evaluate(x => { location.hash = `#/card/${x[0]}/s/${x[1]}`; }, [c, s]);        // pasted into the address bar of the page
    await expect(h1(page)).toHaveText('甲');
    await same(page);
    await page.evaluate(x => { location.hash = `#/card/${x}`; }, c);                          // another one while it is open
    await expect(editor(page)).toBeVisible();
    await expect(win(page)).toHaveCount(0);
    await close(editor(page));
    await nowAt(page, '#/board');
    await same(page);
  });

  test('a subtask that is gone: the card instead, with the card\'s address', async ({ page, api, name }) => {
    const c = await api.card(name);
    await page.goto(`/#/card/${c}/s/99999999`);
    await expect(page.locator('.toast.error')).toHaveText('找不到這個子任務，已改為顯示整張卡片');
    await expect(h1(page)).toHaveText(name);
    await nowAt(page, `#/card/${c}`);
  });

  test('a card that is gone: it says so, and the board is there', async ({ page }) => {
    for (const at of ['99999999', '99999999/s/1', '~0123456789abcdef0123456789abcdef']) {
      await page.goto('/#/favorites');
      await page.goto('/#/card/' + at);
      await expect(page.locator('.toast.error').last()).toContainText('打不開這張卡片：它已被刪除，或你沒有權限查看');
      await expect(page.locator('.modal:not([hidden])')).toHaveCount(0);
      await nowAt(page, '#/favorites');
    }
    await page.goto('about:blank');
    await page.goto('/#/card/99999999');
    await expect(page.locator('.toast.error')).toContainText('打不開這張卡片');
    await expect(page.locator('.board-page')).toBeVisible();
    await nowAt(page, '#/board');
  });

  test('a new card has no address until it is made', async ({ page, api, name }) => {
    await openBoard(page);
    await page.locator('.page-head').getByRole('button', { name: '新增卡片' }).click();
    const make = page.getByRole('dialog', { name: '新增卡片' });
    await make.getByRole('textbox', { name: '標題' }).fill(name);
    await nowAt(page, '#/board');
    await make.getByRole('textbox', { name: '標題' }).press('Enter');
    await expect(editor(page)).toBeVisible();
    const id = await page.evaluate(n => TTBoard.kit.byStatus && document.querySelector('.kb-ed-modal').cardId(), name);
    await nowAt(page, `#/card/${id}`);
    await page.reload();
    await expect(editor(page)).toBeVisible();
    expect((await api.get(id)).title).toBe(name);
  });

  test('another page while a card is open: the card is closed, with what was typed in it saved', async ({ page, api, name }) => {
    const c = await api.card(name), ed = await openEditor(page, name);
    await ed.locator('.kb-ed-title').click();
    await ed.getByRole('textbox', { name: '標題' }).fill(name + ' 改');
    await page.evaluate(() => { location.hash = '#/mine'; });
    await expect(ed).toHaveCount(0);
    await expect(page.locator('#view h1')).toHaveText(/我的工作/);
    await nowAt(page, '#/mine');
    await expect.poll(async () => (await api.get(c)).title).toBe(name + ' 改');
  });

  test('the weekly review for a meeting: it stays as it is behind a card opened by its link', async ({ page, api, name }) => {
    const c = await api.card(name);
    await page.goto('/#/weekly');
    await page.getByRole('button', { name: '會議模式' }).or(page.getByTitle('放大文字，隱藏寄信與下載，適合投影')).first().click();
    await expect(page.locator('body')).toHaveClass(/wk-meeting/);
    await page.evaluate(id => { location.hash = `#/card/${id}`; }, c);
    await expect(editor(page)).toBeVisible();
    await expect(page.locator('body')).toHaveClass(/wk-meeting/);
    await close(editor(page));
    await nowAt(page, '#/weekly');
    await expect(page.locator('body')).toHaveClass(/wk-meeting/);
  });

  test('others change links while a card is open: the page behind is drawn as itself', async ({ page, api, name }) => {
    const c = await api.card(name);
    await page.goto('/#/favorites');
    await page.waitForFunction(() => window.TTBoard?.load && window.TTPortal);
    await page.evaluate(id => TTBoard.openTask(id), c);
    await nowAt(page, `#/card/${c}`);
    await page.evaluate(() => TTPortal.reloadTree('live'));
    await expect(page.locator('#view h1')).toHaveText(/我的最愛/);
    await expect(editor(page)).toHaveCount(1);
    await close(editor(page));
    await nowAt(page, '#/favorites');
  });
});

test.describe('somebody who may not see it', () => {
  test.use({ who: 'eve' });
  test('is told so, and what could be done', async ({ page, boss, name }) => {
    const c = await boss.card(name);
    await page.goto(`/#/card/${c}`);
    await expect(page.locator('.toast.error')).toHaveText('打不開這張卡片：它已被刪除，或你沒有權限查看。需要看的話，請負責人指派給你，或在卡片裡 @ 你。');
    await expect(editor(page)).toHaveCount(0);
    await nowAt(page, '#/board');
  });
});

test.describe('複製連結', () => {
  test.beforeEach(({ page, context }) => Promise.all([startWith(page, { vue_pages: true }), context.grantPermissions(['clipboard-read', 'clipboard-write'])]));
  const copied = page => page.evaluate(() => navigator.clipboard.readText());

  test('a button of its own in both windows', async ({ page, api, name, baseURL }) => {
    const c = await api.card(name), s = await api.sub(c, '甲'), ed = await openEditor(page, name);
    await ed.getByRole('button', { name: '複製連結' }).click();
    await expect(page.locator('.toast', { hasText: '複製' })).toHaveText('已複製連結');
    expect(await copied(page)).toBe(`${baseURL}/#/card/${c}`);
    await ed.getByRole('button', { name: '在任務視窗開啟' }).first().click();
    await win(page).locator(`[data-k="row:${s}"]`).click();
    await win(page).getByRole('button', { name: '複製連結' }).click();
    await expect(win(page).locator('.kb-nav-toast')).toHaveText('已複製連結');
    expect(await copied(page)).toBe(`${baseURL}/#/card/${c}/s/${s}`);
  });

  test('not for a card that is not made yet', async ({ page }) => {
    await openBoard(page);
    await page.locator('.page-head').getByRole('button', { name: '新增卡片' }).click();
    await expect(page.getByRole('dialog', { name: '新增卡片' }).locator('.kb-copylink')).toBeHidden();
  });

  test('a standalone copy gives the address on the server, or says that there is none', async ({ page, api, name }) => {
    let answer = { path: '/#/card/~00ff', server: 'https://ipms.example.com', sent: true };
    await page.route('**/api/auth/me', async r => { const a = await r.fetch(); await r.fulfill({ response: a, json: { ...await a.json(), auth: false } }); });
    const asked = [];
    await page.route('**/api/tasks/*/link*', r => { asked.push(new URL(r.request().url()).pathname + new URL(r.request().url()).search); return r.fulfill({ json: answer }); });
    const c = await api.card(name), s = await api.sub(c, '甲');
    await openBoard(page);
    await page.evaluate(x => TTBoard.openTaskWindow(...x), [c, s]);
    const press = () => win(page).getByRole('button', { name: '複製連結' }).click();
    await press();
    await expect(win(page).locator('.kb-nav-toast')).toHaveText('已複製連結');
    expect(await copied(page)).toBe('https://ipms.example.com/#/card/~00ff');
    expect(asked).toEqual([`/api/tasks/${c}/link?sub=${s}`]);
    answer = { ...answer, sent: false };
    await press();
    await expect(win(page).locator('.kb-nav-toast')).toHaveText('已複製連結；同步到伺服器之後，對方才打得開');
    answer = { ...answer, server: null };
    await press();
    await expect(page.locator('.toast.error')).toHaveText('這份單機版還沒有連線到伺服器，沒有可以分享給別人的連結');
  });

  for (const width of [390, 768, 1024]) {
    test(`the windows still fit at ${width}px`, async ({ page, api, name }) => {
      await page.setViewportSize({ width, height: 844 });
      const c = await api.card(name + ' 一個很長很長的卡片標題，看看標題列會不會被擠壞'), s = await api.sub(c, '甲');
      await openBoard(page);
      await page.evaluate(id => TTBoard.openTask(id), c);
      await expect(editor(page).getByRole('button', { name: '複製連結' })).toBeInViewport();
      await expect(editor(page).getByRole('button', { name: '關閉視窗' }).last()).toBeInViewport();
      await fits(page);
      await page.evaluate(x => TTBoard.openTaskWindow(...x), [c, s]);
      await expect(win(page).getByRole('button', { name: '複製連結' })).toBeInViewport();
      await expect(win(page).getByRole('button', { name: '關閉視窗' }).last()).toBeInViewport();
      await fits(page);
    });
  }
});
