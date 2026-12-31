/* 暫緩 with the subtasks that are still open (AskHold.vue), wherever a status is chosen; 改狀態… for the selected cards (PutStatus.vue).
   Made with Vue only: the version before it changes the card alone, as it always did. */
const { test, expect, day, openBoard, openEditor, openWindow, startWith, sentBy, fits, bothVersions } = require('./app.js');
const { CARDS, card, sub, subtasks, openCards } = require('./cards');

const ask = page => page.getByRole('alertdialog', { name: '子任務要一起暫緩嗎？' });
const dialog = page => page.getByRole('dialog', { name: '改狀態' });
const button = (at, name) => at.getByRole('button', { name, exact: true });
const item = (page, title) => page.locator('.kb-card', { has: page.locator('.kb-card-title', { hasText: title }) });
const col = (page, k) => page.locator(`.kb-col[data-status="${k}"]`);
const toast = (page, text) => page.locator('.toast', { hasText: text });
const statusOf = async (api, id) => (await api.call('GET', '/api/tasks')).find(t => t.id === id).status;
const subsOf = async (api, id) => Object.values(await api.subs(id)).map(s => s.status);            // in the order they were made
const loaded = (page, ...ids) => page.waitForFunction(all => all.every(i => window.TTBoard?.kit.STATUSES.some(s => TTBoard.kit.byStatus(s.key).some(t => t.id === i))), ids);
const menu = (page, name) => page.locator('.kb-menu').getByRole('menuitemradio', { name });
/** 甲 (甲一 in work below it), 乙 waiting, 丙 finished */
async function tree(api, name, f = {}) {
  const c = await api.card(name, f), a = await api.sub(c, '甲');
  return { c, a, a1: await api.sub(c, '甲一', { parent: a, status: 'ongoing' }), b: await api.sub(c, '乙', { status: 'pending' }), d: await api.sub(c, '丙', { status: 'complete' }) };
}
const WAS = ['ongoing', 'ongoing', 'pending', 'complete'], HELD = ['onhold', 'onhold', 'onhold', 'complete'];
const drag = async (page, x, k) => {
  const mid = async at => { const b = await at.boundingBox(); return [b.x + b.width / 2, b.y + Math.min(b.height / 2, 60)]; };
  await x.scrollIntoViewIfNeeded();
  await page.mouse.move(...await mid(x));
  await page.mouse.down();
  await page.mouse.move(...await mid(col(page, k)), { steps: 8 });
  const at = await mid(col(page, k));
  await page.mouse.move(at[0] + 2, at[1] + 2, { steps: 3 });
  await expect(col(page, k)).toHaveClass(/drop-over/);
  await page.mouse.up();
  await expect(page.locator('body')).not.toHaveClass(/kb-is-dragging/);
};

