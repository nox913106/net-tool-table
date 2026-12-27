/* What reminds people: the bell with its list, the dialog of the cards past their day (once a day) and the one that asks whether a repeating card is done.
   The same tests for those made with Vue (ui/src/remind) and for the ones before them (board-alerts.js). */
const { test, expect, day, chineseInput, onlyVue, VUE_DIALOG } = require('./app');
const { AMY, BEN, ME, card, clone, md, openCards, sub, subtasks, who } = require('./cards');

const LATE = card(1, '換機櫃', 'overdue', { priority: 'high', due_at: day(-3) }), TODAY = card(2, '盤點交換器', 'ongoing', { due_at: day(0) }), BEGIN = card(3, '寫月報', 'new', { start_at: day(-1), due_at: day(6) }),
  SOON = card(4, '續約', 'ongoing', { due_at: day(1), remind: 2880 }), THEIRS = card(5, '印標籤', 'overdue', { owner: BEN, due_at: day(-8), mine: false }), DONE = card(6, '舊合約', 'complete', { due_at: day(-9) }),
  PART = card(7, '機房搬遷', 'ongoing', { kind: 'project', owner: AMY, mine: false, due_at: day(30), subtasks: subtasks([sub(71, '拆線', 'ongoing', ME, { due_at: day(-1) })], { mine: [sub(71, '拆線', 'ongoing', ME, { due_at: day(-1) })] }) });
const CARDS = [LATE, TODAY, BEGIN, SOON, THEIRS, DONE, PART];
const note = (id, kind, text, f = {}) => ({ id, kind, text, task_id: 2, read: 0, created_at: '2026-01-05 02:00:00', ...f });
const NOTES = [note(9, 'comment', '測試甲 在「盤點交換器」留言'), note(8, 'project', '「機房搬遷」落後 5 天', { task_id: 7 }), note(7, 'project', '本週有人超載', { task_id: null }), note(6, 'assigned', '測試乙 指派你負責「寫月報」', { task_id: 3, read: 1 })];
const quiet = { settings: { board_overdue_remind_time: '00:00' } };

