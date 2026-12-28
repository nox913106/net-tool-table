/* The card editor as a whole: a new card, title, status, 卡住, tabs, what happens when a save is refused, closing.
   Every field saves by itself. Its fields: editor-fields.spec.js; its subtasks: editor-subtasks.spec.js; its other tabs: comments.spec.js, editor-files.spec.js. */
const { test, expect, day, openBoard, openEditor, fits, startWith, bothVersions, rightVersion, sentBy, nextSave, chineseInput } = require('./app');

const titleIn = ed => ed.getByRole('textbox', { name: '標題' });
const status = ed => ed.locator('.kb-ed-status');
const row = (ed, label) => ed.locator('.kb-ed-prop', { has: ed.page().locator('.kb-ed-pl > span', { hasText: new RegExp(`^${label}$`) }) });
const ask = page => page.getByRole('alertdialog');
const pick = (page, name) => page.locator('.kb-menu').getByRole('menuitemradio', { name }).or(page.locator('.kb-menu').getByRole('menuitem', { name })).first().click();
const newCard = async page => {
  await openBoard(page);
  await page.locator('.page-head').getByRole('button', { name: '新增卡片' }).click();
  const ed = page.getByRole('dialog', { name: '新增卡片' });
  await expect(ed).toBeVisible();
  await rightVersion(page);
  return ed;
};