test.describe('one card or subtask', () => {
  test.beforeEach(({ page }) => startWith(page, { vue_pages: true }));

  test('the editor: all of them, only the card, or nothing', async ({ page, api, name }) => {
    const { c, a } = await tree(api, name), ed = await openEditor(page, name), sent = sentBy(page), now = ed.locator('.kb-ed-st');
    const choose = async to => { await now.click(); await menu(page, to).click(); };
    await choose('暫緩');
    await expect(ask(page)).toContainText(`「${name}」底下還有 3 個沒完成的子任務。`);
    await expect(button(ask(page), '一起暫緩')).toBeFocused();
    expect((await ask(page).locator('.modal-head svg').first().boundingBox()).width).toBeLessThan(24);
    await page.keyboard.press('Escape');
    await expect(ask(page)).toHaveCount(0);
    await expect(ed).toBeVisible();                                               // Esc was for the question only
    expect(sent).toEqual([]);

    await choose('暫緩');
    await button(ask(page), '只改這張卡片').click();
    await expect.poll(() => statusOf(api, c)).toBe('onhold');
    expect(await subsOf(api, c)).toEqual(WAS);

    await choose('暫緩');                                                         // once more: now it is about those below
    await expect(ask(page)).toContainText(`「${name}」已經是暫緩，底下還有 3 個沒完成的子任務不是暫緩。`);
    await expect(button(ask(page), '只改這張卡片')).toHaveCount(0);
    await button(ask(page), '一起暫緩').click();
    await expect.poll(() => subsOf(api, c)).toEqual(HELD);
    expect(await statusOf(api, c)).toBe('onhold');
    await expect(ed.locator(`.kb-ed-trow[data-id="${a}"]`)).toContainText('暫緩');                       // the window has them too
    await choose('暫緩');
    await expect(ask(page)).toHaveCount(0);                                       // nothing left to ask about
    await expect(now).toContainText('暫緩');
  });

  test('a subtask in the editor: with what is below it', async ({ page, api, name }) => {
    const { c, a } = await tree(api, name), ed = await openEditor(page, name);
    await ed.locator(`.kb-ed-trow[data-id="${a}"] .kb-ed-ttitle`).click();
    const box = ed.locator('.kb-sf').getByRole('combobox', { name: '狀態' });
    await box.selectOption('onhold');
    await expect(ask(page)).toContainText('「甲」底下還有 1 個沒完成的子任務。');
    await button(ask(page), '取消').click();
    await expect(box).toHaveValue('ongoing');
    await box.selectOption('onhold');
    await button(ask(page), '一起暫緩').click();
    await expect.poll(() => subsOf(api, c)).toEqual(['onhold', 'onhold', 'pending', 'complete']);
  });

  test('the task window', async ({ page, api, name }) => {
    const { c, a } = await tree(api, name), win = await openWindow(page, c, a);
    const choose = async () => { await win.locator('[data-k="st"]').click(); await menu(page, '暫緩').click(); };
    await choose();
    await button(ask(page), '只改這一項').click();
    await expect(win.locator('.kb-nav-toast')).toHaveText('已儲存：A 狀態');
    expect(await subsOf(api, c)).toEqual(['onhold', 'ongoing', 'pending', 'complete']);
    await choose();
    await expect(ask(page)).toContainText('「甲」已經是暫緩，底下還有 1 個沒完成的子任務不是暫緩。');
    await button(ask(page), '一起暫緩').click();
    await expect.poll(() => subsOf(api, c)).toEqual(['onhold', 'onhold', 'pending', 'complete']);
    await page.keyboard.press('Escape');
    await expect(win).toHaveCount(0);
  });

  test('a card in a project’s board', async ({ page, api, name }) => {
    await page.setViewportSize({ width: 1600, height: 900 });
    const p = await api.card(`${name} 專案`, { kind: 'project' }), c = await api.card(name, { project_id: p });
    await api.sub(c, '驗收', { milestone: true, due_at: day(3) });                 // only that is below it: the board shows the card itself
    await page.goto(`/#/project/${p}`);
    await page.getByRole('tab', { name: '專案看板' }).click();
    const x = page.locator('.pj-kb .kb-card', { hasText: name }), at = k => col(page, k).locator('.kb-card', { hasText: name });
    const from = await statusOf(api, c), before = from === 'onhold' ? 'new' : from;
    await drag(page, x, 'onhold');
    await button(ask(page), '取消').click();
    await expect(at(before)).toBeVisible();
    expect(await statusOf(api, c)).toBe(from);
    await drag(page, x, 'onhold');
    await button(ask(page), '一起暫緩').click();
    await expect(at('onhold')).toBeVisible();
    expect([await statusOf(api, c), await subsOf(api, c)]).toEqual(['onhold', ['onhold']]);
  });

  test('the toggle list: a card and a subtask', async ({ page, api, name }) => {
    await startWith(page, { vue_pages: true, prefs: { 'board-layout': 'list' } });
    const { c } = await tree(api, name);
    await page.goto('/#/board');
    const line = t => page.locator('.tg-row[data-row]', { has: page.getByRole('button', { name: t, exact: true }) });
    const choose = async t => { await line(t).locator('.tg-st').click(); await page.getByRole('menuitemradio', { name: '暫緩', exact: true }).click(); };
    await line(name).locator('.tg-chev').click();
    await choose('甲');
    await button(ask(page), '一起暫緩').click();
    await expect(line('甲').locator('.tg-st')).toHaveText('暫緩');
    await expect.poll(() => subsOf(api, c)).toEqual(['onhold', 'onhold', 'pending', 'complete']);
    await choose(name);
    await expect(ask(page)).toContainText('還有 1 個沒完成');
    await button(ask(page), '只改這張卡片').click();
    await expect.poll(() => statusOf(api, c)).toBe('onhold');
    await choose(name);
    await button(ask(page), '一起暫緩').click();
    await expect.poll(() => subsOf(api, c)).toEqual(HELD);
    await expect(line('乙').locator('.tg-st')).toHaveText('暫緩');
  });

  test('on a phone, in English, the question fits', async ({ page, api, name }) => {
    await startWith(page, { vue_pages: true, lang: 'en' });
    await page.setViewportSize({ width: 360, height: 700 });
    const { c } = await tree(api, name + 'x'.repeat(60));
    await openBoard(page);
    await loaded(page, c);
    await page.evaluate(id => TTBoard.kit.moveTo(id, 'onhold', null, []), c);
    const d = page.getByRole('alertdialog', { name: 'Put the subtasks on hold too?' });
    await expect(d).toContainText('has 3 unfinished subtasks below it.');
    for (const b of await d.getByRole('button').all()) { const r = await b.boundingBox(); expect(r.x >= 0 && r.x + r.width <= 360).toBe(true); }
    await fits(page);
  });
});

