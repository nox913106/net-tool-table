/* The task window: comments, the time spent, 排程, reminder and files; and what happens when an answer comes after the person went on to another item. */
const { test, expect, day, openWindow, bothVersions, sentBy, nextSave, undisturbed } = require('./app');

const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const at = (win, k) => win.locator(`[data-k="${k}"]`);
const h1 = win => at(win, 'h1');
const toast = win => win.locator('.kb-nav-toast');
/** the text editor that stands in for the box with this data-k */
const rich = (win, k) => win.locator(`.rt:has(+ *), .mention-editor`).and(win.locator(`[data-k="${k}"] + .rt, [data-k="${k}"] + .mention-editor`)).locator('.ProseMirror');
const cmts = win => win.locator('.kb-nav-cmt');
const replies = async (api, c, s) => ((await api.comments(c)).find(x => x.id === s)?.replies || []).map(r => r.body);
const cardCmts = async (api, c) => (await api.comments(c)).filter(x => !x.task).map(x => [x.body, x.replies.map(r => r.body)]);
const sideOpen = async (win, which) => { const t = at(win, `toggle:${which}`); if (await t.getAttribute('aria-expanded') === 'false') await t.click(); };
/** paste or drop files (made in the page: a real drag from outside is not possible here) */
const give = (box, kind, files) => box.evaluate((n, [k, list, png]) => {
  const d = new DataTransfer();
  for (const [name, type] of list) d.items.add(new File([type === 'image/png' ? Uint8Array.from(atob(png), c => c.charCodeAt(0)) : 'text'], name, { type }));
  const fire = (t, o) => n.dispatchEvent(new (t === 'paste' ? ClipboardEvent : DragEvent)(t, { bubbles: true, cancelable: true, ...o }));
  if (k === 'paste') fire('paste', { clipboardData: d });
  else { fire('dragenter', { dataTransfer: d }); fire('dragover', { dataTransfer: d }); if (k === 'drop') fire('drop', { dataTransfer: d }); }
}, [kind, files, PNG]);
/** The answers to these changes are kept back until go(): { reached (it was asked for), go } */
async function hold(page, url, method = 'POST') {
  await undisturbed(page);                                                   // else the change is seen before its answer, read again for somebody else's
  let go, asked;
  const until = new Promise(r => { go = r; }), reached = new Promise(r => { asked = r; });
  await page.route(url, async r => {
    if (r.request().method() !== method) return r.fallback();
    const a = await r.fetch().catch(() => null);
    asked();
    await until;
    await (a ? r.fulfill({ response: a }) : r.abort()).catch(() => {});
  });
  return { reached, go };
}

