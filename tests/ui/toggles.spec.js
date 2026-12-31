/* 展開清單 on the board page (ui/src/pages/board/Toggles.vue): every card is a line that opens in place. Made with Vue only.
   First with cards made up here, then with a real server: what is saved, by whom, and what somebody else changes meanwhile. */
const { test, expect, chineseInput, day, fits, openBoard, startWith, undisturbed } = require('./app');
const { AMY, BEN, CARDS, ROWS, card, md, openCards, row } = require('./cards');

const list = page => page.locator('.tg');
const groups = page => list(page).locator('.tg-gname');
const group = (page, name) => list(page).locator('.tg-g', { has: page.locator('.tg-gname', { hasText: new RegExp(`^${name}`) }) });
const line = (page, title) => list(page).locator('.tg-row[data-row]', { has: page.getByRole('button', { name: title, exact: true }) });
const names = page => list(page).locator('.tg-name');
const fold = (page, title) => line(page, title).locator('.tg-chev');
const status = (page, title) => line(page, title).locator('.tg-st');
const choose = async (page, title, to) => { await status(page, title).click(); await page.getByRole('menuitemradio', { name: to, exact: true }).click(); };
const more = async (page, title, what) => { await line(page, title).locator('.tg-more').click(); await page.getByRole('menuitem', { name: what, exact: true }).click(); };
const by = (page, name) => page.getByRole('group', { name: '分組' }).getByRole('button', { name, exact: true });
const upTo = (page, name) => page.getByRole('group', { name: '展開到' }).getByRole('button', { name, exact: true });
const adder = (page, hint) => list(page).getByRole('textbox', { name: hint });
const toast = (page, text) => page.locator('.toast', { hasText: text });
const again = (page, s, f = {}) => { Object.assign(s, f); return page.evaluate(() => TTBoard.load(true).then(() => {}, () => {})); };

// one card with two levels under it
const DEEP = [row(41, 4, '規劃', 'ongoing', { assignee: AMY, text: '先問三家', comments: 2, files: 1, start_at: day(1), due_at: day(9) }), row(42, 4, '詢價', 'new', { parent: 41, assignee: BEN, due_at: day(3) }), row(43, 4, '比價', 'complete', { parent: 41 }), row(44, 4, '搬運', 'new')];
const many = [...ROWS.filter(r => r.card !== 4), ...DEEP];

