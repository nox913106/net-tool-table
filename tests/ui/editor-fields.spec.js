/* The fields of the card editor: person, dates, kind, tags, reminder, schedule, description. Each saves by itself, with the value it was based on. */
const { test, expect, day, openEditor, bothVersions, sentBy, nextSave } = require('./app');

const row = (ed, label) => ed.locator('.kb-ed-prop', { has: ed.page().locator('.kb-ed-pl > span', { hasText: new RegExp(`^${label}$`) }) });
const open = async (ed, label) => { await row(ed, label).locator('.kb-ed-pv').click(); await expect(row(ed, label)).toHaveClass(/is-open/); return row(ed, label); };
const slash = d => d.replaceAll('-', '/');
const answer = (page, yes) => new Promise(done => page.once('dialog', async d => { done(d.message()); await (yes ? d.accept() : d.dismiss()); }));

bothVersions(vue => {
  test('負責人: found by name, added, taken away', async ({ page, api, name }) => {
    const c = await api.card(name);
    const ed = await openEditor(page, name);
    await expect(row(ed, '負責人')).toContainText('未指派');
    const r = await open(ed, '負責人');
    const box = r.getByRole('textbox', { name: '指派負責人' });
    await expect(box).toBeFocused();
    const sent = sentBy(page);
    await box.pressSequentially('amy');
    await page.locator('.mention-pop').getByText('amy').first().click();
    await expect(box).toBeFocused();
    await box.pressSequentially('ben');                    // at once: the search is not dropped by the box having been left for a moment
    await expect(page.locator('.mention-pop').getByText('ben').first()).toBeVisible();
    await expect(r.locator('.kb-person')).toHaveCount(1);
    await expect.poll(async () => (await api.get(c)).assignees.map(p => p.username)).toEqual(['amy']);
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await api.get(c)).assignees.map(p => p.username).sort()).toEqual(['amy', 'ben']);
    await r.locator('.kb-person', { hasText: (await api.get(c)).assignees.find(p => p.username === 'amy').name }).getByRole('button').click();
    await expect.poll(async () => (await api.get(c)).assignees.map(p => p.username)).toEqual(['ben']);
    expect(sent.map(([, b]) => b)).toEqual([{ assignees: ['amy'], if_match: { assignees: [] } }, { assignees: ['amy', 'ben'], if_match: { assignees: ['amy'] } }, { assignees: ['ben'], if_match: { assignees: ['amy', 'ben'] } }]);
    await ed.locator('.kb-ed-label').click();
    await expect(r).not.toHaveClass(/is-open/);
    await expect(r.locator('.kb-ed-person')).toHaveCount(1);
  });

  test('期間: dates, times and the quick chips', async ({ page, api, name }) => {
    const c = await api.card(name, { remind: 60 });
    const ed = await openEditor(page, name);
    const r = await open(ed, '期間');
    await expect(ed.getByLabel('開始日')).toBeFocused();
    const sent = sentBy(page);
    const kept = async () => { const t = await api.get(c); return [t.start_at, t.due_at]; };
    const line = i => r.locator('.kb-ed-dt').nth(i);
    await line(1).getByRole('button', { name: '一週後' }).click();
    await expect.poll(kept).toEqual([null, day(7)]);
    await line(0).getByRole('button', { name: '明天' }).click();
    await expect.poll(kept).toEqual([day(1), day(7)]);
    await ed.getByLabel('到期時間').fill('17:30');
    await ed.getByLabel('到期時間').blur();
    await expect.poll(kept).toEqual([day(1), `${day(7)}T17:30`]);
    await expect(r.locator('.kb-ed-hint')).toContainText('提醒：');
    await line(0).getByRole('button', { name: '清除' }).click();
    await expect.poll(kept).toEqual([null, `${day(7)}T17:30`]);
    expect(sent[0]).toEqual([`PUT /api/tasks/${c}`, { start_at: null, due_at: day(7), if_match: { start_at: null, due_at: null } }]);
    expect(sent.at(-1)[1]).toEqual({ start_at: null, due_at: `${day(7)}T17:30`, if_match: { start_at: day(1), due_at: `${day(7)}T17:30` } });
    await ed.locator('.kb-ed-label').click();
    await expect(row(ed, '期間')).toContainText(`— → ${slash(day(7))} 17:30`);
  });

  test('期間: a typed date is stored by leaving it, and Esc before that drops it', async ({ page, api, name }) => {
    const c = await api.card(name, { due_at: day(3) });
    const ed = await openEditor(page, name);
    await open(ed, '期間');
    const sent = sentBy(page);
    await ed.getByLabel('到期日').fill(day(9));
    await ed.getByLabel('到期日').press('Escape');
    await expect(row(ed, '期間')).not.toHaveClass(/is-open/);
    await expect(row(ed, '期間').locator('.kb-ed-pv')).toBeFocused();
    await page.waitForTimeout(1800);                                          // longer than a typed date waits
    expect(sent).toEqual([]);
    await open(ed, '期間');
    await expect(ed.getByLabel('到期日')).toHaveValue(day(3));
    await ed.getByLabel('到期日').fill(day(9));
    await ed.locator('.kb-ed-label').click();
    await expect.poll(async () => (await api.get(c)).due_at).toBe(day(9));
    expect(sent.length).toBe(1);
  });

  test('期間: open while somebody else changes it, nothing is stored that was not typed', async ({ page, api, name }) => {
    const c = await api.card(name, { due_at: day(3) });
    const ed = await openEditor(page, name);
    await open(ed, '期間');
    const sent = sentBy(page);
    await api.call('PUT', `/api/tasks/${c}`, { due_at: day(12), title: `${name}-後` });
    await expect(ed.locator('h1.kb-ed-title')).toHaveText(`${name}-後`);
    await ed.getByLabel('到期日').focus();
    await ed.locator('.kb-ed-label').click();
    await expect(row(ed, '期間')).toContainText(slash(day(12)));
    expect(sent).toEqual([]);
    await open(ed, '期間');
    await expect(ed.getByLabel('到期日')).toHaveValue(day(12));
    await ed.getByLabel('到期日').fill(day(3));                               // the value it had when the window opened
    await ed.getByLabel('到期日').press('Enter');
    await expect.poll(async () => (await api.get(c)).due_at).toBe(day(3));
  });

  test('期間: refused, it stays open with the reason; the other value of a conflict can be taken', async ({ page, api, name }) => {
    const c = await api.card(name, { due_at: day(3) });
    const ed = await openEditor(page, name);
    const r = await open(ed, '期間');
    await nextSave(page, { status: 400, json: { detail: '這天不行' } });
    await ed.getByLabel('到期日').fill(day(5));
    await ed.getByLabel('到期日').press('Enter');
    await expect(r.getByRole('alert')).toHaveText('這天不行');
    await ed.locator('.kb-ed-label').click();
    await expect(r).toHaveClass(/is-open/);                                   // a refused value stays
    await expect(ed.getByLabel('到期日')).toHaveValue(day(5));
    await ed.getByLabel('到期日').press('Escape');
    await expect(r).not.toHaveClass(/is-open/);
    await expect(r).toContainText(slash(day(3)));
    await open(ed, '期間');
    await api.call('PUT', `/api/tasks/${c}`, { due_at: day(6) });
    await ed.getByLabel('到期日').fill(day(8));
    await ed.getByLabel('到期日').press('Enter');
    await expect(r.locator('.kb-ed-conflict')).toContainText('「到期」剛被別人改成');
    await r.getByRole('button', { name: '用對方的' }).click();
    await expect(r.locator('.kb-ed-conflict')).toHaveCount(0);
    await expect(r).toContainText(slash(day(6)));
    expect((await api.get(c)).due_at).toBe(day(6));
  });

  test('期間 and 重複: taking the due date away asks, and takes the repetition with it', async ({ page, api, name }) => {
    const c = await api.card(name, { due_at: day(3), repeat: 'daily' });
    const ed = await openEditor(page, name);
    const r = await open(ed, '期間');
    const clear = r.locator('.kb-ed-dt').nth(1).getByRole('button', { name: '清除' });
    const no = answer(page, false);
    await clear.click();
    expect(await no).toContain('清除到期日也會取消重複');
    await expect(ed.getByLabel('到期日')).toHaveValue(day(3));
    const yes = answer(page, true);
    await clear.click();
    await yes;
    await expect.poll(async () => { const t = await api.get(c); return [t.due_at, t.repeat]; }).toEqual([null, null]);
    await expect(row(ed, '提醒')).toContainText('不提醒・不重複');
  });

  test('類型: a project of its own, a project it belongs to, the numbering', async ({ page, api, name }) => {
    const p = await api.card(`${name}-專案`, { kind: 'project' });
    const c = await api.card(`${name}-卡`);
    await api.sub(c, '一');
    const ed = await openEditor(page, `${name}-卡`);
    const r = await open(ed, '類型');
    await expect(ed.locator('.kb-ed-tcode').first()).toHaveText('A');
    const sent = sentBy(page);
    if (vue) {                                                                  // at the top of the editor (into-project.spec.js)
      await ed.locator('.kb-ed-proj').click();
      await page.getByRole('menuitemradio', { name: `${name}-專案` }).click();
    } else {
      await r.getByLabel('歸屬專案').focus();                                     // as a person does; selectOption() alone does not
      await r.getByLabel('歸屬專案').selectOption(String(p));
      await expect(r.getByLabel('歸屬專案')).toBeFocused();
    }
    await expect.poll(async () => (await api.get(c)).project_id).toBe(p);
    if (vue) await open(ed, '類型');                                             // left for the menu: closed
    await r.getByLabel('階層前綴').selectOption('num');
    await expect.poll(async () => (await api.get(c)).outline_style).toBe('num');
    await expect(ed.locator('.kb-ed-tcode').first()).toHaveText('1');           // the subtasks beside it follow
    await r.getByRole('button', { name: '專案', exact: true }).click();
    await expect.poll(async () => (await api.get(c)).kind).toBe('project');
    await expect(ed.locator('.kb-ed-label')).toHaveText('編輯卡片 // 專案');
    await expect(r.getByLabel('歸屬專案')).toHaveCount(0);
    const no = answer(page, false);
    await r.getByRole('button', { name: '一般（維運）', exact: true }).click();
    expect(await no).toContain('改成一般卡片後');
    expect((await api.get(c)).kind).toBe('project');
    const yes = answer(page, true);
    await r.getByRole('button', { name: '一般（維運）', exact: true }).click();
    await yes;
    await expect.poll(async () => (await api.get(c)).kind).toBe('ops');
    await expect(r.getByRole('button', { name: '一般（維運）', exact: true })).toBeFocused();
    expect(sent.slice(0, 3).map(([, b]) => b)).toEqual([{ project_id: p, if_match: { project_id: null } }, { outline_style: 'num', if_match: { outline_style: null } }, { kind: 'project', if_match: { kind: 'ops' } }]);
  });

  test('標籤: Enter and a comma add, Backspace takes the last away, leaving keeps the word typed', async ({ page, api, name }) => {
    const known = `常用${name.slice(-4)}`;
    for (let i = 0; i < 4; i++) await api.card(`${name}-別張${i}`, { tags: [known] });      // used often enough to be offered among the tags of the other tests
    const c = await api.card(`${name}-這張`);
    const ed = await openEditor(page, `${name}-這張`);
    const r = await open(ed, '標籤');
    const box = r.locator('.kb-tag-input');
    const kept = async () => (await api.get(c)).tags;
    await expect(box).toBeFocused();
    await page.keyboard.type('#機房,');
    await expect.poll(kept).toEqual(['機房']);
    await page.keyboard.type('網路');
    await page.keyboard.press('Enter');
    await expect.poll(kept).toEqual(['機房', '網路']);
    await expect(box).toHaveValue('');
    await expect(box).toBeFocused();
    await page.keyboard.type('機房');
    await page.keyboard.press('Enter');                                       // it has that one
    await page.keyboard.press('Backspace');
    await expect.poll(kept).toEqual(['機房']);
    await r.locator('.kb-tag-sug', { hasText: known }).click();                 // one of the known ones
    await expect.poll(kept).toEqual(['機房', known]);
    await r.locator('.kb-tag-edit .kb-tag', { hasText: '機房' }).getByRole('button').click();
    await expect.poll(kept).toEqual([known]);
    await box.fill('還沒按');
    await ed.locator('.kb-ed-label').click();
    await expect.poll(kept).toEqual([known, '還沒按']);
    await expect(r).not.toHaveClass(/is-open/);
    await open(ed, '標籤');
    for (const x of ['三', '四', '五', '六', '七', '八', '九']) { await box.fill(x); await box.press('Enter'); }
    await expect(page.locator('.toast', { hasText: '最多 8 個標籤' })).toBeVisible();
    await expect.poll(async () => (await kept()).length).toBe(8);
  });

  test('提醒 and 重複', async ({ page, api, name }) => {
    const c = await api.card(name, { due_at: day(4) });
    const ed = await openEditor(page, name);
    const r = await open(ed, '提醒');
    const kept = async () => { const t = await api.get(c); return [t.remind, t.repeat, t.repeat_every]; };
    await r.getByRole('combobox', { name: '提醒' }).selectOption('60');
    await expect.poll(async () => (await kept())[0]).toBe(60);
    await expect(r).toContainText('提醒：');
    await r.getByRole('combobox', { name: '重複' }).selectOption('weekly');
    const wd = new Date(`${day(4)}T00:00`).getDay() || 7;
    await expect.poll(kept).toEqual([60, `weekly:${wd}`, 1]);                  // the weekday of the due date
    await expect(r.locator('.kb-wd[aria-pressed="true"]')).toHaveCount(1);
    const other = wd === 1 ? 2 : 1;
    await r.locator(`.kb-wd[data-d="${other}"]`).click();
    await expect.poll(kept).toEqual([60, `weekly:${[wd, other].sort((a, b) => a - b).join(',')}`, 1]);
    await r.getByLabel('每幾個單位重複一次').fill('2');
    await r.getByLabel('每幾個單位重複一次').press('Tab');
    await expect.poll(async () => (await kept())[2]).toBe(2);
    await expect(r.locator('.kb-repeat-hint')).toContainText('結案後下一張');
    await r.getByRole('combobox', { name: '重複' }).selectOption('');
    await expect.poll(async () => (await kept())[1]).toBeNull();
    await expect(r.locator('.kb-weekdays')).toBeHidden();
    await expect(r.locator('.kb-every-box')).toBeHidden();
  });

  test('排程: opens and is remembered; a milestone needs a date; a predecessor, its days, the real start', async ({ page, api, name }) => {
    const c = await api.card(`${name}-甲`, { status: 'new' }), d = await api.card(`${name}-乙`);
    const ed = await openEditor(page, `${name}-甲`);
    const s = ed.locator('.kb-ed-sched');
    if (await s.locator('.kb-ed-sched-toggle').getAttribute('aria-expanded') === 'true') await s.locator('.kb-ed-sched-toggle').click();
    await expect(s.locator('.kb-ed-sched-sum')).toHaveText('還沒開始・無前置任務・非里程碑');
    await s.locator('.kb-ed-sched-toggle').click();
    await expect(s.locator('.kb-sched')).toBeVisible();
    await s.getByRole('checkbox').check();
    await expect(s.getByRole('alert')).toContainText('里程碑需要到期日');
    await s.getByRole('button', { name: '放棄這次修改' }).click();
    await expect(s.getByRole('alert')).toHaveCount(0);
    await expect(s.getByRole('checkbox')).not.toBeChecked();
    await s.locator('.kb-dep-find').fill(`${name}-乙`);
    await s.locator('.kb-dep-opt', { hasText: `${name}-乙` }).click();
    await expect.poll(async () => (await api.get(c)).deps.map(x => [x.key, x.lag])).toEqual([[`t:${d}`, 0]]);
    await s.locator('.kb-dep-lag').fill('3');
    await s.locator('.kb-dep-lag').press('Tab');
    await expect.poll(async () => (await api.get(c)).deps.map(x => x.lag)).toEqual([3]);
    await s.locator('input[type="date"]').first().fill(day(-1));
    await s.locator('input[type="date"]').first().press('Enter');
    await expect.poll(async () => (await api.get(c)).started_at?.slice(0, 10)).toBe(day(-1));
    await ed.locator('.kb-ed-label').click();
    await s.locator('.kb-dep-chip').getByRole('button', { name: '移除前置任務' }).click();
    await expect.poll(async () => (await api.get(c)).deps).toEqual([]);
    await s.locator('.kb-ed-sched-toggle').click();
    await expect(s.locator('.kb-ed-sched-sum')).toContainText('實際開始');
  });

  test('排程: made anew, the window stays where it was scrolled to', async ({ page, api, name }) => {
    await page.setViewportSize({ width: 1440, height: 600 });
    await api.card(name);
    const ed = await openEditor(page, name), s = ed.locator('.kb-ed-sched'), body = ed.locator('.kb-ed-body');
    if (await s.locator('.kb-ed-sched-toggle').getAttribute('aria-expanded') !== 'true') await s.locator('.kb-ed-sched-toggle').click();
    await s.getByRole('checkbox').check();
    await expect(s.getByRole('alert')).toBeVisible();
    await body.evaluate(x => { x.scrollTop = x.scrollHeight; });
    const [at, room] = await body.evaluate(x => [x.scrollTop, x.clientHeight]);
    expect(at).toBeGreaterThan(room / 4);
    await s.getByRole('button', { name: '放棄這次修改' }).click();
    await expect(s.getByRole('alert')).toHaveCount(0);
    expect(await body.evaluate(x => x.scrollTop)).toBe(await body.evaluate((x, was) => Math.min(was, x.scrollHeight - x.clientHeight), at));
  });

  test('排程: a milestone has only a due date', async ({ page, api, name }) => {
    const c = await api.card(name, { due_at: day(6) });
    const ed = await openEditor(page, name);
    const s = ed.locator('.kb-ed-sched');
    if (await s.locator('.kb-ed-sched-toggle').getAttribute('aria-expanded') === 'false') await s.locator('.kb-ed-sched-toggle').click();
    await s.getByRole('checkbox').check();
    await expect.poll(async () => (await api.get(c)).milestone).toBeTruthy();
    await expect(row(ed, '期間')).toContainText(`◆ ${slash(day(6))}`);
    const r = await open(ed, '期間');
    await expect(r.getByLabel('開始日')).toHaveCount(0);
    await r.getByRole('button', { name: '清除' }).click();
    await expect(r.getByRole('alert')).toContainText('里程碑需要到期日');
    expect((await api.get(c)).due_at).toBe(day(6));
  });

  test('說明: written, stored by Ctrl+Enter, 完成 and by leaving; Esc drops it', async ({ page, api, name }) => {
    const c = await api.card(name, { description: '第一行' });
    const ed = await openEditor(page, name);
    const view = ed.locator('.kb-ed-desc-view'), box = ed.locator('.kb-ed-sec .ProseMirror');
    const kept = async () => (await api.get(c)).description;
    const sent = sentBy(page);
    await view.click();
    await expect(box).toBeFocused();
    await page.keyboard.press('ControlOrMeta+End');
    await page.keyboard.type('不要的');
    await page.keyboard.press('Escape');
    await expect(view).toHaveText('第一行');
    expect(sent).toEqual([]);
    await view.focus();
    await page.keyboard.press('Enter');
    await expect(box).toBeFocused();
    await page.keyboard.press('ControlOrMeta+End');
    await page.keyboard.type('甲');
    await page.keyboard.press('ControlOrMeta+Enter');
    await expect(view).toHaveText('第一行甲');
    await expect.poll(kept).toBe('第一行甲');
    await view.click();
    await expect(box).toBeFocused();
    await page.keyboard.press('ControlOrMeta+End');
    await page.keyboard.type('乙');
    await ed.getByRole('button', { name: '完成', exact: true }).click();
    await expect.poll(kept).toBe('第一行甲乙');
    await view.click();
    await expect(box).toBeFocused();
    await page.keyboard.press('ControlOrMeta+End');
    await page.keyboard.type('丙');
    await ed.locator('.kb-ed-label').click();
    await expect.poll(kept).toBe('第一行甲乙丙');
    expect(sent.map(([, b]) => b)[0]).toEqual({ description: '第一行甲', if_match: { description: '第一行' } });
    await view.click();
    await expect(box).toBeFocused();
    await page.keyboard.press('ControlOrMeta+A');
    await page.keyboard.press('Delete');
    await ed.locator('.kb-ed-label').click();
    await expect(ed.locator('.kb-ed-desc-empty')).toHaveText('點一下加上說明');
    await expect.poll(kept).toBeFalsy();
  });

  test('說明: refused, it stays open as it was written', async ({ page, api, name }) => {
    await api.card(name, { description: '原文' });
    const ed = await openEditor(page, name);
    await nextSave(page, { status: 400, json: { detail: '太長了' } });
    await ed.locator('.kb-ed-desc-view').click();
    await expect(ed.locator('.kb-ed-sec .ProseMirror')).toBeFocused();
    await page.keyboard.press('ControlOrMeta+End');
    await page.keyboard.type('加上的');
    await page.keyboard.press('ControlOrMeta+Enter');
    await expect(ed.getByRole('alert').filter({ hasText: '太長了' })).toBeVisible();
    await expect(ed.locator('.kb-ed-sec .ProseMirror')).toHaveText('原文加上的');
    await ed.locator('.kb-ed-sec .ProseMirror').click();
    await page.keyboard.press('Escape');
    await expect(ed.locator('.kb-ed-desc-view')).toHaveText('原文');
    await expect(ed.getByRole('alert')).toHaveCount(0);
  });

  test('two fields changed quickly are both stored, and the second is not lost to the answer of the first', async ({ page, api, name }) => {
    const c = await api.card(name, { due_at: day(3) });
    await page.route(new RegExp(`/api/tasks/${c}$`), async r => { if (r.request().method() === 'PUT') await new Promise(z => setTimeout(z, 400)); await r.fallback(); });
    const ed = await openEditor(page, name);
    const r = await open(ed, '提醒');
    await r.getByRole('combobox', { name: '提醒' }).selectOption('60');
    await r.getByRole('combobox', { name: '重複' }).selectOption('daily');
    await expect(ed.locator('.kb-ed-status')).toHaveText('儲存中…');
    await expect(r.getByRole('combobox', { name: '重複' })).toHaveValue('daily');
    await expect.poll(async () => { const t = await api.get(c); return [t.remind, t.repeat]; }).toEqual([60, 'daily']);
    await expect(r.getByRole('combobox', { name: '提醒' })).toHaveValue('60');
    await expect(r.getByRole('combobox', { name: '重複' })).toHaveValue('daily');
    await expect(ed.locator('.kb-ed-status')).toContainText('所有修改都已自動儲存');
  });
});
