/* Comments of a card: the 留言 tab of the card editor. Written, answered, changed, deleted, in either order, with files; made into a subtask. */
const { test, expect, openEditor, startWith, onlyVue, bothVersions } = require('./app');

/** the box a comment is typed in: a rich editor in place of the textarea */
const type = async (page, box, text) => { await box.click(); await page.keyboard.press('ControlOrMeta+a'); await page.keyboard.type(text); };
const bodies = async (api, c) => (await api.comments(c)).filter(x => !x.task).map(x => [x.body, ...(x.replies || []).map(r => r.body)]);
const say = (api, c, body, parent_id) => api.call('POST', `/api/tasks/${c}/comments`, { body, ...(parent_id ? { parent_id } : {}) });
const inTab = async (page, name) => { const ed = await openEditor(page, name); await ed.getByRole('tab', { name: /留言/ }).click(); return ed; };
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

bothVersions(vue => {
  const older = () => onlyVue(vue, 'the one before draws the list anew, with the box in it');

  test('a comment is written, answered, changed and deleted', async ({ page, api, name }) => {
    const c = await api.card(name);
    const ed = await inTab(page, name);
    await type(page, ed.locator('.kb-ed-cmts').getByRole('textbox', { name: '留言', exact: true }), '第一則');
    await page.keyboard.press('ControlOrMeta+Enter');
    await expect.poll(() => bodies(api, c)).toEqual([['第一則']]);
    await expect(ed.locator('.kb-comment-new .ProseMirror')).toHaveText('');
    await expect(ed.getByRole('tab', { name: /留言/ })).toContainText('1');

    const first = ed.locator('.kb-comment', { hasText: '第一則' }).first();
    await first.getByRole('button', { name: '回覆' }).click();
    await type(page, first.getByRole('textbox', { name: '回覆' }), '收到');
    await page.keyboard.press('ControlOrMeta+Enter');
    await expect.poll(() => bodies(api, c)).toEqual([['第一則', '收到']]);
    await expect(first.locator('.kb-reply-new')).toHaveCount(0);

    await first.getByRole('button', { name: '編輯' }).first().click();
    await type(page, first.getByRole('textbox', { name: '修改留言' }), '改過的');
    await page.keyboard.press('ControlOrMeta+Enter');
    await expect.poll(() => bodies(api, c)).toEqual([['改過的', '收到']]);
    await expect(ed.locator('.kb-edited')).toHaveText('（已編輯）');

    await ed.locator('.kb-comment', { hasText: '改過的' }).first().locator('.kb-comment-del').first().click();
    await expect(page.getByRole('alertdialog')).toContainText('1 則回覆');
    await page.getByRole('alertdialog').locator('.tt-danger-go').click();
    await expect.poll(() => bodies(api, c)).toEqual([]);
    await expect(ed.locator('.kb-comment-new .ProseMirror')).toBeFocused();
    await expect(ed.locator('.kb-ed-cmts')).toContainText('還沒有留言');
  });

  test('an answer is given up with Esc and 取消; answering an answer starts with who it is for', async ({ page, api, name }) => {
    const c = await api.card(name);
    const root = (await say(api, c, '問題'));
    await say(api, c, '第一個回答', root.id ?? (await api.comments(c))[0].id);
    const ed = await inTab(page, name);
    const q = ed.locator('.kb-comment').first();
    await q.locator('.kb-comment.is-reply').getByRole('button', { name: '回覆' }).click();
    const box = q.getByRole('textbox', { name: '回覆' });
    await expect(box).toBeFocused();
    await expect(box).toContainText('測試主管');
    await page.keyboard.press('Escape');
    await expect(q.locator('.kb-reply-new')).toHaveCount(0);
    await expect(ed).toBeVisible();
    await q.getByRole('button', { name: '編輯' }).first().click();
    await type(page, q.getByRole('textbox', { name: '修改留言' }), '不改了');
    await q.locator('.kb-comment-btns').getByText('取消', { exact: true }).click();
    await expect(q).toContainText('問題');
    expect(await bodies(api, c)).toEqual([['問題', '第一個回答']]);
  });

  test('a comment somebody else changed meanwhile is not overwritten', async ({ page, api, name }) => {
    const c = await api.card(name);
    await say(api, c, '原本');
    const id = (await api.comments(c))[0].id;
    const ed = await inTab(page, name);
    const one = ed.locator('.kb-comment').first();
    await one.getByRole('button', { name: '編輯' }).click();
    await expect(one.getByRole('textbox', { name: '修改留言' })).toBeFocused();
    await page.keyboard.press('ControlOrMeta+End');
    await page.keyboard.type('我的');
    await api.call('PUT', `/api/tasks/${c}/comments/${id}`, { body: '別人的' });
    await page.waitForTimeout(1200);
    await page.keyboard.press('ControlOrMeta+Enter');
    await expect(page.locator('.toast', { hasText: '這則留言剛被別人修改' })).toBeVisible();
    await expect(one.getByRole('textbox', { name: '修改留言' })).toContainText('我的');
    expect(await bodies(api, c)).toEqual([['別人的']]);
  });

  test('newest or oldest first, remembered', async ({ page, api, name }) => {
    await startWith(page, { vue_pages: vue, prefs: { 'tt-comment-order': 'asc' } });
    const c = await api.card(name);
    for (const x of ['一', '二', '三']) await say(api, c, x);
    const ed = await inTab(page, name);
    const text = ed.locator('.kb-comment-body');
    await expect(text).toHaveText(['一', '二', '三']);
    await ed.locator('.kb-comment-order').click();
    await expect(text).toHaveText(['三', '二', '一']);
    await expect(ed.locator('.kb-comment-order')).toContainText('最新在上');
    expect(await page.evaluate(() => TT.store.get('tt-comment-order'))).toBe('desc');
  });

  test('files go with a comment, and can be taken away before it is sent', async ({ page, api, name }) => {
    const c = await api.card(name);
    const ed = await inTab(page, name);
    const chooser = page.waitForEvent('filechooser');
    await ed.getByRole('button', { name: '附加檔案' }).click();
    await (await chooser).setFiles([{ name: 'a.png', mimeType: 'image/png', buffer: PNG }, { name: 'b.txt', mimeType: 'text/plain', buffer: Buffer.from('b') }]);
    const waiting = ed.locator('.kb-comment-pending');
    await expect(waiting.locator('.kb-thumb')).toHaveCount(1);
    await expect(waiting.locator('.kb-file')).toHaveCount(1);
    await expect(ed.getByRole('button', { name: '送出' })).toBeEnabled();
    await waiting.locator('.kb-file').getByRole('button', { name: '移除附件' }).click();
    await expect(waiting.locator('.kb-file')).toHaveCount(0);
    await ed.getByRole('button', { name: '送出' }).click();
    await expect.poll(async () => (await api.comments(c)).map(x => x.images.map(i => i.name))).toEqual([['a.png']]);
    await expect(waiting.locator('.kb-thumb')).toHaveCount(0);
    await ed.locator('.kb-comment .kb-thumb img').click();
    await expect(page.locator('.kb-viewer-img')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(ed).toBeVisible();
  });

  test('made into a subtask', async ({ page, api, name }) => {
    const c = await api.card(name);
    await say(api, c, '這其實是一件事');
    const ed = await inTab(page, name);
    await ed.locator('.kb-comment .kb-link-btn', { hasText: '設為子任務' }).click();
    await expect(ed.locator('.kb-comment')).toHaveCount(0);
    await ed.getByRole('tab', { name: /內容/ }).click();
    await expect(ed.locator('.kb-ed-ttitle')).toHaveText('這其實是一件事');
    expect(Object.values(await api.subs(c)).map(s => s.title)).toEqual(['這其實是一件事']);
  });

  test('a new comment of somebody else shows by itself', async ({ page, api, name }) => {
    const c = await api.card(name);
    const ed = await inTab(page, name);
    await say(api, c, '剛寫的');
    await expect(ed.locator('.kb-comment')).toContainText('剛寫的');
    await expect(ed.getByRole('tab', { name: /留言/ })).toContainText('1');
  });

  test('an answer being written stays when the order is changed, another comment is sent, or a subtask is saved', async ({ page, api, name }) => {
    older();
    const c = await api.card(name), s = await api.sub(c, '甲');
    await say(api, c, '問題');
    const ed = await inTab(page, name);
    const q = ed.locator('.kb-comment', { hasText: '問題' }).first(), box = q.getByRole('textbox', { name: '回覆' });
    await q.getByRole('button', { name: '回覆' }).click();
    await expect(box).toBeFocused();
    await page.keyboard.type('寫到一半');
    await ed.locator('.kb-comment-order').click();
    await expect(box).toHaveText('寫到一半');
    await type(page, ed.locator('.kb-comment-new .ProseMirror'), '另一則');
    await page.keyboard.press('ControlOrMeta+Enter');
    await expect(ed.locator('.kb-comment', { hasText: '另一則' })).toBeVisible();
    await expect(box).toHaveText('寫到一半');
    await ed.getByRole('tab', { name: /內容/ }).click();
    await ed.locator(`[data-k="title:${s}"]`).click();
    await ed.locator(`[data-k="status:${s}"]`).selectOption('ongoing');
    await expect.poll(async () => (await api.subs(c))[s].status).toBe('ongoing');
    await page.waitForTimeout(500);
    await ed.getByRole('tab', { name: /留言/ }).click();
    await expect(box).toHaveText('寫到一半');
    await box.click();
    await page.keyboard.press('ControlOrMeta+Enter');
    await expect.poll(async () => (await bodies(api, c)).find(x => x[0] === '問題')).toEqual(['問題', '寫到一半']);
  });

  test('a comment being changed stays when another one is sent, and what others wrote shows meanwhile', async ({ page, api, name }) => {
    older();
    const c = await api.card(name);
    await say(api, c, '原本');
    const ed = await inTab(page, name);
    const one = ed.locator('.kb-comment').first(), box = one.getByRole('textbox', { name: '修改留言' });
    await one.getByRole('button', { name: '編輯' }).click();
    await expect(box).toBeFocused();
    await page.keyboard.press('ControlOrMeta+End');
    await page.keyboard.type('改到一半');
    await say(api, c, '別人剛寫的');
    await expect(ed.locator('.kb-comment', { hasText: '別人剛寫的' })).toBeVisible();
    await expect(box).toHaveText('原本改到一半');
    await expect(box).toBeFocused();
    await type(page, ed.locator('.kb-comment-new .ProseMirror'), '另一則');
    await page.keyboard.press('ControlOrMeta+Enter');
    await expect(ed.locator('.kb-comment', { hasText: '另一則' })).toBeVisible();
    await expect(box).toHaveText('原本改到一半');
  });

  test('the description and a tag are saved, and are in the activity tab', async ({ page, api, name }) => {
    const c = await api.card(name, { description: '原本' });
    const ed = await openEditor(page, name);
    await ed.getByText('原本', { exact: true }).click();
    await type(page, ed.getByRole('textbox', { name: '說明' }), '新的說明');
    await ed.locator('.kb-ed-label').first().click();                      // leaving the box saves
    await expect.poll(async () => (await api.get(c)).description).toBe('新的說明');
    await ed.locator('.kb-ed-prop', { hasText: '標籤' }).locator('.kb-ed-pv').click();
    await ed.locator('.kb-tag-input').fill('網路');
    await ed.locator('.kb-tag-input').press('Enter');
    await expect.poll(async () => (await api.get(c)).tags).toEqual(['網路']);
    await ed.getByRole('tab', { name: /活動/ }).click();
    await expect(ed.locator('.kb-log-row', { hasText: '說明' }).first()).toBeVisible();
    await expect(ed.locator('.kb-log-row', { hasText: '網路' }).first()).toBeVisible();
  });
});