bothVersions(vue => {
  test('comments on an item: sent, changed, taken away', async ({ page, api, name }) => {
    const c = await api.card(name), s = await api.sub(c, '甲'), win = await openWindow(page, c, s), box = rich(win, `cmt:${s}`);
    await box.click();
    await page.keyboard.type('第一則');
    await page.keyboard.press('Control+Enter');
    await expect(cmts(win)).toHaveCount(1);
    await expect(toast(win)).toHaveText('已送出留言');
    await expect(box).toBeFocused();
    await expect(box).toHaveText('');
    await page.keyboard.type('第二則');
    await at(win, `cmt:${s}:send`).click();
    await expect(cmts(win)).toHaveText([/第一則/, /第二則/]);
    await expect(win.locator('.kb-nav-cmts .kb-nav-n')).toHaveText('2');
    expect(await replies(api, c, s)).toEqual(['第一則', '第二則']);
    await at(win, `cmt:${s}:send`).click();                                  // nothing typed: nothing sent
    await cmts(win).first().getByRole('button', { name: '編輯' }).click();
    const edit = win.locator('.kb-nav-cmt.is-edit .ProseMirror');
    await expect(edit).toBeFocused();
    await page.keyboard.press('Control+End');
    await page.keyboard.type('，改過');
    await page.keyboard.press('Escape');
    await expect(cmts(win).first()).toContainText('第一則');
    await expect(cmts(win).first()).not.toContainText('改過');
    await cmts(win).first().getByRole('button', { name: '編輯' }).click();
    await expect(edit).toBeFocused();
    await page.keyboard.press('Control+End');
    await page.keyboard.type('，改過');
    await win.locator('.kb-nav-cmt.is-edit').getByRole('button', { name: '儲存' }).click();
    await expect(cmts(win).first()).toContainText('第一則，改過');
    await expect(cmts(win).first()).toContainText('（已編輯）');
    await expect(toast(win)).toHaveText('已儲存：留言');
    await cmts(win).nth(1).getByRole('button', { name: '刪除留言' }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: /刪除/ }).click();
    await expect(cmts(win)).toHaveCount(1);
    await expect(toast(win)).toHaveText('已刪除留言');
    expect(await replies(api, c, s)).toEqual(['第一則，改過']);
  });

  test('comments on the card, and answers to them', async ({ page, api, name }) => {
    const c = await api.card(name), { id } = await api.call('POST', `/api/tasks/${c}/comments`, { body: '有問題嗎' });
    const win = await openWindow(page, c);
    await at(win, `rp:${id}`).click();
    await expect(rich(win, `reply:${id}`)).toBeFocused();
    await at(win, `rp:${id}`).click();                                       // pressed again: put away
    await expect(at(win, `reply:${id}`)).toHaveCount(0);
    await at(win, `rp:${id}`).click();
    await expect(rich(win, `reply:${id}`)).toBeFocused();
    await page.keyboard.type('沒有');
    await page.keyboard.press('Control+Enter');
    await expect(win.locator('.kb-nav-replies .kb-nav-cmt')).toHaveText(/沒有/);
    await expect(at(win, `reply:${id}`)).toHaveCount(0);
    await rich(win, 'cmt:card').click();
    await page.keyboard.type('新的一則');
    await page.keyboard.press('Control+Enter');
    await expect(win.locator('.kb-nav-cmts .kb-nav-n')).toHaveText('2');
    expect(await cardCmts(api, c)).toEqual([['有問題嗎', ['沒有']], ['新的一則', []]]);
  });

  test('a comment being written stays: on other items, beside another one that is sent, and Esc asks', async ({ page, api, name }) => {
    const c = await api.card(name), a = await api.sub(c, '甲'), b = await api.sub(c, '乙');
    const win = await openWindow(page, c, a), ask = page.getByRole('alertdialog');
    await rich(win, `cmt:${a}`).click();
    await page.keyboard.type('寫到一半');
    await at(win, `row:${b}`).click();
    await expect(rich(win, `cmt:${b}`)).toHaveText('');
    await at(win, `row:${a}`).click();
    await expect(rich(win, `cmt:${a}`)).toHaveText('寫到一半');
    await rich(win, `cmt:${a}`).click();
    await page.keyboard.press('Escape');
    await expect(ask).toContainText('有尚未儲存或送出的內容');
    await ask.getByRole('button', { name: '取消' }).click();
    await rich(win, `cmt:${a}`).click();
    await page.keyboard.press('Control+Enter');
    await expect.poll(() => replies(api, c, a)).toEqual(['寫到一半']);
    await expect(rich(win, `cmt:${a}`)).toHaveText('');
    await expect(rich(win, `cmt:${a}`)).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(win).toHaveCount(0);
  });

  test('a comment that is refused stays in its box; one changed by somebody else is not written over', async ({ page, api, name }) => {
    const c = await api.card(name), s = await api.sub(c, '甲'), win = await openWindow(page, c, s), box = rich(win, `cmt:${s}`);
    await nextSave(page, { status: 400, json: { detail: '送不出去' } }, /\/comments$/);
    await box.click();
    await page.keyboard.type('留著');
    await page.keyboard.press('Control+Enter');
    await expect(page.locator('.toast', { hasText: '送不出去' })).toBeVisible();
    await expect(box).toHaveText('留著');
    await expect(at(win, `cmt:${s}:send`)).toBeEnabled();
    await page.keyboard.press('Control+Enter');
    await expect(cmts(win)).toHaveCount(1);
    await cmts(win).getByRole('button', { name: '編輯' }).click();
    await expect(win.locator('.kb-nav-cmt.is-edit .ProseMirror')).toBeFocused();
    await page.keyboard.type('我的');
    await nextSave(page, { status: 409, json: { detail: '改過了' } }, /\/comments\/\d+$/);
    await page.keyboard.press('Control+Enter');
    await expect(page.locator('.toast', { hasText: '這則留言剛被別人修改' })).toBeVisible();
    await expect(win.locator('.kb-nav-cmt.is-edit .ProseMirror')).toContainText('我的');
    await win.locator('.kb-nav-cmt.is-edit').getByRole('button', { name: '取消' }).click();
    await expect(cmts(win)).toContainText('留著');
  });

  test('排程: milestone, predecessors with their days, the way to them, the real start; open and shut is remembered', async ({ page, api, name }) => {
    const c = await api.card(name), a = await api.sub(c, `${name}-到貨`, { due_at: day(2) }), s = await api.sub(c, '上架');
    const now = async () => (await api.subs(c))[s], win = await openWindow(page, c, s), sched = win.locator('.kb-nav-sched');
    const mile = sched.getByRole('checkbox');
    await mile.click();
    await expect(page.locator('.toast', { hasText: '里程碑需要到期日' })).toBeVisible();
    await expect(mile).not.toBeChecked();
    await at(win, `due_at:${s}`).fill(day(6));
    await at(win, `due_at:${s}`).press('Enter');
    await expect.poll(async () => (await now()).due_at).toBe(day(6));
    await win.locator('.kb-nav-label').click();
    await expect(sched.locator('.kb-nav-sstate')).toHaveText('準時');
    await mile.click();
    await expect.poll(async () => (await now()).milestone).toBeTruthy();
    await win.locator('.kb-nav-label').click();
    await expect(win.locator('.kb-sf-f[data-f=start_at]')).toContainText('里程碑');
    await sched.locator('.kb-dep-find').fill(`${name}-到貨`);
    await page.locator('.kb-dep-opt').first().click();
    await expect(sched.locator('.kb-dep-chip')).toHaveCount(1);
    await expect.poll(async () => (await now()).deps.map(d => [d.key, d.lag || 0])).toEqual([[`s:${a}`, 0]]);
    await expect(sched.locator('.kb-dep-title')).toHaveText(`${name}-到貨`);
    await sched.locator('.kb-dep-lag').fill('3');
    await sched.locator('.kb-dep-lag').press('Tab');
    await expect.poll(async () => (await now()).deps.map(d => [d.key, d.lag || 0])).toEqual([[`s:${a}`, 3]]);
    await sched.locator('input[type=date]').first().fill(day(-1));
    await sched.locator('input[type=date]').first().press('Enter');
    await expect.poll(async () => (await now()).started_at?.slice(0, 10)).toBe(day(-1));
    await sched.locator('.kb-dep-title').click();                            // the predecessor is on this card: the window goes there
    await expect(h1(win)).toHaveText(`${name}-到貨`);
    await at(win, `row:${s}`).click();
    await sched.getByRole('button', { name: '移除前置任務' }).click();
    await expect.poll(async () => ((await now()).deps || []).length).toBe(0);
    await expect(sched).toContainText('沒有前置任務');
    await at(win, 'toggle:kb-nav-sched').click();
    await expect(sched.locator('.kb-sched')).toHaveCount(0);
    await expect(at(win, 'toggle:kb-nav-sched')).toBeFocused();
    await at(win, `row:${a}`).click();
    await expect(sched.locator('.kb-sched')).toHaveCount(0);
    expect(await page.evaluate(() => TT.store.get('kb-nav-sched-open'))).toBe(false);
    await at(win, 'toggle:kb-nav-sched').click();
  });

  test('a predecessor on another card: its window opens; a card: the editor', async ({ page, api, name }) => {
    const other = await api.card(`${name}-別張`), o = await api.sub(other, '別張的'), c = await api.card(name);
    const s = await api.sub(c, '甲', { deps: [{ key: `s:${o}`, lag: 0 }, { key: `t:${other}`, lag: 0 }] });
    let win = await openWindow(page, c, s);
    await win.locator('.kb-dep-title').first().click();
    await expect(h1(win)).toHaveText('別張的');
    await expect(win.locator('.kb-nav-crumb').first()).toHaveText(`${name}-別張`);
    await page.keyboard.press('Escape');
    await expect(win).toHaveCount(0);
    win = await openWindow(page, c, s);
    await win.locator('.kb-dep-title').nth(1).click();
    await expect(page.getByRole('dialog', { name: '編輯卡片' })).toContainText(`${name}-別張`);
  });

  test('the baseline follows the dates as they are now', async ({ page, api, name }) => {
    const c = await api.card(name), s = await api.sub(c, '甲', { start_at: day(1), due_at: day(4) }), win = await openWindow(page, c, s), sched = win.locator('.kb-nav-sched');
    page.on('dialog', d => d.accept());
    await at(win, `due_at:${s}`).fill(day(5));
    await at(win, `due_at:${s}`).press('Enter');
    await expect.poll(async () => (await api.subs(c))[s].due_at).toBe(day(5));
    await win.locator('.kb-nav-label').click();
    await sched.getByRole('button', { name: '設定基準線' }).click();
    await expect.poll(async () => { const t = (await api.subs(c))[s]; return [t.base_start, t.base_due].map(x => x?.slice(0, 10)); }).toEqual([day(1), day(5)]);
    await at(win, `due_at:${s}`).fill(day(8));
    await at(win, `due_at:${s}`).press('Enter');
    await win.locator('.kb-nav-label').click();
    await expect(sched.locator('.kb-nav-sstate')).toHaveText('延誤 3 天');
    await expect(sched.locator('.kb-sched-base')).toContainText('延誤 3 天');
    await sched.getByLabel('原定到期').fill(day(8));
    await sched.getByLabel('原定到期').press('Enter');
    await expect.poll(async () => (await api.subs(c))[s].base_due.slice(0, 10)).toBe(day(8));
    await win.locator('.kb-nav-label').click();
    await expect(sched.locator('.kb-nav-sstate')).toHaveText('準時');
  });

  test('reminder: only with a due date; the line under it says when', async ({ page, api, name }) => {
    const c = await api.card(name), s = await api.sub(c, '甲'), win = await openWindow(page, c, s), box = win.locator('.kb-nav-remindbox');
    await sideOpen(win, 'kb-nav-remindbox');
    const pick = at(win, `remind:${s}`);
    await expect(pick).toBeDisabled();
    await expect(box).toContainText('沒有到期日就不會提醒');
    await at(win, `due_at:${s}`).fill(day(6));
    await at(win, `due_at:${s}`).press('Enter');
    await expect(pick).toBeEnabled();                                        // at once, while the date still has the focus
    await expect(box).toContainText('當天結束前');
    await pick.selectOption('1440');
    await expect.poll(async () => (await api.subs(c))[s].remind).toBe(1440);
    await expect(box).toContainText('提醒：');
    await expect(at(win, 'toggle:kb-nav-remindbox')).toContainText('附件 0');
    await pick.selectOption('');
    await expect.poll(async () => (await api.subs(c))[s].remind).toBeNull();
    await expect(at(win, 'toggle:kb-nav-remindbox')).toContainText('不提醒');
  });

  test('files: chosen, pasted, dropped, taken away', async ({ page, api, name }) => {
    const c = await api.card(name), s = await api.sub(c, '甲'), win = await openWindow(page, c, s), box = win.locator('.kb-nav-remindbox');
    const names = async () => ((await api.comments(c)).find(x => x.id === s).images || []).map(f => f.name).sort();
    await give(win, 'paste', [['貼上.png', 'image/png']]);
    await expect.poll(names).toEqual(['貼上.png']);
    await expect(toast(win)).toHaveText('已附加：貼上.png');
    await expect(at(win, 'toggle:kb-nav-remindbox')).toContainText('附件 1');
    await expect(box.locator('.kb-nav-remind')).toBeVisible();               // opened, so that the file can be seen
    await give(win, 'over', [['x.txt', 'text/plain']]);
    await expect(win.locator('.kb-nav-dropmask')).toHaveText('放開：附加到 A');
    await give(win, 'drop', [['拖曳.txt', 'text/plain'], ['不行.exe', 'application/octet-stream']]);
    await expect(win.locator('.kb-nav-dropmask')).toBeHidden();
    await expect.poll(names).toEqual(['拖曳.txt', '貼上.png']);
    const chooser = page.waitForEvent('filechooser');
    await at(win, `addfile:${s}`).click();
    await (await chooser).setFiles([{ name: 'plan.txt', mimeType: 'text/plain', buffer: Buffer.from('plan') }]);
    await expect(at(win, 'toggle:kb-nav-remindbox')).toContainText('附件 3');
    await expect.poll(async () => (await names()).length).toBe(3);
    const x = box.locator('.kb-file', { hasText: 'plan.txt' }).getByRole('button');
    page.once('dialog', d => d.dismiss());
    await x.click();
    expect((await names()).length).toBe(3);
    page.once('dialog', d => d.accept());
    await x.click();
    await expect(toast(win)).toHaveText('已移除：plan.txt');
    await expect(at(win, 'toggle:kb-nav-remindbox')).toContainText('附件 2');
    await expect.poll(async () => (await names()).length).toBe(2);
    await at(win, 'card').click();                                           // on the card nothing can be dropped
    await give(win, 'over', [['x.txt', 'text/plain']]);
    await expect(win.locator('.kb-nav-dropmask')).toBeHidden();
  });

  test('a file that is refused is taken off the list again', async ({ page, api, name }) => {
    const c = await api.card(name), s = await api.sub(c, '甲'), win = await openWindow(page, c, s);
    await page.route(/\/images$/, r => r.fulfill({ status: 400, json: { detail: '這個檔案不行' } }));
    await give(win, 'paste', [['壞的.png', 'image/png']]);
    await expect(page.locator('.toast', { hasText: '這個檔案不行' })).toBeVisible();
    await expect(at(win, 'toggle:kb-nav-remindbox')).toContainText('附件 0');
  });

  test.describe('an answer that comes after the person went on to another item', () => {
    test('a field, a name and a description: each lands on its own item', async ({ page, api, name }) => {
      const c = await api.card(name), a = await api.sub(c, '甲'), b = await api.sub(c, '乙'), win = await openWindow(page, c, a);
      const wait = await hold(page, /\/comments\/\d+(\/task)?$/, 'PUT');
      await at(win, `est:${a}`).fill('2');
      await at(win, `est:${a}`).press('Enter');
      await h1(win).click();
      await win.locator('.kb-nav-title-in').fill('甲改');
      await win.locator('.kb-nav-title-in').press('Enter');
      await at(win, `descview:${a}`).click();
      await expect(win.locator('.kb-nav-descsec .ProseMirror')).toBeFocused();
      await page.keyboard.type('甲的說明');
      await page.keyboard.press('Control+Enter');
      await wait.reached;
      await at(win, `row:${b}`).click();
      await at(win, `add:detail:${b}`).fill('乙的下層');
      await expect(at(win, `row:${a}`)).toContainText('甲改');
      wait.go();
      await expect.poll(async () => { const x = (await api.comments(c)).find(y => y.id === a); return [x.task.title, x.task.estimate_minutes, x.body]; }).toEqual(['甲改', 120, '甲的說明']);
      await page.waitForTimeout(500);
      await expect(h1(win)).toHaveText('乙');
      await expect(at(win, `est:${b}`)).toHaveValue('');
      await expect(at(win, `add:detail:${b}`)).toBeFocused();
      await expect(at(win, `add:detail:${b}`)).toHaveValue('乙的下層');
      await at(win, `row:${a}`).click();
      await expect(at(win, `est:${a}`)).toHaveValue('2');
      await expect(at(win, `descview:${a}`)).toHaveText('甲的說明');
    });

    test('a comment: sent once, and gone from its box when the person comes back', async ({ page, api, name }) => {
      const c = await api.card(name), a = await api.sub(c, '甲'), b = await api.sub(c, '乙'), win = await openWindow(page, c, a);
      const wait = await hold(page, /\/comments$/);
      await rich(win, `cmt:${a}`).click();
      await page.keyboard.type('只要一則');
      await page.keyboard.press('Control+Enter');
      await wait.reached;
      await at(win, `row:${b}`).click();
      await expect(rich(win, `cmt:${b}`)).toHaveText('');
      await at(win, `row:${a}`).click();
      await expect(at(win, `cmt:${a}:send`)).toBeDisabled();
      await rich(win, `cmt:${a}`).click();
      await page.keyboard.press('Control+Enter');                            // once more: it is on its way already
      wait.go();
      await expect(cmts(win)).toHaveCount(1);
      await expect(rich(win, `cmt:${a}`)).toHaveText('');
      await expect(at(win, `cmt:${a}:send`)).toBeEnabled();
      await page.keyboard.press('Control+Enter');
      await page.waitForTimeout(300);
      expect(await replies(api, c, a)).toEqual(['只要一則']);
    });

    test('a new item: made below the one it was typed for, once', async ({ page, api, name }) => {
      const c = await api.card(name), a = await api.sub(c, '甲'), b = await api.sub(c, '乙'), win = await openWindow(page, c, a);
      const wait = await hold(page, /\/subtasks$/);
      await at(win, `add:detail:${a}`).fill('甲一');
      await at(win, `add:detail:${a}`).press('Enter');
      await page.waitForTimeout(100);
      await page.keyboard.press('Enter');                                    // pressed again before the answer
      await wait.reached;
      await at(win, `row:${b}`).click();
      await rich(win, `cmt:${b}`).click();
      await page.keyboard.type('在乙這裡');
      wait.go();
      await expect(at(win, `row:${a}`).locator('.kb-nav-meta')).toHaveText('0/1');
      if (vue) await expect(rich(win, `cmt:${b}`)).toBeFocused();             // the one before looks for the box of the other item
      await expect(rich(win, `cmt:${b}`)).toHaveText('在乙這裡');
      await at(win, `row:${a}`).click();
      await expect(at(win, `add:detail:${a}`)).toHaveValue('');
      expect(Object.values(await api.subs(c)).map(x => x.title).sort()).toEqual(['乙', '甲', '甲一'].sort());
    });

    test('a file: on the item it was dropped on', async ({ page, api, name }) => {
      const c = await api.card(name), a = await api.sub(c, '甲'), b = await api.sub(c, '乙'), win = await openWindow(page, c, a);
      const wait = await hold(page, /\/images$/), state = at(win, 'toggle:kb-nav-remindbox');
      await give(win, 'paste', [['甲的.png', 'image/png']]);
      await wait.reached;
      await at(win, `row:${b}`).click();
      await expect(state).toContainText('附件 0');
      await at(win, `row:${a}`).click();
      await expect(state).toContainText('附件 1');                             // on its way
      await at(win, `row:${b}`).click();
      wait.go();
      await expect(toast(win)).toHaveText('已附加：甲的.png');
      await expect(state).toContainText('附件 0');
      await at(win, `row:${a}`).click();
      await expect(state).toContainText('附件 1');
      await expect.poll(async () => (await api.comments(c)).map(x => (x.images || []).length)).toEqual([1, 0]);
    });
  });
});