test.describe('dragged on the board', () => {
  const open = (page, vue = true) => openCards(page, { vue, on: { 'POST /api/tasks/reorder': (b, s) => { s.cards.find(c => c.id === b.moved).status = b.status; return { ok: true, created: [] }; } } });

  test('the card waits for the answer, then lands', async ({ page }) => {
    const s = await open(page);
    await drag(page, item(page, '盤點交換器'), 'onhold');
    await expect(ask(page)).toContainText('「盤點交換器」底下還有 1 個沒完成的子任務。');
    await expect(col(page, 'ongoing').locator('.kb-card', { hasText: '盤點交換器' })).toBeVisible();
    await button(ask(page), '取消').click();
    await expect(col(page, 'ongoing').locator('.kb-card', { hasText: '盤點交換器' })).toBeVisible();
    expect(s.sent).toEqual([]);
    await drag(page, item(page, '盤點交換器'), 'onhold');
    await button(ask(page), '一起暫緩').click();
    await expect(col(page, 'onhold').locator('.kb-card', { hasText: '盤點交換器' })).toBeVisible();
    expect(s.sent).toEqual([['POST /api/tasks/reorder', { status: 'onhold', ids: [2], moved: 2, below: true }]]);
  });

  test('nothing open below, or another column: no question', async ({ page }) => {
    const s = await open(page);
    await drag(page, item(page, '換機櫃'), 'onhold');
    await drag(page, item(page, '盤點交換器'), 'pending');
    await expect(ask(page)).toHaveCount(0);
    expect(s.sent.map(([, b]) => [b.moved, b.status, b.below])).toEqual([[1, 'onhold', undefined], [2, 'pending', undefined]]);
  });
});

bothVersions(vue => {
  test('the version before it changes the card alone, without a question', async ({ page, api, name }) => {
    test.skip(vue, 'the tests above');
    const { c } = await tree(api, name);
    await openBoard(page);
    await loaded(page, c);
    await page.evaluate(id => TTBoard.kit.moveTo(id, 'onhold', null, []), c);
    await expect.poll(() => statusOf(api, c)).toBe('onhold');
    expect(await subsOf(api, c)).toEqual(WAS);
  });
});

