/* The other two tabs of the card editor: attachments (chosen, pasted, dropped, taken away) and the activity log (by day, older pages). */
const { test, expect, openEditor, bothVersions } = require('./app');

const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const names = async (api, c) => { const t = await api.get(c); return [...t.images, ...t.files].map(f => f.name).sort(); };
/** paste or drop files on the element (made in the page: a real drag from outside is not possible here) */
const give = (box, kind, files) => box.evaluate((n, [k, list, png]) => {
  const d = new DataTransfer();
  for (const [name, type] of list) d.items.add(new File([type === 'image/png' ? Uint8Array.from(atob(png), c => c.charCodeAt(0)) : 'text'], name, { type }));
  const fire = (t, o) => n.dispatchEvent(new (t === 'paste' ? ClipboardEvent : DragEvent)(t, { bubbles: true, cancelable: true, ...o }));
  if (k === 'paste') fire('paste', { clipboardData: d });
  else { fire('dragenter', { dataTransfer: d }); fire('dragover', { dataTransfer: d }); if (k === 'drop') fire('drop', { dataTransfer: d }); }
}, [kind, files, PNG]);

bothVersions(() => {
  test('files: a picture opens in the viewer, a document is listed, both can be taken away', async ({ page, api, name }) => {
    const c = await api.card(name);
    const ed = await openEditor(page, name);
    await ed.getByRole('tab', { name: /附件/ }).click();
    await expect(ed.locator('.kb-ed-files')).toContainText('沒有附件');
    const chooser = page.waitForEvent('filechooser');
    await ed.getByRole('button', { name: '選擇檔案' }).click();
    await (await chooser).setFiles([{ name: 'shot.png', mimeType: 'image/png', buffer: Buffer.from(PNG, 'base64') }, { name: 'plan.txt', mimeType: 'text/plain', buffer: Buffer.from('plan') }]);
    await expect.poll(() => names(api, c)).toEqual(['plan.txt', 'shot.png']);
    await expect(ed.getByText('plan.txt')).toHaveAttribute('href', /\/api\/tasks\//);
    await expect(ed.getByRole('tab', { name: /附件/ })).toContainText('2');
    await ed.getByRole('button', { name: 'shot.png' }).click();
    await expect(page.locator('.kb-viewer-img')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('.kb-viewer')).toHaveCount(0);
    await expect(ed).toBeVisible();
    const x = ed.locator('.kb-ed-file', { hasText: 'plan.txt' }).getByRole('button', { name: '移除附件' });
    page.once('dialog', d => d.dismiss());
    await x.click();
    await expect(ed.locator('.kb-ed-file')).toHaveCount(2);
    page.once('dialog', d => d.accept());
    await x.click();
    await expect.poll(() => names(api, c)).toEqual(['shot.png']);
    await expect(ed.getByRole('tab', { name: /附件/ })).toContainText('1');
  });

  test('files pasted and dropped: on the card, on the comment being written; others are left out with a message', async ({ page, api, name }) => {
    const c = await api.card(name);
    const ed = await openEditor(page, name);
    await give(ed, 'paste', [['貼上.png', 'image/png']]);
    await expect(page.locator('.toast', { hasText: '已加入 1 個附件' })).toBeVisible();
    await expect.poll(() => names(api, c)).toEqual(['貼上.png']);
    await give(ed, 'over', [['x.txt', 'text/plain']]);
    await expect(ed.locator('.kb-ed-dropmask')).toHaveText('放開：加入卡片附件');
    await ed.getByRole('tab', { name: /附件/ }).click();
    await give(ed.locator('.kb-ed-drop'), 'drop', [['拖曳.txt', 'text/plain'], ['不行.exe', 'application/octet-stream']]);
    await expect(ed.locator('.kb-ed-dropmask')).toBeHidden();
    await expect(page.locator('.toast', { hasText: '略過 1 個檔案' })).toBeVisible();
    await expect.poll(async () => (await names(api, c)).length).toBe(2);
    await expect(ed.locator('.kb-drop-hot')).toHaveCount(0);
    await ed.getByRole('tab', { name: /留言/ }).click();
    await give(ed.locator('.kb-ed-cmts'), 'over', [['y.txt', 'text/plain']]);
    await expect(ed.locator('.kb-ed-dropmask')).toHaveText('放開：附加到留言');
    await give(ed.locator('.kb-ed-cmts'), 'drop', [['留言的.txt', 'text/plain']]);
    await expect(ed.locator('.kb-comment-pending .kb-file')).toContainText('留言的.txt');
    expect((await names(api, c)).length).toBe(2);
  });

  test('a file that is refused is taken off the list again', async ({ page, api, name }) => {
    await api.card(name);
    const ed = await openEditor(page, name);
    await page.route(/\/images$/, r => r.fulfill({ status: 400, json: { detail: '這個檔案不行' } }));
    await ed.getByRole('tab', { name: /附件/ }).click();
    await give(ed, 'paste', [['壞的.png', 'image/png']]);
    await expect(page.locator('.toast', { hasText: '這個檔案不行' })).toBeVisible();
    await expect(ed.locator('.kb-ed-file')).toHaveCount(0);
  });

  test('the activity log: sentences by day, read again when something changes, older ones on request', async ({ page, api, name }) => {
    const c = await api.card(name), s = await api.sub(c, '甲');
    await api.call('PUT', `/api/tasks/${c}`, { priority: 'high' });
    await api.call('PUT', `/api/tasks/${c}/comments/${s}/task`, { status: 'ongoing' });
    const ed = await openEditor(page, name);
    await ed.getByRole('tab', { name: /活動/ }).click();
    const lines = ed.locator('.kb-log-row');
    await expect(ed.locator('.kb-log-day').first()).toHaveText('今天');
    await expect(lines.filter({ hasText: '把「優先」從 一般 改成 高' })).toHaveCount(1);
    await expect(lines.filter({ hasText: '把子任務「A 甲」的「狀態」' })).toHaveCount(1);
    await expect(lines.last()).toContainText('建立卡片');
    await api.call('PUT', `/api/tasks/${c}`, { due_at: '2030-05-06' });
    await expect(lines.filter({ hasText: '到期' })).toHaveCount(1);
    for (let i = 0; i < 52; i++) await api.call('PUT', `/api/tasks/${c}`, { title: `${name} ${i}` });
    await expect(lines.filter({ hasText: `「${name} 51」` })).toHaveCount(1);
    await ed.getByRole('tab', { name: /內容/ }).click();
    await ed.locator('.kb-ed-x').click();
    const again = await openEditor(page, `${name} 51`);
    await again.getByRole('tab', { name: /活動/ }).click();
    await expect(lines).toHaveCount(50);
    await ed.getByRole('button', { name: '載入更早的' }).click();
    await expect(lines.last()).toContainText('建立卡片');
    await expect(ed.getByRole('button', { name: '載入更早的' })).toHaveCount(0);
  });

  test('the activity log: no answer is said, and it can be tried again; a card made of a subtask leads to where it came from', async ({ page, api, name }) => {
    const c = await api.card(`${name}-甲`), s = await api.sub(c, '乙');
    const { id } = await api.call('POST', `/api/tasks/${c}/comments/${s}/to-card`);
    const ed = await openEditor(page, `${name}-甲`);
    let off = true;
    await page.route(/\/activity\?/, r => (off ? r.abort() : r.fallback()));
    await ed.getByRole('tab', { name: /活動/ }).click();
    await expect(ed.locator('.kb-ed-log')).toContainText('活動紀錄載入失敗');
    off = false;
    await ed.locator('.kb-ed-log').getByRole('button', { name: '重試' }).click();
    await ed.locator('.kb-log-link', { hasText: `#${id}` }).click();
    await expect(ed.locator('h1.kb-ed-title')).toHaveText('乙');
    await expect(page.locator('.kb-ed-modal')).toHaveCount(1);
  });
});
