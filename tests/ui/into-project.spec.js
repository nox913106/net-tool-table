/* 整批歸屬: many cards into a project at once (from a tag, from a selection), taking it back, the filter by project, a new card of the
   project, and the project at the top of the editor. Made with Vue only: the version before it changes the project of one card in 類型. */
const { test, expect, openBoard, openEditor, startWith, sentBy, fits, nextSave } = require('./app.js');

test.beforeEach(({ page }) => startWith(page, { vue_pages: true }));

const dialog = page => page.getByRole('dialog', { name: '歸到專案' });
const button = (at, name) => at.getByRole('button', { name, exact: true });
const card = (page, title) => page.locator('.kb .kb-card', { has: page.locator('.kb-card-title', { hasText: title }) });
const row = (d, title) => d.locator('.kb-into-rows li', { hasText: title });
const projectOf = async (api, ids) => { const all = new Map((await api.call('GET', '/api/tasks')).map(t => [t.id, t.project_id])); return ids.map(i => all.get(i)); };

/** Three cards with a tag of their own (the last one in another project), one without it, two projects. */
async function work(api, name) {
  const tag = `t${name.slice(-9)}`;
  const p = await api.card(`${name}-甲專案`, { kind: 'project' }), q = await api.card(`${name}-乙專案`, { kind: 'project' });
  const a = await api.card(`${name}-一`, { tags: [tag] }), b = await api.card(`${name}-二`, { tags: [tag], status: 'complete' }), c = await api.card(`${name}-三`, { tags: [tag], project_id: q });
  return { tag, p, q, a, b, c, other: await api.card(`${name}-四`) };
}
async function byTag(page, w, name) {
  await openBoard(page);
  await card(page, `${name}-一`).locator('.kb-tag').click();
  await button(page.locator('.kb-tagbar'), '歸到專案…').click();
  await expect(dialog(page)).toBeVisible();
  return dialog(page);
}

test('from a tag: every card that has it, and back with one press', async ({ page, api, name }) => {
  const w = await work(api, name), d = await byTag(page, w, name), sent = sentBy(page), ids = [w.a, w.b, w.c];
  await expect(d).toContainText(`把標籤 #${w.tag} 的卡片歸到專案`);
  await expect(d.locator('.kb-into-rows li')).toHaveCount(3);
  await expect(button(d, '歸到專案')).toBeDisabled();                            // to where?
  await d.getByLabel(`${name}-甲專案`).check();
  await expect(d).toContainText('會移動 3 張，其中 1 張會離開原本的專案');
  await expect(row(d, `${name}-三`)).toContainText(`目前在「${name}-乙專案」`);
  await button(d, '歸到專案').click();
  await expect(d).toContainText(`已把 3 張卡片歸到「${name}-甲專案」`);
  await expect(button(d, '完成')).toBeFocused();
  expect(await projectOf(api, [...ids, w.other])).toEqual([w.p, w.p, w.p, null]);
  await expect(card(page, `${name}-一`)).toContainText(`↳ ${name}-甲專案`);      // the board behind it has it
  expect(sent.filter(([u]) => u !== 'POST /api/tasks/projects/assign')).toEqual([]);      // one question for all of them
  await api.call('PUT', `/api/tasks/${w.b}`, { project_id: w.q });               // somebody moves one on meanwhile: it stays there
  await button(d, '復原').click();
  await expect(d).toContainText('已復原：2 張卡片');
  await expect(d.locator('.kb-into-left')).toContainText(`${name}-二別人剛改過所屬專案`);
  expect(await projectOf(api, ids)).toEqual([null, w.q, w.q]);
  await button(d, '完成').click();
  await expect(d).toHaveCount(0);
});

test('a project made on the way has the name of the tag; one that has that name already is chosen', async ({ page, api, name }) => {
  const w = await work(api, name);
  let d = await byTag(page, w, name);
  await d.getByLabel('＋ 建立新專案').check();
  await expect(d.getByLabel('新專案的名稱')).toBeFocused();
  await expect(d.getByLabel('新專案的名稱')).toHaveValue(w.tag);
  await row(d, `${name}-二`).getByRole('checkbox').uncheck();
  await expect(d).toContainText('會移動 2 張');
  await button(d, '建立並歸到專案').click();
  await expect(d).toContainText(`已把 2 張卡片歸到「${w.tag}」`);
  const made = (await api.call('GET', '/api/tasks')).filter(t => t.title === w.tag);
  expect(made.map(t => t.kind)).toEqual(['project']);
  expect(await projectOf(api, [w.a, w.b, w.c])).toEqual([made[0].id, null, made[0].id]);
  await button(d, '完成').click();
  await button(page.locator('.kb-tagbar'), '歸到專案…').click();
  d = dialog(page);
  await expect(d.getByLabel(w.tag, { exact: false }).first()).toBeChecked();
  await expect(row(d, `${name}-一`)).toContainText('已經在這裡');
  await expect(d).toContainText('會移動 1 張');
});

