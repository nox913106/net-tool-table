/* 時段 on the board page: the button with the choices, the list of what falls in it, what its report leaves out, and the bar of selected cards.
   On the page made with Vue (ui/src/pages/board/Period*.vue, ui/src/report/) and on the one before it (board-period.js, board-export.js). With real data: board.spec.js. */
const { test, expect, day, fits, onlyVue, bothVersions } = require('./app');
const { AMY, CARDS, ROWS, card, md, openCards, row } = require('./cards');

const XLSX = { raw: { status: 200, headers: { 'Content-Type': 'application/octet-stream', 'Content-Disposition': "attachment; filename*=UTF-8''report.xlsx" }, body: 'PK' } };
const EXPORT = 'POST /api/tasks/export';
const later = () => { let now; const promise = new Promise(r => { now = r; }); return { promise, now }; };

bothVersions(vue => {
  const older = () => onlyVue(vue, 'the list before Vue is drawn anew at every change');
  const open = (page, o = {}) => openCards(page, { vue, ...o, on: { [EXPORT]: () => XLSX, ...o.on } });
  const btn = page => page.locator('.kb-rg-btn');
  const pop = page => page.getByRole('dialog', { name: '時段搜尋' });
  const from = page => pop(page).getByLabel('從（開始日期）'), to = page => pop(page).getByLabel('到（結束日期）');
  const press = (page, name) => pop(page).getByRole('button', { name, exact: true }).click();
  const list = page => page.locator('.kb-rg-panel');
  const rows = page => page.locator('.kb-rg-li');
  const names = page => page.locator('.kb-rg-name');
  const line = (page, name) => page.locator('.kb-rg-li', { has: page.locator('.kb-rg-name', { hasText: name }) });
  const exp = page => list(page).locator('.kb-rg-exp');
  const toast = (page, text) => page.locator('.toast', { hasText: text });
  const shown = page => page.locator('.kb-card .kb-card-title > span:not(.kb-flag, .kb-team-tag)');
  const set = (page, a, b, f = {}) => page.evaluate(r => TTBoard.setRange(r), { from: a === null ? null : day(a), to: b === null ? null : day(b), ...f });
  const exported = s => s.sent.filter(([w]) => w === EXPORT).map(([, b]) => b);
  const range = (a, b, only = false) => ({ from: a === null ? null : day(a), to: b === null ? null : day(b), open: only });
  /** A small shift of the clock's day must not matter: the first day of the week, …, as the page counts them */
  const iso = (page, f) => page.evaluate(`(() => { const d = new Date(); const t = (${f})(d); return [t.getFullYear(), String(t.getMonth() + 1).padStart(2, '0'), String(t.getDate()).padStart(2, '0')].join('-'); })()`);

  // ------------------------------------------------------------------ the choices
  test('the quick choices: weeks from Monday, whole months; the one chosen is marked', async ({ page }) => {
    await open(page);
    await expect(btn(page)).toHaveText('時段');
    await expect(btn(page)).toHaveAttribute('aria-expanded', 'false');
    await btn(page).click();
    await expect(btn(page)).toHaveAttribute('aria-expanded', 'true');
    await expect(pop(page).getByRole('button', { name: '今天', exact: true })).toBeFocused();
    await expect(pop(page).getByRole('button', { name: '清除', exact: true })).toBeDisabled();
    await press(page, '本週');
    await expect(pop(page)).toHaveCount(0);
    await expect(btn(page)).toBeFocused();
    const mon = await iso(page, 'd => new Date(d.getFullYear(), d.getMonth(), d.getDate() - (d.getDay() + 6) % 7)');
    expect(await page.evaluate(() => [TTBoard.range.from, new Date(TTBoard.range.to) - new Date(TTBoard.range.from), new Date(TTBoard.range.from).getUTCDay()])).toEqual([mon, 6 * 864e5, 1]);
    await btn(page).click();
    await expect(pop(page).getByRole('button', { name: '本週', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(pop(page).getByRole('button', { name: '本週', exact: true })).toBeFocused();
    await expect(from(page)).toHaveValue(mon);
    await press(page, '下個月');
    const [a, b] = [await iso(page, 'd => new Date(d.getFullYear(), d.getMonth() + 1, 1)'), await iso(page, 'd => new Date(d.getFullYear(), d.getMonth() + 2, 0)')];
    expect(await page.evaluate(() => [TTBoard.range.from, TTBoard.range.to])).toEqual([a, b]);
    await expect(btn(page)).toHaveClass(/is-on/);
    await page.locator('.kb-rg-x').click();
    await expect(btn(page)).toHaveText('時段');
    await expect(btn(page)).toBeFocused();
    await expect(list(page)).toBeHidden();
  });

  test('dates typed: taken when the box is left or with Enter; one side may stay open', async ({ page }) => {
    await open(page);
    await btn(page).click();
    await from(page).fill(day(4));
    await from(page).press('Enter');
    await expect(names(page)).toHaveText(['每週備份', '寫月報', '規劃']);
    expect(await page.evaluate(() => [TTBoard.range.from, TTBoard.range.to])).toEqual([day(4), null]);
    await expect(btn(page)).toHaveText(`時段${md(4)}～`);
    await to(page).fill(day(5));
    await pop(page).getByText('任一格可以留空').click();
    await expect(btn(page)).toHaveText(`時段${md(4)}～${md(5)}`);
    await expect(pop(page)).toBeVisible();
    await from(page).fill('');
    await to(page).focus();
    await expect(btn(page)).toHaveText(`時段～${md(5)}`);
    await to(page).fill('');
    await press(page, '完成');
    await expect(btn(page)).toHaveText('時段');
    await expect(list(page)).toBeHidden();
  });

  test('the end before the start: said, and turned round with 完成', async ({ page }) => {
    await open(page);
    await btn(page).click();
    await from(page).fill(day(5));
    await to(page).fill(day(2));
    await from(page).focus();
    await expect(pop(page).locator('.kb-rg-note')).toHaveText(`「到」早於「從」：請改其中一個日期，或按「完成」對調為 ${md(2)}～${md(5)}`);
    expect(await page.evaluate(() => TTBoard.range?.to ?? null)).toBe(null);
    await press(page, '完成');
    await expect(toast(page, `結束日早於開始日，已對調為 ${md(2)}～${md(5)}`)).toBeVisible();
    await expect(btn(page)).toHaveText(`時段${md(2)}～${md(5)}`);
    await expect(names(page)).toHaveText(['寫月報', '規劃', '每週備份']);                         // 規劃 runs across all of it
  });

  test('Escape and a press beside it close the choices; 清除 takes the period away', async ({ page }) => {
    await open(page);
    await set(page, 1, 5);
    await btn(page).click();
    await page.keyboard.press('Escape');
    await expect(pop(page)).toHaveCount(0);
    await expect(btn(page)).toBeFocused();
    await btn(page).click();
    await page.locator('.page-head h1').click();
    await expect(pop(page)).toHaveCount(0);
    await btn(page).click();
    await btn(page).click();
    await expect(pop(page)).toHaveCount(0);
    await btn(page).click();
    await press(page, '清除');
    await expect(pop(page)).toHaveCount(0);
    await expect(list(page)).toBeHidden();
    await expect(shown(page)).toHaveCount(7);
  });

  test('only what is not finished: kept for the next period', async ({ page }) => {
    await open(page);
    await set(page, -10, -2);
    await expect(names(page)).toHaveText(['舊合約', '換機櫃']);
    await btn(page).click();
    await pop(page).getByText('只看未完成').click();
    await expect(names(page)).toHaveText(['換機櫃']);
    await expect(list(page).locator('.kb-rg-flag')).toHaveText('只看未完成');
    await expect(btn(page)).toHaveAttribute('title', `時段 ${md(-10)}～${md(-2)}（只看未完成）：點一下修改`);
    await press(page, '清除');
    await btn(page).click();
    await expect(pop(page).locator('.kb-rg-open input')).toBeChecked();
    await press(page, '今天');
    expect(await page.evaluate(() => TTBoard.range.open)).toBe(true);
  });

  test('it stays on another page of the portal, and closes there', async ({ page }) => {
    await open(page);
    await set(page, 1, 5);
    await btn(page).click();
    await page.evaluate(() => { location.hash = '#/favorites'; });
    await expect(pop(page)).toHaveCount(0);
    await page.evaluate(() => { location.hash = '#/board'; });
    await expect(names(page)).toHaveText(['二樓', '規劃', '寫月報', '每週備份']);
    await expect(btn(page)).toHaveText(`時段${md(1)}～${md(5)}`);
  });

  // ------------------------------------------------------------------ the list
  test('the list: in the order of the days, with why, where and who', async ({ page }) => {
    await open(page, { rows: [...ROWS, row(42, 4, '現勘', 'new', { parent: 41, due_at: day(3), milestone: true, assignee: AMY }), row(43, 4, '期間很長', 'ongoing', { parent: 41, start_at: day(-30), due_at: day(30) })] });
    await set(page, 1, 5);
    await expect(names(page)).toHaveText(['二樓', '期間很長', '寫月報', '現勘', '每週備份']);          // 規劃 only sums up what is under it
    await expect(list(page).locator('.kb-rg-sum')).toHaveText('共 5 項（卡片 2、子任務 3）');
    await expect(list(page).locator('.kb-rg-span')).toHaveText(`${md(1)}～${md(5)}`);
    await expect(line(page, '寫月報').locator('.kb-rg-when')).toHaveText(`${md(2)}開始${md(5)}到期`);
    await expect(line(page, '寫月報').locator('.kb-rg-kind')).toHaveText('卡片');
    await expect(line(page, '寫月報').locator('.kb-rg-who')).toHaveText(/測試甲$/);
    await expect(line(page, '寫月報').locator('.kb-rg-st')).toHaveText('新建');
    await expect(line(page, '現勘').locator('.kb-rg-when')).toHaveText(`${md(3)}里程碑`);
    await expect(line(page, '現勘').locator('.kb-rg-path')).toHaveText('機房搬遷 › 規劃');
    await expect(line(page, '現勘').locator('.kb-rg-code')).toHaveText('A1');
    await expect(line(page, '現勘').locator('.kb-rg-who')).toHaveText(/測試甲$/);
    await expect(line(page, '期間很長').locator('.kb-rg-when')).toHaveText(`${md(-30)}～${md(30)}期間重疊`);
    await expect(line(page, '期間很長').locator('.kb-rg-who')).toHaveText('未指派');
  });

  test('a row opens the card, the subtask, or the page of the project', async ({ page }) => {
    await open(page);
    await set(page, 1, 5);
    await line(page, '每週備份').locator('.kb-rg-row').click();
    await expect(page.locator('.modal .kb-ed')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('.modal .kb-ed')).toHaveCount(0);
    await line(page, '二樓').locator('.kb-rg-row').click();
    await expect(page.locator('.kb-nav')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('.kb-nav')).toHaveCount(0);
    await set(page, 30, 30);
    await expect(names(page)).toHaveCount(0);
    await expect(list(page).locator('.kb-rg-empty')).toHaveText('這段時間沒有符合的工作（也套用看板目前的篩選）');
    await expect(exp(page)).toHaveAttribute('aria-disabled', 'true');
    await expect(exp(page)).toHaveAttribute('title', '這段時間沒有符合的工作，沒有可以匯出的內容');
  });

  test('folding the list: remembered for the account', async ({ page }) => {
    const s = await open(page);
    await set(page, 1, 5);
    const toggle = list(page).locator('.kb-rg-toggle');
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await toggle.click();
    await expect(rows(page)).toHaveCount(0);
    await expect(toggle).toBeFocused();
    await expect.poll(() => s.kept['kb-range-list']).toBe(false);
    await expect(exp(page)).toHaveText('匯出報表');
    await toggle.click();
    await expect(rows(page)).toHaveCount(4);
  });

  test('a long list: the first 150, then the rest', async ({ page }) => {
    await open(page, { cards: [card(1, '大卡', 'ongoing')], rows: Array.from({ length: 170 }, (_, i) => row(1000 + i, 1, `第 ${i + 1} 項`, 'new', { due_at: day(3) })) });
    await set(page, 1, 5);
    await expect(rows(page)).toHaveCount(150);
    await expect(list(page).locator('.kb-rg-sum')).toHaveText('共 170 項（卡片 0、子任務 170）');
    await list(page).getByRole('button', { name: '再顯示 20 項' }).click();
    await expect(rows(page)).toHaveCount(170);
    await expect(list(page).locator('.kb-rg-more')).toHaveCount(0);
  });

  test('news from the board: the list follows, and stays where it was', async ({ page }) => {
    older();
    const s = await open(page, { cards: [card(1, '大卡', 'ongoing')], rows: Array.from({ length: 60 }, (_, i) => row(1000 + i, 1, `第 ${i + 1} 項`, 'new', { due_at: day(3) })) });
    await set(page, 1, 5);
    await expect(rows(page)).toHaveCount(60);
    await line(page, '第 40 項').locator('.kb-rg-row').focus();
    const top = await page.locator('.kb-rg-list').evaluate(x => x.scrollTop);
    expect(top).toBeGreaterThan(200);
    s.rows = s.rows.filter(r => r.title !== '第 41 項');
    s.cards.push(card(2, '新來的', 'new', { due_at: day(4) }));
    await page.evaluate(() => TTBoard.load(true));
    await expect(line(page, '新來的')).toHaveCount(1);
    await expect(line(page, '第 40 項').locator('.kb-rg-row')).toBeFocused();
    expect(await page.locator('.kb-rg-list').evaluate(x => x.scrollTop)).toBe(top);
  });

  // ------------------------------------------------------------------ the report
  test('the report of the period: what the board shows', async ({ page }) => {
    const s = await open(page);
    await set(page, 1, 5);
    await expect(exp(page)).toHaveAttribute('title', `把看板目前顯示、時段 ${md(1)}～${md(5)} 內的 4 項工作匯出成 Excel（時段摘要＋工作報告）`);
    const file = page.waitForEvent('download');
    await exp(page).click();
    expect((await file).suggestedFilename()).toBe('report.xlsx');
    await expect(toast(page, '已匯出：report.xlsx')).toBeVisible();
    const [b] = exported(s);
    expect([...b.ids].sort()).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect([b.format, b.range, b.scope_text, 'exclude' in b]).toEqual(['xlsx', range(1, 5), '看板上的全部卡片', false]);
    await page.locator('.board-kind').getByRole('button', { name: '專案', exact: true }).click();
    await expect(rows(page)).toHaveCount(1);
    await exp(page).click();
    await expect.poll(() => exported(s)).toHaveLength(2);
    expect(exported(s)[1].ids).toEqual([4]);
    expect(exported(s)[1].scope_text).toContain('專案');
  });

  test('from the choices: the dates typed are taken first', async ({ page }) => {
    const s = await open(page);
    await btn(page).click();
    const go = pop(page).locator('.kb-rg-exp');
    await expect(go).toHaveAttribute('aria-disabled', 'true');
    await expect(go).toHaveAttribute('title', '先選擇時段，才能匯出這段時間的工作報表');
    await from(page).fill(day(1));
    await expect(go).toHaveAttribute('aria-disabled', 'false');
    await expect(go).toHaveAttribute('title', '先套用輸入的日期，再匯出這段時間的工作報表');
    await to(page).fill(day(5));
    await go.click();
    await expect.poll(() => exported(s).map(b => b.range)).toEqual([range(1, 5)]);
    await expect(pop(page)).toHaveCount(0);
    await expect(btn(page)).toHaveText(`時段${md(1)}～${md(5)}`);
  });

  test('leaving something out: a subtask, a card with all under it, then all of it', async ({ page }) => {
    const s = await open(page, { cards: [...CARDS, card(8, '有日期的卡', 'new', { due_at: day(3) })],
      rows: [...ROWS, row(42, 4, '現勘', 'new', { parent: 41, due_at: day(3) }), row(81, 8, '卡裡的', 'new', { due_at: day(3) }), row(82, 8, '另一件', 'new', { due_at: day(3) })] });
    await set(page, 1, 5);
    const box = name => line(page, name).locator('.kb-rg-inc input'), note = name => line(page, name).locator('.kb-rg-outnote'), all = list(page).getByRole('button', { name: '全部包含' }), none = list(page).getByRole('button', { name: '全部排除' });
    await expect(all).toHaveCount(0);
    await box('二樓').uncheck();
    await expect(line(page, '二樓')).toHaveClass(/is-out/);
    await expect(note('二樓')).toHaveText('不匯出');
    await expect(list(page).locator('.kb-rg-xn')).toHaveText('已排除 1 項');
    await expect(exp(page)).toHaveText('匯出報表（排除 1 項）');
    await box('有日期的卡').uncheck();
    await expect(note('卡裡的')).toHaveText('整張卡片已排除');
    await expect(box('另一件')).toBeDisabled();
    await exp(page).click();
    await expect.poll(() => exported(s).at(-1)?.exclude).toEqual({ cards: [8], items: [22] });
    await expect(shown(page)).toHaveCount(5);                                                   // the board still shows them
    await box('有日期的卡').check();
    await box('二樓').check();
    await expect(all).toHaveCount(0);
    await none.click();
    await expect(none).toHaveCount(0);
    await expect(all).toBeFocused();
    await expect(exp(page)).toHaveAttribute('aria-disabled', 'true');
    await expect(exp(page)).toHaveAttribute('title', '符合的工作都已排除：勾回要匯出的項目，或按「全部包含」');
    await expect(note('卡裡的')).toHaveText('整張卡片已排除');
    await all.click();
    await expect(page.locator('.kb-rg-li.is-out')).toHaveCount(0);
    await box('二樓').uncheck();
    await set(page, 1, 4);
    await expect(line(page, '二樓')).toHaveClass(/is-out/);                                        // another period: still left out
    await page.evaluate(() => TTBoard.setRange(null));
    await set(page, 1, 5);
    await expect(line(page, '二樓')).not.toHaveClass(/is-out/);
  });

  test('with cards selected: only those, or all but those', async ({ page }) => {
    const s = await open(page);
    await set(page, 1, 5);
    await page.evaluate(() => TTBoard.setSelecting(true));
    const mode = page.getByLabel('時段工作報告：勾選的卡片'), bar = page.locator('.kb-selbar');
    await expect(mode).toBeVisible();
    const tick = name => page.locator('.kb-card', { has: page.locator('.kb-card-title', { hasText: name }) }).locator('.kb-select input').check();
    await tick('盤點交換器');
    await expect(exp(page)).toHaveText('匯出報表（已選 1 張）');
    await line(page, '二樓').locator('.kb-rg-inc input').uncheck();
    await expect(exp(page)).toHaveText('匯出報表（已選 1 張，排除 1 項）');
    await expect(exp(page)).toHaveAttribute('aria-disabled', 'true');
    await tick('寫月報');
    await exp(page).click();
    await expect.poll(() => exported(s).at(-1)).toMatchObject({ ids: [2, 3], exclude: { cards: [], items: [22] }, scope_text: '已選 2 張卡片' });
    await mode.selectOption('exclude');
    await expect(line(page, '寫月報').locator('.kb-rg-outnote')).toHaveText('已在多選中排除');
    await expect(line(page, '寫月報').locator('.kb-rg-inc input')).toBeDisabled();
    await expect(exp(page)).toHaveText('匯出報表（排除已選 2 張）');
    await line(page, '規劃').locator('.kb-rg-inc input').uncheck();
    await expect(exp(page)).toHaveText('匯出報表（排除已選 2 張、另 1 項）');
    await exp(page).click();
    await expect.poll(() => exported(s).at(-1).exclude).toEqual({ cards: [2, 3], items: [41] });
    expect(exported(s).at(-1).scope_text).toContain('排除已選 2 張卡片');
    await page.evaluate(() => TTBoard.setRange(null));
    await expect(mode).toBeHidden();
    await expect(bar).toBeVisible();
  });

  test('a report that fails says so; a second press while it is made does nothing', async ({ page }) => {
    const wait = later(), s = await open(page, { on: { [EXPORT]: () => wait.promise.then(() => ({ refuse: '伺服器忙碌' })) } });
    await set(page, 1, 5);
    await exp(page).click();
    await exp(page).click();
    wait.now();
    await expect(toast(page, '匯出失敗：伺服器忙碌')).toBeVisible();
    expect(exported(s)).toHaveLength(1);
  });

  test('in English, on a phone: nothing sticks out', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 780 });
    await open(page, { lang: 'en' });
    await set(page, 1, 5);
    await expect(rows(page)).toHaveCount(4);
    await expect(line(page, '寫月報').locator('.kb-rg-kind')).toHaveText('Card');
    await fits(page);
    await btn(page).click();
    const box = await page.locator('.kb-rg-pop').boundingBox();
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(390);
    expect(box.y + box.height).toBeLessThanOrEqual(780);
    await expect(page.locator('.kb-rg-pop')).not.toContainText(/[\u4e00-\u9fff]/);
  });

  test('accounts off: no names', async ({ page }) => {
    await open(page, { me: { user: { id: null, username: 'local' }, auth: false, people: false, is_admin: true, board: { view: 'all', edit: 'all', depts: [] } } });
    await set(page, 1, 5);
    await expect(rows(page)).toHaveCount(4);
    await expect(page.locator('.kb-rg-who')).toHaveCount(0);
  });
});
