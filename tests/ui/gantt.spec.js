/* The Gantt of the board and of a project (what is around the drawing made with Vue: ui/src/gantt; the one before it: gantt.js, which draws for both). */
const { test, expect, day, openBoard, startWith, sentBy, chineseInput, onlyVue } = require('./app');
const { AMY, BEN, ME, card, clone, openCards, row, sub, subtasks } = require('./cards');

const ymd = n => day(n).replaceAll('-', '/');
const CARDS = [
  card(1, '換機櫃', 'ongoing', { start_at: day(-1), due_at: day(3), assignees: [ME], priority: 'high', description: '舊的三座' }),
  card(2, '盤點交換器', 'ongoing', { due_at: day(20), assignees: [AMY], mine: false, subtasks: subtasks([sub(21, '一樓', 'complete', AMY)]) }),
  card(3, '寫月報', 'new', { owner: AMY, start_at: day(2), due_at: day(5), can_edit: false, description: '照上個月的格式' }),
  card(4, '機房搬遷', 'ongoing', { kind: 'project', subtasks: subtasks([sub(41, '規劃', 'ongoing', AMY)]) }),
  card(5, '印標籤', 'pending', { project_id: 4, due_at: day(8), blocked: null }),
  card(6, '沒排日期', 'new'),
  card(7, '舊合約', 'complete', { due_at: day(-9) }),
];
const ROWS = [
  row(21, 2, '一樓', 'complete', { due_at: day(1) }),
  row(41, 4, '規劃', 'ongoing', { assignee: AMY }), row(42, 4, '看場地', 'ongoing', { parent: 41, start_at: day(1), due_at: day(2), assignee: BEN, started_at: day(0) }), row(44, 4, '畫圖', 'new', { parent: 41, start_at: day(3) + 'T09:00', due_at: day(4) + 'T18:00', deps: [{ key: 's:42', lag: 0, title: '看場地' }] }),
  row(43, 4, '搬運', 'new', { start_at: day(5), due_at: day(6), deps: [{ key: 's:44', lag: 0, title: '畫圖' }], base_start: day(4), base_due: day(5) }),
  row(45, 4, '搬完', 'new', { due_at: day(9), milestone: true }),
];
/** the texts of the subtasks, as the server keeps them (the first line is the title) */
const TEXTS = { 2: [{ id: 21, body: '一樓', can_edit_body: true, task: {} }], 4: [{ id: 42, body: '帶鑰匙', can_edit_body: true, task: {} }, { id: 44, body: '畫圖', can_edit_body: true, task: {} }, { id: 43, body: '別人寫的', can_edit_body: false, task: {} }] };

