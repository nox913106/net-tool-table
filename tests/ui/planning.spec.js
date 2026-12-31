/* 規劃中 (Planning): a status of its own before 新建. A card that is there already gets it wherever a status is chosen, and is in the weekly review's 規劃中 at once.
   The question about its subtasks (AskAlong.vue) is the one of 暫緩, in other words: onhold.spec.js has the rest of it. */
const { test, expect, day, openBoard, openEditor, openWindow, startWith, sentBy, fits, bothVersions } = require('./app.js');
const { CARDS, card, openCards } = require('./cards');

const ask = page => page.getByRole('alertdialog', { name: '子任務要一起改成規劃中嗎？' });
const button = (at, name) => at.getByRole('button', { name, exact: true });
const col = (page, k) => page.locator(`.kb-col[data-status="${k}"]`);
const statusOf = async (api, id) => (await api.call('GET', '/api/tasks')).find(t => t.id === id).status;
const subsOf = async (api, id) => Object.values(await api.subs(id)).map(s => s.status);            // in the order they were made
const loaded = (page, id) => page.waitForFunction(i => window.TTBoard?.kit.STATUSES.some(s => TTBoard.kit.byStatus(s.key).some(t => t.id === i)), id);
const option = page => page.locator('.kb-menu').getByRole('menuitemradio', { name: '規劃中' });
/** 甲 in work, 乙 finished */
async function made(api, name, f = {}) {
  const c = await api.card(name, f), a = await api.sub(c, '甲', { status: 'ongoing' });
  await api.sub(c, '乙', { status: 'complete' });
  return { c, a };
}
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
};