bothVersions(vue => {
  test('a new card is made on the board and is still there after a reload', async ({ page, name }) => {
    const ed = await newCard(page);
    await expect(titleIn(ed)).toBeFocused();
    await titleIn(ed).fill(name);
    await titleIn(ed).press('Enter');
    await expect(page.locator('.kb-card', { hasText: name })).toHaveCount(1);
    await page.reload();
    await expect(page.locator('.kb-card', { hasText: name })).toHaveCount(1);
  });

  test('a new card: what was filled in is stored with 建立, and the same window goes on, saving by itself', async ({ page, api, name }) => {
    const ed = await newCard(page);
    await expect(status(ed)).toHaveText('按「建立」後，每個欄位改了就存');
    await expect(ed.getByRole('tab', { name: /留言/ })).toBeDisabled();
    await expect(ed.locator('.kb-ed-right')).toContainText('建立卡片後可以新增子任務');
    const sent = sentBy(page);
    await titleIn(ed).fill(name);
    await ed.locator('.kb-ed-st').click();
    await pick(page, /進行中/);
    await ed.getByText('點一下加上說明').click();
    await expect(ed.locator('.kb-ed-sec .ProseMirror')).toBeFocused();
    await page.keyboard.type('兩座機櫃');
    await row(ed, '期間').locator('.kb-ed-pv').click();                       // leaves the description
    await ed.getByLabel('到期日').fill(day(5));
    await ed.getByLabel('到期日').press('Enter');
    await row(ed, '標籤').locator('.kb-ed-pv').click();
    await expect(row(ed, '提醒')).toContainText('1 天前');                    // it has a date to count from now
    await ed.locator('.kb-tag-input').fill('機房');
    await ed.locator('.kb-tag-input').press('Enter');
    await ed.getByRole('tab', { name: /附件/ }).click();
    const chooser = page.waitForEvent('filechooser');
    await ed.getByRole('button', { name: '選擇檔案' }).click();
    await (await chooser).setFiles([{ name: 'plan.txt', mimeType: 'text/plain', buffer: Buffer.from('plan') }]);
    await expect(ed.getByRole('tab', { name: /附件/ })).toContainText('1');
    expect(sent).toEqual([]);                                                 // nothing before 建立
    const made = page.waitForRequest(q => q.method() === 'POST' && /\/api\/tasks$/.test(q.url()));
    await ed.getByRole('button', { name: '建立' }).click();
    expect((await made).postDataJSON()).toEqual({ title: name, description: '兩座機櫃', status: 'ongoing', priority: 'normal', start_at: null, due_at: day(5), remind: 1440, repeat: null, repeat_every: 1, tags: ['機房'], kind: 'ops', assignees: [] });
    const on = page.getByRole('dialog', { name: '編輯卡片' });
    await expect(on.locator('h1.kb-ed-title')).toHaveText(name);
    const c = (await api.call('GET', '/api/tasks')).find(t => t.title === name);
    expect(c.files.map(f => f.name)).toEqual(['plan.txt']);
    await expect(on.getByRole('tab', { name: /留言/ })).toBeEnabled();
    await on.getByRole('tab', { name: /內容/ }).click();
    await on.locator('.kb-ed-chip', { hasText: '優先' }).click();
    await pick(page, '高');
    await expect.poll(async () => (await api.get(c.id)).priority).toBe('high');
    await on.locator('[data-k="addtop"]').click();
    await page.keyboard.type('第一項');
    await page.keyboard.press('Enter');
    await expect.poll(async () => Object.values(await api.subs(c.id)).map(s => s.title)).toEqual(['第一項']);
  });

  test('a new card: what is missing or does not fit is said, and closing asks', async ({ page, name }) => {
    const ed = await newCard(page);
    await ed.getByRole('button', { name: '建立' }).click();
    await expect(ed.locator('.kb-ed-err', { hasText: '請輸入標題' })).toBeVisible();
    await titleIn(ed).fill(name);
    await row(ed, '期間').locator('.kb-ed-pv').click();
    await ed.getByLabel('開始日').fill(day(5));
    await ed.getByLabel('到期日').fill(day(2));
    await ed.getByLabel('到期日').press('Enter');
    await expect(row(ed, '期間').getByRole('alert')).toHaveText('開始日不能晚於到期日');
    await ed.getByRole('button', { name: '建立' }).click();
    await expect(page.locator('.toast', { hasText: '開始日不能晚於到期日' })).toBeVisible();
    await ed.getByLabel('到期日').fill(day(6));
    await ed.getByLabel('到期日').press('Enter');
    await expect(row(ed, '期間').getByRole('alert')).toHaveCount(0);
    await ed.getByRole('button', { name: '取消' }).click();
    await expect(ask(page)).toContainText('這張新卡片還沒建立');
    await page.keyboard.press('Escape');
    await expect(ask(page)).toHaveCount(0);
    await expect(titleIn(ed)).toHaveValue(name);                              // still there
    await ed.getByRole('button', { name: '取消' }).click();
    await ask(page).getByRole('button', { name: '不建立，關閉' }).click();
    await expect(ed).toHaveCount(0);
  });

  test('a new card is made once, however often 建立 and Enter are pressed on a slow network', async ({ page, api, name }) => {
    await page.route(/\/api\/tasks$/, async r => { if (r.request().method() === 'POST') await new Promise(z => setTimeout(z, 500)); await r.fallback(); });
    const ed = await newCard(page);
    await titleIn(ed).fill(name);
    await titleIn(ed).press('Enter');
    await titleIn(ed).press('Enter');
    await titleIn(ed).press('Enter');
    await expect(page.getByRole('dialog', { name: '編輯卡片' })).toBeVisible();
    await page.waitForTimeout(700);
    expect((await api.call('GET', '/api/tasks')).filter(t => t.title === name).length).toBe(1);
  });

  test('the title: Enter and leaving save it, Esc and nothing put it back', async ({ page, api, name }) => {
    const c = await api.card(name);
    const ed = await openEditor(page, name);
    const h1 = ed.locator('h1.kb-ed-title');
    await expect(h1).toBeFocused();
    const sent = sentBy(page);
    await h1.click();
    await titleIn(ed).fill(`${name}-不要`);
    await titleIn(ed).press('Escape');
    await expect(h1).toHaveText(name);
    await expect(h1).toBeFocused();
    await page.keyboard.press('Enter');                                       // opens it as well
    await expect(titleIn(ed)).toBeFocused();
    await titleIn(ed).fill('  ');
    await titleIn(ed).press('Enter');
    await expect(ed.locator('.kb-ed-err', { hasText: '標題不能空白' })).toBeVisible();
    await expect(h1).toHaveText(name);
    expect(sent).toEqual([]);
    await h1.click();
    await titleIn(ed).fill(`${name}-甲`);
    await titleIn(ed).press('Enter');
    await expect.poll(async () => (await api.get(c)).title).toBe(`${name}-甲`);
    await expect(h1).toBeFocused();
    await h1.click();
    await titleIn(ed).fill(`${name}-乙`);
    await ed.locator('.kb-ed-label').click();                                 // left
    await expect.poll(async () => (await api.get(c)).title).toBe(`${name}-乙`);
    expect(sent).toEqual([[`PUT /api/tasks/${c}`, { title: `${name}-甲`, if_match: { title: name } }], [`PUT /api/tasks/${c}`, { title: `${name}-乙`, if_match: { title: `${name}-甲` } }]]);
    await page.keyboard.press('Escape');
    await expect(ed).toHaveCount(0);
    await expect(page.locator('.kb-card', { hasText: `${name}-乙` })).toBeVisible();
  });

  test('a refused title stays as it was typed, with the reason; Esc gives it up', async ({ page, api, name }) => {
    const c = await api.card(name);
    const ed = await openEditor(page, name);
    await nextSave(page, { status: 400, json: { detail: '這個標題不行' } });
    await ed.locator('h1.kb-ed-title').click();
    await titleIn(ed).fill('不行的');
    await titleIn(ed).press('Enter');
    await expect(ed.getByRole('alert').filter({ hasText: '這個標題不行' })).toBeVisible();
    await expect(titleIn(ed)).toHaveValue('不行的');
    await expect(status(ed)).toHaveText('⚠ 1 個欄位沒存：這個標題不行');
    await titleIn(ed).click();
    await titleIn(ed).press('Escape');
    await expect(ed.locator('h1.kb-ed-title')).toHaveText(name);
    await expect(ed.getByRole('alert').filter({ hasText: '這個標題不行' })).toHaveCount(0);
    expect((await api.get(c)).title).toBe(name);
  });

  test('changed by somebody else meanwhile: whose value stays is asked', async ({ page, api, name }) => {
    const c = await api.card(name);
    const ed = await openEditor(page, name);
    const clash = async mine => {
      await ed.locator('h1.kb-ed-title').click();
      await api.call('PUT', `/api/tasks/${c}`, { title: `${name}-別人` });
      await titleIn(ed).fill(mine);
      await titleIn(ed).press('Enter');
      await expect(ed.locator('.kb-ed-conflict')).toContainText(`「標題」剛被別人改成 ${name}-別人`);
    };
    await clash(`${name}-我一`);
    await ed.getByRole('button', { name: '用對方的' }).click();
    await expect(ed.locator('.kb-ed-conflict')).toHaveCount(0);
    await expect(ed.locator('h1.kb-ed-title')).toHaveText(`${name}-別人`);
    await api.call('PUT', `/api/tasks/${c}`, { title: `${name}-又` });
    await expect(ed.locator('h1.kb-ed-title')).toHaveText(`${name}-又`);       // a change made elsewhere shows by itself
    await clash(`${name}-我二`);
    await ed.getByRole('button', { name: '用我的' }).click();
    await expect.poll(async () => (await api.get(c)).title).toBe(`${name}-我二`);
    await expect(ed.locator('.kb-ed-conflict')).toHaveCount(0);
  });

  test('no answer from the server: the change stays, and 重試 sends it again', async ({ page, api, name }) => {
    const c = await api.card(name);
    const ed = await openEditor(page, name);
    await nextSave(page, 'none');
    await ed.locator('.kb-ed-chip', { hasText: '優先' }).click();
    await pick(page, '高');
    await expect(ed.getByRole('alert')).toContainText('沒有存到（連不上伺服器）');
    await expect(status(ed)).toContainText('儲存失敗');
    await status(ed).getByRole('button', { name: '重試' }).click();
    await expect.poll(async () => (await api.get(c)).priority).toBe('high');
    await expect(ed.getByRole('alert')).toHaveCount(0);
    await expect(status(ed)).toContainText('所有修改都已自動儲存');
    await nextSave(page, { status: 403, json: { detail: '不行' } });
    await ed.locator('.kb-ed-chip', { hasText: '優先' }).click();
    await pick(page, '低');
    await expect(ed.getByRole('alert')).toContainText('不行');
    await ed.getByRole('button', { name: '放棄這次修改' }).click();
    await expect(ed.getByRole('alert')).toHaveCount(0);
    await expect(ed.locator('.kb-ed-chip', { hasText: '優先：高' })).toBeVisible();
  });

  test('completing a card asks first, then closes its open subtasks', async ({ page, api, name }) => {
    const c = await api.card(name);
    const a = await api.sub(c, '上層');
    const b = await api.sub(c, '下層', { parent: a });
    const ed = await openEditor(page, name);
    const complete = async answer => {
      page.once('dialog', d => (answer ? d.accept() : d.dismiss()));
      await ed.locator('.kb-ed-st').click();
      await expect(page.locator('.kb-menu-hint')).toContainText('有子任務');
      const asked = page.waitForEvent('dialog');
      await pick(page, /完成/);
      expect((await asked).message()).toContain('2');
    };
    await complete(false);
    expect((await api.subs(c))[b].status).toBe('new');
    await complete(true);
    await expect.poll(async () => Object.values(await api.subs(c)).map(s => s.status)).toEqual(['complete', 'complete']);
    expect((await api.get(c)).status).toBe('complete');
    await expect(ed.locator('.kb-ed-st')).toContainText('完成');
    await expect(ed.locator('.kb-ed-tile', { hasText: '完成' })).toContainText('2 / 2');                 // the subtasks follow on screen
  });

  test('Chinese input: the Enter and Esc of the input method are its own, in every box', async ({ page, api, name }) => {
    test.setTimeout(60000);
    const c = await api.card(name, { description: '原文' }), a = await api.sub(c, '甲');
    await api.call('POST', `/api/tasks/${c}/comments`, { body: '一則留言' });
    const sent = sentBy(page), composing = await chineseInput(page, sent);
    const ed = await openEditor(page, name), k = x => ed.locator(`[data-k="${x}"]`);
    const row = async (label, box) => {
      await ed.locator('.kb-ed-prop').filter({ has: page.locator('.kb-ed-pl > span').filter({ hasText: new RegExp(`^${label}$`) }) }).locator('.kb-ed-pv').click();
      await composing(label, box);
    };
    const text = x => ed.getByRole('textbox', { name: x });

    await ed.locator('h1.kb-ed-title').click();
    await composing('標題', ed.locator('.kb-ed-title-in'));
    await ed.locator('.kb-ed-desc-view').click();
    await composing('說明', ed.locator('.kb-ed-sec .ProseMirror'));
    await row('負責人', text('指派負責人'));
    await row('標籤', ed.locator('.kb-tag-input'));
    await ed.getByRole('button', { name: '更多' }).first().click();
    await page.locator('.kb-menu').getByRole('menuitem', { name: /標記卡住/ }).click();
    await composing('卡住', text('卡住的原因'));
    await k('addtop').click();
    await composing('新增子任務', k('newtop'));
    await k(`title:${a}`).click();
    await k(`add:${a}`).click();
    await composing('下層子任務', k(`add:${a}`));
    await k(`cmt:${a}`).click();
    await composing('子任務的留言', ed.locator('.kb-ed-tedit .ProseMirror'), { esc: false });
    await k(`title:${a}`).click();
    await composing('改名', k(`ren:${a}`));
    await ed.getByRole('tab', { name: /留言/ }).click();
    await ed.getByRole('button', { name: '編輯' }).first().click();
    await composing('修改留言', text('修改留言'));
    await ed.getByRole('button', { name: '回覆' }).first().click();
    await composing('回覆', ed.locator('.kb-reply-new .ProseMirror'));
    await ed.locator('.kb-comment-new .ProseMirror').click();
    await composing('留言', ed.locator('.kb-comment-new .ProseMirror'), { esc: false });
    expect(sent).toEqual([]);
  });

  test('Chinese input: a new card is made by an Enter that is not one of the input method', async ({ page, name }) => {
    await openBoard(page);
    await page.locator('.page-head').getByRole('button', { name: '新增卡片' }).click();
    const ed = page.getByRole('dialog', { name: '新增卡片' }), box = ed.locator('.kb-ed-title-in');
    await expect(box).toBeFocused();
    await page.keyboard.type(name);
    const ime = await page.context().newCDPSession(page);
    await ime.send('Input.imeSetComposition', { text: 'ㄓㄨ', selectionStart: 2, selectionEnd: 2 });
    for (const key of ['Enter', 'Escape']) await box.evaluate((x, q) => x.dispatchEvent(new KeyboardEvent('keydown', { key: q, code: q, keyCode: 229, bubbles: true, cancelable: true })), key);
    await ime.send('Input.insertText', { text: '注' });
    await page.waitForTimeout(150);
    await expect(ed).toBeVisible();
    await expect(box).toHaveValue(`${name}注`);
    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog', { name: '編輯卡片' })).toBeVisible();
  });

  test('a new card when the server cannot be reached: said in words, what was typed stays, and pressed again it is made once', async ({ page, api, name }) => {
    await openBoard(page);
    await page.locator('.page-head').getByRole('button', { name: '新增卡片' }).click();
    const ed = page.getByRole('dialog', { name: '新增卡片' }), gone = r => (r.request().method() === 'POST' ? r.abort('connectionrefused') : r.fallback());
    await expect(ed.locator('.kb-ed-title-in')).toBeFocused();
    await page.keyboard.type(name);
    await page.route('**/api/tasks', gone);
    await ed.getByRole('button', { name: '建立' }).click();
    await expect(page.locator('.toast').last()).toHaveText('連不到伺服器，請檢查網路或 VPN，再試一次');
    await expect(ed.locator('.kb-ed-title-in')).toHaveValue(name);
    await page.unroute('**/api/tasks', gone);
    await ed.getByRole('button', { name: '建立' }).click();
    await expect(page.getByRole('dialog', { name: '編輯卡片' })).toBeVisible();
    expect((await api.call('GET', '/api/tasks')).filter(t => t.title === name).length).toBe(1);
  });

  test('卡住 is marked with a reason, changed and taken back', async ({ page, api, name }) => {
    const c = await api.card(name);
    const ed = await openEditor(page, name);
    const more = async text => { await ed.locator('.kb-ed-more').click(); await pick(page, text); };
    await more(/標記卡住/);
    const reason = ed.getByRole('textbox', { name: '卡住的原因' });
    await expect(reason).toBeFocused();
    await reason.press('Enter');
    await expect(page.locator('.toast', { hasText: '請寫一下卡在哪裡' })).toBeVisible();
    await reason.fill('等配電');
    await reason.press('Escape');
    await expect(reason).toHaveCount(0);
    await more(/標記卡住/);
    await reason.fill('等配電');
    await reason.press('Enter');
    await expect(ed.locator('.kb-ed-bar.is-block')).toContainText('等配電');
    expect((await api.get(c)).blocked.reason).toBe('等配電');
    await ed.getByRole('button', { name: '修改原因' }).click();
    await expect(reason).toHaveValue('等配電');
    await reason.fill('等總務');
    await ed.getByRole('button', { name: '更新原因' }).click();
    await expect(ed.locator('.kb-ed-bar.is-block')).toContainText('等總務');
    await ed.getByRole('button', { name: /解除卡住/ }).click();
    await expect(ed.locator('.kb-ed-bar.is-block')).toHaveCount(0);
    expect((await api.get(c)).blocked).toBeFalsy();
  });

  test('the tabs go with the arrow keys and keep what is typed in them', async ({ page, api, name }) => {
    await api.card(name);
    const ed = await openEditor(page, name);
    const tab = n => ed.getByRole('tab', { name: n });
    await tab(/內容/).focus();
    await page.keyboard.press('ArrowRight');
    await expect(tab(/留言/)).toBeFocused();
    await expect(tab(/留言/)).toHaveAttribute('aria-selected', 'true');
    await expect(ed.getByRole('tabpanel')).toHaveCount(1);
    await ed.locator('.kb-comment-new .ProseMirror').click();
    await page.keyboard.type('打到一半');
    await tab(/留言/).focus();
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowLeft');
    await expect(tab(/活動/)).toBeFocused();                                   // round to the last one
    await expect(ed.locator('.kb-log-row').first()).toBeVisible();
    await tab(/留言/).click();
    await expect(ed.locator('.kb-comment-new .ProseMirror')).toHaveText('打到一半');
  });

  test('closing stores what is open and asks about a comment not sent yet', async ({ page, api, name }) => {
    const c = await api.card(name);
    const ed = await openEditor(page, name);
    await ed.locator('h1.kb-ed-title').click();
    await titleIn(ed).fill(`${name}-改`);
    await ed.locator('.kb-ed-x').click();
    await expect(ed).toHaveCount(0);
    await expect.poll(async () => (await api.get(c)).title).toBe(`${name}-改`);
    const again = await openEditor(page, `${name}-改`);
    await again.getByRole('tab', { name: /留言/ }).click();
    await again.locator('.kb-comment-new .ProseMirror').click();
    await page.keyboard.type('還沒送');
    await page.keyboard.press('Escape');
    await expect(ask(page)).toContainText('有尚未儲存或送出的內容');
    await ask(page).getByRole('button', { name: '取消' }).click();
    await expect(again).toBeVisible();
    await page.mouse.click(5, 450);                                           // beside it
    await ask(page).getByRole('button', { name: '仍要關閉' }).click();
    await expect(again).toHaveCount(0);
    await expect(page.locator('body')).not.toHaveClass(/modal-open/);
    expect((await api.comments(c)).length).toBe(0);
  });

  test('one at a time: another card, and the task window, wait for what is open to be stored', async ({ page, api, name }) => {
    const c = await api.card(`${name}-甲`), d = await api.card(`${name}-二`);
    const s = await api.sub(c, '子任務');
    const ed = await openEditor(page, `${name}-甲`);
    await ed.locator('h1.kb-ed-title').click();
    await titleIn(ed).fill(`${name}-一`);
    await page.evaluate(id => TTBoard.openTask(id), d);
    await expect(ed.locator('h1.kb-ed-title')).toHaveText(`${name}-二`);
    await expect(page.locator('.kb-ed-modal')).toHaveCount(1);
    await expect.poll(async () => (await api.get(c)).title).toBe(`${name}-一`);
    await page.evaluate(id => TTBoard.openTask(id), d);                       // that card is open already
    await expect(page.locator('.kb-ed-modal')).toHaveCount(1);
    await page.evaluate(([x, y]) => TTBoard.openTaskWindow(x, y), [c, s]);
    await expect(page.locator('.kb-nav')).toBeVisible();
    await expect(page.locator('.kb-ed-modal')).toHaveCount(0);
    await page.locator('.kb-nav').getByRole('button', { name: '完整編輯' }).click();
    await expect(ed.locator('h1.kb-ed-title')).toHaveText(`${name}-一`);
    await expect(page.locator('.kb-nav')).toHaveCount(0);
    await rightVersion(page);
    await ed.getByRole('button', { name: '在任務視窗開啟' }).first().click();
    await expect(page.locator('.kb-nav')).toBeVisible();
    await expect(page.locator('.kb-ed-modal')).toHaveCount(0);
  });

  test('it stays open when the page behind it changes, and the keyboard stays in it', async ({ page, api, name }) => {
    await api.card(name);
    const ed = await openEditor(page, name);
    await page.evaluate(() => { location.hash = '#/mine'; });
    await expect(page.locator('#view h1')).toHaveText(/我的工作/);
    await expect(ed).toBeVisible();
    await ed.getByRole('button', { name: '關閉視窗' }).last().focus();
    await page.keyboard.press('Tab');
    expect(await ed.evaluate(n => n.contains(document.activeElement))).toBe(true);
    await page.keyboard.press('Shift+Tab');
    await expect(ed.getByRole('button', { name: '關閉視窗' }).last()).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(ed).toHaveCount(0);
  });

  test('closed, the focus is on the card again; deleted, the card is gone', async ({ page, api, name }) => {
    const c = await api.card(name);
    await openBoard(page);
    const card = page.locator('.kb-card', { hasText: name });
    await card.focus();
    await page.keyboard.press('Enter');
    const ed = page.getByRole('dialog', { name: '編輯卡片' });
    await expect(ed.locator('h1.kb-ed-title')).toBeFocused();
    await card.evaluate(c => { window.back = 0; document.addEventListener('focusin', e => { if (e.target.dataset?.id === c.dataset.id) window.back += 1; }); });
    await page.keyboard.press('Escape');
    await expect(ed).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => window.back)).toBeGreaterThan(0);
    await card.focus();
    await page.keyboard.press('Enter');
    await ed.getByRole('button', { name: '刪除' }).click();
    await expect(ask(page)).toContainText(name);
    await page.keyboard.press('Escape');
    await expect(ask(page)).toHaveCount(0);
    await expect(ed.getByRole('button', { name: '刪除' })).toBeFocused();
    await ed.getByRole('button', { name: '刪除' }).click();
    await ask(page).locator('.tt-danger-go').click();
    await expect(ed).toHaveCount(0);
    await expect(card).toHaveCount(0);
    expect(await api.get(c)).toBeUndefined();
  });

  test('a case of the history can only be read', async ({ page, api, name }) => {
    const c = await api.card(name, { status: 'complete', description: '舊的說明', due_at: day(-3) });
    await api.sub(c, '做過的');
    await api.call('POST', `/api/tasks/${c}/comments`, { body: '當時的留言' });
    const changed = (url, fn) => page.route(url, async r => {
      try { const a = await r.fetch(); await r.fulfill({ response: a, json: fn(await a.json()) }); } catch { /* the page went on before it was answered */ }
    });
    await changed(new RegExp(`/api/tasks/${c}$`), card => ({ ...card, history: true, can_edit: false, can_plan: false, can_assign: false, closed_at: '2025-03-01 01:00:00' }));
    await changed(/\/api\/tasks$/, cards => cards.filter(t => t.id !== c));
    await openBoard(page);
    await page.evaluate(id => TTBoard.openTask(id), c);
    const ed = page.getByRole('dialog', { name: '編輯卡片' });
    await expect(ed.locator('.kb-ed-ro')).toContainText('歷史案件：2025-03-01 結案');
    await rightVersion(page);
    await expect(status(ed)).toHaveText('歷史案件・只能檢視');
    await expect(ed.locator('.kb-ed-st')).toBeDisabled();
    await expect(ed.locator('button.kb-ed-pv')).toHaveCount(0);
    await expect(ed.locator('[data-k="addtop"]')).toHaveCount(0);
    await expect(ed.getByRole('button', { name: '刪除' })).toHaveCount(0);
    await expect(ed.locator('.kb-ed-ttitle')).toHaveText('做過的');
    await ed.getByRole('tab', { name: /留言/ }).click();
    await expect(ed.locator('.kb-comment')).toContainText('當時的留言');
    await expect(ed.locator('.kb-comment-new')).toBeHidden();
    await expect(ed.getByRole('button', { name: '回覆' })).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(ed).toHaveCount(0);
  });

  test('a new version of the card from somewhere else is shown in all that is not being edited', async ({ page, api, name }) => {
    const c = await api.card(name, { description: '舊說明' });
    const ed = await openEditor(page, name);
    await ed.locator('h1.kb-ed-title').click();
    await titleIn(ed).fill('打到一半');
    await api.call('PUT', `/api/tasks/${c}`, { description: '新說明', priority: 'high', tags: ['別人加的'], due_at: day(8) });
    await expect(ed.locator('.kb-ed-desc-text')).toHaveText('新說明');
    await expect(ed.locator('.kb-ed-chip', { hasText: '優先：高' })).toBeVisible();
    await expect(row(ed, '標籤')).toContainText('別人加的');
    await expect(row(ed, '期間').locator('.kb-ed-mono')).toContainText(day(8).replaceAll('-', '/'));
    await expect(titleIn(ed)).toHaveValue('打到一半');
    await expect(titleIn(ed)).toBeFocused();
  });

  for (const width of [1920, 1440, 1024, 820, 390, 360]) {
    test(`nothing sticks out at ${width}`, async ({ page, api, name }) => {
      await page.setViewportSize({ width, height: 900 });
      await startWith(page, { vue_pages: vue, prefs: { 'kb-sched-open': true } });
      const c = await api.card(`${name}-很長的標題averyveryverylongsinglewordwithoutanyspaceswhatsoeverinsideit`, { due_at: day(4), start_at: day(1), tags: ['機房', '網路設備', '年度維護'], priority: 'high' });
      const a = await api.sub(c, '設備到貨與驗收（日期暫定，等廠商回覆確認之後再排）', { due_at: day(-3), assignee: 'amy' });
      await api.sub(c, 'averyveryverylongsinglewordwithoutanyspaceswhatsoeverinsideit', { parent: a });
      await api.call('PUT', `/api/tasks/${c}`, { deps: [{ key: `s:${a}`, lag: 0 }] }).catch(() => {});
      const ed = await openEditor(page, name);
      await ed.locator(`[data-k="title:${a}"]`).click();
      for (const label of ['負責人', '期間', '類型', '標籤', '提醒']) {
        await row(ed, label).locator('.kb-ed-pv').click();
        const out = await ed.evaluate(box => {
          const right = box.getBoundingClientRect().right + 1;
          return [...box.querySelectorAll('*')].filter(x => { const q = x.getBoundingClientRect(); return q.width && q.right > right && getComputedStyle(x).visibility !== 'hidden' && !x.closest('.kb-ed-tabs'); }).map(x => x.className).slice(0, 5);
        });
        expect(out, `outside the window with ${label} open`).toEqual([]);
      }
      await fits(page);
    });
  }

  test('in English', async ({ page, api, name }) => {
    await startWith(page, { vue_pages: vue, lang: 'en' });
    await api.card(name, { due_at: day(3) });
    await openBoard(page);
    await page.locator('.kb-card', { hasText: name }).locator('.kb-card-title').click();
    const ed = page.getByRole('dialog', { name: 'Edit card' });
    await expect(ed).toBeVisible();
    await rightVersion(page);
    const text = await ed.innerText();
    expect(text.replace(name, '').match(/[\u4e00-\u9fff]+/g) || []).toEqual(expect.arrayContaining([]));
    expect((text.replaceAll(name, '').match(/[\u4e00-\u9fff]+/g) || []).filter(x => !/測試/.test(x))).toEqual([]);
  });

  test('the first draw of the editor fails: the one before it opens instead', async ({ page, api, name }) => {
    test.skip(!vue, 'the editor made with Vue only');
    await api.card(name);
    await openBoard(page);
    await page.evaluate(() => { TTVue.open = () => false; });
    await page.locator('.kb-card', { hasText: name }).locator('.kb-card-title').click();
    await expect(page.locator('.kb-ed-modal h1')).toHaveText(name);
    await expect(page.locator('.vue-page > .kb-ed-modal')).toHaveCount(0);
  });
});