test.describe('cards made up here', () => {
  const open = (page, o = {}) => openCards(page, { vue: true, ...o, prefs: { 'board-layout': 'list', ...o.prefs } });

  test('the groups are the columns of the board; the finished ones are folded', async ({ page }) => {
    await open(page);
    await expect(groups(page)).toHaveText(['週期工作', '規劃中', '新建', '進行中', '待確認', '暫緩', '完成', '取消']);
    await expect(list(page).locator('.tg-n')).toHaveText(['1', '0', '1', '3', '1', '0', '1', '0']);
    await expect(names(page)).toHaveText(['每週備份', '寫月報', '換機櫃', '盤點交換器', '機房搬遷', '印標籤']);
    await expect(group(page, '暫緩').locator('.tg-chev')).toBeDisabled();
    await expect(group(page, '進行中').locator('.tg-late')).toHaveText('逾期 1');
    await group(page, '完成').locator('.tg-chev').click();
    await expect(line(page, '舊合約')).toBeVisible();
    await group(page, '進行中').locator('.tg-gname').click();
    await expect(line(page, '換機櫃')).toHaveCount(0);
  });

  test('a line: what it says about the card', async ({ page }) => {
    await open(page);
    const l = line(page, '換機櫃');
    await expect(l.locator('.tg-flag')).toHaveAttribute('title', '高優先');
    await expect(status(page, '換機櫃')).toHaveText('進行中');
    await expect(l.locator('.tg-who')).toHaveText(/測試主管$/);
    await expect(l.locator('.tg-due')).toHaveText(`${md(-3)} 逾期`);
    await expect(l.locator('.kb-tag')).toHaveText('#機房');
    await expect(line(page, '盤點交換器').locator('.tg-who')).toHaveText(/2 人$/);
    await expect(line(page, '盤點交換器').locator('.tg-bar')).toHaveText('1/2');              // without the canceled one
    await expect(line(page, '機房搬遷').locator('.is-project')).toHaveText('◇ 專案');
    await expect(line(page, '印標籤').locator('a.is-project')).toHaveAttribute('href', '#/project/4');
    await expect(line(page, '印標籤').locator('.is-stuck')).toHaveText('卡住');
    await expect(line(page, '寫月報').locator('.tg-who')).toHaveClass(/is-owner/);           // nobody was named: whoever made it
  });

  test('opened: the description and the counts first, then every level under it', async ({ page }) => {
    await open(page, { rows: many });
    await fold(page, '換機櫃').click();
    await expect(list(page).locator('.tg-desc')).toHaveText('舊的三座留言 2 ›');
    await list(page).getByRole('button', { name: '留言 2 ›' }).click();
    await expect(page.getByRole('dialog', { name: '編輯卡片' })).toBeVisible();
    await page.keyboard.press('Escape');
    await fold(page, '換機櫃').click();
    await expect(list(page).locator('.tg-desc')).toHaveCount(0);

    await fold(page, '機房搬遷').click();
    await expect(line(page, '規劃').locator('.tg-code')).toHaveText('A');
    await expect(line(page, '搬運').locator('.tg-code')).toHaveText('B');
    await expect(line(page, '詢價')).toHaveCount(0);
    await fold(page, '規劃').click();
    await expect(list(page).locator('.tg-desc')).toHaveText('先問三家留言 2・附件 1 ›');
    await expect(line(page, '詢價').locator('.tg-code')).toHaveText('A1');
    await expect(line(page, '規劃').locator('.tg-bar')).toHaveText('1/2');
    await expect(line(page, '規劃').locator('span.tg-due')).toHaveAttribute('title', /由下層推算/);
    await expect(names(page)).toHaveText(['每週備份', '寫月報', '換機櫃', '盤點交換器', '機房搬遷', '規劃', '詢價', '比價', '搬運', '印標籤']);
  });

  test('by project and by person', async ({ page }) => {
    const s = await open(page);
    await by(page, '專案').click();
    await expect(groups(page)).toHaveText(['機房搬遷', '未歸屬專案']);
    await expect(names(page).nth(0)).toHaveText('機房搬遷');
    await expect(names(page).nth(1)).toHaveText('印標籤');
    await expect(line(page, '印標籤').locator('a.is-project')).toHaveCount(0);                // said by the group
    await expect(group(page, '機房搬遷').getByRole('link')).toHaveAttribute('href', '#/project/4');
    await expect.poll(() => s.kept['board-list-by']).toBe('project');
    await by(page, '負責人').click();
    await expect(groups(page).first()).toHaveText('測試主管（我）');
    await expect(groups(page)).toContainText(['測試主管（我）', '測試乙']);
  });

  test('how far it is open, and what was opened by hand, is kept', async ({ page }) => {
    const s = await open(page, { rows: many });
    await upTo(page, '分組').click();
    await expect(names(page)).toHaveCount(0);
    await upTo(page, '全部').click();
    await expect(line(page, '詢價')).toBeVisible();
    await expect(line(page, '舊合約')).toBeVisible();
    await expect(upTo(page, '全部')).toHaveAttribute('aria-pressed', 'true');
    await fold(page, '規劃').click();
    await expect(line(page, '詢價')).toHaveCount(0);
    await expect(upTo(page, '全部')).toHaveAttribute('aria-pressed', 'false');
    await expect.poll(() => s.kept['board-list-open']).toEqual({ level: 'all', keys: ['s:41'] });
    await upTo(page, '卡片').click();
    await expect(names(page)).toHaveCount(7);
    await expect.poll(() => s.kept['board-list-open']).toEqual({ level: 'cards', keys: [] });
  });

  test('opened again as it was left; what is stored may also be nonsense', async ({ page }) => {
    await open(page, { rows: many, prefs: { 'board-list-by': 'project', 'board-list-open': { level: null, keys: ['c:4', 's:41', 'c:gone'] } } });
    await expect(line(page, '詢價')).toBeVisible();
    await expect(by(page, '專案')).toHaveAttribute('aria-pressed', 'true');
  });
  test('stored nonsense is ignored', async ({ page }) => {
    await open(page, { prefs: { 'board-list-by': 'moon', 'board-list-open': 'x' } });
    await expect(names(page)).toHaveCount(6);
    await expect(by(page, '狀態')).toHaveAttribute('aria-pressed', 'true');
  });

  test('the filters of the board: finished ones hidden, a tag, one person', async ({ page }) => {
    await open(page, { rows: many });
    await fold(page, '機房搬遷').click();
    await fold(page, '規劃').click();
    await page.locator('.switch', { hasText: '隱藏完成／取消' }).click();
    await expect(groups(page)).toHaveText(['週期工作', '規劃中', '新建', '進行中', '待確認', '暫緩']);
    await expect(line(page, '比價')).toHaveCount(0);
    await expect(list(page).locator('.tg-note')).toHaveText('另有 1 個子任務因為篩選沒有顯示');
    await line(page, '換機櫃').locator('.kb-tag').click();
    await expect(names(page)).toHaveText(['換機櫃', '印標籤']);
    await line(page, '換機櫃').locator('.kb-tag').click();
    await page.locator('.kb-person-pill', { hasText: '測試乙' }).click();
    await expect(line(page, '換機櫃')).toHaveCount(0);
    await expect(line(page, '印標籤')).toBeVisible();
  });

  test('a status: sent for a card and for a subtask, with what it was', async ({ page }) => {
    const s = await open(page, { rows: many, on: { 'PUT /api/tasks/1': (b, x) => Object.assign(x.cards[0], { status: b.status, updated_at: 'b' }), 'PUT /api/tasks/4/comments/44/task': () => ({ ok: true }) } });
    await choose(page, '換機櫃', '待確認');
    await expect.poll(() => s.sent.length).toBeGreaterThan(0);
    await expect(line(page, '換機櫃').locator('.tg-st')).toHaveText('待確認');
    expect(JSON.stringify(s.sent)).toContain('"status":"pending"');
    await fold(page, '機房搬遷').click();
    s.sent.length = 0;
    s.rows = many.map(r => (r.id === 44 ? { ...r, status: 'onhold' } : r));
    await status(page, '搬運').click();
    await expect(page.getByRole('menuitemradio')).toHaveText(['規劃中', /新建$/, '進行中', '待確認', '暫緩', '完成', '取消']);     // not 週期工作, not 過期未結案
    await page.getByRole('menuitemradio', { name: '暫緩' }).click();
    await expect.poll(() => s.sent).toEqual([['PUT /api/tasks/4/comments/44/task', { status: 'onhold', if_match: { status: 'new' } }]]);
    await expect(status(page, '搬運')).toHaveText('暫緩');
  });

  test('refused: the stored value is back, and it says why', async ({ page }) => {
    await open(page, { rows: many, on: { 'PUT /api/tasks/4/comments/44/task': () => ({ refuse: '不行' }) } });
    await fold(page, '機房搬遷').click();
    await choose(page, '搬運', '暫緩');
    await expect(toast(page, '「搬運」沒有儲存：不行')).toBeVisible();
    await expect(status(page, '搬運')).toHaveText('新建');
  });

  test('moved to a folded group: it says where', async ({ page }) => {
    await open(page, { on: { 'PUT /api/tasks/1': (b, x) => Object.assign(x.cards[0], { status: b.status, updated_at: 'b' }) } });
    await choose(page, '換機櫃', '取消');
    await expect(toast(page, '「換機櫃」移到「取消」')).toBeVisible();
    await expect(line(page, '換機櫃')).toHaveCount(0);
  });

  test('a card one may only read: nothing on its line can be pressed but what opens it', async ({ page }) => {
    await open(page);
    const l = line(page, '寫月報');
    await expect(l.locator('.tg-st')).toHaveClass(/is-ro/);
    await expect(l.locator('button.tg-st, button.tg-who, button.tg-due')).toHaveCount(0);
    await l.locator('.tg-more').click();
    await expect(page.getByRole('menuitem', { name: '新增子任務' })).toHaveCount(0);
    await expect(page.getByRole('menuitem', { name: '開啟卡片' })).toBeVisible();
  });

  test('the name opens the card, a project its page, a subtask the task window', async ({ page }) => {
    await open(page, { rows: many });
    await line(page, '換機櫃').locator('.tg-name').click();
    await expect(page.getByRole('dialog', { name: '編輯卡片' })).toBeVisible();
    await page.keyboard.press('Escape');
    await fold(page, '機房搬遷').click();
    await line(page, '搬運').locator('.tg-name').click();
    await expect(page.locator('.kb-nav')).toBeVisible();
    await page.keyboard.press('Escape');
    await line(page, '機房搬遷').locator('.tg-name').click();
    await expect(page).toHaveURL(/#\/project\/4$/);
  });

  test('new ones: a slow answer and Enter pressed again add it once, and the next can be typed', async ({ page }) => {
    let go;
    const until = new Promise(r => { go = r; }), added = [];
    const s = await open(page, { rows: many, on: { 'POST /api/tasks/4/subtasks': async (b, x) => {
      added.push(b);
      if (added.length === 1) await until;
      x.rows = [...x.rows, row(50 + added.length, 4, b.title, 'new', { parent: b.parent ?? null })];
      return { ok: true };
    } } });
    await fold(page, '機房搬遷').click();
    const box = adder(page, '＋ 新增子任務，按 Enter');
    await box.fill('清點');
    for (let i = 0; i < 3; i++) await box.press('Enter');
    await expect(list(page).locator('.tg-add').getByRole('status')).toHaveText('新增中…');
    await box.pressSequentially('打包');
    await box.press('Enter');
    await box.pressSequentially('還在');
    go();
    await expect(line(page, '打包')).toBeVisible();
    await expect(line(page, '清點')).toHaveCount(1);
    expect(added).toEqual([{ title: '清點' }, { title: '打包' }]);
    await expect(box).toHaveValue('還在');
    await expect(box).toBeFocused();
    expect(s.sent.filter(x => x[0].startsWith('POST')).length).toBe(2);

    await fold(page, '規劃').click();
    await adder(page, '＋ 在「規劃」下新增，按 Enter').fill('議價');
    await page.keyboard.press('Enter');
    await expect(line(page, '議價').locator('.tg-code')).toHaveText('A3');
    expect(added[2]).toEqual({ title: '議價', parent: 41 });
  });

  test('a new one that was refused can be sent again', async ({ page }) => {
    await open(page, { rows: many, on: { 'POST /api/tasks/4/subtasks': () => ({ refuse: '太多了' }) } });
    await fold(page, '機房搬遷').click();
    const box = adder(page, '＋ 新增子任務，按 Enter');
    await box.fill('清點');
    await box.press('Enter');
    await expect(toast(page, '太多了')).toBeVisible();
    await expect(box).toHaveValue('清點');
  });

  test('Enter and Esc of a Chinese input method are its own', async ({ page }) => {
    const s = await open(page, { rows: many });
    await fold(page, '機房搬遷').click();
    const composing = await chineseInput(page, s.sent), box = adder(page, '＋ 新增子任務，按 Enter');
    await box.focus();
    await composing('the line for a new one', box, { esc: false });
  });

  test('a card in a group: with its status, its project or its person', async ({ page }) => {
    const s = await open(page), sent = () => s.sent.filter(x => x[0] === 'POST /api/tasks').map(x => x[1]);
    await expect(group(page, '完成').locator('.tg-plus')).toHaveCount(0);
    await group(page, '暫緩').locator('.tg-plus').click();
    await expect(adder(page, '＋ 新增卡片到「暫緩」，按 Enter')).toBeFocused();
    await page.keyboard.type('等零件');
    await page.keyboard.press('Enter');
    await expect.poll(sent).toEqual([{ title: '等零件', status: 'onhold' }]);
    await expect(line(page, '等零件')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(list(page).locator('.tg-add input')).toHaveCount(0);
    await expect(group(page, '暫緩').locator('.tg-plus')).toBeFocused();
    await by(page, '專案').click();
    await group(page, '機房搬遷').locator('.tg-plus').click();
    await page.keyboard.type('貼膠帶');
    await page.keyboard.press('Enter');
    await expect.poll(() => sent()[1]).toEqual({ title: '貼膠帶', status: 'new', project_id: 4 });
    await by(page, '負責人').click();
    await group(page, '測試乙').locator('.tg-plus').click();
    await page.keyboard.type('叫車');
    await page.keyboard.press('Enter');
    await expect.poll(() => sent()[2]).toEqual({ title: '叫車', status: 'new', assignees: ['u4'] });
    await by(page, '狀態').click();
    await group(page, '週期工作').locator('.tg-plus').click();                          // when it repeats is said in the window
    await expect(page.getByRole('dialog', { name: '新增卡片' })).toBeVisible();
  });

  test('by the keyboard alone', async ({ page }) => {
    await open(page, { rows: many });
    await line(page, '盤點交換器').locator('.tg-name').focus();
    await page.keyboard.press('ArrowDown');
    await expect(line(page, '機房搬遷').locator('.tg-name')).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await expect(line(page, '規劃')).toBeVisible();
    await page.keyboard.press('ArrowRight');
    await expect(line(page, '規劃').locator('.tg-name')).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await expect(line(page, '詢價')).toBeVisible();
    await page.keyboard.press('ArrowLeft');
    await expect(line(page, '詢價')).toHaveCount(0);
    await page.keyboard.press('ArrowLeft');
    await expect(line(page, '機房搬遷').locator('.tg-name')).toBeFocused();
    await page.keyboard.press('ArrowLeft');
    await expect(line(page, '規劃')).toHaveCount(0);
    await page.keyboard.press('ArrowLeft');
    await expect(group(page, '進行中').locator('.tg-chev')).toBeFocused();
    await page.keyboard.press('ArrowUp');
    await expect(line(page, '寫月報').locator('.tg-name')).toBeFocused();                // nothing to open there: its name
  });

  test('choosing cards: a line, a whole group', async ({ page }) => {
    await open(page);
    await page.getByRole('button', { name: '選取／匯出' }).click();
    await group(page, '進行中').getByRole('checkbox').check();
    await expect(list(page).locator('.tg-row.is-selected')).toHaveCount(3);
    await line(page, '換機櫃').getByRole('checkbox').uncheck();
    expect(await group(page, '進行中').getByRole('checkbox').evaluate(x => x.indeterminate)).toBe(true);
    await line(page, '印標籤').locator('.tg-name').click();                            // chosen, not opened
    await expect(line(page, '印標籤').getByRole('checkbox')).toBeChecked();
    expect(await page.evaluate(() => [...TTBoard.kit.selection].sort())).toEqual([2, 4, 5]);
  });

  test('the subtasks cannot be read: it says so, the cards stay, and it can be tried again', async ({ page }) => {
    let bad = true;
    await open(page, { on: { 'GET /api/tasks/gantt': (b, s) => (bad ? { refuse: '沒有回應' } : s.rows) }, settled: false });
    await expect(page.getByRole('alert')).toContainText('無法讀取子任務');
    await expect(line(page, '換機櫃')).toBeVisible();
    await fold(page, '盤點交換器').click();
    await expect(list(page).locator('.tg-note')).toHaveText('無法讀取子任務');
    bad = false;
    await page.getByRole('button', { name: '重試' }).click();
    await expect(line(page, '二樓')).toBeVisible();
    await expect(page.locator('.tg-failed')).toHaveCount(0);
  });

  test('read again: what is typed, the focus and the open window stay', async ({ page }) => {
    const s = await open(page, { rows: many });
    await fold(page, '機房搬遷').click();
    const box = adder(page, '＋ 新增子任務，按 Enter');
    await box.fill('打到一半');
    await again(page, s, { rows: [...many, row(60, 4, '別人加的', 'new')] });
    await expect(line(page, '別人加的')).toBeVisible();
    await expect(box).toHaveValue('打到一半');
    await expect(box).toBeFocused();
    await line(page, '搬運').locator('.tg-due').click();
    const pop = page.getByRole('dialog', { name: '期間' });
    await pop.getByRole('textbox', { name: '開始' }).focus();
    await again(page, s, { rows: [...s.rows, row(61, 4, '又一項', 'new')] });
    await expect(line(page, '又一項')).toBeVisible();
    await expect(pop.getByRole('textbox', { name: '開始' })).toBeFocused();
    await again(page, s, { rows: s.rows.filter(r => r.id !== 44) });                 // the item itself is gone
    await expect(pop).toHaveCount(0);
    // another view and back: what was typed is still there
    await page.locator('.board-layout').getByRole('button', { name: '看板', exact: true }).click();
    await page.locator('.board-layout').getByRole('button', { name: '展開清單', exact: true }).click();
    await expect(box).toHaveValue('打到一半');
  });

  test('very many cards: the first of each group, the others when asked for', async ({ page }) => {
    const cards = [...CARDS, ...Array.from({ length: 400 }, (_, i) => card(1000 + i, `大量 ${i}`, 'new'))];
    await open(page, { cards });
    await expect(list(page).locator('.tg-n').nth(2)).toHaveText('401');
    await expect(names(page)).toHaveCount(305);
    await page.getByRole('button', { name: '還有 101 張卡片，再顯示一些' }).click();
    await expect(names(page)).toHaveCount(406);
  });

  test('a board for one: nobody to name', async ({ page }) => {
    await open(page, { me: { user: { id: null, username: 'local' }, auth: false, people: false, is_admin: true, board: { view: 'all', edit: 'all', depts: [] } } });
    await expect(page.locator('.board-layout button')).toHaveText(['看板', '展開清單', '甘特圖', '看板＋甘特']);
    await expect(page.getByRole('group', { name: '分組' }).getByRole('button')).toHaveText(['狀態', '專案']);
    await expect(line(page, '換機櫃')).toBeVisible();
    await expect(list(page).locator('.tg-who')).toHaveCount(0);
  });

  test('in English; nothing sticks out at any width', async ({ page }) => {
    await open(page, { rows: many, lang: 'en', prefs: { 'board-list-open': { level: 'all', keys: [] } } });
    await expect(page.locator('.board-layout button')).toHaveText(['Board', 'Toggle list', 'By person', 'Gantt', 'Board + Gantt']);
    await expect(groups(page).nth(3)).toHaveText('On going');
    await expect(line(page, '詢價')).toBeVisible();
    for (const width of [1440, 1180, 1000, 768, 390, 360]) {
      await page.setViewportSize({ width, height: 844 });
      await fits(page);
    }
    // on a phone the menus stay within the screen
    await status(page, '搬運').click();
    const m = await page.getByRole('menu').boundingBox();
    expect(m.x >= 0 && m.x + m.width <= 360).toBe(true);
    await page.keyboard.press('Escape');
    await line(page, '搬運').locator('.tg-due').click();
    const p = await page.locator('.tg-pop').boundingBox();
    expect(p.x >= 0 && p.x + p.width <= 360 && p.y >= 0 && p.y + p.height <= 844).toBe(true);
  });
});

test.describe('with the real server', () => {
  const start = (page, prefs = {}) => startWith(page, { vue_pages: true, prefs: { 'board-layout': 'list', ...prefs } });
  const go = async page => { await page.goto('/#/board'); await expect(list(page)).toBeVisible(); };

  test('status, person and dates are saved for a card and for a subtask', async ({ page, api, name }) => {
    const c = await api.card(name), s = await api.sub(c, `${name}-一`), z = await api.sub(c, `${name}-二`, { parent: s });
    await start(page);
    await go(page);
    await fold(page, name).click();
    await fold(page, `${name}-一`).click();
    await choose(page, `${name}-二`, '進行中');
    await expect.poll(async () => (await api.subs(c))[z].status).toBe('ongoing');
    await choose(page, name, '待確認');
    await expect.poll(async () => (await api.get(c)).status).toBe('pending');
    await expect(line(page, name)).toBeVisible();

    await line(page, `${name}-二`).locator('.tg-who').click();
    const who = page.getByRole('dialog', { name: '負責人' });
    await who.getByRole('combobox').or(who.getByRole('textbox')).first().fill('amy');
    await page.locator('.mention-pop:visible .mention-item').first().click();
    await expect(who).toHaveCount(0);                                                  // of a subtask there is one: done
    await expect.poll(async () => (await api.subs(c))[z].assignee?.username).toBe('amy');
    await line(page, name).locator('.tg-who').click();
    await who.getByRole('button', { name: '指派給我' }).click();
    await expect.poll(async () => (await api.get(c)).assignees.map(p => p.username)).toEqual(['boss']);
    await who.getByRole('button', { name: /^移除/ }).click();
    await expect.poll(async () => (await api.get(c)).assignees.length).toBe(0);
    await page.keyboard.press('Escape');
    await expect(line(page, name).locator('.tg-who')).toBeFocused();

    await line(page, `${name}-二`).locator('.tg-due').click();
    const when = page.getByRole('dialog', { name: '期間' });
    await when.locator('.tg-pop-date').nth(1).getByRole('button', { name: '一週後' }).click();
    await expect.poll(async () => (await api.subs(c))[z].due_at).toBe(day(7));
    await when.getByLabel('開始').fill(day(9));
    await when.getByLabel('開始').press('Enter');
    await expect(when.getByRole('alert')).toHaveText('開始日不能晚於到期日');
    await when.getByLabel('開始').fill(day(2));
    await when.getByLabel('開始').press('Enter');
    await expect.poll(async () => (await api.subs(c))[z].start_at).toBe(day(2));
    await when.getByRole('button', { name: '完成' }).click();
    await expect(when).toHaveCount(0);
    await expect(line(page, `${name}-二`).locator('.tg-due')).toHaveText(`${md(2)}～${md(7)}`);
  });

  test('added in place at every level; a finished card asks about what is open under it', async ({ page, api, name }) => {
    const c = await api.card(name);
    await start(page);
    await go(page);
    await fold(page, name).click();
    await adder(page, '＋ 新增子任務，按 Enter').fill(`${name}-一`);
    await page.keyboard.press('Enter');
    await expect(line(page, `${name}-一`)).toBeVisible();
    await more(page, `${name}-一`, '新增子任務');
    await expect(adder(page, `＋ 在「${name}-一」下新增，按 Enter`)).toBeFocused();
    await page.keyboard.type(`${name}-二`);
    await page.keyboard.press('Enter');
    await expect(line(page, `${name}-二`)).toBeVisible();
    const subs = Object.values(await api.subs(c));
    expect(subs.length).toBe(2);
    page.once('dialog', d => d.dismiss());
    await choose(page, name, '完成');
    await expect(status(page, name)).toHaveText('新建');
    expect((await api.get(c)).status).toBe('new');
    page.once('dialog', d => d.accept());
    await choose(page, name, '完成');
    await expect.poll(async () => (await api.get(c)).status).toBe('complete');
    expect(Object.values(await api.subs(c)).map(x => x.status)).toEqual(['complete', 'complete']);
  });

  test('the last open subtask is finished: the card goes with it to a folded group, and that is said', async ({ page, api, name }) => {
    const c = await api.card(name, { status: 'ongoing' });
    await api.sub(c, `${name}-一`);
    await start(page);
    await go(page);
    await fold(page, name).click();
    await choose(page, `${name}-一`, '完成');
    await expect(toast(page, `「${name}」移到「完成」`)).toBeVisible();
    await expect(line(page, name)).toHaveCount(0);
    expect((await api.get(c)).status).toBe('complete');
    await group(page, '完成').locator('.tg-chev').click();
    await expect(line(page, `${name}-一`)).toBeVisible();                              // still open as it was left
  });

  test('changed by somebody else meanwhile: not overwritten', async ({ page, api, name }) => {
    const c = await api.card(name), s = await api.sub(c, `${name}-一`);
    await undisturbed(page);
    await start(page);
    await go(page);
    await fold(page, name).click();
    await expect(line(page, `${name}-一`)).toBeVisible();
    await api.call('PUT', `/api/tasks/${c}/comments/${s}/task`, { status: 'onhold' });
    await choose(page, `${name}-一`, '進行中');
    await expect(toast(page, `「${name}-一」沒有儲存`)).toBeVisible();
    await expect(status(page, `${name}-一`)).toHaveText('暫緩');
    expect((await api.subs(c))[s].status).toBe('onhold');
  });

  test('a colleague adds something: it appears', async ({ page, api, as, name }) => {
    const c = await api.card(name, { assignees: ['amy'] });
    await start(page);
    await go(page);
    await fold(page, name).click();
    const amy = await as('amy');
    await amy.sub(c, `${name}-同事加的`);
    await expect(line(page, `${name}-同事加的`)).toBeVisible();
  });

  test('a period: only what falls in it, already open', async ({ page, api, name }) => {
    const c = await api.card(name), a = await api.sub(c, `${name}-一`);
    await api.sub(c, `${name}-二`, { parent: a, due_at: day(40) });
    await api.sub(c, `${name}-三`, { due_at: day(60) });
    await start(page);
    await go(page);
    await expect(line(page, name)).toBeVisible();
    await page.locator('.kb-rg-btn').click();
    const pop = page.getByRole('dialog', { name: '時段搜尋' });
    await pop.getByLabel('從（開始日期）').fill(day(39));
    await pop.getByLabel('到（結束日期）').fill(day(41));
    await pop.getByRole('button', { name: '完成' }).click();
    await expect(line(page, `${name}-二`)).toBeVisible();
    await expect(line(page, `${name}-三`)).toHaveCount(0);
    await page.getByRole('button', { name: '清除時段' }).first().click();
    await expect(line(page, name)).toBeVisible();
    await expect(line(page, `${name}-一`)).toHaveCount(0);                              // as it was before
  });

  test('a link to one status (from the war room) opens it there', async ({ page, api, name }) => {
    await api.card(name, { status: 'complete' });
    await start(page);
    await go(page);
    await expect(line(page, name)).toHaveCount(0);
    await page.evaluate(() => { location.hash = '#/board?status=complete'; });
    await expect(line(page, name)).toBeVisible();
  });

  test.describe('somebody else', () => {
    test.use({ who: 'amy' });
    test('a card one only takes part in: one\'s own subtask can be changed, the others not', async ({ page, boss, name }) => {
      const c = await boss.card(name), mine = await boss.sub(c, `${name}-我的`, { assignee: 'amy' });
      await boss.sub(c, `${name}-別人的`, { assignee: 'boss' });
      await start(page);
      await go(page);
      await fold(page, name).click();
      await expect(status(page, `${name}-別人的`)).toHaveClass(/is-ro/);
      await expect(status(page, name)).toHaveClass(/is-ro/);
      await expect(adder(page, '＋ 新增子任務，按 Enter')).toHaveCount(0);
      await choose(page, `${name}-我的`, '進行中');
      await expect.poll(async () => (await boss.subs(c))[mine].status).toBe('ongoing');
    });
  });

  test('before Vue there is no such view: a stored choice of it shows the board', async ({ page }) => {
    await startWith(page, { vue_pages: false, prefs: { 'board-layout': 'list' } });
    await openBoard(page);
    await expect(page.locator('.board-layout').getByRole('button', { name: '看板', exact: true })).toHaveAttribute('aria-pressed', 'true');
  });
});