test('an answer that says no, or none: what was chosen stays, and the project is not made twice', async ({ page, api, name }) => {
  const w = await work(api, name), d = await byTag(page, w, name);
  await d.getByLabel('＋ 建立新專案').check();
  await d.getByLabel('新專案的名稱').fill(`${name}-丙專案`);
  await nextSave(page, { status: 500, json: { detail: '暫時不行' } }, '**/api/tasks/projects/assign');
  await button(d, '建立並歸到專案').click();
  await expect(page.locator('.toast.error')).toContainText('暫時不行');
  await expect(d.getByLabel(`${name}-丙專案`)).toBeChecked();
  await button(d, '歸到專案').click();
  await expect(d).toContainText(`已把 3 張卡片歸到「${name}-丙專案」`);
  expect((await api.call('GET', '/api/tasks')).filter(t => t.title === `${name}-丙專案`)).toHaveLength(1);
});

test('from a selection: into a project, then out of it', async ({ page, api, name }) => {
  const w = await work(api, name), bar = page.getByRole('toolbar', { name: '已選取的卡片' });
  await openBoard(page);
  const pick = async titles => { await button(page, '選取／匯出').click(); for (const t of titles) await card(page, t).locator('.kb-select input').check(); await button(bar, '歸到專案…').click(); };
  await button(page, '選取／匯出').click();
  await button(bar, '歸到專案…').click();
  await expect(page.locator('.toast.error')).toHaveText('先勾選卡片');
  await button(bar, '結束選取').click();
  await pick([`${name}-一`, `${name}-四`, `${name}-乙專案`]);
  const d = dialog(page);
  await expect(d).toContainText('把 3 張卡片歸到專案');
  await expect(row(d, `${name}-乙專案`).getByRole('checkbox')).toBeDisabled();   // a project belongs to none
  await d.getByLabel(`${name}-甲專案`).check();
  await button(d, '歸到專案').click();
  await button(d, '完成').click();
  await expect(bar).toHaveCount(0);                                              // done with the selection
  expect(await projectOf(api, [w.a, w.other, w.q])).toEqual([w.p, w.p, null]);
  await pick([`${name}-一`]);
  await d.getByLabel('移出專案（不歸屬任何專案）').check();
  await button(d, '移出專案').click();
  await expect(d).toContainText('已把 1 張卡片移出專案');
  expect(await projectOf(api, [w.a, w.other])).toEqual([null, w.p]);
  await page.keyboard.press('Escape');
  await expect(d).toHaveCount(0);
});

test.describe('somebody who may not change every card', () => {
  test.use({ who: 'amy' });
  test('a card one may only read stays, and says so', async ({ page, api, boss, name }) => {
    const p = await api.card(`${name}-專案`, { kind: 'project' }), own = await api.card(`${name}-自己`);
    const read = await boss.card(`${name}-別人`);
    await boss.sub(read, '一項', { assignee: 'amy' });
    await openBoard(page);
    await button(page, '選取／匯出').click();
    for (const t of ['自己', '別人']) await card(page, `${name}-${t}`).locator('.kb-select input').check();
    await button(page.getByRole('toolbar', { name: '已選取的卡片' }), '歸到專案…').click();
    const d = dialog(page);
    await expect(row(d, `${name}-別人`)).toContainText('你只能檢視，不能修改');
    await d.getByLabel(`${name}-專案`).check();
    await button(d, '歸到專案').click();
    await expect(d).toContainText('已把 1 張卡片歸到');
    expect(await projectOf(boss, [own, read])).toEqual([p, null]);
  });
});

test('the board shows one project, or the cards of none; a card added there belongs to it', async ({ page, api, name }) => {
  const w = await work(api, name), which = page.getByLabel('專案', { exact: true }), kept = {};
  page.on('request', q => { if (q.method() === 'PUT' && q.url().endsWith('/api/profile')) Object.assign(kept, q.postDataJSON().values); });
  await api.call('PUT', `/api/tasks/${w.a}`, { project_id: w.p });
  await openBoard(page);
  await which.selectOption(String(w.p));
  await expect(page.locator('.kb .kb-card')).toHaveCount(2);                     // the project and its card
  await expect(card(page, `${name}-一`)).toBeVisible();
  await page.locator('.kb-col[data-status="ongoing"] .kb-add').click();
  await page.keyboard.type(`${name}-新`);
  await page.keyboard.press('Enter');
  await expect(card(page, `${name}-新`)).toBeVisible();
  expect((await api.call('GET', '/api/tasks')).find(t => t.title === `${name}-新`).project_id).toBe(w.p);
  await page.keyboard.press('Escape');
  await page.locator('.board-tools').getByRole('button', { name: '新增卡片' }).click();
  const ed = page.getByRole('dialog', { name: '新增卡片' });
  await expect(ed.locator('.kb-ed-proj')).toHaveText(`歸屬專案：${name}-甲專案`);
  await page.keyboard.press('Escape');
  await expect(ed).toHaveCount(0);
  const { uid } = (await api.call('GET', '/api/tasks')).find(t => t.id === w.p);
  await expect.poll(() => kept['board-project']).toBe(uid);                       // not its id: that is another one in a standalone copy
  await startWith(page, { vue_pages: true, prefs: { 'board-project': uid } });
  await page.reload();
  await expect(which).toHaveValue(String(w.p));                                  // kept for the account
  await expect(card(page, `${name}-四`)).toHaveCount(0);
  await which.selectOption('none');
  await expect(card(page, `${name}-四`)).toBeVisible();
  await expect(card(page, `${name}-一`)).toHaveCount(0);
  await expect(card(page, `${name}-甲專案`)).toHaveCount(0);
  await which.selectOption('all');
  await expect(card(page, `${name}-甲專案`)).toBeVisible();
});