for (const vue of [true, false]) {
  test.describe(vue ? 'Vue' : 'before', () => {
    /** The board with such cards, as a Gantt. What is changed is kept in s, as the server would. */
    const open = async (page, more = {}) => {
      const { prefs, on, layout = 'gantt', at = '#/board', cards = CARDS, rows = ROWS, ...rest } = more, texts = clone(TEXTS);
      const keep = (x, b) => { const { assignee, assignees, ...f } = b; Object.assign(x, f, assignee === undefined ? {} : { assignee: assignee ? { u3: AMY, u4: BEN, u2: ME }[assignee] : null }, assignees ? { assignees: assignees.map(u => ({ u3: AMY, u4: BEN, u2: ME })[u]) } : {}); return x; };
      const s = await openCards(page, { vue, at, cards, rows: clone(rows), prefs: { 'board-layout': layout, 'gantt-open': ['t:4', 's:41'], ...prefs }, ...rest, on: {
        ...Object.fromEntries([2, 4].map(id => ['GET /api/tasks/' + id + '/comments', () => texts[id]])),
        ...Object.fromEntries(cards.map(c => ['PUT /api/tasks/' + c.id, (b, z) => keep(z.cards.find(x => x.id === c.id), b)])),
        ...Object.fromEntries(rows.map(r => [`PUT /api/tasks/${r.card}/comments/${r.id}/task`, (b, z) => { keep(z.rows.find(x => x.id === r.id), b); return { ok: true }; }])),
        ...Object.fromEntries(rows.map(r => [`PUT /api/tasks/${r.card}/comments/${r.id}`, b => { texts[r.card].find(x => x.id === r.id).body = b.body; return { ok: true }; }])),
        ...on } });
      const box = page.locator('.gantt-host');
      await expect(box).toHaveCount(1);
      await expect(box.locator('.gantt-tools .segmented button > span')).toHaveCount(vue ? 3 : 0);           // really that version
      const side = box.locator('.gantt-side'), line = t => box.locator('.g-row', { has: page.locator('.g-name', { hasText: t }) });
      await expect(line(at === '#/board' ? '換機櫃' : '規劃')).toBeVisible();
      return Object.assign(s, { box, side, line, texts, names: () => box.locator('.g-name').evaluateAll(l => l.map(x => [...x.childNodes].filter(n => !n.className).map(n => n.textContent).join(''))), tools: box.locator('.gantt-tools'),
        /** the first and the last day, as written beside the bar (the table has fewer columns while the panel is open) */
        days: async t => [await line(t).locator('.g-lbl-l').innerText().catch(() => ''), await line(t).locator('.g-lbl-r .g-d').innerText()],
        /** a field of the panel, by its label */
        field: t => side.locator('.gs-f', { has: page.locator('> span', { hasText: new RegExp('^' + t) }) }),
        see: async t => { await line(t).locator('.g-name').click(); await expect(side).toBeVisible(); await expect(side.locator('.gs-title')).toContainText(/#\d/); } });
    };
    /** somebody else changed something: read again, as the live updates do */
    const news = async (page, s, change) => { change(s); await page.evaluate(() => TTBoard.ganttRows(true).then(() => TTBoard.load(true))); await page.waitForTimeout(400); };
    const said = (page, text) => expect(page.locator('.toast', { hasText: text }).last()).toBeVisible();
    /** the answer to the browser's question, and what it asked */
    const answer = (page, yes) => { const asked = []; page.on('dialog', d => { asked.push(d.message()); return yes ? d.accept() : d.dismiss(); }); return asked; };

    test('the rows: cards by their start, the work below them numbered, with the chosen columns', async ({ page }) => {
      const s = await open(page);
      await expect.poll(s.names).toEqual(['舊合約', '換機櫃', '機房搬遷', '規劃', '看場地', '畫圖', '搬運', '◆ 搬完', '寫月報', '印標籤', '盤點交換器']);       // the earliest first; 沒排日期 is not among them
      await expect(s.box.locator('.gantt-count')).toHaveText('6 張卡片');
      await expect(s.line('看場地').locator('.g-cell')).toHaveText(/^2工作A1看場地進行中/);
      await expect(s.line('看場地').locator('.g-date')).toHaveText([ymd(1), ymd(2)]);
      await expect(s.line('機房搬遷').locator('.g-type')).toHaveText('專案');
      await expect(s.line('規劃').locator('.g-type')).toHaveText('摘要任務');
      await expect(s.line('規劃').locator('.g-date')).toHaveText([ymd(1), ymd(4)]);                 // from what is below
      await expect(s.line('搬完').locator('.g-type')).toHaveText('里程碑');
      await expect(s.box.locator('.gantt-legend')).toContainText('拖曳長條改日期，拖邊緣改開始／到期');
    });

    test('scale, folding and what has no date: each kept for the account', async ({ page }) => {
      const s = await open(page), zoom = s.tools.locator('.segmented');
      await expect(zoom.getByRole('button', { name: '日' })).toHaveAttribute('aria-pressed', 'true');
      await expect(s.box.locator('.gs-d')).toBeVisible();
      await zoom.getByRole('button', { name: '月' }).click();
      await expect(zoom.getByRole('button', { name: '月' })).toHaveAttribute('aria-pressed', 'true');
      await expect(zoom.getByRole('button', { name: '日' })).toHaveAttribute('aria-pressed', 'false');
      await expect(s.box.locator('.gs-d, .gs-w')).toHaveCount(0);
      await expect.poll(() => s.kept['gantt-zoom']).toBe('month');
      await s.tools.getByRole('button', { name: '全部收合' }).click();
      await expect(s.box.locator('.g-row')).toHaveCount(6);
      await s.tools.getByRole('button', { name: '全部展開' }).click();
      await expect(s.box.locator('.g-row')).toHaveCount(12);
      await expect.poll(() => (s.kept['gantt-open'] || []).slice().sort()).toEqual(['s:41', 't:2', 't:4']);
      await s.line('規劃').getByRole('button', { name: '收合' }).click();
      await expect(s.line('看場地')).toHaveCount(0);
      await s.line('規劃').getByRole('button', { name: '展開' }).click();
      await expect(s.line('看場地')).toBeVisible();
      await s.tools.getByText('隱藏未排日期').click();
      await expect(s.line('沒排日期')).toBeVisible();
      await expect(s.box.locator('.gantt-count')).toHaveText('7 張卡片，1 項未排日期');
      await expect.poll(() => s.kept['gantt-hide-undated']).toBe(false);
    });

    test('連動 shows the cards of the board; without it the Gantt has its own search and choices', async ({ page }) => {
      const s = await open(page);
      await expect(s.tools.getByRole('searchbox')).toBeHidden();
      await page.locator('.board-tools').getByText('隱藏完成／取消').click();
      await expect(s.line('舊合約')).toHaveCount(0);                                              // as on the board
      await page.locator('.board-tools').getByText('隱藏完成／取消').click();
      await expect(s.line('舊合約')).toBeVisible();
      await s.tools.getByText('與看板連動').click();
      await expect.poll(() => s.kept['gantt-linked']).toBe(false);
      await expect(page.locator('.board-page')).toHaveClass(/board-gantt-solo/);
      await expect(s.line('舊合約')).toHaveCount(0);                                              // its own switch is on
      await s.tools.getByText('隱藏完成／取消').click();
      await expect(s.line('舊合約')).toBeVisible();
      await expect.poll(() => s.kept['gantt-hide-closed']).toBe(false);
      await s.tools.getByRole('combobox', { name: '顯示誰的工作' }).selectOption({ label: '只看我的' });
      await expect(s.line('盤點交換器')).toHaveCount(0);
      await s.tools.getByRole('searchbox').fill('畫');
      await expect(s.box.locator('.g-row')).toHaveCount(4 + 2);                                      // the project that has it, unfolded
      await s.tools.getByRole('searchbox').fill('沒有這個');
      await expect(s.box.locator('.g-empty')).toHaveText('沒有可顯示的卡片');
      await s.tools.getByText('與看板連動').click();
      await expect(s.line('盤點交換器')).toBeVisible();
      await expect(page.locator('.board-page')).not.toHaveClass(/board-gantt-solo/);
    });

    test('欄位: which columns, in which order; 恢復預設 brings the first ones back', async ({ page }) => {
      const s = await open(page), heads = () => s.box.locator('.g-corner > div').allInnerTexts(), menu = page.getByRole('dialog', { name: '表格欄位' });
      const first = await heads();
      expect(first).toEqual(expect.arrayContaining(['編號', '名稱', '狀態']));
      await s.tools.getByRole('button', { name: '欄位' }).click();
      await expect(menu).toBeVisible();
      await expect(menu.locator('.gcm-row')).toHaveText(['編號', '類型', '名稱（固定）', '狀態', '負責', '優先', '起始日期', '完成日期', '時長', '完成度'].map(x => new RegExp(x.replace(/[（）]/g, '.') + '$')));
      await expect(menu.getByRole('checkbox', { name: /名稱/ })).toBeDisabled();
      await menu.getByRole('checkbox', { name: '類型' }).uncheck();
      await expect.poll(heads).not.toContain('類型');
      await expect.poll(() => s.kept['gantt-cols']).not.toContain('type');
      await menu.locator('.gcm-row', { hasText: '狀態' }).dragTo(menu.locator('.gcm-row', { hasText: '編號' }), { targetPosition: { x: 20, y: 3 } });
      await expect(menu.locator('.gcm-row').first()).toContainText('狀態');
      await expect.poll(async () => (await heads())[0]).toBe('狀態');
      await expect.poll(() => s.kept['gantt-col-order']?.[0]).toBe('status');
      await menu.getByRole('button', { name: '全選' }).click();
      await expect(menu.getByRole('checkbox', { checked: true })).toHaveCount(10);
      await menu.getByRole('button', { name: '恢復預設' }).click();
      await expect(menu.getByRole('checkbox', { checked: true })).toHaveCount(8);
      await expect.poll(heads).toEqual(first);
      await page.locator('.page-head h1').click();
      await expect(menu).toHaveCount(0);
    });

    test('the list of columns goes when the page is left', async ({ page }) => {
      const s = await open(page);
      await s.tools.getByRole('button', { name: '欄位' }).click();
      await expect(page.locator('.gantt-colmenu')).toBeVisible();
      await page.evaluate(() => { location.hash = '#/favorites'; });
      await expect(page.locator('.gantt-colmenu')).toHaveCount(0);
    });

    test('匯出: the cards that are shown, as a Gantt unless something else was chosen', async ({ page }) => {
      const s = await open(page);
      await page.evaluate(() => { window.went = []; TTBoard.exportReport = ids => { went.push(ids); }; });
      await s.tools.getByRole('button', { name: '匯出' }).click();
      expect((await page.evaluate(() => went))[0].slice().sort()).toEqual([1, 2, 3, 4, 5, 7]);
      await expect.poll(() => s.kept['export-format']).toBe('gantt');
    });

    test('the panel of a subtask: every field is stored as soon as it is changed', async ({ page }) => {
      const s = await open(page), put = 'PUT /api/tasks/4/comments/42/task', title = s.side.getByRole('textbox', { name: '名稱' });
      await s.see('看場地');
      await expect(s.side.locator('.gs-parent')).toContainText('規劃');
      await expect(s.line('看場地')).toHaveClass(/is-sel/);
      await expect(title).toHaveValue('看場地');
      await expect(s.field('實際開始')).toContainText(ymd(0));
      await expect(s.field('基準線')).toContainText('還沒有設定');
      await expect(s.field('前置')).toContainText('沒有');
      await title.fill('看新場地');
      await title.press('Enter');
      await said(page, '已儲存：名稱');
      await expect(s.line('看新場地')).toBeVisible();
      await s.side.getByRole('combobox', { name: '狀態' }).selectOption({ label: '待確認' });
      await expect(s.line('看新場地').locator('.g-st')).toContainText('待確認');
      await s.side.getByRole('combobox', { name: '優先' }).selectOption({ label: '高' });
      await expect.poll(() => s.sent.length).toBe(3);
      await s.side.getByLabel('完成日期').fill(day(3));
      await s.side.getByLabel('完成日期').press('Enter');
      await expect.poll(() => s.days('看新場地')).toEqual([ymd(1), ymd(3)]);
      await expect(s.side.locator('.gs-dates').first()).toContainText('3 天');
      await s.side.getByText('里程碑（只有一個日期）').click();
      await expect(s.side.getByLabel('起始日期')).toHaveCount(0);
      await expect(s.side.getByRole('checkbox')).toBeChecked();
      expect(s.sent).toEqual([[put, { title: '看新場地' }], [put, { status: 'pending' }], [put, { priority: 'high' }], [put, { due_at: day(3) }], [put, { milestone: true }]]);
      await s.side.getByRole('button', { name: '關閉面板' }).click();
      await expect(s.side).toBeHidden();
      await expect(s.box.locator('.g-row.is-sel')).toHaveCount(0);
    });

    test('負責: somebody else, and nobody', async ({ page }) => {
      await page.route('**/api/people*', r => r.fulfill({ json: [AMY, BEN] }));
      const s = await open(page), who = s.field('負責');
      await s.see('看場地');
      await expect(who.locator('b')).toHaveText('測試乙');
      await who.getByRole('textbox').pressSequentially('測試甲', { delay: 20 });
      await page.locator('.mention-pop').getByRole('option', { name: /測試甲/ }).click();
      await expect(who.locator('b')).toHaveText('測試甲');
      await expect(who.getByRole('textbox')).toHaveValue('');
      await who.getByRole('button', { name: '取消指派' }).click();
      await expect(who.getByRole('button', { name: '取消指派' })).toHaveCount(0);
      await expect(who.getByRole('textbox')).toHaveAttribute('placeholder', '輸入姓名或帳號指派…');
      expect(s.sent.map(x => x[1])).toEqual([{ assignee: 'u3' }, { assignee: '' }]);
    });

    test('Esc in the name puts it back, an empty one too; the keys of an input method are not ours', async ({ page }) => {
      const s = await open(page), title = s.side.getByRole('textbox', { name: '名稱' });
      await s.see('看場地');
      await title.fill('別的');
      await title.press('Escape');
      await expect(title).toHaveValue('看場地');
      await title.fill(' ');
      await title.press('Enter');
      await expect(title).toHaveValue('看場地');
      await title.focus();
      await page.keyboard.press('End');
      await (await chineseInput(page, s.sent))('the name', title, { esc: false });
      await expect(title).toHaveValue('看場地注');
      await page.keyboard.press('Escape');
      await expect(title).toHaveValue('看場地');
      expect(s.sent).toEqual([]);
    });

    test('說明: read, written, and somebody else\'s', async ({ page }) => {
      const s = await open(page), text = s.side.locator('.gs-descbox .ProseMirror'), ok = s.side.getByRole('button', { name: '儲存說明' });
      await s.see('看場地');
      await expect(text).toHaveText('帶鑰匙');
      await expect(ok).toBeHidden();
      await text.fill('帶鑰匙和相機');
      await ok.click();
      await said(page, '已儲存：說明');
      expect(s.sent).toEqual([['PUT /api/tasks/4/comments/42', { body: '帶鑰匙和相機', if_match: { body: '帶鑰匙' } }]]);
      await expect(text).toHaveText('帶鑰匙和相機');
      await expect(ok).toBeHidden();
      await s.see('畫圖');
      await expect(text).toHaveText('');                                                        // only the title: no text of its own
      await s.see('搬運');
      await expect(s.side.locator('.gs-desc')).toHaveText('別人寫的');
      await s.see('換機櫃');
      await text.fill('四座');
      await ok.click();
      await expect.poll(() => s.sent.at(-1)).toEqual(['PUT /api/tasks/1', { description: '四座', if_match: { description: '舊的三座' } }]);
      await expect(ok).toBeHidden();
    });

    test('a text that is not stored yet stays: other items looked at, news from the board', async ({ page }) => {
      const s = await open(page), text = s.side.locator('.gs-descbox .ProseMirror');
      await s.see('看場地');
      await expect(text).toHaveText('帶鑰匙');
      await text.fill('帶鑰匙和');
      await s.see('畫圖');
      await expect(text).toHaveText('');
      await s.see('看場地');
      await expect(text).toHaveText('帶鑰匙和');
      await s.box.locator('.gantt-legend').click();
      await news(page, s, x => { x.rows.find(r => r.id === 42).priority = 'low'; });
      await expect(s.side.getByRole('combobox', { name: '優先' })).toHaveValue('low');
      await expect(text).toHaveText('帶鑰匙和');
      await s.side.getByRole('button', { name: '儲存說明' }).click();
      await expect.poll(() => s.texts[4][0].body).toBe('帶鑰匙和');
    });

    test('a text changed by somebody else is the one shown', async ({ page }) => {
      const s = await open(page), text = s.side.locator('.gs-descbox .ProseMirror');
      await s.see('看場地');
      await expect(text).toHaveText('帶鑰匙');
      await s.box.locator('.gantt-legend').click();
      await news(page, s, x => { x.texts[4][0].body = '帶兩把鑰匙'; });
      await expect(text).toHaveText('帶兩把鑰匙');
    });

    test('what is typed in the next field stays while the one before is stored, and when news arrive', async ({ page }) => {
      onlyVue(vue, 'the panel is drawn again after each change');
      let go;
      const slow = new Promise(r => { go = r; }), s = await open(page), who = s.field('負責').getByRole('textbox');
      await page.route('**/api/tasks/4/comments/42/task', async r => { await slow; return r.fallback(); });
      await s.see('看場地');
      await s.side.getByRole('combobox', { name: '優先' }).selectOption({ label: '高' });
      await who.pressSequentially('測');
      go();
      await said(page, '已儲存：優先');
      await page.waitForTimeout(500);
      await expect(who).toBeFocused();
      await expect(who).toHaveValue('測');
      await news(page, s, x => { x.rows.find(r => r.id === 42).title = '看舊場地'; });
      await expect(who).toBeFocused();
      await expect(who).toHaveValue('測');
      await expect(s.side.getByRole('textbox', { name: '名稱' })).toHaveValue('看舊場地');
    });

    test('a change that is refused: said, and the panel shows what is stored', async ({ page }) => {
      const s = await open(page, { on: { 'PUT /api/tasks/4/comments/42/task': () => ({ refuse: '不行' }) } });
      await s.see('看場地');
      await s.side.getByRole('combobox', { name: '狀態' }).selectOption({ label: '待確認' });
      await said(page, '不行');
      await expect(s.side.getByRole('combobox', { name: '狀態' })).toHaveValue('ongoing');
      await s.side.getByLabel('起始日期').fill(day(0));
      await s.side.getByLabel('起始日期').press('Enter');
      await expect(s.side.getByLabel('起始日期')).toHaveValue(day(1));
      await s.side.getByText('里程碑（只有一個日期）').click();
      await expect(s.side.getByRole('checkbox')).not.toBeChecked();
      const title = s.side.getByRole('textbox', { name: '名稱' });
      await title.fill('別的');
      await title.press('Enter');
      await expect(title).toHaveValue('看場地');
    });

    test('below something canceled nothing is opened again', async ({ page }) => {
      const s = await open(page, { rows: ROWS.map(r => (r.id === 41 || r.parent === 41 ? { ...r, status: 'canceled' } : r)) });
      await s.see('看場地');
      await s.side.getByRole('combobox', { name: '狀態' }).selectOption({ label: '進行中' });
      await said(page, '上層已取消，這一項不能重新打開');
      await expect(s.side.getByRole('combobox', { name: '狀態' })).toHaveValue('canceled');
      expect(s.sent).toEqual([]);
    });

    test('an item with work below: its dates come from there, and the way to it', async ({ page }) => {
      const s = await open(page, { prefs: { 'gantt-open': [] } });
      await s.see('機房搬遷');
      await expect(s.side.locator('.gs-head')).toContainText('主卡');
      await expect(s.field('期間')).toContainText(`${ymd(1)} – ${ymd(9)}（9 天），由下層推算`);
      await expect(s.field('下層')).toContainText('3 項');
      await expect(s.side.getByRole('combobox', { name: '狀態' })).toHaveCount(0);
      await expect(s.side.getByText('里程碑（只有一個日期）')).toHaveCount(0);
      await s.side.locator('.gs-derived').getByRole('button', { name: /看場地/ }).click();
      await expect(s.side.getByRole('textbox', { name: '名稱' })).toHaveValue('看場地');
      await expect(s.line('看場地')).toHaveClass(/is-sel/);                                        // unfolded down to it
      await s.side.locator('.gs-parent').getByRole('button', { name: /規劃/ }).click();
      await expect(s.side.getByRole('textbox', { name: '名稱' })).toHaveValue('規劃');
    });

    test('another item: the panel stays where it was scrolled to', async ({ page }) => {
      await page.setViewportSize({ width: 1280, height: 620 });
      const s = await open(page), top = () => s.side.evaluate(e => e.scrollTop);
      await s.see('看場地');
      await s.side.evaluate(e => { e.scrollTop = 200; });
      await s.see('畫圖');
      await expect(s.side.locator('.gs-descbox .ProseMirror')).toBeVisible();
      expect(await top()).toBe(200);
      await s.side.getByRole('button', { name: '關閉面板' }).evaluate(b => b.click());
      await expect(s.side).toBeHidden();
    });

    test('on a phone nothing sticks out, with and without the panel', async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 800 });
      const s = await open(page), wide = () => page.evaluate(() => document.documentElement.scrollWidth);
      expect(await wide()).toBe(390);
      await s.line('看場地').locator('.g-name').click();
      await expect(s.side.getByRole('textbox', { name: '名稱' })).toBeVisible();
      expect(await wide()).toBe(390);
      expect(await s.side.evaluate(e => [...e.querySelectorAll('*')].filter(x => x.getBoundingClientRect().right > e.getBoundingClientRect().right + 1).length)).toBe(0);
    });

    test('基準線 of a subtask: set, by hand, set again, cleared', async ({ page }) => {
      const s = await open(page), base = s.field('基準線'), put = 'PUT /api/tasks/4/comments/43/task', asked = answer(page, true);
      await s.see('搬運');
      await expect(base.locator('b')).toContainText('延誤 1 天');
      await base.getByLabel('原定到期').fill(day(3));
      await base.getByLabel('原定到期').press('Enter');
      await said(page, '原定開始不能晚於原定到期');
      await expect(base.getByLabel('原定到期')).toHaveValue(day(5));
      await base.getByLabel('原定開始').fill(day(3));
      await base.getByLabel('原定開始').press('Enter');
      await expect.poll(() => s.sent).toEqual([[put, { base_start: day(3), base_due: day(5) }]]);
      await base.getByRole('button', { name: '重設基準線' }).click();
      await expect(base.locator('b')).toContainText('準時');
      expect(asked).toEqual(['用目前的日期取代原本的基準線？']);
      expect(s.sent.at(-1)).toEqual([put, { base_start: day(5), base_due: day(6) }]);
      await base.getByRole('button', { name: '清除' }).click();
      await expect(base.locator('b')).toHaveText('還沒有設定');
      await expect(base.getByRole('button', { name: '清除' })).toHaveCount(0);
      await s.see('規劃');
      await base.getByRole('button', { name: '設定基準線' }).click();
      await said(page, '這一項沒有到期日');
    });

    test('基準線 of a card: with all its subtasks', async ({ page }) => {
      const set = (b, z) => Object.assign(z.cards.find(c => c.id === 1), b.clear ? { base_start: null, base_due: null } : { base_start: day(-1), base_due: day(3) });
      const s = await open(page, { on: { 'POST /api/tasks/1/baseline': set } }), base = s.field('基準線');
      await s.see('換機櫃');
      await expect(base.getByLabel('原定到期')).toHaveCount(0);
      await base.getByRole('button', { name: '設定基準線' }).click();
      await said(page, '已設定基準線（卡片與所有子任務）');
      await expect(base.locator('b')).toContainText('準時');
      await base.getByRole('button', { name: '清除' }).click();
      await said(page, '已清除基準線');
      await expect(base.locator('b')).toHaveText('還沒有設定');
      expect(s.sent.map(x => x[1])).toEqual([{ clear: false }, { clear: true }]);
    });

    test('a card that may only be looked at', async ({ page }) => {
      const s = await open(page);
      await s.see('寫月報');
      await expect(s.side.getByRole('heading', { name: '寫月報' })).toBeVisible();
      await expect(s.side.locator('input, select, textarea')).toHaveCount(0);
      await expect(s.side.locator('.gs-desc')).toHaveText('照上個月的格式');
      await expect(s.side.locator('.gs-actions')).toContainText('你只能檢視這個項目');
      await expect(s.line('寫月報').locator('.g-bar')).not.toHaveClass(/can-drag/);
    });

    test('開啟完整編輯 and a double click: the card, or the subtask in the task window', async ({ page }) => {
      const s = await open(page);
      await page.evaluate(() => { window.went = []; TTBoard.openEditor = t => { went.push(t.id); }; TTBoard.openNavigator = (c, path) => { went.push([c.id, path]); }; });
      await s.see('畫圖');
      await s.side.getByRole('button', { name: '開啟完整編輯' }).click();
      await s.see('換機櫃');
      await s.side.getByRole('button', { name: '開啟完整編輯' }).click();
      await s.line('看場地').locator('.g-name').dblclick();
      expect(await page.evaluate(() => went)).toEqual([[4, [41, 44]], 1, [4, [41, 42]]]);
    });

    /** hold a bar and take it n days further */
    const pull = async (page, bar, n, { at = 0.5, hold } = {}) => {
      let b;
      // It is drawn again after the change before: the one that was found can be gone when it is measured
      await expect(async () => { await bar.scrollIntoViewIfNeeded({ timeout: 500 }); b = await bar.boundingBox({ timeout: 500 }); expect(b).not.toBeNull(); }).toPass();
      const x = b.x + b.width * at, y = b.y + b.height / 2;
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x + 26 * n / 2, y, { steps: 3 });
      await page.mouse.move(x + 26 * n, y, { steps: 3 });
      if (hold) await hold();
      await page.mouse.up();
    };

    test('a bar is moved, or one of its ends; a milestone too', async ({ page }) => {
      const s = await open(page);
      await pull(page, s.line('換機櫃').locator('.g-bar'), 2);
      await expect.poll(() => s.sent.at(-1)).toEqual(['PUT /api/tasks/1', { start_at: day(1), due_at: day(5) }]);
      await expect.poll(() => s.days('換機櫃')).toEqual([ymd(1), ymd(5)]);
      await pull(page, s.line('換機櫃').locator('.g-h-r'), -1);
      await expect.poll(() => s.sent.at(-1)).toEqual(['PUT /api/tasks/1', { due_at: day(4) }]);
      await expect.poll(() => s.days('換機櫃')).toEqual([ymd(1), ymd(4)]);
      await pull(page, s.line('換機櫃').locator('.g-h-l'), 1);
      await expect.poll(() => s.sent.at(-1)).toEqual(['PUT /api/tasks/1', { start_at: day(2) }]);
      await pull(page, s.line('搬完').locator('.g-ms'), 1);
      await expect.poll(() => s.sent.at(-1)).toEqual(['PUT /api/tasks/4/comments/45/task', { due_at: day(10) }]);
      await expect(s.side).toBeHidden();                                                          // a drag is not a click
    });

    test('what follows is moved along when asked; the hours of the day stay', async ({ page }) => {
      const s = await open(page, { on: { 'POST /api/tasks/shift': () => ({ moved: ['s:43'], skipped: [] }) } }), asked = answer(page, true);
      await pull(page, s.line('畫圖').locator('.g-bar'), 2);
      await said(page, '已順延 1 項');
      expect(asked).toEqual(['「畫圖」延後了 2 天，後續 1 項會比它更早開始：\n「搬運」\n\n要把它們一起順延 2 天嗎？']);
      expect(s.sent).toEqual([['PUT /api/tasks/4/comments/44/task', { start_at: day(5) + 'T09:00', due_at: day(6) + 'T18:00' }], ['POST /api/tasks/shift', { keys: ['s:43'], days: 2 }]]);
    });

    test('a drag that is refused goes back', async ({ page }) => {
      const s = await open(page, { on: { 'PUT /api/tasks/1': () => ({ refuse: '不行' }) } });
      await pull(page, s.line('換機櫃').locator('.g-bar'), 2);
      await said(page, '不行');
      await expect.poll(() => s.days('換機櫃')).toEqual([ymd(-1), ymd(3)]);
      await expect(s.box.locator('.is-dragging')).toHaveCount(0);
    });

    test('news in the middle of a drag: the bar stays in the hand', async ({ page }) => {
      const s = await open(page), bar = s.line('換機櫃').locator('.g-bar');
      await pull(page, bar, 2, { hold: async () => {
        await news(page, s, x => { x.cards.find(c => c.id === 7).title = '更舊的合約'; });
        await expect(bar).toHaveClass(/is-dragging/);
      } });
      await expect.poll(() => s.sent.at(-1)).toEqual(['PUT /api/tasks/1', { start_at: day(1), due_at: day(5) }]);
      await expect(s.line('更舊的合約')).toBeVisible();
    });

    test('rows that cannot be read again: the ones before stay', async ({ page }) => {
      let bad = false;
      const s = await open(page, { on: { 'GET /api/tasks/gantt': (b, z) => (bad ? { refuse: '壞了' } : z.rows) } });
      await expect(s.line('看場地')).toBeVisible();
      bad = true;
      await page.evaluate(() => TTBoard.ganttRows(true).catch(() => TTBoard.load(true)));
      await page.waitForTimeout(500);
      await expect(s.line('看場地')).toBeVisible();
    });

    test('with the keyboard: the focus stays on what was pressed', async ({ page }) => {
      const s = await open(page), fold = s.line('規劃').locator('.g-tog');
      await fold.focus();
      await page.keyboard.press('Enter');
      await expect(s.line('看場地')).toHaveCount(0);
      await expect(fold).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(s.line('看場地')).toBeVisible();
      await expect(fold).toBeFocused();
      const zoom = s.tools.getByRole('button', { name: '週' });
      await zoom.focus();
      await page.keyboard.press('Enter');
      await expect(zoom).toBeFocused();
    });

    test('beside the board: each points at the other', async ({ page }) => {
      const s = await open(page, { layout: 'split' }), kb = t => page.locator('.kb-card', { hasText: t });
      await s.line('寫月報').locator('.g-name').hover();
      await expect(kb('寫月報')).toHaveClass(/gantt-hot/);
      await kb('印標籤').hover();
      await expect(kb('寫月報')).not.toHaveClass(/gantt-hot/);
      await expect(s.line('印標籤')).toHaveClass(/is-linked/);
      await s.line('換機櫃').locator('.g-bar').hover();
      await expect(s.box.locator('.gantt-tip')).toContainText('換機櫃');
      await expect(s.box.locator('.gantt-tip')).toContainText('拖曳改日期 · 點一下看詳情，雙擊開啟');
    });

    test('while there is a period: only what falls in it, unfolded', async ({ page }) => {
      const s = await open(page, { prefs: { 'gantt-open': [] } });
      await expect(s.box.locator('.g-row')).toHaveCount(6);
      await page.locator('.kb-rg-btn').click();
      const choices = page.getByRole('dialog', { name: '時段搜尋' });
      await choices.locator('input[type=date]').first().fill(day(1));
      await choices.locator('input[type=date]').nth(1).fill(day(2));
      await choices.locator('input[type=date]').nth(1).press('Enter');
      await page.keyboard.press('Escape');
      await expect(s.line('看場地')).toBeVisible();
      await expect(s.line('搬運')).toHaveCount(0);
      await expect(s.box.locator('.g-range')).toHaveCount(1);
      await expect(s.line('看場地').locator('.g-c-code')).toHaveText('2');                           // the number it always has
    });

    test('the Gantt of a project: the project and its everyday cards, nothing to filter', async ({ page }) => {
      const s = await open(page, { at: '#/project/4', prefs: { 'gantt-open': [] } });
      await expect(s.tools.locator('.gantt-link')).toHaveCount(0);
      await expect(s.tools.getByRole('searchbox')).toBeHidden();
      await expect(s.tools.getByText('隱藏未排日期')).toBeHidden();
      const names = await s.names();
      expect(names[0]).toBe('機房搬遷');
      expect(names.at(-1)).toBe('印標籤');
      await expect(s.box.locator('.g-c-code').last()).toHaveText('6');                              // one run of numbers
    });
  });
}