/* Somebody who has only a subtask on it reads the card, writes comments and works on that subtask. */
test.describe('of somebody else', () => {
  test.use({ who: 'amy' });
  bothVersions(() => {
    test('the card is read, a comment can be written', async ({ page, boss, name }) => {
      const c = await boss.card(name, { due_at: day(4), description: '只能看' });
      const mine = await boss.sub(c, '我的部分', { assignee: 'amy' });
      const other = await boss.sub(c, '別人的部分');
      const ed = await openEditor(page, name);
      await expect(ed.locator('.kb-ed-ro')).toContainText('唯讀');
      await expect(ed.locator('.kb-ed-label')).toContainText('檢視卡片');
      await expect(status(ed)).toHaveText('唯讀');
      await expect(ed.getByRole('tab', { name: /內容/ })).toBeFocused();
      await expect(ed.locator('button.kb-ed-pv')).toHaveCount(0);
      await expect(ed.locator('.kb-ed-st')).toBeDisabled();
      await expect(ed.locator('[data-k="addtop"]')).toHaveCount(0);
      await ed.locator(`[data-k="title:${other}"]`).click();
      await expect(ed.locator(`[data-k="status:${other}"]`)).toHaveCount(0);
      await ed.locator(`[data-k="title:${mine}"]`).click();
      await ed.locator(`[data-k="status:${mine}"]`).selectOption('ongoing');
      await expect.poll(async () => (await boss.subs(c))[mine].status).toBe('ongoing');
      await expect(status(ed)).toContainText('所有修改都已自動儲存');
      await ed.getByRole('tab', { name: /留言/ }).click();
      await ed.locator('.kb-comment-new .ProseMirror').click();
      await page.keyboard.type('開始了');
      await page.keyboard.press('ControlOrMeta+Enter');
      await expect(ed.locator('.kb-comment')).toContainText('開始了');
    });
  });
});
