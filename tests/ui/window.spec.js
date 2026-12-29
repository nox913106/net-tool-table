/* The task window: the columns, going from item to item, the search, the fields of an item, its description. What is beside them, and the
   comments: window-sides.spec.js. */
const { test, expect, day, openBoard, openWindow, fits, startWith, bothVersions, rightVersion, sentBy, nextSave, chineseInput, betweenReads } = require('./app');

const at = (win, k) => win.locator(`[data-k="${k}"]`);
const list = (win, col) => win.locator(`.kb-nav-${col} .kb-nav-row .kb-nav-rtitle`);
const crumbs = win => win.locator('.kb-nav-crumb');
const h1 = win => at(win, 'h1');
const status = win => win.locator('.kb-nav-saved');
const item = (page, name) => page.locator('.kb-menu').getByRole('menuitem', { name }).or(page.locator('.kb-menu').getByRole('menuitemradio', { name }));
const PUT = c => new RegExp(`/api/tasks/${c}/comments/\\d+/task$`), BODY = c => new RegExp(`/api/tasks/${c}/comments/\\d+$`);
/** two levels and a half: 甲 (甲一 (深), 甲二), 乙 */
async function tree(api, c) {
  const a = await api.sub(c, '甲'), b = await api.sub(c, '乙'), a1 = await api.sub(c, '甲一', { parent: a }), a2 = await api.sub(c, '甲二', { parent: a }), deep = await api.sub(c, '深', { parent: a1 });
  return { a, b, a1, a2, deep };
}