test('a project that is gone does not leave the board empty', async ({ page, api, name }) => {
  await work(api, name);
  await startWith(page, { vue_pages: true, prefs: { 'board-project': 'gone' } });
  await openBoard(page);
  await expect(card(page, `${name}-四`)).toBeVisible();
  await expect(page.getByLabel('專案', { exact: true })).toHaveValue('all');
});

test('新增卡片 on the project page: it belongs to the project', async ({ page, api, name }) => {
  const p = await api.card(`${name}-專案`, { kind: 'project' });
  await page.goto(`/#/project/${p}`);
  await button(page.locator('.pj-actions'), '新增卡片').click();
  const ed = page.getByRole('dialog', { name: '新增卡片' });
  await expect(ed.locator('.kb-ed-proj')).toHaveText(`歸屬專案：${name}-專案`);
  await ed.getByLabel('標題').fill(`${name}-工作`);
  await ed.getByLabel('標題').press('Enter');
  await expect(page.getByRole('dialog', { name: '編輯卡片' })).toBeVisible();
  expect((await api.call('GET', '/api/tasks')).find(t => t.title === `${name}-工作`).project_id).toBe(p);
  await page.keyboard.press('Escape');
  await button(page.locator('.pj-tabs'), '清單').or(page.getByRole('tab', { name: '清單' })).first().click();
  await expect(page.locator('.pj-pane')).toContainText(`${name}-工作`);
});

test('the project at the top of the editor: chosen, taken away, refused, and none for a project', async ({ page, api, name }) => {
  const p = await api.card(`${name}-專案`, { kind: 'project' }), c = await api.card(`${name}-卡`);
  const ed = await openEditor(page, `${name}-卡`), chip = ed.locator('.kb-ed-proj'), menu = page.getByRole('menu', { name: '歸屬專案' });
  const sent = sentBy(page);
  await expect(chip).toHaveText('歸屬專案：無');
  await chip.click();
  await menu.getByRole('menuitemradio', { name: `${name}-專案` }).click();
  await expect(chip).toHaveText(`歸屬專案：${name}-專案`);
  await expect(chip).toBeFocused();
  await expect.poll(async () => (await api.get(c)).project_id).toBe(p);
  expect(sent.map(([, b]) => b)).toEqual([{ project_id: p, if_match: { project_id: null } }]);
  await nextSave(page, { status: 400, json: { detail: '不能這樣' } });
  await chip.click();
  await menu.getByRole('menuitemradio', { name: '不歸屬任何專案' }).click();
  await expect(ed.locator('.kb-ed-head')).toContainText('不能這樣');
  await expect(chip).toHaveText(`歸屬專案：${name}-專案`);
  await chip.click();
  await menu.getByRole('menuitemradio', { name: '不歸屬任何專案' }).click();
  await expect.poll(async () => (await api.get(c)).project_id).toBe(null);
  await ed.locator('.kb-ed-prop', { hasText: '類型' }).locator('.kb-ed-pv').click();
  await button(ed.getByRole('group', { name: '卡片類型' }), '專案').click();
  await expect(chip).toHaveCount(0);
});

for (const [size, viewport] of [['a phone', { width: 390, height: 780 }], ['a small window', { width: 1024, height: 700 }]]) {
  test(`${size}: many projects and cards, long names: everything can be reached`, async ({ page, api, name }) => {
    await page.setViewportSize(viewport);
    const tag = `t${name.slice(-9)}`, long = '很長的名稱'.repeat(12);
    for (let i = 0; i < 9; i++) await api.card(`${name}-${i}${i ? '' : long}`, { kind: 'project' });
    for (let i = 0; i < 14; i++) await api.card(`${name}-卡${i}${i ? '' : long}`, { tags: [tag] });
    await openBoard(page);
    await card(page, `${name}-卡1`).first().locator('.kb-tag').click();
    await button(page.locator('.kb-tagbar'), '歸到專案…').click();
    const d = dialog(page);
    await d.getByLabel('找專案').fill(`${name}-7`);
    await d.getByLabel(`${name}-7`).check();
    await expect(d.locator('.kb-into-p')).toHaveCount(3);                        // it, a new one, none
    await fits(page);
    const box = await d.boundingBox();
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
    await expect(button(d, '歸到專案')).toBeInViewport({ ratio: 1 });
    expect(await d.evaluate(x => [...x.querySelectorAll('.modal-body, .kb-into-list, .kb-into-rows')].filter(y => y.scrollWidth > y.clientWidth + 1).map(y => y.className))).toEqual([]);
    await button(d, '歸到專案').click();
    await expect(d).toContainText('已把 14 張卡片歸到');
  });
}
