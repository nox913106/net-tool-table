/* The subtasks in the card editor: figures, filters, the tree, adding, renaming, ordering, the open row. One subtask's own fields: subtask.spec.js. */
const { test, expect, day, openEditor, startWith, bothVersions, sentBy, nextSave, betweenReads } = require('./app');

const rows = ed => ed.locator('.kb-ed-trow');
const titles = ed => ed.locator('.kb-ed-trow .kb-ed-ttitle').allTextContents();
const shows = (ed, list) => expect(ed.locator('.kb-ed-trow .kb-ed-ttitle')).toHaveText(list);
const row = (ed, id) => ed.locator(`.kb-ed-trow[data-id="${id}"]`);
const at = (ed, k) => ed.locator(`[data-k="${k}"]`);
const line = (ed, id) => at(ed, `cmt:${id}`).locator('.ProseMirror');
const own = async (api, c, id) => ((await api.comments(c)).find(x => x.id === id)?.replies || []).map(r => r.body);

bothVersions(vue => {
  const start = (page, prefs) => startWith(page, { vue_pages: vue, prefs });

  test('figures and filters', async ({ page, api, name }) => {
    const c = await api.card(name);
    const a = await api.sub(c, '甲', { due_at: day(5) });
    const b = await api.sub(c, '乙', { status: 'complete' });
    await api.sub(c, '甲之一', { parent: a, due_at: day(-3), assignee: 'boss', estimate_minutes: 90 });
    await api.sub(c, '乙之一', { parent: b, status: 'complete' });
    await api.sub(c, '取消的', { status: 'canceled' });
    const ed = await openEditor(page, name);
    await expect(ed.locator('.kb-ed-subn')).toHaveText('2 主項・4 項');
    const tile = l => ed.locator('.kb-ed-tile', { has: page.locator('.kb-ed-tile-l', { hasText: l }) });
    await expect(tile('完成')).toContainText('2 / 4・50%');
    await expect(tile('完成')).toContainText('主項 1 / 2');
    await expect(tile('逾期')).toContainText('1 項');
    await expect(tile('逾期')).toContainText('最久 3 天（A1）');
    await expect(tile('工時')).toContainText('0m / 1h 30m');
    await expect(ed.locator('.kb-ed-stbar-n')).toHaveText('1 項取消');
    await expect(ed.locator('.kb-ed-tcode')).toHaveText(['A', 'A1', 'B', 'C']);      // 乙 is done: what is below it is folded away
    await shows(ed, ['甲', '甲之一', '乙', '取消的']);
    await expect(row(ed, b).locator('.kb-ed-tplus')).toHaveText('+1');
    await at(ed, 'fold').uncheck();
    await shows(ed, ['甲', '甲之一', '乙', '乙之一', '取消的']);
    await at(ed, 'f-open').click();
    await shows(ed, ['甲', '甲之一']);
    await expect(at(ed, 'f-open')).toBeFocused();
    await expect(at(ed, 'f-open')).toHaveAttribute('aria-pressed', 'true');
    await tile('逾期').click();
    await shows(ed, ['甲', '甲之一']);                                     // with what it belongs to
    await tile('逾期').click();
    await expect(rows(ed)).toHaveCount(5);
    await at(ed, 'f-mine').click();
    await shows(ed, ['甲', '甲之一']);
    await at(ed, 'f-all').click();
    await at(ed, 'fold').check();
    await expect(rows(ed)).toHaveCount(4);
  });

  test('levels are shown and folded away, one by one and all of them', async ({ page, api, name }) => {
    const c = await api.card(name);
    const a = await api.sub(c, '甲'), b = await api.sub(c, '甲之一', { parent: a });
    await api.sub(c, '甲之一之一', { parent: b });
    const ed = await openEditor(page, name);
    await shows(ed, ['甲', '甲之一']);                                     // the first level below is open
    await at(ed, `chev:${b}`).click();
    await shows(ed, ['甲', '甲之一', '甲之一之一']);
    await expect(at(ed, `chev:${b}`)).toBeFocused();
    await at(ed, 'expand').click();
    await expect(at(ed, 'expand')).toHaveText('全部展開');
    await shows(ed, ['甲']);
    await at(ed, 'expand').click();
    await expect(at(ed, 'expand')).toHaveText('全部收合');
    await expect(rows(ed)).toHaveCount(3);
    await at(ed, `chev:${a}`).click();
    await expect(rows(ed)).toHaveCount(1);
  });

  test('several are added one after the other, on top and below an item', async ({ page, api, name }) => {
    const c = await api.card(name);
    const ed = await openEditor(page, name);
    await expect(ed.locator('.kb-ed-tempty')).toContainText('還沒有子任務');
    await at(ed, 'addtop').click();
    await expect(at(ed, 'newtop')).toBeFocused();
    for (const [i, x] of ['甲', '乙', '丙'].entries()) {
      await page.keyboard.type(x);
      await page.keyboard.press('Enter');
      await expect(rows(ed)).toHaveCount(i + 1);
      await expect(at(ed, 'newtop')).toBeFocused();
      await expect(at(ed, 'newtop')).toHaveValue('');
    }
    await page.keyboard.type('不要');
    await page.keyboard.press('Escape');
    await expect(at(ed, 'newtop')).toHaveCount(0);
    await expect(at(ed, 'addtop')).toBeFocused();
    const subs = await api.subs(c), a = Number(Object.keys(subs).find(k => subs[k].title === '甲'));
    await at(ed, `title:${a}`).click();
    await at(ed, `add:${a}`).fill('甲之一');
    await at(ed, `add:${a}`).press('Enter');
    await expect(rows(ed)).toHaveCount(4);
    await expect(at(ed, `add:${a}`)).toBeFocused();
    await page.keyboard.type('甲之二');
    await page.keyboard.press('Enter');
    await expect(rows(ed)).toHaveCount(5);
    await shows(ed, ['甲', '甲之一', '甲之二', '乙', '丙']);
    await page.keyboard.type('打到一半');
    await page.keyboard.press('Escape');                                                   // empties the box first
    await expect(at(ed, `add:${a}`)).toHaveValue('');
    await expect(row(ed, a)).toHaveClass(/is-open/);
    await page.keyboard.press('Escape');
    await expect(row(ed, a)).not.toHaveClass(/is-open/);
    await expect(at(ed, `title:${a}`)).toBeFocused();
    await expect(ed).toBeVisible();
  });

  test('a name is changed in its row', async ({ page, api, name }) => {
    const c = await api.card(name), s = await api.sub(c, '舊名');
    const ed = await openEditor(page, name);
    const kept = async () => (await api.subs(c))[s].title;
    await at(ed, `title:${s}`).click();
    await expect(row(ed, s)).toHaveClass(/is-open/);
    const sent = sentBy(page);
    await at(ed, `title:${s}`).click();
    const box = at(ed, `ren:${s}`);
    await expect(box).toBeFocused();
    await box.fill('不要的');
    await box.press('Escape');
    await expect(at(ed, `title:${s}`)).toHaveText('舊名');
    await expect(at(ed, `title:${s}`)).toBeFocused();
    await at(ed, `title:${s}`).click();
    await box.fill('');
    await box.press('Enter');
    await expect(page.locator('.toast', { hasText: '名稱不能空白' })).toBeVisible();
    expect(sent).toEqual([]);
    await at(ed, `title:${s}`).click();
    await box.fill('新名');
    await box.press('Enter');
    await expect(at(ed, `title:${s}`)).toHaveText('新名');
    await expect.poll(kept).toBe('新名');
    await expect(at(ed, `title:${s}`)).toBeFocused();
    await at(ed, `title:${s}`).click();
    await box.fill('再改');
    await ed.locator('.kb-ed-label').click();                                              // left
    await expect.poll(kept).toBe('再改');
    await expect(at(ed, `title:${s}`)).toHaveText('再改');
    await expect(row(ed, s)).toHaveClass(/is-open/);
    expect(sent.map(([, x]) => x)).toEqual([{ title: '新名', if_match: { title: '舊名' } }, { title: '再改', if_match: { title: '新名' } }]);
  });

  test('ordered with Alt and the arrows, and by dragging', async ({ page, api, name }) => {
    const c = await api.card(name);
    const a = await api.sub(c, '甲'), b = await api.sub(c, '乙'), d = await api.sub(c, '丙');
    await api.sub(c, '甲之一', { parent: a });
    const ed = await openEditor(page, name);
    const order = async () => { const s = await api.subs(c); return Object.entries(s).filter(([, x]) => !x.parent).map(([k, x]) => [x.sort_order ?? +k, x.title]).sort((x, y) => x[0] - y[0]).map(x => x[1]).filter(x => x !== '甲之一'); };
    await at(ed, `title:${b}`).focus();
    await page.keyboard.press('Alt+ArrowUp');
    await expect.poll(async () => (await titles(ed)).filter(x => x.length === 1)).toEqual(['乙', '甲', '丙']);
    await expect(at(ed, `title:${b}`)).toBeFocused();
    await expect.poll(order).toEqual(['乙', '甲', '丙']);
    await page.keyboard.press('Alt+ArrowUp');                                              // first already
    await row(ed, d).dragTo(row(ed, b), { targetPosition: { x: 60, y: 3 } });
    await expect.poll(async () => (await titles(ed)).filter(x => x.length === 1)).toEqual(['丙', '乙', '甲']);
    await expect.poll(order).toEqual(['丙', '乙', '甲']);
    await expect(ed.locator('.dragging, .drop-before, .drop-after')).toHaveCount(0);
    await at(ed, 'f-open').click();
    await expect(row(ed, d)).not.toHaveAttribute('draggable', 'true');                    // not while some are left out
  });

  // The box is given the focus in two steps: "in a moment" (setTimeout 0), then the text editor waits for the next frame.
  // Here each waits until the change is on the page.
  const hold = name => {
    const real = window[name], held = [];
    window[name] = (f, ms, ...a) => (name === 'setTimeout' && ms ? real(f, ms, ...a) : held.push(() => f(performance.now())));
    window.letGo = () => { window[name] = real; held.splice(0).forEach(f => f()); };
  };
  for (const [when, step] of [['in that moment', 'setTimeout'], ['just before the box has the focus', 'requestAnimationFrame']]) {
    test(`a comment is sent, and somebody else changes the card ${when}: the next one can be typed`, async ({ page, api, name }) => {
      const c = await api.card(name), s = await api.sub(c, '甲'), ed = await openEditor(page, name);
      await row(ed, s).click({ position: { x: 5, y: 8 } });
      await line(ed, s).click();
      await page.evaluate(hold, step);
      await page.keyboard.type('第一則');
      await page.keyboard.press('Enter');
      await expect(ed.locator('.kb-ed-tcmt')).toHaveCount(1);
      await api.sub(c, '別人加的');
      await page.evaluate(() => TTBoard.load(true).then(() => {}));
      await expect(rows(ed)).toHaveCount(2);
      await page.evaluate(() => window.letGo());
      await expect(line(ed, s)).toBeFocused();
      await page.keyboard.type('第二則');
      await page.keyboard.press('Enter');
      await expect(ed.locator('.kb-ed-tcmt')).toHaveCount(2);
    });
  }

  test('the open row: a comment is written, changed and deleted; the task window shows that subtask', async ({ page, api, name }) => {
    const c = await api.card(name), a = await api.sub(c, '甲'), s = await api.sub(c, '甲之一', { parent: a });
    const ed = await openEditor(page, name);
    await row(ed, s).click({ position: { x: 5, y: 8 } });                                  // anywhere on the row
    await expect(row(ed, s)).toHaveClass(/is-open/);
    await line(ed, s).click();
    await page.keyboard.type('第一行');
    await page.keyboard.press('Shift+Enter');
    await page.keyboard.type('第二行');
    await page.keyboard.press('Enter');
    const note = ed.locator('.kb-ed-tcmt').first();
    await expect(note).toContainText('第一行');
    await expect(note).toContainText('第二行');
    await expect(line(ed, s)).toHaveText('');
    await expect(line(ed, s)).toBeFocused();
    expect((await own(api, c, s)).length).toBe(1);
    await page.keyboard.type('第二則');
    await page.keyboard.press('Enter');
    await expect(ed.locator('.kb-ed-tcmt')).toHaveCount(2);
    await note.getByRole('button', { name: '編輯' }).click();
    const edit = ed.locator('.kb-ed-tcmt.is-edit .ProseMirror');
    await expect(edit).toBeFocused();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type('改過');
    await page.keyboard.press('ControlOrMeta+Enter');
    await expect(note).toContainText('改過');
    await expect(note).toContainText('（已編輯）');
    await note.locator('.kb-comment-del').click();
    await page.getByRole('alertdialog').locator('.tt-danger-go').click();
    await expect(ed.locator('.kb-ed-tcmt')).toHaveCount(1);
    await expect(line(ed, s)).toBeFocused();
    expect(await own(api, c, s)).toEqual(['第二則']);
    await at(ed, `go:${s}`).click();
    await expect(page.locator('.kb-nav')).toContainText('甲之一');
  });

  test('a comment half written stays when the row is closed, another one is opened and the list is read again', async ({ page, api, name }) => {
    const c = await api.card(name), a = await api.sub(c, '甲'), b = await api.sub(c, '乙');
    const ed = await openEditor(page, name);
    await at(ed, `title:${a}`).click();
    await line(ed, a).click();
    await page.keyboard.type('甲的留言');
    await page.keyboard.press('Escape');
    await expect(row(ed, a)).not.toHaveClass(/is-open/);
    await at(ed, `title:${b}`).click();
    await line(ed, b).click();
    await page.keyboard.type('乙的');
    await at(ed, `est:${b}`).fill('2');
    await at(ed, `est:${b}`).press('Tab');
    await expect.poll(async () => (await api.subs(c))[b].estimate_minutes).toBe(120);
    await page.waitForTimeout(500);                                                        // the list was read again
    await expect(line(ed, b)).toHaveText('乙的');
    await at(ed, `title:${a}`).click();
    await expect(line(ed, a)).toHaveText('甲的留言');
    await ed.locator('.kb-ed-x').click();
    await expect(page.getByRole('alertdialog')).toContainText('有尚未儲存或送出的內容');
  });

  test('added by somebody else while what a save changed is being read, it shows too', async ({ page, api, name }) => {
    const c = await api.card(name), a = await api.sub(c, '甲');
    const win = await openEditor(page, name);
    await at(win, `title:${a}`).click();
    await page.waitForTimeout(1500);                         // what is read when it opens is over
    const meanwhile = await betweenReads(page, c, () => api.sub(c, '別人的'));
    await win.locator(`[data-k="est:${a}"]`).fill('2');
    await win.locator(`[data-k="est:${a}"]`).press('Enter');
    await meanwhile();
    if (!vue) { await page.waitForTimeout(1500); await win.locator('.kb-ed-label').click(); }              // the one before does not draw while a box has the focus
    await expect(win.getByText('別人的').first()).toBeVisible();
  });

  test('added by somebody else right after a field was saved here, it shows too', async ({ page, api, name }) => {
    const c = await api.card(name), a = await api.sub(c, '甲');
    await page.route('**/api/sync/wait*', () => {});       // no word from the server: only the board read a second after the save brings it
    const ed = await openEditor(page, name);
    await at(ed, `title:${a}`).click();
    await page.waitForTimeout(1500);                       // what is read when it opens is over
    const saved = page.waitForResponse(r => r.request().method() === 'PUT' && r.url().endsWith(`/comments/${a}/task`));
    const read = saved.then(() => page.waitForResponse(r => r.request().method() === 'GET' && r.url().endsWith(`/api/tasks/${c}/comments`)));
    await at(ed, `est:${a}`).fill('2');
    await at(ed, `est:${a}`).press('Tab');
    await ed.locator('.kb-ed-label').click();              // the one before does not draw while a box has the focus
    await read;
    await api.sub(c, '別人的');
    await expect(rows(ed)).toHaveCount(2);
  });

  test('added while a field is still being saved, and the answers come in the wrong order: shown, and the box is ready', async ({ page, api, name }) => {
    const c = await api.card(name), a = await api.sub(c, '甲');
    await page.route('**/api/sync/wait*', () => {});
    const ed = await openEditor(page, name), box = at(ed, 'newtop'), save = [], late = [];
    await at(ed, `title:${a}`).click();
    await page.waitForTimeout(1500);                       // what is read when it opens is over
    await page.route(`**/comments/${a}/task`, async r => { await new Promise(ok => { save.push(ok); }); return r.fallback(); });
    await at(ed, `est:${a}`).fill('2');
    await at(ed, `est:${a}`).press('Tab');
    await expect.poll(() => save.length).toBe(1);
    await page.route(`**/api/tasks/${c}/comments`, async r => { if (!late.length && r.request().method() === 'GET') await new Promise(ok => { late.push(ok); }); return r.fallback(); });
    await at(ed, 'addtop').click();
    await box.fill('乙');
    await box.press('Enter');
    await expect.poll(() => late.length).toBe(1);          // the items with 乙 are on their way …
    const other = page.waitForResponse(r => r.request().method() === 'GET' && r.url().endsWith(`/api/tasks/${c}/comments`));
    save.forEach(ok => ok());
    await other;                                           // … and those asked for after the save are here first
    await page.waitForTimeout(200);
    late.forEach(ok => ok());
    await shows(ed, ['甲', '乙']);
    await expect(box).toBeEnabled();
    await expect(box).toBeFocused();
    await expect(box).toHaveValue('');
  });

  test('a change made elsewhere shows in the tree, not in the box being typed in', async ({ page, api, name }) => {
    const c = await api.card(name), a = await api.sub(c, '甲'), b = await api.sub(c, '乙');
    const ed = await openEditor(page, name);
    await api.call('PUT', `/api/tasks/${c}/comments/${b}/task`, { status: 'complete' });
    await api.sub(c, '丙');
    await expect(rows(ed)).toHaveCount(3);
    await expect(row(ed, b)).toHaveClass(/is-closed/);
    await at(ed, `title:${a}`).click();
    await at(ed, `add:${a}`).fill('打到一半');
    await api.sub(c, '丁');
    await page.waitForTimeout(1500);
    await expect(at(ed, `add:${a}`)).toHaveValue('打到一半');
    await expect(at(ed, `add:${a}`)).toBeFocused();
  });

  test('turned back into a comment', async ({ page, api, name }) => {
    const c = await api.card(name), s = await api.sub(c, '其實是留言');
    const ed = await openEditor(page, name);
    await at(ed, `title:${s}`).click();
    page.once('dialog', d => d.accept());
    await at(ed, `more:${s}`).click();
    await page.locator('.kb-menu').getByRole('menuitem', { name: '改回一般留言' }).click();
    await expect(rows(ed)).toHaveCount(0);
    await ed.getByRole('tab', { name: /留言/ }).click();
    await expect(ed.locator('.kb-comment')).toContainText('其實是留言');
    expect(Object.keys(await api.subs(c))).toEqual([]);
  });

  test('a refused change of a subtask stays with the reason and is counted at the bottom', async ({ page, api, name }) => {
    const c = await api.card(name), s = await api.sub(c, '甲');
    const ed = await openEditor(page, name);
    await at(ed, `title:${s}`).click();
    await nextSave(page, { status: 400, json: { detail: '工時不行' } }, /\/comments\/\d+\/task$/);
    await at(ed, `est:${s}`).fill('3');
    await at(ed, `est:${s}`).press('Tab');
    await expect(ed.locator('.kb-ed-tedit').getByRole('alert')).toContainText('工時不行');
    await expect(at(ed, `est:${s}`)).toHaveValue('3');
    await expect(ed.locator('.kb-ed-status')).toHaveText('⚠ 1 個欄位沒存：工時不行');
    await at(ed, `est:${s}`).fill('4');
    await at(ed, `est:${s}`).press('Tab');
    await expect.poll(async () => (await api.subs(c))[s].estimate_minutes).toBe(240);
    await ed.locator('.kb-ed-label').click();
    await expect(ed.locator('.kb-ed-tedit').getByRole('alert')).toHaveCount(0);
    await nextSave(page, 'none', /\/comments\/\d+\/task$/);
    await at(ed, `status:${s}`).selectOption('ongoing');
    await expect(ed.locator('.kb-ed-status')).toContainText('儲存失敗');
    await ed.locator('.kb-ed-status').getByRole('button', { name: '重試' }).click();
    await expect.poll(async () => (await api.subs(c))[s].status).toBe('ongoing');
  });

  // What a row says beside its title (overdue, who, due, ⋯) used to come off the title's width, down to one character to a line
  for (const [width, height] of [[1920, 940], [1024, 768], [390, 844]]) test(`a title has room beside what else the row says, ${width} wide`, async ({ page, api, name }) => {
    await page.setViewportSize({ width, height });
    await start(page, { 'kb-fold-closed': false });
    const c = await api.card(name), full = { status: 'ongoing', priority: 'high', due_at: day(-62), assignee: 'boss', remind: 1440 };
    const a = await api.sub(c, 'B. FW-5220 汰換 → FW-3410 ×2（HA A-S）', full);
    const b = await api.sub(c, 'B1 FW-5220 介面盤點與收容規劃', { ...full, parent: a });
    const d = await api.sub(c, '第三層的介面盤點與收容規劃', { ...full, parent: b });
    const e = await api.sub(c, '短', full);
    const ed = await openEditor(page, name);
    await at(ed, `chev:${b}`).click();
    await expect(rows(ed)).toHaveCount(4);
    const lines = id => row(ed, id).locator('.kb-ed-ttitle').evaluate(t => { const r = document.createRange(); r.selectNodeContents(t); return new Set([...r.getClientRects()].map(x => Math.round(x.top))).size; });
    const inside = () => rows(ed).evaluateAll(all => all.every(r => [...r.querySelectorAll('*')].every(x => x.getBoundingClientRect().right <= r.getBoundingClientRect().right + 1)));
    for (const open of [null, a, b, d]) {
      if (open) await row(ed, open).locator('.kb-ed-tst').click();
      if (open) await expect(row(ed, open)).toHaveClass(/is-open/);
      for (const id of [a, b, d]) expect(await lines(id), `lines of ${id}, open ${open}`).toBeLessThanOrEqual(width < 500 ? 3 : 2);
      expect(await lines(e)).toBe(1);
      expect(await inside(), 'nothing sticks out').toBe(true);
    }
    const said = row(ed, d).locator('.kb-ed-tlate');
    await expect(said).toHaveText('逾期 62 天');
    await expect(said).toBeInViewport({ ratio: 1 });
    // Renaming: the box is as wide as the title was
    await at(ed, `title:${d}`).click();
    expect((await at(ed, `ren:${d}`).boundingBox()).width).toBeGreaterThan(width < 500 ? 120 : 190);
  });

  test('the column follows what is remembered: 已完成的主項收合', async ({ page, api, name }) => {
    await start(page, { 'kb-fold-closed': false });
    const c = await api.card(name), a = await api.sub(c, '甲', { status: 'complete' });
    await api.sub(c, '甲之一', { parent: a, status: 'complete' });
    const ed = await openEditor(page, name);
    await expect(at(ed, 'fold')).not.toBeChecked();
    await expect(rows(ed)).toHaveCount(2);
  });
});