bothVersions(vue => {
  test('the card: what it says about itself, its items, and the way to the editor', async ({ page, api, name }) => {
    const c = await api.card(name, { description: '兩座**機櫃**', start_at: day(-9), due_at: day(-2), priority: 'high', assignees: ['amy'] });
    const a = await api.sub(c, '甲', { status: 'complete', due_at: day(-3) }), b = await api.sub(c, '乙', { due_at: day(-4), assignee: 'ben', estimate_minutes: 120 });
    await api.sub(c, '取消的', { status: 'canceled' });
    const win = await openWindow(page, c);
    await expect(win).toHaveAttribute('aria-label', '任務視窗');
    await expect(h1(win)).toHaveText(name);
    await expect(h1(win)).toBeFocused();
    await expect(crumbs(win)).toHaveText([name]);
    await expect(win.locator('.kb-nav-kicker')).toHaveText('主卡・維運');
    await expect(win.locator('.kb-nav-dtop .kb-nav-late')).toContainText('2');
    await expect(win.locator('.kb-nav-col1')).toBeHidden();
    await expect(win.locator('.kb-nav-col2 .kb-nav-nhead')).toContainText('1/2逾期 1');
    await expect(list(win, 'col2')).toHaveText(['甲', '乙', '取消的']);
    await expect(at(win, `row:${a}`)).toHaveClass(/is-closed/);
    await expect(at(win, `row:${b}`)).toHaveAttribute('title', /^B 乙（.+）$/);
    await expect(win.locator('.kb-sf.is-facts .kb-sf-l')).toHaveText(['負責人', '開始', '到期', '優先', '工時 / 預估']);
    await expect(win.locator('.kb-sf.is-facts')).toContainText('測試甲');
    await expect(win.locator('.kb-sf.is-facts')).toContainText('0m / 2h');
    await expect(win.locator('.kb-nav-desc strong')).toHaveText('機櫃');
    await expect(win.locator('.kb-nav-kids .kb-nav-n')).toHaveText('1/2');
    await expect(at(win, `kid:${b}`)).toContainText('乙');
    await expect(at(win, `kid:${b}`).locator('.kb-nav-kdue')).toHaveClass(/is-late/);
    await expect(win.locator('.kb-nav-time .kb-nav-mono')).toHaveText('0m / 2h');
    await expect(status(win)).toHaveText('自動儲存');
    await at(win, 'full2').click();
    await expect(page.getByRole('dialog', { name: '編輯卡片' })).toBeVisible();
    await expect(page.locator('.kb-nav')).toHaveCount(0);
  });

  test('down and up again: rows, lower items, the heads of the columns, the crumbs', async ({ page, api, name }) => {
    const c = await api.card(name), { a, b, a1, a2, deep } = await tree(api, c);
    const win = await openWindow(page, c);
    await at(win, `row:${a}`).click();                                       // a main item: its own items beside the main ones
    await expect(h1(win)).toHaveText('甲');
    await expect(at(win, `row:${a}`)).toBeFocused();
    await expect(list(win, 'col1')).toHaveText(['甲', '乙']);
    await expect(list(win, 'col2')).toHaveText(['甲一', '甲二']);
    await expect(at(win, 'card')).toContainText(name);
    await expect(at(win, 'card')).toContainText('0/5');
    await expect(at(win, `head:${a}`)).toHaveClass(/is-on/);
    await expect(win.locator('.kb-nav-row[aria-current=true]')).toHaveText(/甲/);
    await expect(crumbs(win)).toHaveText([name, 'A甲']);
    await at(win, `kid:${a1}`).click();
    await expect(h1(win)).toHaveText('甲一');
    await expect(list(win, 'col1')).toHaveText(['甲', '乙']);
    await expect(list(win, 'col2')).toHaveText(['甲一', '甲二']);
    await expect(at(win, `row:${a1}`)).toHaveClass(/is-on/);
    await at(win, `kid:${deep}`).click();                                    // the third level: the columns move on by one
    await expect(list(win, 'col1')).toHaveText(['甲一', '甲二']);
    await expect(list(win, 'col2')).toHaveText(['深']);
    await expect(win.locator('.kb-nav-col1 .kb-nav-nhead')).toContainText('甲');
    await expect(crumbs(win)).toHaveText([name, 'A甲', 'A1甲一', 'A1-1深']);
    await expect(crumbs(win).last()).toHaveAttribute('aria-current', 'location');
    await crumbs(win).nth(1).click();
    await expect(h1(win)).toHaveText('甲');
    await expect(at(win, `crumb:${a}`)).toBeFocused();
    await at(win, `row:${b}`).click();
    await expect(h1(win)).toHaveText('乙');
    await expect(win.locator('.kb-nav-col2 .kb-nav-empty')).toHaveText('還沒有子任務');
    await at(win, `row:${a}`).click();
    await at(win, `row:${a2}`).click();
    await at(win, `head:${a}`).click();
    await expect(h1(win)).toHaveText('甲');
    await at(win, 'card').click();
    await expect(h1(win)).toHaveText(name);
    await expect(win.locator('.kb-nav-col1')).toBeHidden();
  });

  test('the keyboard: ↑ ↓ on one level, → below, ← above, / to search; not while something is typed or a menu is open', async ({ page, api, name }) => {
    const c = await api.card(name), { a, b, a1, a2 } = await tree(api, c);
    const win = await openWindow(page, c), press = k => page.keyboard.press(k);
    await press('ArrowDown');                                                // on the card there is nothing beside it
    await expect(h1(win)).toHaveText(name);
    await press('ArrowRight');
    await expect(h1(win)).toHaveText('甲');
    await expect(at(win, `row:${a}`)).toBeFocused();
    await press('ArrowDown');
    await expect(h1(win)).toHaveText('乙');
    await expect(at(win, `row:${b}`)).toBeFocused();
    await press('ArrowDown');                                                // the last one
    await expect(h1(win)).toHaveText('乙');
    await press('ArrowRight');                                               // nothing below
    await expect(h1(win)).toHaveText('乙');
    await press('ArrowUp');
    await press('ArrowRight');
    await expect(h1(win)).toHaveText('甲一');
    await press('ArrowDown');
    await expect(at(win, `row:${a2}`)).toBeFocused();
    await press('ArrowLeft');
    await expect(h1(win)).toHaveText('甲');
    await press('ArrowLeft');
    await expect(h1(win)).toHaveText(name);
    await press('/');
    await expect(win.getByRole('combobox', { name: '搜尋子任務' })).toBeFocused();
    await press('ArrowRight');
    await expect(h1(win)).toHaveText(name);
    await at(win, `row:${a}`).click();
    await at(win, `add:detail:${a}`).fill('x');
    await press('ArrowDown');
    await press('/');
    await expect(at(win, `add:detail:${a}`)).toHaveValue('x/');
    await expect(h1(win)).toHaveText('甲');
    await at(win, `add:detail:${a}`).fill('');
    await at(win, 'st').click();
    await press('ArrowDown');                                                // the menu's own
    await expect(page.locator('.kb-menu')).toBeVisible();
    await press('Escape');
    await expect(page.locator('.kb-menu')).toHaveCount(0);
    await expect(h1(win)).toHaveText('甲');
    await expect(at(win, `row:${a1}`)).toBeVisible();
    await expect(win).toBeVisible();
  });

  test('the search: by number and by name, with the keyboard and the mouse', async ({ page, api, name }) => {
    const c = await api.card(name), { a1, a2, deep } = await tree(api, c);
    for (let i = 1; i < 9; i++) await api.sub(c, `線路${i}`);
    const win = await openWindow(page, c), q = win.getByRole('combobox', { name: '搜尋子任務' }), hits = win.locator('.kb-nav-hit');
    await q.fill('a1');
    await expect(hits).toHaveText(['A1甲一', 'A1-1深']);                      // the number itself first, then those that start with it
    await expect(q).toHaveAttribute('aria-expanded', 'true');
    await expect(q).toHaveAttribute('aria-activedescendant', 'kb-nav-hit-0');
    await q.press('ArrowDown');
    await expect(hits.nth(1)).toHaveClass(/is-on/);
    await expect(q).toHaveAttribute('aria-activedescendant', 'kb-nav-hit-1');
    await q.press('ArrowDown');                                              // around
    await expect(hits.nth(0)).toHaveClass(/is-on/);
    await q.press('ArrowUp');
    await q.press('Enter');
    await expect(h1(win)).toHaveText('深');
    await expect(at(win, `row:${deep}`)).toBeFocused();
    await expect(q).toHaveValue('');
    await expect(win.locator('.kb-nav-hits')).toBeHidden();
    await q.fill('線路');
    await expect(hits).toHaveCount(8);
    await q.fill('甲');
    await win.locator('.kb-nav-label').click();                              // left: the list goes, the text stays
    await expect(win.locator('.kb-nav-hits')).toBeHidden();
    await q.click();
    await expect(hits).toHaveText(['A甲', 'A1甲一', 'A2甲二']);
    await hits.nth(2).click();
    await expect(h1(win)).toHaveText('甲二');
    await expect(at(win, `row:${a2}`)).toBeFocused();
    await q.fill('沒有這個');
    await expect(win.locator('.kb-nav-nohit')).toHaveText('找不到「沒有這個」');
    await q.press('Enter');
    await expect(h1(win)).toHaveText('甲二');
    await q.press('Escape');                                                 // empties the box; the window stays
    await expect(q).toHaveValue('');
    await expect(win).toBeVisible();
    await expect(at(win, `row:${a1}`)).toBeVisible();
    await q.press('Escape');
    await expect(win).toHaveCount(0);
  });

  test('a name is changed: Enter, leaving it and going elsewhere save it; Esc and an empty box do not', async ({ page, api, name }) => {
    const c = await api.card(name), s = await api.sub(c, '原名'), other = await api.sub(c, '別的');
    const kept = async () => (await api.subs(c))[s].title;
    const win = await openWindow(page, c, s), box = win.getByRole('textbox', { name: '子任務名稱' }), sent = sentBy(page);
    await h1(win).click();
    await expect(box).toBeFocused();
    await box.fill('不要的');
    await box.press('Escape');
    await expect(h1(win)).toHaveText('原名');
    await expect(h1(win)).toBeFocused();
    await page.keyboard.press('Enter');                                      // opened with the keyboard
    await expect(box).toBeFocused();
    await box.fill('');
    await box.press('Enter');
    await expect(page.locator('.toast', { hasText: '名稱不能空白' })).toBeVisible();
    await expect(h1(win)).toHaveText('原名');
    expect(sent).toEqual([]);
    await h1(win).click();
    await box.fill('新名');
    await box.press('Enter');
    await expect(h1(win)).toHaveText('新名');
    await expect(h1(win)).toBeFocused();
    await expect(at(win, `row:${s}`)).toContainText('新名');
    await expect(crumbs(win).last()).toHaveText('A新名');
    await expect(win.locator('.kb-nav-toast')).toHaveText('已儲存：A 名稱');
    await expect.poll(kept).toBe('新名');
    await expect(status(win)).toHaveText(/^已儲存 \d\d:\d\d$/);
    await h1(win).click();
    await box.fill('再改');
    await win.locator('.kb-nav-label').click();
    await expect(h1(win)).toHaveText('再改');
    await expect.poll(kept).toBe('再改');
    await h1(win).click();
    await box.fill('換地方');
    await at(win, `row:${other}`).click();
    await expect(h1(win)).toHaveText('別的');
    await expect(at(win, `row:${s}`)).toContainText('換地方');
    await expect.poll(kept).toBe('換地方');
    expect(sent.map(([, x]) => x)).toEqual([{ title: '新名', if_match: { title: '原名' } }, { title: '再改', if_match: { title: '新名' } }, { title: '換地方', if_match: { title: '再改' } }]);
  });

  test('a name opened again right after Esc stays open', async ({ page, api, name }) => {
    const c = await api.card(name), s = await api.sub(c, '原名'), win = await openWindow(page, c, s), box = win.getByRole('textbox', { name: '子任務名稱' });
    await h1(win).click();
    await expect(box).toBeFocused();
    await page.evaluate(async () => {                                        // before anything put off for a moment has been done
      const key = (sel, k) => document.querySelector(sel).dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
      key('.kb-nav-title-in', 'Escape');
      for (let i = 0; i < 50 && !document.querySelector('.kb-nav [data-k="h1"]'); i++) await null;
      key('.kb-nav [data-k="h1"]', 'Enter');
    });
    await page.waitForTimeout(200);
    await expect(box).toBeFocused();
    await page.locator('.kb-nav-label').click();                             // left with the mouse: closed
    await expect(h1(win)).toHaveText('原名');
  });

  test('the status: from the list at the top; closing an item asks about what is still open below it', async ({ page, api, name }) => {
    const c = await api.card(name), { a, b, a1 } = await tree(api, c);
    const win = await openWindow(page, c, b), st = async id => (await api.subs(c))[id].status, asked = [];
    let yes = false;
    page.on('dialog', d => { asked.push(d.message()); return yes ? d.accept() : d.dismiss(); });
    await at(win, 'st').click();
    await expect(page.locator('.kb-menu [aria-checked=true]')).toContainText('New');
    await item(page, /On going/).click();
    await expect(at(win, 'st')).toContainText('進行中');
    await expect(win.locator('.kb-nav-toast')).toHaveText('已儲存：B 狀態');
    await expect.poll(() => st(b)).toBe('ongoing');
    await at(win, 'st').click();
    await item(page, /Complete/).click();
    await expect(at(win, `row:${b}`)).toHaveClass(/is-closed/);
    await expect(win.locator('.kb-nav-sched .kb-nav-sstate')).toHaveText('已完成');
    await expect.poll(() => st(b)).toBe('complete');
    expect(asked).toEqual([]);
    await at(win, `row:${a}`).click();
    await at(win, 'st').click();
    await expect(page.locator('.kb-menu')).toContainText('由下層彙總');
    await item(page, /Complete/).click();
    expect(asked.length).toBe(1);
    await expect(at(win, 'st')).not.toContainText('Complete');
    expect(await st(a1)).toBe('new');
    yes = true;
    await at(win, 'st').click();
    await item(page, /Complete/).click();
    await expect.poll(() => st(a1)).toBe('complete');
    await expect(win.locator('.kb-nav-kids .kb-nav-n')).toHaveText('3/3');
  });

  test('the dates with their time of day, the priority, the estimate', async ({ page, api, name }) => {
    const c = await api.card(name), s = await api.sub(c, '甲');
    const now = async () => (await api.subs(c))[s], win = await openWindow(page, c, s), sent = sentBy(page);
    const due = at(win, `due_at:${s}`), dueT = at(win, `due_at-t:${s}`), from = at(win, `start_at:${s}`);
    await expect(win.locator('.kb-sf.is-facts .kb-sf-l')).toHaveText(['負責', '開始', '到期', '優先', '工時 / 預估']);
    await due.fill(day(6));
    await due.press('Enter');
    await expect.poll(async () => (await now()).due_at).toBe(day(6));
    await dueT.fill('14:30');
    await dueT.press('Enter');
    await expect.poll(async () => (await now()).due_at).toBe(`${day(6)}T14:30`);
    await due.fill(day(7));
    await dueT.click();                                                      // the time of day stays
    await expect(dueT).toBeFocused();
    await expect.poll(async () => (await now()).due_at).toBe(`${day(7)}T14:30`);
    await from.fill(day(2));
    await from.press('Enter');
    await expect.poll(async () => (await now()).start_at).toBe(day(2));
    await at(win, `priority:${s}`).selectOption('high');
    await expect.poll(async () => (await now()).priority).toBe('high');
    await at(win, `est:${s}`).fill('2.5');
    await at(win, `est:${s}`).press('Tab');
    await expect.poll(async () => (await now()).estimate_minutes).toBe(150);
    await expect(win.locator('.kb-nav-time .kb-nav-mono').first()).toHaveText('0m / 2h 30m');
    await due.fill('');
    await due.press('Enter');
    await expect.poll(async () => (await now()).due_at).toBeNull();
    await win.locator('.kb-nav-label').click();
    await expect(dueT).toHaveValue('');
    expect(sent.filter(([u]) => u.startsWith('PUT')).map(([, { if_match: m, ...x }]) => [x, m])).toEqual([
      [{ due_at: day(6) }, { due_at: null }], [{ due_at: `${day(6)}T14:30` }, { due_at: day(6) }], [{ due_at: `${day(7)}T14:30` }, { due_at: `${day(6)}T14:30` }],
      [{ start_at: day(2) }, { start_at: null }], [{ priority: 'high' }, { priority: 'normal' }], [{ estimate_minutes: 150 }, { estimate_minutes: null }], [{ due_at: null }, { due_at: `${day(7)}T14:30` }]]);
  });

  test('a time without a date is not saved; the first Esc takes back what is typed, the next closes the window', async ({ page, api, name }) => {
    const c = await api.card(name), s = await api.sub(c, '甲', { due_at: day(3) });
    const win = await openWindow(page, c, s), sent = sentBy(page);
    await at(win, `start_at-t:${s}`).fill('09:00');
    await at(win, `start_at-t:${s}`).press('Tab');
    await at(win, `est:${s}`).fill('7');
    await at(win, `est:${s}`).press('Escape');
    await expect(at(win, `est:${s}`)).toHaveValue('');
    await expect(at(win, `est:${s}`)).toBeFocused();
    await at(win, `due_at:${s}`).fill(day(8));
    await at(win, `due_at:${s}`).press('Escape');
    await expect(at(win, `due_at:${s}`)).toHaveValue(day(3));
    await expect(win).toBeVisible();
    await at(win, `due_at:${s}`).press('Escape');
    await expect(win).toHaveCount(0);
    expect(sent).toEqual([]);
    expect((await api.subs(c))[s].due_at).toBe(day(3));
  });

  test('a time typed before its date waits for it, and is saved with it', async ({ page, api, name }) => {
    const c = await api.card(name), s = await api.sub(c, '甲');
    const win = await openWindow(page, c, s), sent = sentBy(page);
    await at(win, `due_at-t:${s}`).fill('14:30');
    await at(win, `due_at-t:${s}`).press('Tab');
    await expect(at(win, `due_at-t:${s}`)).toHaveValue('14:30');
    expect(sent).toEqual([]);
    await at(win, `due_at:${s}`).fill(day(6));
    await at(win, `due_at:${s}`).press('Enter');
    await expect.poll(async () => (await api.subs(c))[s].due_at).toBe(`${day(6)}T14:30`);
    await expect(at(win, `due_at-t:${s}`)).toHaveValue('14:30');
  });

  test('dates worked out from below, and a milestone, are text', async ({ page, api, name }) => {
    const c = await api.card(name), a = await api.sub(c, '甲');
    await api.sub(c, '下層', { parent: a, start_at: day(1), due_at: day(4) });
    const m = await api.sub(c, '到貨', { due_at: day(5), milestone: true });
    const win = await openWindow(page, c, a);
    await expect(win.locator('.kb-sf-f[data-f=start_at]')).toContainText('由下層推算');
    await expect(at(win, `due_at:${a}`)).toHaveCount(0);
    await at(win, `row:${m}`).click();
    await expect(win.locator('.kb-sf-f[data-f=start_at]')).toContainText('里程碑');
    await expect(at(win, `due_at:${m}`)).toHaveValue(day(5));
  });

  test('a person is found by name, changed and taken away; Esc puts the box away', async ({ page, api, name }) => {
    const c = await api.card(name), s = await api.sub(c, '甲');
    const who = async () => (await api.subs(c))[s].assignee?.username || null, win = await openWindow(page, c, s);
    const pick = async (text, shown) => { await at(win, `pick:${s}`).fill(text); await page.locator('.mention-item:visible', { hasText: shown }).click(); };
    await expect(win.locator('.kb-sf-who')).toContainText('未指派');
    await at(win, `assign:${s}`).click();
    await pick('測試乙', '測試乙');
    await expect(win.locator('.kb-sf-person')).toHaveText(/測試乙/);
    await expect(at(win, `assign:${s}`)).toHaveText('改派');
    await expect.poll(who).toBe('ben');
    await expect(at(win, `row:${s}`).locator('.avatar')).toBeVisible();
    await at(win, `assign:${s}`).click();
    await expect(at(win, `pick:${s}`)).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(at(win, `pick:${s}`)).toHaveCount(0);
    await expect(win).toBeVisible();
    await at(win, `unassign:${s}`).click();
    await expect(win.locator('.kb-sf-who')).toContainText('未指派');
    await expect.poll(who).toBeNull();
  });

  test('refused: the message under the fields, the value stays; Esc puts the saved one back, the next Esc closes', async ({ page, api, name }) => {
    const c = await api.card(name), s = await api.sub(c, '甲', { due_at: day(3) });
    const win = await openWindow(page, c, s), from = at(win, `start_at:${s}`), err = win.locator('.kb-sf > .kb-ed-err');
    await from.fill(day(9));
    await from.press('Enter');
    await expect(err).toContainText('開始');
    await expect(win.locator('.kb-sf-f[data-f=start_at]')).toHaveClass(/is-invalid/);
    await expect(from).toHaveValue(day(9));
    await expect(status(win)).toHaveText(/^⚠ 1 個欄位沒存：/);
    await expect(status(win)).toHaveClass(/is-bad/);
    await from.focus();
    await page.keyboard.press('Escape');
    await expect(err).toHaveCount(0);
    await expect(from).toHaveValue('');
    await expect(win).toBeVisible();
    await from.fill(day(8));
    await from.press('Enter');
    await expect(err).toBeVisible();
    await err.getByRole('button', { name: '放棄這次修改' }).click();
    await expect(err).toHaveCount(0);
    await expect(from).toHaveValue('');
    await page.keyboard.press('Escape');
    await expect(win).toHaveCount(0);
    expect((await api.subs(c))[s].start_at).toBeNull();
  });

  test('changed by somebody else meanwhile: whose value to keep; no answer: 重試', async ({ page, api, name }) => {
    const c = await api.card(name), s = await api.sub(c, '甲');
    const win = await openWindow(page, c, s), est = at(win, `est:${s}`), kept = async () => (await api.subs(c))[s].estimate_minutes, ask = win.locator('.kb-ed-conflict');
    const clash = () => nextSave(page, { status: 409, json: { detail: { message: '剛被別人改過', field: 'estimate_minutes', current: { estimate_minutes: 60 } } } }, PUT(c));
    await clash();
    await est.fill('3');
    await est.press('Enter');
    await expect(ask).toContainText('「預估」剛被別人改成 1h');
    await ask.getByRole('button', { name: '用我的' }).click();
    await expect(ask).toHaveCount(0);
    await expect.poll(kept).toBe(180);
    await clash();
    await est.fill('5');
    await est.press('Enter');
    await expect(ask).toBeVisible();
    await ask.getByRole('button', { name: '用對方的' }).click();
    await expect(ask).toHaveCount(0);
    await expect(est).toHaveValue('3');
    await nextSave(page, 'none', PUT(c));
    await est.fill('4');
    await est.press('Enter');
    await expect(win.locator('.kb-sf > .kb-ed-err')).toContainText('沒有存到');
    await expect(status(win)).toContainText('儲存失敗');
    await status(win).getByRole('button', { name: '重試' }).click();
    await expect(win.locator('.kb-sf > .kb-ed-err')).toHaveCount(0);
    await expect.poll(kept).toBe(240);
  });

  test('重試 of a value typed while the items were read again after the one before it was saved', async ({ page, api, name }) => {
    const c = await api.card(name), s = await api.sub(c, '甲');
    const win = await openWindow(page, c, s), est = at(win, `est:${s}`), wait = [], err = win.locator('.kb-sf > .kb-ed-err');
    let hold = true;
    await page.route(new RegExp(`/api/tasks/${c}/comments(\\?|$)`), async r => { if (hold && r.request().method() === 'GET') await new Promise(ok => { wait.push(ok); }); return r.fallback(); });
    await est.fill('3');
    await est.press('Enter');
    await expect.poll(() => wait.length).toBeGreaterThan(0);                       // saved; the answer with it is on its way
    await nextSave(page, 'none', PUT(c));
    await est.fill('4');
    await est.press('Enter');
    await expect(err).toContainText('沒有存到');
    hold = false;
    const read = page.waitForResponse(r => /comments(\?|$)/.test(r.url()) && r.request().method() === 'GET');
    wait.forEach(ok => ok());
    await read;
    await page.waitForTimeout(300);
    await status(win).getByRole('button', { name: '重試' }).click();
    await expect(err).toHaveCount(0);
    await expect.poll(async () => (await api.subs(c))[s].estimate_minutes).toBe(240);
    await expect(win.locator('.kb-ed-conflict')).toHaveCount(0);
  });

  test('the description: added, changed, put back, saved on leaving and on going elsewhere', async ({ page, api, name }) => {
    const c = await api.card(name), s = await api.sub(c, '甲'), other = await api.sub(c, '別的');
    const kept = async () => (await api.comments(c)).find(x => x.id === s).body, win = await openWindow(page, c, s);
    const box = win.locator('.kb-nav-descsec .ProseMirror'), view = at(win, `descview:${s}`);
    const open = async () => { await view.click(); await expect(box).toBeFocused(); };
    await expect(view).toHaveText('＋ 加說明');
    await open();
    await page.keyboard.type('第一版');
    await page.keyboard.press('Escape');
    await expect(view).toHaveText('＋ 加說明');
    await expect(view).toBeFocused();
    await open();
    await page.keyboard.type('第一版');
    await win.getByRole('button', { name: '完成', exact: true }).click();
    await expect(view).toHaveText('第一版');
    await expect(win.locator('.kb-nav-toast')).toHaveText('已儲存：A 說明');
    await expect.poll(kept).toBe('第一版');
    await view.focus();
    await page.keyboard.press('Enter');
    await expect(box).toBeFocused();
    await page.keyboard.press('Control+End');
    await page.keyboard.type('，再加');
    await page.keyboard.press('Control+Enter');
    await expect.poll(kept).toBe('第一版，再加');
    await expect(view).toHaveText('第一版，再加');
    await open();
    await page.keyboard.press('Control+End');
    await page.keyboard.type('！');
    await win.locator('.kb-nav-label').click();
    await expect(view).toHaveText('第一版，再加！');
    await expect.poll(kept).toBe('第一版，再加！');
    await open();
    await page.keyboard.press('Control+End');
    await page.keyboard.type('？');
    await at(win, `row:${other}`).click();
    await expect(h1(win)).toHaveText('別的');
    await expect.poll(kept).toBe('第一版，再加！？');
    await expect(at(win, `descview:${other}`)).toHaveText('＋ 加說明');
    await at(win, `row:${s}`).click();
    await expect(view).toHaveText('第一版，再加！？');
  });

  test('a description that is refused, changed by somebody else, or not answered', async ({ page, api, name }) => {
    const c = await api.card(name), s = await api.sub(c, '甲');
    const kept = async () => (await api.comments(c)).find(x => x.id === s).body, win = await openWindow(page, c, s);
    const view = at(win, `descview:${s}`), sec = win.locator('.kb-nav-descsec');
    const write = async text => { await view.click(); await expect(sec.locator('.ProseMirror')).toBeFocused(); await page.keyboard.press('Control+A'); await page.keyboard.type(text); await page.keyboard.press('Control+Enter'); };
    await nextSave(page, { status: 400, json: { detail: '太長了' } }, BODY(c));
    await write('不行的');
    await expect(sec.locator('.kb-ed-err')).toContainText('說明：太長了');
    await expect(view).toHaveText('不行的');
    await sec.getByRole('button', { name: '放棄這次修改' }).click();
    await expect(view).toHaveText('＋ 加說明');
    await nextSave(page, 'none', BODY(c));
    await write('沒送到');
    await expect(sec.locator('.kb-ed-err')).toContainText('沒有存到');
    await sec.getByRole('button', { name: '重試' }).click();
    await expect(sec.locator('.kb-ed-err')).toHaveCount(0);
    await expect.poll(kept).toBe('沒送到');
    const clash = { status: 409, json: { detail: { message: 'x', field: 'body', current: { body: '別人的' } } } };
    await nextSave(page, clash, BODY(c));
    await write('我的');
    await expect(sec.locator('.kb-ed-conflict')).toContainText('「說明」剛被別人改成 別人的');
    await sec.getByRole('button', { name: '用我的' }).click();
    await expect.poll(kept).toBe('我的');
    await nextSave(page, clash, BODY(c));
    await write('又改');
    await sec.getByRole('button', { name: '用對方的' }).click();
    await expect(view).toHaveText('我的');                                    // what the server really has
  });

  test('items are added in both places, one after the other', async ({ page, api, name }) => {
    const c = await api.card(name), win = await openWindow(page, c);
    const col = at(win, 'add:col:card'), kids = at(win, 'add:detail:card');
    await expect(col).toHaveAttribute('placeholder', '＋ 新增子任務，按 Enter');
    for (const [i, x] of ['甲', '乙'].entries()) {
      await (i ? page.keyboard.type(x) : col.fill(x));
      await page.keyboard.press('Enter');
      await expect(list(win, 'col2')).toHaveCount(i + 1);
      await expect(col).toBeFocused();
      await expect(col).toHaveValue('');
      await expect(win.locator('.kb-nav-toast')).toHaveText(`已新增：${x}`);
    }
    await kids.fill('丙');
    await kids.press('Enter');
    await expect(list(win, 'col2')).toHaveText(['甲', '乙', '丙']);
    await expect(kids).toBeFocused();
    await page.keyboard.type('不要');
    await page.keyboard.press('Escape');
    await expect(kids).toHaveValue('');
    await expect(win).toBeVisible();
    await list(win, 'col2').first().click();
    const a = Number(Object.keys(await api.subs(c))[0]);
    await expect(at(win, `add:col:${a}`)).toHaveAttribute('placeholder', '＋ 新增 A 的子任務，按 Enter');
    await at(win, `add:col:${a}`).fill('甲一');
    await at(win, `add:col:${a}`).press('Enter');
    await expect(list(win, 'col2')).toHaveText(['甲一']);
    await expect(at(win, `add:col:${a}`)).toBeFocused();
    expect((await api.comments(c)).find(x => x.task?.title === '甲一').task_parent_id).toBe(a);
    await nextSave(page, { status: 400, json: { detail: '不能再加了' } }, /\/subtasks$/);
    await at(win, `add:col:${a}`).fill('甲二');
    await at(win, `add:col:${a}`).press('Enter');
    await expect(page.locator('.toast', { hasText: '不能再加了' })).toBeVisible();
    await expect(at(win, `add:col:${a}`)).toHaveValue('甲二');
    if (vue) await expect(at(win, `add:col:${a}`)).toBeFocused();             // the one before may have drawn the box anew meanwhile
  });

  test('added while somebody else changes the card, and the answers come in the wrong order: shown, and the box is ready', async ({ page, api, boss, name }) => {
    const c = await api.card(name), win = await openWindow(page, c), box = at(win, 'add:col:card'), late = [];
    let first = true;
    await page.route(new RegExp(`/api/tasks/${c}/comments(\\?|$)`), async r => { if (first && r.request().method() === 'GET') { first = false; await new Promise(ok => { late.push(ok); }); } return r.fallback(); });
    await box.fill('甲');
    await box.press('Enter');
    await expect.poll(() => late.length).toBe(1);                                    // the items with 甲 are on their way …
    const other = page.waitForResponse(r => /comments(\?|$)/.test(r.url()) && r.request().method() === 'GET');
    await boss.call('POST', `/api/tasks/${c}/comments`, { body: '別人說' });
    await other;                                                                     // … and those asked for after them are here first
    await page.waitForTimeout(200);
    late.forEach(ok => ok());
    await expect(list(win, 'col2')).toHaveText(['甲']);
    await expect(box).toBeEnabled();
    await expect(box).toBeFocused();
    await expect(box).toHaveValue('');
  });

  test('typed and not sent: it stays while the person looks at other items, and is asked about when the window closes', async ({ page, api, name }) => {
    const c = await api.card(name), a = await api.sub(c, '甲'), b = await api.sub(c, '乙');
    const win = await openWindow(page, c, a), ask = page.getByRole('alertdialog');
    await at(win, `add:detail:${a}`).fill('打到一半');
    await at(win, `row:${b}`).click();
    await expect(at(win, `add:detail:${b}`)).toHaveValue('');
    await at(win, `row:${a}`).click();
    await expect(at(win, `add:detail:${a}`)).toHaveValue('打到一半');
    await win.getByRole('button', { name: '關閉視窗' }).click();
    await expect(ask).toContainText('有尚未儲存或送出的內容');
    await ask.getByRole('button', { name: '取消' }).click();
    await expect(win).toBeVisible();
    await expect(at(win, `add:detail:${a}`)).toHaveValue('打到一半');
    await page.locator('.kb-nav-modal').click({ position: { x: 3, y: 3 } });     // beside the window
    await ask.getByRole('button', { name: '仍要關閉' }).click();
    await expect(win).toHaveCount(0);
    expect(Object.keys(await api.subs(c)).length).toBe(2);
  });

  test('Chinese input: the Enter and Esc of the input method are its own, in every box', async ({ page, api, name }) => {
    test.setTimeout(60000);
    const c = await api.card(name), a = await api.sub(c, '甲');
    await api.call('POST', `/api/tasks/${c}/comments`, { body: '一則留言', parent_id: a });
    const sent = sentBy(page), composing = await chineseInput(page, sent);
    const win = await openWindow(page, c, a);
    await h1(win).click();
    await composing('改名', win.getByRole('textbox', { name: '子任務名稱' }));
    await at(win, `descview:${a}`).click();
    await composing('說明', win.locator('.kb-nav-descsec .ProseMirror'));
    for (const k of ['add:col:', 'add:detail:']) { await at(win, k + a).click(); await composing('下層子任務', at(win, k + a)); }
    await at(win, `assign:${a}`).click();
    await composing('負責人', at(win, `pick:${a}`));
    await page.keyboard.press('/');
    await composing('搜尋', win.getByRole('combobox', { name: '搜尋子任務' }));
    await win.locator('.kb-nav-cmt').getByRole('button', { name: '編輯' }).click();
    await composing('修改留言', win.locator('.kb-nav-cmt.is-edit .ProseMirror'));
    await at(win, `addtime:${a}`).click();
    await win.getByLabel('做了什麼', { exact: true }).click();
    await composing('工時', win.getByLabel('做了什麼', { exact: true }));
    await win.locator('.kb-nav-composer .ProseMirror').click();
    await composing('留言', win.locator('.kb-nav-composer .ProseMirror'), { esc: false });
    expect(sent).toEqual([]);
    await expect(win).toBeVisible();
  });

  test('closing saves what is open first, and gives the focus back', async ({ page, api, name }) => {
    const c = await api.card(name), s = await api.sub(c, '甲');
    await openBoard(page);
    await expect(page.locator('.kb-card', { hasText: name })).toBeVisible();
    await page.evaluate(([x, y]) => { document.querySelector(`.kb-card[data-id="${x}"]`).focus(); TTBoard.openTaskWindow(x, y); }, [c, s]);          // in one go: the board before loses the focus when it is drawn anew
    const win = page.locator('.kb-nav');
    await h1(win).click();
    await win.locator('.kb-nav-title-in').fill('關掉時存');
    await page.evaluate(() => document.addEventListener('focusin', e => { window.given = e.target.closest('.kb-card')?.dataset.id; }));
    await win.getByRole('button', { name: '關閉視窗' }).click();
    await expect(win).toHaveCount(0);
    await expect(page.locator('body')).not.toHaveClass(/modal-open/);
    expect(await page.evaluate(() => window.given)).toBe(String(c));
    if (vue) await expect(page.locator('.kb-card', { hasText: name })).toBeFocused();      // the board before is drawn anew when the save arrives there, and loses it
    expect((await api.subs(c))[s].title).toBe('關掉時存');
    await page.evaluate(([x, y]) => TTBoard.openTaskWindow(x, y), [c, s]);
    await at(win, `descview:${s}`).click();
    await expect(win.locator('.kb-nav-descsec .ProseMirror')).toBeFocused();
    await page.keyboard.type('也存');
    await page.locator('.kb-nav-modal').click({ position: { x: 3, y: 3 } });
    await expect(win).toHaveCount(0);
    expect((await api.comments(c))[0].body).toBe('也存');
  });

  test('完整編輯 opens the card in the editor; from there an item opens here again', async ({ page, api, name }) => {
    const c = await api.card(name), s = await api.sub(c, '甲');
    const win = await openWindow(page, c, s), ed = page.getByRole('dialog', { name: '編輯卡片' });
    await win.getByRole('button', { name: '完整編輯' }).click();
    await expect(ed).toBeVisible();
    await expect(win).toHaveCount(0);
    await rightVersion(page);
    await ed.locator(`[data-k="title:${s}"]`).click();
    await ed.getByRole('button', { name: '在任務視窗開啟 →' }).click();
    await expect(h1(win)).toHaveText('甲');
    await expect(ed).toHaveCount(0);
    await rightVersion(page, '.kb-nav-modal');
  });

  test('⋯: the link to the item, and back to a comment', async ({ page, api, name, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    const c = await api.card(name), s = await api.sub(c, '甲'), win = await openWindow(page, c, s);
    await at(win, 'more').click();
    await item(page, '複製連結').click();
    await expect(win.locator('.kb-nav-toast')).toHaveText('已複製連結');
    expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(new RegExp(`/#/card/${c}/s/${s}$`));
    page.on('dialog', d => d.accept());
    await at(win, 'more').click();
    await item(page, '改回一般留言').click();
    await expect(h1(win)).toHaveText(name);
    await expect(win.locator('.kb-nav-toast')).toHaveText('已改回一般留言（在卡片留言）');
    await expect(win.locator('.kb-nav-cmt')).toHaveCount(1);
    expect(await api.subs(c)).toEqual({});
  });

  test('after an item is deleted the next one at its level is shown', async ({ page, api, name }) => {
    const c = await api.card(name), a = await api.sub(c, '甲'), b = await api.sub(c, '乙');
    const win = await openWindow(page, c, a), ask = page.getByRole('alertdialog');
    const del = async () => { await at(win, 'more').click(); await item(page, /刪除/).click(); };
    await del();
    await ask.getByRole('button', { name: '取消' }).click();
    await expect(at(win, 'more')).toBeFocused();
    await del();
    await ask.locator('.tt-danger-go').click();
    await expect(h1(win)).toHaveText('乙');
    await expect(at(win, `row:${b}`)).toBeFocused();
    await expect(win.locator('.kb-nav-toast')).toHaveText('已刪除：甲');
    await del();
    await ask.locator('.tt-danger-go').click();
    await expect(h1(win)).toHaveText(name);
    expect(await api.subs(c)).toEqual({});
  });

  test('deleted by somebody else while it is shown: the window goes to the item above', async ({ page, api, name }) => {
    const c = await api.card(name), { a, a1 } = await tree(api, c);
    const win = await openWindow(page, c, a1);
    await api.call('DELETE', `/api/tasks/${c}/comments/${a1}`);
    await expect(h1(win)).toHaveText('甲', { timeout: 15000 });
    await expect(crumbs(win)).toHaveText([name, 'A甲']);
    await expect(at(win, `head:${a}`)).toHaveClass(/is-on/);
  });

  test('changed by somebody else: it shows, but not under what is being typed', async ({ page, api, name }) => {
    const c = await api.card(name), s = await api.sub(c, '甲');
    const win = await openWindow(page, c, s), box = at(win, `add:detail:${s}`);
    await box.fill('我正在打');
    await api.call('PUT', `/api/tasks/${c}/comments/${s}/task`, { title: '別人改的', priority: 'high' });
    await expect(crumbs(win).last()).toHaveText('A別人改的', { timeout: 15000 });
    await expect(box).toBeFocused();
    await expect(box).toHaveValue('我正在打');
    await win.locator('.kb-nav-label').click();
    await expect(h1(win)).toHaveText('別人改的');
    await expect(at(win, `priority:${s}`)).toHaveValue('high');
    await expect(box).toHaveValue('我正在打');
    await api.call('PUT', `/api/tasks/${c}`, { title: `${name}-新` });
    await expect(crumbs(win).first()).toHaveText(`${name}-新`, { timeout: 15000 });
  });

  test('an item that is not there any more: the card is shown, with a message; a card that is not: nothing opens', async ({ page, api, name }) => {
    const c = await api.card(name);
    const win = await openWindow(page, c, 99999999);
    await expect(h1(win)).toHaveText(name);
    await expect(page.locator('.toast', { hasText: '找不到這個子任務' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(win).toHaveCount(0);
    await page.evaluate(() => TTBoard.openTaskWindow(99999999));
    await expect(page.locator('.toast', { hasText: '這張卡片已被刪除' })).toBeVisible();
    await expect(win).toHaveCount(0);
  });

  test('no answer when it opens: the message in place of the item', async ({ page, api, name }) => {
    const c = await api.card(name);
    await openBoard(page);
    await page.route(`**/api/tasks/${c}/comments`, r => r.fulfill({ status: 500, json: { detail: '讀不到資料' } }));
    await page.evaluate(x => TTBoard.openTaskWindow(x), c);
    await expect(page.locator('.kb-nav-detail')).toContainText('讀不到資料');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Escape');
    await expect(page.locator('.kb-nav')).toHaveCount(0);
  });

  test('a case of the history can only be read', async ({ page, api, name }) => {
    const c = await api.card(name, { status: 'complete', description: '舊的說明', due_at: day(-3) }), s = await api.sub(c, '做過的', { due_at: day(-5) });
    await api.call('POST', `/api/tasks/${c}/comments`, { body: '當時的留言' });
    await api.call('POST', `/api/tasks/${c}/comments`, { body: '子任務的留言', parent_id: s });
    const changed = (url, fn) => page.route(url, async r => {
      try { const a = await r.fetch(); await r.fulfill({ response: a, json: fn(await a.json()) }); } catch { /* the page went on before it was answered */ }
    });
    await changed(new RegExp(`/api/tasks/${c}$`), card => ({ ...card, history: true, can_edit: false, can_plan: false, can_assign: false, closed_at: '2025-03-01 01:00:00' }));
    await changed(/\/api\/tasks$/, cards => cards.filter(t => t.id !== c));
    const win = await openWindow(page, c);
    await expect(win.locator('.kb-nav-ro')).toHaveText('歷史案件：只能瀏覽與搜尋，欄位以文字顯示。');
    await expect(status(win)).toHaveText('歷史案件・只能檢視');
    await expect(win.getByRole('button', { name: '檢視卡片', exact: true })).toBeVisible();
    await expect(win.locator('.kb-nav-cmt')).toContainText('當時的留言');
    for (const x of ['input.kb-nav-addin', '.kb-nav-composer', '.kb-nav-cmt button']) await expect(win.locator(x)).toHaveCount(0);
    await page.keyboard.press('ArrowRight');
    await expect(h1(win)).toHaveText('做過的');
    await expect(win.locator('.kb-nav-cmt')).toContainText('子任務的留言');
    await expect(at(win, 'st')).toHaveCount(0);
    for (const x of ['input.kb-nav-addin', '.kb-nav-composer', '.kb-nav-cmt button', '.kb-nav-timer', '.kb-nav-adddesc']) await expect(win.locator(x), x).toHaveCount(0);
    await h1(win).click();
    await expect(win.locator('.kb-nav-title-in')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(win).toHaveCount(0);
  });

  for (const [width, lang] of [[1440], [1024], [820], [390], [390, 'en']]) {
    test(`it fits a screen of ${width}${lang ? ' in English' : ''}`, async ({ page, api, name }) => {
      await page.setViewportSize({ width, height: 900 });
      await startWith(page, { vue_pages: vue, ...(lang ? { lang } : {}) });
      const long = '設備到貨與驗收（日期暫定，等廠商回覆確認之後再排）', word = 'averyveryverylongsinglewordwithoutanyspaceswhatsoeverinsideit';
      const c = await api.card(`${name}-${word}`, { description: `${long}\n\n${word}`, start_at: day(-3), due_at: day(4), assignees: ['amy', 'ben'] });
      const a = await api.sub(c, long, { due_at: day(-3), assignee: 'amy' }), b = await api.sub(c, word, { parent: a, due_at: day(3), deps: [{ key: `s:${a}`, lag: 2 }] });
      await api.call('POST', `/api/tasks/${c}/comments`, { body: `${word} ${long}` });
      await api.call('POST', `/api/tasks/${c}/comments`, { body: `${word} ${long}`, parent_id: b });
      const win = await openWindow(page, c);
      const inside = async what => {
        const out = await page.evaluate(() => {
          const card = document.querySelector('.kb-nav').getBoundingClientRect();
          return [...document.querySelectorAll('.kb-nav *')].filter(x => { const q = x.getBoundingClientRect(); return q.width && q.height && (q.right > Math.min(card.right, innerWidth) + 1 || q.left < card.left - 1); }).map(x => x.className).slice(0, 5);
        });
        expect(out, `${what}: sticking out`).toEqual([]);
      };
      await inside('the card');
      await at(win, `kid:${a}`).click();
      await inside('an item with items below');
      await at(win, `kid:${b}`).click();
      if (await at(win, 'toggle:kb-nav-remindbox').getAttribute('aria-expanded') === 'false') await at(win, 'toggle:kb-nav-remindbox').click();
      await h1(win).click();
      await inside('an item');
      if (width === 390) {                                                   // one pane; 上一層 in place of the columns
        await expect(win.locator('.kb-nav-col2')).toBeHidden();
        await expect(at(win, `crumb:${a}`)).toBeVisible();
        await expect(at(win, 'crumb:card')).toBeHidden();                    // only the last two
        await at(win, 'up').click();
        await expect(at(win, `kid:${b}`)).toBeVisible();
        await expect(at(win, 'up')).toBeFocused();
      } else await expect(at(win, 'up')).toBeHidden();
      await fits(page);
    });
  }

  test('name, status, date and a lower subtask are saved', async ({ page, api, name }) => {
    const c = await api.card(name);
    const s = await api.sub(c, '原名');
    const now = async () => (await api.subs(c))[s];
    const win = await openWindow(page, c, s);
    await win.locator('h1.kb-nav-title').click();
    await win.locator('.kb-nav-title-in').fill('新名');
    await win.locator('.kb-nav-title-in').press('Enter');
    await expect.poll(async () => (await now()).title).toBe('新名');
    await win.locator(`[data-k="due_at:${s}"]`).fill(day(6));
    await win.locator(`[data-k="due_at:${s}"]`).press('Tab');
    await expect.poll(async () => ((await now()).due_at || '').slice(0, 10)).toBe(day(6));
    await win.locator(`[data-k="add:detail:${s}"]`).fill('下層');
    await win.locator(`[data-k="add:detail:${s}"]`).press('Enter');
    await expect.poll(async () => Object.values(await api.subs(c)).map(x => x.title)).toEqual(['新名', '下層']);
  });

  test('a comment is kept as written', async ({ page, api, name }) => {
    const c = await api.card(name);
    const s = await api.sub(c, '子任務');
    const win = await openWindow(page, c, s);
    await win.locator('.ProseMirror').last().click();
    await page.keyboard.type('今天完成 <b>設定</b>');
    await win.locator(`[data-k="cmt:${s}:send"]`).click();
    await expect.poll(async () => (await api.comments(c)).find(x => x.id === s).replies.length).toBe(1);
    await expect(win.getByText('今天完成 <b>設定</b>')).toBeVisible();       // shown as text, never as HTML
  });

  test('baseline of one subtask: set, then clear', async ({ page, api, name }) => {
    const c = await api.card(name);
    const s = await api.sub(c, '甲', { start_at: day(1), due_at: day(4) });
    const other = await api.sub(c, '乙', { due_at: day(5) });
    const win = await openWindow(page, c, s);
    await win.getByRole('button', { name: '設定基準線' }).click();
    await expect.poll(async () => ((await api.subs(c))[s].base_due || '').slice(0, 10)).toBe(day(4));
    await expect(win.getByLabel('原定到期')).toHaveValue(day(4));
    expect((await api.subs(c))[other].base_due).toBeNull();
    page.on('dialog', d => d.accept());
    await win.locator('.kb-sched').getByRole('button', { name: '清除' }).click();
    await expect.poll(async () => (await api.subs(c))[s].base_due).toBeNull();
  });

  for (const width of [1920, 1440, 1100, 820, 390, 360]) {
    test(`a long predecessor name stays inside its box at ${width}`, async ({ page, api, name }) => {
      await page.setViewportSize({ width, height: 900 });
      const c = await api.card(name);
      const a = await api.sub(c, '設備到貨與驗收（日期暫定，等廠商回覆確認之後再排）');
      const b = await api.sub(c, 'averyveryverylongsinglewordwithoutanyspaceswhatsoeverinsideit');
      const s = await api.sub(c, '上架', { deps: [{ key: `s:${a}`, lag: 0 }, { key: `s:${b}`, lag: 3 }] });
      const win = await openWindow(page, c, s);
      const toggle = win.locator('[data-k="toggle:kb-nav-sched"]');
      if (await toggle.getAttribute('aria-expanded') === 'false') await toggle.click();
      await expect(win.locator('.kb-dep-chip')).toHaveCount(2);
      const out = await win.locator('.kb-nav-sbox', { has: page.locator('.kb-dep-box') }).evaluate(box => {
        const right = box.getBoundingClientRect().right + 1;
        return [...box.querySelectorAll('*')].filter(x => x.getBoundingClientRect().width && x.getBoundingClientRect().right > right).map(x => x.className);
      });
      expect(out, 'elements sticking out of the box').toEqual([]);
    });
  }

  test('added by somebody else while what a save changed is being read, it shows too', async ({ page, api, name }) => {
    const c = await api.card(name), a = await api.sub(c, '甲');
    const win = await openWindow(page, c, a);
    await page.waitForTimeout(1500);                         // what is read when it opens is over
    const meanwhile = await betweenReads(page, c, () => api.sub(c, '別人的'));
    await win.locator(`[data-k="est:${a}"]`).fill('2');
    await win.locator(`[data-k="est:${a}"]`).press('Enter');
    await meanwhile();
    await expect(win.getByText('別人的').first()).toBeVisible();
  });

  test('added by somebody else right after a field was saved here, it shows too', async ({ page, api, name }) => {
    const c = await api.card(name), a = await api.sub(c, '甲');
    await page.route('**/api/sync/wait*', () => {});         // no word from the server: only the board read a second after the save brings it
    const win = await openWindow(page, c, a);
    await page.waitForTimeout(1500);                         // what is read when it opens is over
    const saved = page.waitForResponse(r => r.request().method() === 'PUT' && r.url().endsWith(`/comments/${a}/task`));
    const read = saved.then(() => page.waitForResponse(r => r.request().method() === 'GET' && r.url().endsWith(`/api/tasks/${c}/comments`)));
    await win.locator(`[data-k="est:${a}"]`).fill('2');
    await win.locator(`[data-k="est:${a}"]`).press('Enter');
    await read;
    await api.sub(c, '別人的');
    await expect(win.getByText('別人的').first()).toBeVisible();
  });
});

test.describe('somebody who may only look', () => {
  test.use({ who: 'amy' });
  bothVersions(() => {
    test('fields are text; looking, searching and commenting are possible', async ({ page, boss, name }) => {
      const c = await boss.card(name, { assignees: ['boss'] }), mine = await boss.sub(c, '我的', { assignee: 'amy', due_at: day(3) }), other = await boss.sub(c, '別人的', { due_at: day(4), estimate_minutes: 60 });
      const win = await openWindow(page, c, other);
      await expect(win.locator('.kb-nav-ro')).toHaveText('唯讀：你可以瀏覽、搜尋和留言；欄位以文字顯示。');
      await expect(status(win)).toHaveText('唯讀');
      await expect(win.locator('.kb-sf.is-facts :is(input, select, button)')).toHaveCount(0);
      await expect(win.locator('.kb-sf.is-facts')).toContainText('0m /1h');
      await expect(win.locator('.kb-nav-addin')).toHaveCount(0);
      await expect(at(win, 'st')).toHaveCount(0);
      await expect(win.locator('.kb-nav-composer')).toBeVisible();
      await h1(win).click();
      await expect(win.locator('.kb-nav-title-in')).toHaveCount(0);
      await at(win, 'more').click();
      await expect(item(page, /刪除|轉成卡片|移到/)).toHaveCount(0);
      await page.keyboard.press('Escape');
      await at(win, `row:${mine}`).click();                                  // one's own part: its status and its time
      await expect(win.locator('.kb-nav-ro')).toBeHidden();
      await at(win, 'st').click();
      await item(page, /On going/).click();
      await expect.poll(async () => (await boss.subs(c))[mine].status).toBe('ongoing');
      await expect(win.locator('.kb-nav-timer')).toBeVisible();
    });
  });
});