/* With the real server. */
for (const vue of [true, false]) {
  test.describe(vue ? 'real, Vue' : 'real, before', () => {
    test.use({ who: 'lee' });                      // the chosen view stays with the account

    test('the Gantt view: rows, and the detail panel of one', async ({ page, api, name }) => {
      await startWith(page, { vue_pages: vue });
      const c = await api.card(name, { start_at: day(0), due_at: day(12) });
      const s = await api.sub(c, `${name}-甲`, { start_at: day(1), due_at: day(4) });
      await openBoard(page);
      await page.locator('.board-layout').getByRole('button', { name: '甘特圖', exact: true }).click();
      const chart = page.locator('.gantt-main');
      await expect(chart).toBeVisible();
      await expect(chart.locator(`[data-toggle="t:${c}"]`).first()).toBeVisible();        // the subtasks arrive after the cards: before that there is nothing to unfold
      await page.getByRole('button', { name: '全部展開' }).click();
      await chart.getByText(`${name}-甲`).first().click();
      const side = page.locator('.gantt-side'), sent = sentBy(page);
      await expect(side.locator('.gs-title').locator('input, textarea')).toHaveValue(`${name}-甲`);
      await side.getByRole('button', { name: '設定基準線' }).click();
      await expect.poll(async () => ((await api.subs(c))[s].base_due || '').slice(0, 10)).toBe(day(4));
      await expect(side.getByRole('button', { name: '重設基準線' })).toBeVisible();
      await side.locator('.gs-descbox .ProseMirror').fill('帶鑰匙');
      await side.getByRole('button', { name: '儲存說明' }).click();
      await expect.poll(async () => (await api.comments(c)).find(x => x.id === s).body).toBe('帶鑰匙');
      expect(sent.length).toBe(2);
    });
  });
}
