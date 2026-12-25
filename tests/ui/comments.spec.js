/* Comments of a card: written, answered, changed and deleted in the editor's 留言 tab. And the description and tags next to them. */
const { test, expect, openEditor } = require('./app');

/** the box a comment is typed in: a rich editor in place of the textarea */
const type = async (page, box, text) => { await box.click(); await page.keyboard.press('ControlOrMeta+a'); await page.keyboard.type(text); };
const bodies = async (api, c) => (await api.comments(c)).filter(x => !x.task).map(x => [x.body, ...(x.replies || []).map(r => r.body)]);

test('a comment is written, answered, changed and deleted', async ({ page, api, name }) => {
  const c = await api.card(name);
  const ed = await openEditor(page, name);
  await ed.getByRole('tab', { name: /留言/ }).click();
  await type(page, ed.locator('.kb-ed-cmts').getByRole('textbox', { name: '留言', exact: true }), '第一則');
  await page.keyboard.press('ControlOrMeta+Enter');
  await expect.poll(() => bodies(api, c)).toEqual([['第一則']]);

  const first = ed.locator('.kb-comment', { hasText: '第一則' }).first();
  await first.getByRole('button', { name: '回覆' }).click();
  await type(page, first.getByRole('textbox', { name: '回覆' }), '收到');
  await page.keyboard.press('ControlOrMeta+Enter');
  await expect.poll(() => bodies(api, c)).toEqual([['第一則', '收到']]);

  await first.getByRole('button', { name: '編輯' }).first().click();
  await type(page, first.getByRole('textbox', { name: '修改留言' }), '改過的');
  await page.keyboard.press('ControlOrMeta+Enter');
  await expect.poll(() => bodies(api, c)).toEqual([['改過的', '收到']]);

  await ed.locator('.kb-comment', { hasText: '改過的' }).first().locator('.kb-comment-del').first().click();
  await page.getByRole('alertdialog').locator('.tt-danger-go').click();
  await expect.poll(() => bodies(api, c)).toEqual([]);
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