// -------------------------------------------------------------------- 改狀態…
test.describe('many cards', () => {
  test.beforeEach(({ page }) => startWith(page, { vue_pages: true }));
  /** the board, these cards selected, the dialog open */
  async function pick(page, ids) {
    await openBoard(page);
    await loaded(page, ...ids);
    await page.getByRole('button', { name: /選取/ }).first().click();
    await page.evaluate(all => all.forEach(i => TTBoard.kit.toggleSelect(i, true)), ids);
    await button(page.locator('.kb-selbar'), '改狀態…').click();
    await expect(dialog(page)).toBeVisible();
    return dialog(page);
  }
  const row = (d, t) => d.locator('.kb-into-rows li', { hasText: t });

  test('on hold, with what is below', async ({ page, api, name }) => {
    const { c } = await tree(api, `${name}-甲`), b = await api.card(`${name}-乙`, { status: 'new' }), out = await api.card(`${name}-丙`), held = await api.card(`${name}-丁`, { status: 'onhold' });
    const d = await pick(page, [c, b, out, held]), sent = sentBy(page);
    await expect(d).toContainText('把 4 張卡片改狀態');
    await expect(d.locator('input[type=radio]')).toHaveCount(7);                    // not 週期工作, not 過期未結案: those come from the dates
    await expect(button(d, '改狀態')).toBeDisabled();
    await expect(d).toContainText('先選狀態');
    await d.getByRole('radio', { name: /暫緩/ }).check();
    await expect(d.getByRole('checkbox', { name: '沒完成的子任務也一起暫緩（3 個）' })).toBeChecked();
    await expect(row(d, `${name}-丁`)).toContainText('已經是這個狀態');
    await expect(row(d, `${name}-丁`).getByRole('checkbox')).toBeDisabled();
    await row(d, `${name}-丙`).getByRole('checkbox').uncheck();
    await expect(d).toContainText('會改 2 張');
    await button(d, '改成「On hold（暫緩）」').click();
    await expect(toast(page, '已把 2 張卡片改成「On hold（暫緩）」，連同 3 個子任務')).toBeVisible();
    await expect(d).toHaveCount(0);
    await expect(page.locator('.kb-selbar')).toHaveCount(0);
    expect(sent).toEqual([['POST /api/tasks/status', { ids: expect.arrayContaining([c, b]), status: 'onhold', below: true }]]);
    expect(await Promise.all([c, b, out].map(i => statusOf(api, i)))).toEqual(['onhold', 'onhold', 'ongoing']);
    expect(await subsOf(api, c)).toEqual(HELD);
    await expect(col(page, 'onhold').locator(`.kb-card[data-id="${c}"]`)).toBeAttached();
  });

  test('without them; a card that is on hold already is then left out', async ({ page, api, name }) => {
    const x = await tree(api, `${name}-甲`), y = await tree(api, `${name}-乙`);
    await api.call('PUT', `/api/tasks/${y.c}`, { status: 'onhold' });
    const d = await pick(page, [x.c, y.c]);
    await d.getByRole('radio', { name: /暫緩/ }).check();
    await expect(d).toContainText('會改 2 張');
    const below = d.getByRole('checkbox', { name: /^沒完成的子任務也一起暫緩/ });
    await expect(d).toContainText('也一起暫緩（6 個）');
    await below.uncheck();
    await expect(d).toContainText('會改 1 張');
    await expect(row(d, `${name}-乙`)).toContainText('已經是這個狀態');
    await button(d, '改成「On hold（暫緩）」').click();
    await expect(toast(page, '已把 1 張卡片改成「On hold（暫緩）」')).toBeVisible();
    expect([await subsOf(api, x.c), await subsOf(api, y.c)]).toEqual([WAS, WAS]);
  });

  test('finished: what is below closes too, a recurring one comes again', async ({ page, api, name }) => {
    const { c } = await tree(api, `${name}-甲`), again = await api.card(`${name}-乙`, { status: 'recurring', repeat: 'weekly', due_at: day(1) });
    const d = await pick(page, [c, again]);
    await d.getByRole('radio', { name: /待確認/ }).check();
    await expect(d).toContainText('狀態會再依子任務自動更新');                          // later, when a subtask changes
    await d.getByRole('radio', { name: /完成/ }).check();
    await expect(d).toContainText('底下 3 個沒結案的子任務會一起改成「Complete（完成）」。');
    await expect(d).toContainText('其中 1 張是週期工作，完成後會自動排入下一次。');
    await button(d, '改成「Complete（完成）」').click();
    await expect(toast(page, '已把 2 張卡片改成「Complete（完成）」，連同 3 個子任務；已排入 1 張週期工作的下一次')).toBeVisible();
    expect(await subsOf(api, c)).toEqual(['complete', 'complete', 'complete', 'complete']);
  });

  test('a card changed by somebody meanwhile is named', async ({ page, api, name }) => {
    const a = await api.card(`${name}-甲`), b = await api.card(`${name}-乙`);
    await page.route(/\/api\/(sync\/wait|system\/live)\b/, () => {});
    const d = await pick(page, [a, b]);
    await d.getByRole('radio', { name: /暫緩/ }).check();
    await api.call('DELETE', `/api/tasks/${b}`);
    await button(d, '改成「On hold（暫緩）」').click();
    await expect(d).toContainText('已把 1 張卡片改成「On hold（暫緩）」');
    await expect(d).toContainText('1 張沒有改：');
    await expect(d.locator('.kb-into-left')).toHaveText(`${name}-乙已經不在看板上`);
    await expect(button(d, '完成')).toBeFocused();
    await button(d, '完成').click();
    await expect(page.locator('.kb-selbar')).toHaveCount(0);
  });

  test('refused: the dialog stays, with what was chosen', async ({ page, api, name }) => {
    const a = await api.card(name), d = await pick(page, [a]);
    await page.route('**/api/tasks/status', r => r.fulfill({ status: 500, json: { detail: '壞了' } }), { times: 1 });
    await d.getByRole('radio', { name: /待確認/ }).check();
    await button(d, '改成「Pending（待確認）」').click();
    await expect(toast(page, '壞了')).toBeVisible();
    await expect(d.getByRole('radio', { name: /待確認/ })).toBeChecked();
    await button(d, '改成「Pending（待確認）」').click();
    await expect(d).toHaveCount(0);
    expect(await statusOf(api, a)).toBe('pending');
  });

  for (const lang of ['zh', 'en']) {
    test(`the last cards scroll clear of the bar (${lang})`, async ({ page }) => {
      await openCards(page, { vue: true, lang });
      await page.getByRole('button', { name: lang === 'en' ? /Select/ : /選取/ }).first().click();
      const [room, bar] = await page.evaluate(() => [parseFloat(getComputedStyle(document.querySelector('.view')).paddingBottom), innerHeight - document.querySelector('.kb-selbar').getBoundingClientRect().top]);
      expect(room).toBeGreaterThanOrEqual(bar);
    });
  }

  test('a card one may only read is left out', async ({ page }) => {
    const s = await openCards(page, { vue: true, cards: [...CARDS, card(9, '很多層', 'new', { subtasks: subtasks([sub(91, 'a', 'new', null)], { below: [sub(92, 'b', 'ongoing', null)] }) })],
      on: { 'POST /api/tasks/status': b => ({ changed: b.ids, skipped: [], subtasks: 2, created: [] }) } });
    await page.getByRole('button', { name: /選取/ }).first().click();
    await page.evaluate(() => [3, 9].forEach(i => TTBoard.kit.toggleSelect(i, true)));
    await button(page.locator('.kb-selbar'), '改狀態…').click();
    const d = dialog(page);
    await expect(row(d, '寫月報')).toContainText('你只能檢視，不能修改');
    await d.getByRole('radio', { name: /暫緩/ }).check();
    await expect(d).toContainText('也一起暫緩（2 個）');                                // the levels below count too
    await button(d, '改成「On hold（暫緩）」').click();
    await expect(toast(page, '連同 2 個子任務')).toBeVisible();
    expect(s.sent).toEqual([['POST /api/tasks/status', { ids: [9], status: 'onhold', below: true }]]);
  });

  for (const [lang, title, word] of [['zh', '改狀態', '改狀態…'], ['en', 'Change status', 'Status…']]) {
    test(`on a phone (${lang})`, async ({ page, api, name }) => {
      await startWith(page, { vue_pages: true, lang });
      await page.setViewportSize({ width: 360, height: 700 });
      const { c } = await tree(api, name + 'x'.repeat(70));
      await openBoard(page);
      await loaded(page, c);
      await page.locator('.board-tools, .board-head, main').first().getByRole('button', { name: lang === 'en' ? /Select/ : /選取/ }).first().click();
      await page.evaluate(i => TTBoard.kit.toggleSelect(i, true), c);
      await page.locator('.kb-selbar').getByRole('button', { name: word, exact: true }).click();
      const d = page.getByRole('dialog', { name: title });
      await d.getByRole('radio', { name: lang === 'en' ? /On hold/ : /暫緩/ }).check();
      const wide = await d.evaluate(x => [...x.querySelectorAll('*')].filter(e => { const r = e.getBoundingClientRect(); return r.width && r.right > innerWidth + 1; }).length);
      expect(wide).toBe(0);
      const go = d.locator('.modal-foot .btn-primary, .btn-primary').last();
      await expect(go).toBeInViewport();
      await page.keyboard.press('Escape');
      await expect(d).toHaveCount(0);
      await expect(page.locator('.kb-selbar')).toBeVisible();                            // still selecting
    });
  }
});