for (const vue of [true, false]) {
  test.describe(vue ? 'Vue' : 'before', () => {
    const open = async (page, more = {}) => {
      const s = await openCards(page, { vue, at: '#/favorites', cards: CARDS, notes: clone(more.notes || NOTES), ...more });
      return Object.assign(s, { bell: page.locator('#bell-btn'), pop: page.getByRole('dialog', { name: '待辦提醒' }) });
    };
    const ring = async (page, more) => { const s = await open(page, more); await s.bell.click(); await expect(s.pop).toBeVisible(); await expect(page.locator('.vue-page .bell-pop')).toHaveCount(vue ? 1 : 0); return s; };
    const editor = (page, title) => expect(page.getByRole('dialog', { name: '編輯卡片' }).locator('.kb-ed-title, [data-k="title"], h3, textarea, input').filter({ visible: true }).first().or(page.getByRole('dialog', { name: '編輯卡片' }).getByText(title).first()).first()).toBeVisible();

    test('the bell: how many, and what needs attention, the most urgent first', async ({ page }) => {
      const { bell, pop } = await open(page);
      await expect(bell.locator('.bell-badge')).toHaveText('8');
      await expect(bell).toHaveAttribute('title', '5 個待辦需要注意、3 則新通知');
      await expect(bell).toHaveClass(/has-alerts/);
      await bell.click();
      await expect(pop.locator('.bell-list:not(.bell-notes) .bell-item')).toHaveText(['已逾期換機櫃逾期 3 天', '已逾期拆線（機房搬遷）子任務逾期 1 天', '到期提醒續約明天到期', '今天到期盤點交換器今天到期', `該開始了寫月報開始日 ${md(-1)}，還在 New`].map(x => x.replace(/ /g, ' ')));
      await expect(pop.locator('.bell-head').nth(1)).toHaveText('待辦提醒5');
      await expect(pop.locator('.bell-notes .bell-item strong')).toHaveText(NOTES.map(n => n.text));
      await expect(pop.locator('.bell-notes .is-read')).toHaveCount(1);
      await expect(pop.locator('.bell-notes small').first()).toContainText('10:00');
    });

    test('nothing to look at', async ({ page }) => {
      const { bell, pop } = await ring(page, { cards: [THEIRS, DONE], notes: [] });
      await expect(bell.locator('.bell-badge')).toBeHidden();
      await expect(bell).toHaveAttribute('title', '待辦提醒');
      await expect(bell).not.toHaveClass(/has-alerts/);
      await expect(pop).toContainText('目前沒有需要注意的待辦 🎉');
      await expect(pop.locator('.bell-head')).toHaveText('待辦提醒0');
    });

    test('a row opens its card, and a subtask its card', async ({ page }) => {
      const { bell, pop } = await ring(page);
      await pop.locator('.bell-item', { hasText: '續約' }).click();
      await expect(pop).toHaveCount(0);
      await expect(page.getByRole('dialog', { name: '編輯卡片' })).toContainText('續約');
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog', { name: '編輯卡片' })).toHaveCount(0);
      await bell.click();
      await pop.locator('.bell-item', { hasText: '拆線' }).click();
      await expect(page.getByRole('dialog', { name: '編輯卡片' })).toContainText('機房搬遷');
    });

    test('a note goes to what it is about, and is read then', async ({ page }) => {
      const s = await ring(page), { bell, pop } = s;
      await pop.locator('.bell-note', { hasText: '落後 5 天' }).click();
      await expect(page).toHaveURL(/#\/project\/7$/);
      await expect(bell.locator('.bell-badge')).toHaveText('7');
      await bell.click();
      await expect(pop.locator('.bell-notes .is-read')).toHaveCount(2);
      await pop.locator('.bell-note', { hasText: '超載' }).click();
      await expect(page).toHaveURL(/#\/projects$/);
      expect(s.kept['projects-tab'] ?? await page.evaluate(() => TT.store.get('projects-tab'))).toBe('load');
      await bell.click();
      await pop.locator('.bell-note', { hasText: '留言' }).click();
      await expect(page.getByRole('dialog', { name: '編輯卡片' })).toContainText('盤點交換器');
      await page.keyboard.press('Escape');
      await bell.click();
      await pop.locator('.bell-note', { hasText: '指派' }).click();                        // read before: nothing to tell the server
      await expect(page.getByRole('dialog', { name: '編輯卡片' })).toContainText('寫月報');
      expect(s.sent.filter(([w]) => /notifications/.test(w)).map(x => x[1])).toEqual([{ ids: [8] }, { ids: [7] }, { ids: [9] }]);
      await expect(bell.locator('.bell-badge')).toHaveText('5');
    });

    test('all notes read at once', async ({ page }) => {
      const s = await ring(page);
      await s.pop.getByRole('button', { name: '全部已讀' }).click();
      await expect(s.pop.locator('.bell-notes .is-read')).toHaveCount(4);
      await expect(s.pop.locator('.bell-head').first()).toHaveText('通知0');
      await expect(s.pop.getByRole('button', { name: '全部已讀' })).toHaveCount(0);
      await expect(s.bell.locator('.bell-badge')).toHaveText('5');
      expect(s.sent.filter(([w]) => /notifications/.test(w))).toEqual([['POST /api/notifications/read', {}]]);
    });

    test('it closes: the bell again, Esc, a press beside it, and with 開啟看板', async ({ page }) => {
      const { bell, pop } = await ring(page);
      await bell.click();
      await expect(pop).toHaveCount(0);
      await bell.click();
      await expect(pop).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(pop).toHaveCount(0);
      await bell.click();
      await expect(pop).toBeVisible();
      await page.mouse.click(420, 700);
      await expect(pop).toHaveCount(0);
      await bell.click();
      await pop.getByRole('link', { name: '開啟看板' }).click();
      await expect(pop).toHaveCount(0);
      await expect(page).toHaveURL(/#\/board$/);
    });

    test('on a phone it is inside the screen', async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 780 });
      const { pop } = await ring(page);
      const b = await pop.boundingBox();
      expect([b.x >= 7, b.x + b.width <= 383, b.y + b.height <= 780]).toEqual([true, true, true]);
    });

    test('desktop notifications: allowed from here, or how to when the browser blocks them', async ({ page }) => {
      await page.addInitScript(() => { window.told = []; window.Notification = class { static permission = 'default'; static requestPermission() { this.permission = 'granted'; return Promise.resolve('granted'); } constructor(t, o) { told.push([t, o.body]); } close() {} }; });
      const { pop } = await ring(page);
      await pop.getByRole('button', { name: '開啟桌面通知' }).click();
      await expect(page.getByText('已開啟桌面通知')).toBeVisible();
      await expect(pop.getByRole('button', { name: '開啟桌面通知' })).toHaveCount(0);
      await page.evaluate(() => { Notification.permission = 'denied'; });
      await page.locator('#bell-btn').click();
      await page.locator('#bell-btn').click();
      await expect(pop).toContainText('瀏覽器已封鎖通知');
    });

    test('a change of the board: the list follows, the row with the focus and the place stay', async ({ page }) => {
      onlyVue(vue, 'the list is drawn again at every change');
      const many = [...Array(30)].map((_, i) => card(100 + i, `逾期 ${i}`, 'overdue', { due_at: day(-40 + i) }));
      const s = await ring(page, { cards: many, notes: [] });
      await s.pop.locator('.bell-item', { hasText: '逾期 20' }).focus();
      const at = await s.pop.evaluate(x => x.scrollTop);
      expect(at).toBeGreaterThan(100);
      s.cards.pop();
      await page.evaluate(() => TTBoard.load(true));
      await expect(s.pop.locator('.badge')).toHaveText('29');
      await expect(s.pop.locator('.bell-item', { hasText: '逾期 20' })).toBeFocused();
      expect(await s.pop.evaluate(x => x.scrollTop)).toBe(at);
    });

    test('a note read here stays read when an older list of notes arrives late', async ({ page }) => {
      const s = await open(page);
      let go = null;
      await page.unroute('**/api/notifications');
      await page.route('**/api/notifications', async r => { const old = clone(s.notes); if (!go) await new Promise(ok => { go = ok; }); else old.forEach(n => { n.read = 1; }); return r.fulfill({ json: old }); });
      await page.evaluate(() => { document.dispatchEvent(new Event('visibilitychange')); });      // as if one came back to this tab
      await expect.poll(() => !!go).toBe(true);
      await s.bell.click();
      await s.pop.getByRole('button', { name: '全部已讀' }).click();
      await expect(s.bell.locator('.bell-badge')).toHaveText('5');
      const [, seen] = [go(), await page.waitForResponse('**/api/notifications')];
      await seen.finished();
      await page.waitForTimeout(150);
      await expect(s.bell.locator('.bell-badge')).toHaveText('5');
    });

    // ------------------------------------------------------------------ 過期未結案提醒
    const overdue = page => page.getByRole('alertdialog', { name: '過期未結案提醒' });
    const PAST = [card(1, '換機櫃', 'overdue', { priority: 'high', due_at: day(-3) }), card(2, '續約', 'overdue', { due_at: day(-5) }), THEIRS, TODAY, card(8, '每週備份', 'recurring', { repeat: 'weekly', repeat_every: 1, due_at: day(3) })];
    const late = async (page, more = {}) => {
      const s = await openCards(page, { vue, at: '#/favorites', cards: PAST, notes: [], prefs: { 'board-overdue-day': null }, ...quiet, settled: false, ...more });
      await expect(overdue(page)).toBeVisible();
      await expect(page.locator(VUE_DIALOG)).toHaveCount(vue ? 1 : 0);
      return s;
    };
    const closes = { 'POST /api/tasks/1/complete': (b, s) => { s.cards[0].status = 'complete'; return { task: s.cards[0], next: null }; }, 'POST /api/tasks/2/complete': (b, s) => { s.cards[1].status = 'complete'; return { task: s.cards[1], next: null }; } };

    test('the cards past their day, once a day; closed one by one', async ({ page }) => {
      const s = await late(page, { on: closes });
      const d = overdue(page);
      await expect(d.locator('.kb-od-row strong')).toHaveText(['續約', '換機櫃']);               // the longest late first; not what is somebody else's
      await expect(d.locator('.kb-od-row').first()).toContainText('逾期 5 天');
      await expect(d.locator('.kb-od-row').first()).toContainText('過期未結案');
      await expect(d.locator('.modal-head .badge')).toHaveText('2');
      await expect(d).toContainText('每天 00:00 會再提醒一次');
      await expect(d.getByRole('button', { name: '知道了' })).toBeFocused();
      await expect.poll(() => s.kept['board-overdue-day']).toBe(day(0));
      await d.locator('.kb-od-row').first().getByRole('button', { name: '結案' }).click();
      await expect(d.locator('.kb-od-row strong')).toHaveText(['換機櫃']);
      await expect(d.locator('.modal-head .badge')).toHaveText('1');
      await d.getByRole('button', { name: '結案' }).click();
      await expect(d).toHaveCount(0);
      await expect(page.getByText('過期的卡片都結案了 🎉')).toBeVisible();
      expect(s.sent).toEqual([['POST /api/tasks/2/complete', { today: day(0) }], ['POST /api/tasks/1/complete', { today: day(0) }]]);
      await expect(page.locator('body')).not.toHaveClass(/modal-open/);
    });

    test('知道了, Esc and 開啟看板 close it; 開啟 opens the card', async ({ page }) => {
      await late(page);
      await overdue(page).getByRole('button', { name: '知道了' }).click();
      await expect(overdue(page)).toHaveCount(0);
      const again = () => page.evaluate(() => { TT.store.set('board-overdue-day', null); TTBoard.load(true); });
      await again();
      await expect(overdue(page)).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(overdue(page)).toHaveCount(0);
      await page.evaluate(() => TTBoard.load(true));
      await page.waitForTimeout(150);
      await expect(overdue(page)).toHaveCount(0);                                          // not again today
      await again();
      await overdue(page).getByRole('link', { name: '開啟看板' }).click();
      await expect(page).toHaveURL(/#\/board$/);
      await expect(overdue(page)).toHaveCount(0);
      await again();
      await overdue(page).locator('.kb-od-row', { hasText: '換機櫃' }).getByRole('button', { name: '開啟' }).click();
      await expect(overdue(page)).toHaveCount(0);
      await expect(page.getByRole('dialog', { name: '編輯卡片' })).toContainText('換機櫃');
    });

    test('結案 refused, or not wanted after all: the card stays and can be pressed again', async ({ page }) => {
      const s = await late(page, { cards: [{ ...PAST[0], subtasks: subtasks([sub(11, '拆', 'new', ME)]) }], on: { 'POST /api/tasks/1/complete': () => ({ refuse: '伺服器說不行' }) } });
      const b = overdue(page).getByRole('button', { name: '結案' }), asked = [];
      page.once('dialog', d => { asked.push(d.message()); d.dismiss(); });
      await b.click();
      await expect(b).toBeEnabled();
      expect(asked).toEqual(['「換機櫃」底下還有 1 個子任務沒結案，會一起改成 Complete（完成）。要繼續嗎？']);
      expect(s.sent).toEqual([]);
      page.once('dialog', d => d.accept());
      await b.click();
      await expect(page.getByText('伺服器說不行')).toBeVisible();
      await expect(b).toBeEnabled();
      await expect(overdue(page).getByRole('button', { name: '開啟' })).toBeEnabled();
    });

    test('closed or put off elsewhere: it leaves the list too', async ({ page }) => {
      const s = await late(page);
      s.cards[1].status = 'complete';
      await page.evaluate(() => TTBoard.load(true));
      await expect(overdue(page).locator('.kb-od-row strong')).toHaveText(['換機櫃']);
      s.cards[0].due_at = day(2);
      await page.evaluate(() => TTBoard.load(true));
      await expect(overdue(page)).toHaveCount(0);
    });

    test('Esc in a dialog over it, or of an input method, leaves it open', async ({ page }) => {
      const s = await late(page);
      await expect(overdue(page).getByRole('button', { name: '知道了' })).toBeFocused();
      await page.keyboard.press('Control+k');
      const box = page.locator('#palette-input');
      await expect(box).toBeFocused();
      await (await chineseInput(page, s.sent))('the search', box, { esc: false });
      await expect(overdue(page)).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.locator('#palette')).toBeHidden();
      await expect(overdue(page)).toBeVisible();
      await expect(overdue(page).getByRole('button', { name: '知道了' })).toBeFocused();
      await expect(page.locator('body')).toHaveClass(/modal-open/);
      await page.keyboard.press('Escape');
      await expect(overdue(page)).toHaveCount(0);
    });

    // ------------------------------------------------------------------ 週期工作到期
    const prompt = page => page.getByRole('alertdialog', { name: '週期工作到期' });
    const WEEKLY = card(1, '每週備份', 'recurring', { repeat: 'weekly', repeat_every: 1, due_at: day(-1), priority: 'high', description: '磁帶換到**保險箱**' }), DAILY = card(2, '巡機房', 'recurring', { repeat: 'daily', repeat_every: 1, due_at: day(-1) + 'T19:00' });
    const due = async (page, more = {}) => {
      const s = await openCards(page, { vue, at: '#/favorites', cards: [WEEKLY, DAILY], notes: [], settled: false, ...more });
      await expect(prompt(page)).toBeVisible();
      await expect(page.locator(VUE_DIALOG)).toHaveCount(vue ? 1 : 0);
      return s;
    };

    test('a repeating card that is due: what it is, and when the next one would be', async ({ page }) => {
      const on = { 'POST /api/tasks/1/complete': (b, s) => { s.cards[0].status = 'complete'; const next = { ...clone(WEEKLY), id: 9, due_at: day(6) }; s.cards.push(next); return { task: s.cards[0], next }; } };
      const s = await due(page, { on }), d = prompt(page);
      await expect(d.locator('.kb-close-title')).toHaveText('每週備份');
      await expect(d.locator('.kb-close-title .kb-flag')).toHaveCount(1);
      await expect(d.locator('.kb-close-desc strong')).toHaveText('保險箱');
      await expect(d.locator('.kb-chip')).toHaveCount(2);
      await expect(d.locator('.kb-chip').first()).toHaveText(/逾期 1 天/);
      await expect(d).toContainText(`到期日 ${md(6)}`);
      await expect(d).toContainText('還有 1 張週期工作等你確認');
      const done = d.getByRole('button', { name: '結案並排下一次' });
      await expect(done).toBeFocused();
      await done.click();
      await expect(page.getByText('「每週備份」已結案；下一次')).toBeVisible();
      await expect(d.locator('.kb-close-title')).toHaveText('巡機房');                    // the next one in the queue
      await expect(d).not.toContainText('等你確認');
      expect(s.sent).toEqual([['POST /api/tasks/1/complete', { today: day(0) }]]);
    });

    test('1 小時後再問 and Esc put it off, 開啟卡片 opens it', async ({ page }) => {
      const s = await due(page);
      await prompt(page).getByRole('button', { name: '1 小時後再問' }).click();
      await expect(page.getByText('1 小時後會再問一次')).toBeVisible();
      await expect(prompt(page).locator('.kb-close-title')).toHaveText('巡機房');
      await expect.poll(() => s.kept['board-snooze']?.['1']?.due).toBe(WEEKLY.due_at);
      const mins = Math.round((s.kept['board-snooze']['1'].until - Date.now()) / 60000);
      expect(mins >= 58 && mins <= 60).toBe(true);
      await page.keyboard.press('Escape');
      await expect(prompt(page)).toHaveCount(0);
      await page.waitForTimeout(600);
      await expect(prompt(page)).toHaveCount(0);
      await page.evaluate(() => { TT.store.set('board-snooze', {}); TTBoard.load(true); });
      await prompt(page).getByRole('button', { name: '開啟卡片' }).click();
      await expect(prompt(page)).toHaveCount(0);
      await expect(page.getByRole('dialog', { name: '編輯卡片' })).toContainText('每週備份');
      await page.waitForTimeout(600);
      await expect(prompt(page)).toHaveCount(0);                                           // not over another dialog
    });

    test('結案 refused: it stays, and can be pressed again', async ({ page }) => {
      await due(page, { on: { 'POST /api/tasks/1/complete': () => ({ refuse: '伺服器說不行' }) } });
      const done = prompt(page).locator('.modal-foot .btn-primary');
      await done.click();
      await expect(page.getByText('伺服器說不行')).toBeVisible();
      await expect(done).toBeEnabled();
      await expect(done).toHaveText('結案並排下一次');
    });

    test('done elsewhere: the question goes, the next one comes', async ({ page }) => {
      const s = await due(page);
      s.cards[0].status = 'complete';
      await page.evaluate(() => TTBoard.load(true));
      await expect(prompt(page).locator('.kb-close-title')).toHaveText('巡機房');
      s.cards[1].due_at = day(3);
      await page.evaluate(() => TTBoard.load(true));
      await expect(prompt(page)).toHaveCount(0);
    });

    test('Esc while it is being closed: the answer that comes later leaves the next question alone', async ({ page }) => {
      let go = null;
      const s = await due(page, { on: { 'POST /api/tasks/1/complete': async (b, x) => { await new Promise(ok => { go = ok; }); x.cards[0].status = 'complete'; return { task: x.cards[0], next: null }; } } });
      await prompt(page).locator('.modal-foot .btn-primary').click();
      await expect(prompt(page).locator('.modal-foot .btn-primary')).toHaveText('處理中…');
      await page.keyboard.press('Escape');
      await expect(prompt(page).locator('.kb-close-title')).toHaveText('巡機房');
      go();
      await expect(page.getByText('「每週備份」完成 🎉')).toBeVisible();
      await expect(prompt(page).locator('.kb-close-title')).toHaveText('巡機房');
      s.cards[1].status = 'complete';                                                      // … and it still follows the board
      await page.evaluate(() => TTBoard.load(true));
      await expect(prompt(page)).toHaveCount(0);
    });

    test('Esc in a dialog over it leaves the question open, and does not put it off', async ({ page }) => {
      const s = await due(page, { cards: [WEEKLY] });
      await expect(prompt(page).locator('.modal-foot .btn-primary')).toBeFocused();
      await page.keyboard.press('Control+k');
      const box = page.locator('#palette-input');
      await expect(box).toBeFocused();
      await (await chineseInput(page, s.sent))('the search', box, { esc: false });
      await page.keyboard.press('Escape');
      await expect(page.locator('#palette')).toBeHidden();
      await expect(prompt(page)).toBeVisible();
      expect(s.kept['board-snooze']).toBeUndefined();
    });

    test('neither opens while somebody is typing: the next space would answer it', async ({ page }) => {
      const s = await openCards(page, { vue, at: '#/history', cards: [], notes: [], ...quiet, prefs: { 'board-overdue-day': null } });
      const box = page.locator('#view input[type="search"], #view .search input, #view input').first();
      await box.click();
      await page.keyboard.type('備份 ');
      s.cards.push(clone(WEEKLY));
      await page.evaluate(() => TTBoard.load(true));
      await page.keyboard.type('  磁帶');
      await expect(prompt(page)).toHaveCount(0);
      expect(await box.inputValue()).toBe('備份   磁帶');
      await expect(prompt(page)).toBeVisible();                                            // a moment later
      expect(s.sent).toEqual([]);
    });

    test('a desktop notification for each of them, once', async ({ page }) => {
      await page.addInitScript(() => { window.told = []; window.Notification = class { static permission = 'granted'; constructor(t, o) { told.push([t, o.body]); } close() {} }; });
      await due(page, { cards: [WEEKLY] });
      expect(await page.evaluate(() => told)).toContainEqual(['週期工作到期：每週備份', '這一次完成了嗎？點這裡結案並排下一次。']);
    });
  });
}