// One after the other, as an account of its own: a person has one running timer, and starting it in one test would stop the one of another.
test.describe('time', () => {
  test.use({ who: 'lee' });
  test.describe.configure({ mode: 'default' });
  bothVersions(vue => {
    const log = async (api, c, s) => ((await api.comments(c)).find(x => x.id === s).task.entries || []).map(e => [e.minutes, e.note || '']).sort();
    const form = win => win.locator('.kb-nav-time .kb-time-form'), box = (win, n) => form(win).getByLabel(n, { exact: true });

    test('the timer: running, stopped, and what the time was for', async ({ page, api, name }) => {
      const c = await api.card(name), s = await api.sub(c, '甲'), win = await openWindow(page, c, s), timer = at(win, `timer:${s}`);
      await expect(win.locator('.kb-nav-time')).toContainText('還沒有工時紀錄');
      await timer.click();
      await expect(timer).toHaveText('■ 停止計時');
      await expect(timer).toBeFocused();
      await expect(toast(win)).toHaveText('開始計時：A');
      await expect(win.locator('.kb-nav-running .kb-sf-clock')).toHaveText(/^0:00:0\d$/);
      await expect(win.locator('.kb-nav-log')).toContainText('計時中…');
      await expect(at(win, 'st')).toContainText('進行中');
      const was = await win.locator('.kb-sf-clock').textContent();
      await expect(win.locator('.kb-sf-clock')).not.toHaveText(was);         // it counts
      await timer.click();
      await expect(form(win)).toContainText('計時已停止');
      await expect(box(win, '做了什麼')).toBeFocused();
      await expect(toast(win)).toHaveText('已停止計時：A');
      await page.keyboard.type('接線');
      await box(win, '小時').fill('1');
      await box(win, '分鐘').fill('30');
      await form(win).getByRole('button', { name: '儲存' }).click();
      await expect(form(win)).toHaveCount(0);
      await expect(toast(win)).toHaveText('已記錄工時：A');
      await expect(win.locator('.kb-nav-log')).toContainText('1h 30m');
      await expect(win.locator('.kb-nav-log')).toContainText('接線');
      await expect(win.locator('.kb-nav-time .kb-nav-mono').first()).toHaveText('1h 30m / —');
      expect(await log(api, c, s)).toEqual([[90, '接線']]);
      await timer.click();
      await expect(timer).toHaveText('■ 停止計時');
      await timer.click();
      await expect(form(win)).toBeVisible();
      await form(win).getByRole('button', { name: '略過' }).click();
      await expect(form(win)).toHaveCount(0);
      await expect(timer).toBeFocused();
      await page.keyboard.press('Escape');                                   // nothing is left open: no question
      await expect(win).toHaveCount(0);
    });

    test('the note after the timer: gone on to the next box the moment it is asked, the cursor stays there', async ({ page, api, name }) => {
      const c = await api.card(name), s = await api.sub(c, '甲'), win = await openWindow(page, c, s), timer = at(win, `timer:${s}`);
      await timer.click();
      await expect(timer).toHaveText('■ 停止計時');
      await expect(timer).toBeEnabled();
      await page.evaluate(() => new MutationObserver((_, me) => {
        const h = document.querySelector('.kb-nav-time .kb-time-form input');
        if (h) { me.disconnect(); setTimeout(() => h.focus(), 10); }
      }).observe(document.body, { childList: true, subtree: true }));
      await timer.click();
      await expect(box(win, '小時')).toBeFocused();
      await page.waitForTimeout(200);
      await expect(box(win, '小時')).toBeFocused();
    });

    test('the note after the timer: somebody who is in another box by the time the items have been read stays there', async ({ page, api, name }) => {
      const c = await api.card(name), s = await api.sub(c, '甲'), win = await openWindow(page, c, s), timer = at(win, `timer:${s}`);
      await timer.click();
      await expect(timer).toHaveText('■ 停止計時');
      await expect(timer).toBeEnabled();
      let go; const wait = new Promise(r => { go = r; });
      await page.route(new RegExp(`/api/tasks/${c}/comments$`), async r => { if (r.request().method() === 'GET') await wait; return r.fallback(); });
      await timer.click();
      await expect(box(win, '做了什麼')).toBeFocused();
      await page.keyboard.type('接線');
      await box(win, '小時').click();
      const read = page.waitForResponse(r => r.url().endsWith(`/api/tasks/${c}/comments`) && r.request().method() === 'GET');
      go();
      await read;
      await page.waitForTimeout(400);
      await expect(box(win, '小時')).toBeFocused();
      await expect(box(win, '做了什麼')).toHaveValue('接線');
    });

    test('the timer keeps the focus, also when the window is drawn again before its items have been read', async ({ page, api, name }) => {
      const c = await api.card(name), s = await api.sub(c, '甲'), win = await openWindow(page, c, s), timer = at(win, `timer:${s}`);
      let started = false;
      page.on('response', r => { if (r.url().endsWith('/timer')) started = true; });
      await page.route(`**/api/tasks/${c}/comments`, async r => { if (started) await new Promise(done => setTimeout(done, 700)); await r.fallback(); });
      await timer.click();
      await expect.poll(() => started).toBe(true);
      await page.evaluate(() => TTBoard.load(true));                         // somebody else changed something
      await expect(timer).toHaveText('■ 停止計時');
      await expect(timer).toBeFocused();
      await timer.click();
      await expect(form(win)).toContainText('計時已停止');
    });

    test('the note after a stop, untouched, does not keep the window open', async ({ page, api, name }) => {
      const c = await api.card(name), s = await api.sub(c, '甲'), win = await openWindow(page, c, s), timer = at(win, `timer:${s}`);
      await timer.click();
      await expect(timer).toHaveText('■ 停止計時');
      await timer.click();
      await expect(form(win)).toBeVisible();
      await win.getByRole('button', { name: '關閉視窗' }).click();
      await expect(win).toHaveCount(0);
      await expect(page.getByRole('alertdialog')).toHaveCount(0);
    });

    test('time is written down, changed and taken away by hand', async ({ page, api, name }) => {
      const c = await api.card(name), s = await api.sub(c, '甲', { estimate_minutes: 60 }), win = await openWindow(page, c, s), add = at(win, `addtime:${s}`);
      await add.click();
      await expect(add).toHaveAttribute('aria-expanded', 'true');
      await expect(box(win, '小時')).toBeFocused();
      await expect(box(win, '日期')).toHaveValue(day(0));
      await box(win, '小時').fill('0');
      await box(win, '分鐘').fill('0');
      await form(win).getByRole('button', { name: '記錄' }).click();
      await expect(page.locator('.toast', { hasText: '請輸入工時' })).toBeVisible();
      await box(win, '小時').fill('2');
      await box(win, '日期').fill(day(-1));
      await box(win, '做了什麼').fill('拉線');
      await box(win, '做了什麼').press('Enter');
      await expect(form(win)).toHaveCount(0);
      await expect(add).toBeFocused();
      await expect(win.locator('.kb-nav-log')).toContainText('2h');
      await expect(win.locator('.kb-nav-time .kb-nav-mono').first()).toHaveClass(/is-over/);
      const [e] = (await api.subs(c))[s].entries;
      expect([e.minutes, e.note, e.work_date]).toEqual([120, '拉線', day(-1)]);
      await at(win, `te:${e.id}`).click();
      await expect(form(win)).toContainText('修改這筆工時');
      await expect(box(win, '做了什麼')).toBeFocused();
      await expect(box(win, '小時')).toHaveValue('2');
      await box(win, '小時').fill('3');
      await page.keyboard.press('Escape');                                   // put away; the window stays
      await expect(form(win)).toHaveCount(0);
      await expect(win).toBeVisible();
      await at(win, `te:${e.id}`).click();
      await expect(box(win, '小時')).toHaveValue('2');
      await box(win, '小時').fill('4');
      await form(win).getByRole('button', { name: '儲存' }).click();
      await expect(win.locator('.kb-nav-log')).toContainText('4h');
      expect(await log(api, c, s)).toEqual([[240, '拉線']]);
      page.once('dialog', d => d.dismiss());
      await at(win, `tx:${e.id}`).click();
      expect((await log(api, c, s)).length).toBe(1);
      page.once('dialog', d => d.accept());
      await at(win, `tx:${e.id}`).click();
      await expect(win.locator('.kb-nav-log')).toHaveCount(0);
      expect(await log(api, c, s)).toEqual([]);
    });

    test('what is typed for one entry is not found in the form of another', async ({ page, api, name }) => {
      const c = await api.card(name), s = await api.sub(c, '甲');
      await api.call('POST', `/api/tasks/${c}/comments/${s}/time`, { minutes: 60, note: '舊的', work_date: day(-1) });
      const [e] = (await api.subs(c))[s].entries, win = await openWindow(page, c, s);
      await at(win, `addtime:${s}`).click();
      await box(win, '小時').fill('5');
      await box(win, '做了什麼').fill('新的一筆');
      await at(win, `te:${e.id}`).click();
      await expect(form(win)).toContainText('修改這筆工時');
      await expect(box(win, '小時')).toHaveValue('1');
      await expect(box(win, '做了什麼')).toHaveValue('舊的');
    });

    test('the time being filled in stays while another field is saved and somebody else changes something', async ({ page, api, name }) => {
      const c = await api.card(name), s = await api.sub(c, '甲'), win = await openWindow(page, c, s);
      await at(win, `addtime:${s}`).click();
      await box(win, '小時').fill('2');
      await box(win, '分鐘').fill('15');
      await box(win, '做了什麼').fill('盤點');
      await at(win, `est:${s}`).fill('4');
      await at(win, `est:${s}`).press('Enter');
      await expect.poll(async () => (await api.subs(c))[s].estimate_minutes).toBe(240);
      await api.sub(c, '別人加的');
      await expect(at(win, 'card')).toContainText('0/2', { timeout: 15000 });
      await win.locator('.kb-nav-label').click();
      for (const [n, v] of [['小時', '2'], ['分鐘', '15'], ['做了什麼', '盤點']]) await expect(box(win, n)).toHaveValue(v);
      await win.getByRole('button', { name: '關閉視窗' }).click();
      await expect(page.getByRole('alertdialog')).toContainText('有尚未儲存或送出的內容');
      await page.getByRole('alertdialog').getByRole('button', { name: '仍要關閉' }).click();
      await expect(win).toHaveCount(0);
    });

    test('the timer and an entry, answered after the person went on to another item', async ({ page, api, name }) => {
      const c = await api.card(name), a = await api.sub(c, '甲'), b = await api.sub(c, '乙'), win = await openWindow(page, c, a);
      const wait = await hold(page, /\/timer$/);
      await at(win, `timer:${a}`).click();
      await wait.reached;
      await at(win, `row:${b}`).click();
      await expect(at(win, `timer:${b}`)).toBeEnabled();
      await at(win, `row:${a}`).click();
      await expect(at(win, `timer:${a}`)).toBeDisabled();                    // it was pressed already
      await at(win, `row:${b}`).click();
      await at(win, `add:detail:${b}`).fill('打字');
      const read = page.waitForResponse(r => r.url().endsWith(`/api/tasks/${c}/comments`));
      wait.go();
      await expect(toast(win)).toHaveText('開始計時：A');
      await read;                                                             // the items after it are read and drawn: only then does it show whether the focus stays
      await page.waitForTimeout(200);
      await expect(at(win, `timer:${b}`)).toHaveText('▶ 計時');
      await expect(at(win, `add:detail:${b}`)).toBeFocused();
      await expect(at(win, `add:detail:${b}`)).toHaveValue('打字');
      await at(win, `row:${a}`).click();
      await expect(at(win, `timer:${a}`)).toHaveText('■ 停止計時');
      await expect(at(win, `timer:${a}`)).toBeEnabled();
      await page.unrouteAll({ behavior: 'ignoreErrors' });
      const slow = await hold(page, /\/time$/);
      await at(win, `addtime:${a}`).click();
      await box(win, '小時').fill('2');
      await form(win).getByRole('button', { name: '記錄' }).click();
      await slow.reached;
      await at(win, `row:${b}`).click();
      await at(win, `addtime:${b}`).click();
      await box(win, '小時').fill('3');
      slow.go();
      await expect(toast(win)).toHaveText('已記錄工時：A');
      await page.waitForTimeout(400);
      await expect(box(win, '小時')).toHaveValue('3');                         // the form of the other item stays as it is
      expect((await log(api, c, a)).filter(([m]) => m === 120).length).toBe(1);
    });
  });
});
