/* The board page: the period tool and its report, repeating cards, files, the bell, selection, people lanes, search. */
const { test, expect, day, openBoard, openEditor } = require('./app');

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAAFUlEQVR42mNk+M9Qz0AEYBxVSF+FAAhKDveksOjmAAAAAElFTkSuQmCC', 'base64');
const card = (page, title) => page.locator('.kb-card', { hasText: title });

test('period: only what falls in it, one item left out of the report, then cleared', async ({ page, api, name }) => {
  const a = await api.card(`${name}-甲`, { due_at: day(400) });
  await api.sub(a, '會匯出的', { due_at: day(401) });
  const skip = await api.sub(a, `${name}-不匯出`, { due_at: day(402) });
  await api.card(`${name}-乙`, { due_at: day(500) });
  await openBoard(page);
  await page.locator('.kb-rg-btn').click();
  const pop = page.getByRole('dialog', { name: '時段搜尋' });
  await pop.getByLabel('從（開始日期）').fill(day(399));
  await pop.getByLabel('到（結束日期）').fill(day(410));
  await pop.getByRole('button', { name: '完成' }).click();
  await expect(card(page, `${name}-甲`)).toBeVisible();
  await expect(card(page, `${name}-乙`)).toHaveCount(0);
  const row = page.locator('.kb-rg-li', { hasText: `${name}-不匯出` });
  await row.locator('input').uncheck();
  await expect(row).toHaveClass(/is-out/);
  const asked = page.waitForRequest('**/api/tasks/export'), file = page.waitForEvent('download');
  await page.locator('.kb-rg-panel .kb-rg-exp').click();
  const body = (await asked).postDataJSON();
  expect(body.ids).toContain(a);
  expect(JSON.stringify(body.exclude)).toContain(String(skip));
  expect(require('fs').readFileSync(await (await file).path()).subarray(0, 2).toString()).toBe('PK');          // a real .xlsx
  await page.getByRole('button', { name: '清除時段' }).first().click();
  await expect(card(page, `${name}-乙`)).toBeVisible();
});

// reminders open by themselves, for the people of the card: as somebody else, so they stay out of the other tests
test.describe('reminders', () => {
  test.use({ who: 'ben' });
  test('a repeating card that is due asks, and closing it makes the next one', async ({ page, api, name }) => {
    await api.card(name, { status: 'recurring', due_at: day(-1), repeat: 'weekly' });
    await openBoard(page);
    await page.getByRole('alertdialog', { name: '週期工作到期' }).getByRole('button', { name: '結案並排下一次' }).click();
    const mine = async () => (await api.call('GET', '/api/tasks')).filter(t => t.title === name).map(t => [t.status, t.due_at.slice(0, 10)]).sort();
    await expect.poll(mine).toEqual([['complete', day(-1)], ['recurring', day(6)]]);
  });
});

test('files: a picture opens in the viewer, a document is listed', async ({ page, api, name }) => {
  const c = await api.card(name);
  const ed = await openEditor(page, name);
  await ed.getByRole('tab', { name: /附件/ }).click();
  const chooser = page.waitForEvent('filechooser');
  await ed.getByRole('button', { name: '選擇檔案' }).click();
  await (await chooser).setFiles([{ name: 'shot.png', mimeType: 'image/png', buffer: PNG }, { name: 'plan.txt', mimeType: 'text/plain', buffer: Buffer.from('plan') }]);
  await expect.poll(async () => { const t = await api.get(c); return [t.images.length, t.files.length]; }).toEqual([1, 1]);
  await expect(ed.getByText('plan.txt')).toBeVisible();
  await ed.getByRole('button', { name: 'shot.png' }).click();
  await expect(page.locator('.kb-viewer-img')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.kb-viewer')).toHaveCount(0);
  await expect(ed).toBeVisible();
});

test('the bell lists a card due today and opens it', async ({ page, api, name }) => {
  await api.card(name, { due_at: day(0) });
  await openBoard(page);
  await page.locator('button:has(.bell-badge)').first().click();
  await page.getByRole('dialog', { name: '待辦提醒' }).locator('.bell-item', { hasText: name }).click();
  await expect(page.getByRole('dialog', { name: '編輯卡片' })).toContainText(name);
});

test('selected cards are exported, Escape ends the selection', async ({ page, api, name }) => {
  const c = await api.card(name);
  await openBoard(page);
  await page.evaluate(() => TTBoard.setSelecting(true));
  await card(page, name).locator('.kb-select input').check();
  await expect(page.locator('.kb-selbar-count')).toContainText('1');
  await page.locator('.kb-selbar').getByRole('button', { name: /匯出報告/ }).click();
  const asked = page.waitForRequest('**/api/tasks/export'), file = page.waitForEvent('download');
  await page.getByRole('dialog', { name: '匯出' }).getByRole('button', { name: '匯出' }).click();
  expect((await asked).postDataJSON().ids).toEqual([c]);
  await file;
  await page.keyboard.press('Escape');
  await expect(page.locator('.kb-selbar')).toHaveCount(0);
});

test('a card dragged to another column keeps its new status', async ({ page, api, name }) => {
  const c = await api.card(name);
  // only this card, and no news from elsewhere: the tests that run beside this one move cards on the same board, also between looking where the card is and pressing
  await page.route(u => u.pathname === '/api/tasks', async r => { if (r.request().method() !== 'GET') return r.fallback(); const x = await r.fetch(); return r.fulfill({ response: x, json: (await x.json()).filter(t => t.title === name) }); });
  await openBoard(page);
  await page.evaluate(() => { TTBoard.refresh = () => {}; });
  const mid = async x => {
    let b = null;
    await expect.poll(async () => { b = await x.boundingBox(); return !!b; }).toBe(true);     // none while the board draws itself again
    return [b.x + b.width / 2, Math.max(b.y + Math.min(b.height / 2, 60), 200)];
  };
  await card(page, name).evaluate(x => x.scrollIntoView({ block: 'center' }));
  await page.mouse.move(...await mid(card(page, name)));
  await page.mouse.down();
  await page.mouse.move(...await mid(page.locator('.kb-col[data-status="pending"]')), { steps: 12 });
  await page.mouse.move(...await mid(page.locator('.kb-col[data-status="pending"]')), { steps: 4 });     // an empty column unfolds under the card
  await page.mouse.up();
  await expect.poll(async () => (await api.get(c)).status).toBe('pending');
  await expect(page.locator('.kb-col[data-status="pending"] .kb-card', { hasText: name })).toBeVisible();
});

test('search finds a card by its description', async ({ page, api, name }) => {
  await api.card(`${name}-標題`, { description: `<p>${name}-內文</p>` });
  await openBoard(page);
  const hits = await page.evaluate(async q => (await TTBoard.searchCards(q)).map(r => TTBoard.cardHit(r).textContent), `${name}-內文`);
  expect(hits).toHaveLength(1);
  expect(hits[0]).toContain(`${name}-標題`);
});