test.describe('a card that is there already', () => {
  test.beforeEach(({ page }) => startWith(page, { vue_pages: true }));

  test('dragged to the column before 新建, with its subtasks; it is in the weekly review at once', async ({ page, api, name }) => {
    await page.setViewportSize({ width: 1700, height: 900 });
    const { c } = await made(api, name);
    await openBoard(page);
    await loaded(page, c);
    const keys = await page.locator('.kb-col').evaluateAll(l => l.map(x => x.dataset.status));
    expect(keys.indexOf('planning')).toBe(keys.indexOf('new') - 1);
    await drag(page, page.locator(`.kb-card[data-id="${c}"]`), 'planning');
    await expect(ask(page)).toContainText(`「${name}」底下還有 1 個沒完成的子任務。`);
    await button(ask(page), '一起改成規劃中').click();
    await expect(col(page, 'planning').locator(`.kb-card[data-id="${c}"]`)).toBeVisible();
    await expect.poll(() => subsOf(api, c)).toEqual(['planning', 'complete']);
    expect(await statusOf(api, c)).toBe('planning');
    await page.goto('/#/weekly');
    await expect(page.locator('.wk-sec', { hasText: '規劃中' })).toContainText('狀態是「規劃中」的項目');
    for (const x of await page.locator('.wk-main .wk-fold[aria-expanded="false"]').all()) await x.click();              // several are one line until it is opened
    await expect(page.locator('.wk-main .wk-row:not(.wk-fold)', { hasText: name })).toContainText('規劃中');       // the line of several names them too
    expect(await page.locator('.wk-main').evaluate((m, t) => {                      // under that heading, and under no other
      let head = ''; const under = [];
      for (const x of m.querySelectorAll('.wk-sec, .wk-row')) { if (x.matches('.wk-sec')) head = x.textContent.slice(0, 3); else if (x.textContent.includes(t)) under.push(head); }
      return [...new Set(under)];
    }, name)).toEqual(['規劃中']);
  });

  test('the editor and the task window', async ({ page, api, name }) => {
    const { c, a } = await made(api, name), ed = await openEditor(page, name), now = ed.locator('.kb-ed-st');
    await now.click();
    await option(page).click();
    await button(ask(page), '只改這張卡片').click();
    await expect.poll(() => statusOf(api, c)).toBe('planning');
    await expect(now).toContainText('規劃中');
    expect(await subsOf(api, c)).toEqual(['ongoing', 'complete']);
    await now.click();
    await option(page).click();
    await expect(ask(page)).toContainText(`「${name}」已經是規劃中，底下還有 1 個沒完成的子任務不是規劃中。`);
    await button(ask(page), '一起改成規劃中').click();
    await expect(ed.locator(`.kb-ed-trow[data-id="${a}"]`)).toContainText('規劃中');
    await api.call('PUT', `/api/tasks/${c}/comments/${a}/task`, { status: 'pending' });
    const win = await openWindow(page, c, a);
    await win.locator('[data-k="st"]').click();
    await option(page).click();
    await expect.poll(() => subsOf(api, c)).toEqual(['planning', 'complete']);
  });

  test('in the toggle list, and several at once', async ({ page, api, name }) => {
    await startWith(page, { vue_pages: true, prefs: { 'board-layout': 'list' } });
    const one = await api.card(`${name}-一`), two = await api.card(`${name}-二`);
    await page.goto('/#/board');
    const line = t => page.locator('.tg-row[data-row]', { has: page.getByRole('button', { name: t, exact: true }) });
    await line(`${name}-一`).locator('.tg-st').click();
    await page.getByRole('menuitemradio', { name: '規劃中', exact: true }).click();
    await expect.poll(() => statusOf(api, one)).toBe('planning');
    await page.getByRole('button', { name: '選取／匯出' }).click();
    await line(`${name}-二`).getByRole('checkbox').check();
    await page.locator('.kb-selbar').getByRole('button', { name: '改狀態…' }).click();
    const d = page.getByRole('dialog', { name: '改狀態' });
    await d.getByRole('radio', { name: /規劃中/ }).check();
    await button(d, '改成「Planning（規劃中）」').click();
    await expect(page.locator('.toast', { hasText: '已把 1 張卡片改成「Planning（規劃中）」' })).toBeVisible();
    expect(await statusOf(api, two)).toBe('planning');
  });

  test('in a project’s board', async ({ page, api, name }) => {
    await page.setViewportSize({ width: 1700, height: 900 });
    const p = await api.card(`${name} 專案`, { kind: 'project' }), a = await api.sub(p, '甲', { status: 'ongoing' });
    await page.goto(`/#/project/${p}`);
    await page.getByRole('tab', { name: '專案看板' }).click();
    await drag(page, page.locator('.pj-kb .kb-card', { hasText: '甲' }), 'planning');
    await expect(col(page, 'planning').locator('.kb-card', { hasText: '甲' })).toBeVisible();
    expect((await api.subs(p))[a].status).toBe('planning');
  });

  test('on a phone, in English, the question fits', async ({ page, api, name }) => {
    await startWith(page, { vue_pages: true, lang: 'en' });
    await page.setViewportSize({ width: 360, height: 700 });
    const { c } = await made(api, name + 'x'.repeat(60));
    await openBoard(page);
    await loaded(page, c);
    await page.evaluate(id => TTBoard.kit.moveTo(id, 'planning', null, []), c);
    const d = page.getByRole('alertdialog', { name: 'Set the subtasks to Planning too?' });
    await expect(d).toBeVisible();
    for (const b of await d.getByRole('button').all()) { const r = await b.boundingBox(); expect(r.x >= 0 && r.x + r.width <= 360).toBe(true); }
    await fits(page);
  });
});

bothVersions(vue => {
  test('a column of its own; a card is added to it', async ({ page }) => {
    const s = await openCards(page, { vue, cards: [...CARDS, card(70, '評估監控', 'planning', { due_at: day(40) })] });
    await expect(col(page, 'planning').locator('.kb-name')).toContainText('規劃中');
    await expect(col(page, 'planning').locator('.kb-card-title')).toHaveText(['評估監控']);
    await col(page, 'planning').locator('.kb-add').click();
    await page.keyboard.type('備援線路');
    await page.keyboard.press('Enter');
    await expect.poll(() => s.sent.map(x => [x[0], x[1]?.title, x[1]?.status])).toEqual([['POST /api/tasks', '備援線路', 'planning']]);
    await expect(col(page, 'planning').locator('.kb-card-title')).toHaveText(['評估監控', '備援線路']);
  });
});

test('nothing below, or finished only: no question', async ({ page, api, name }) => {
  await startWith(page, { vue_pages: true });
  const c = await api.card(name), ed = await openEditor(page, name), sent = sentBy(page);
  await ed.locator('.kb-ed-st').click();
  await option(page).click();
  await expect.poll(() => statusOf(api, c)).toBe('planning');
  expect(sent).toHaveLength(1);
});
