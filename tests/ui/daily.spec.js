/* 日報: the dialog that fills in the company's template (made with Vue: ui/src/report/Daily.vue; the one before it: dailyreport.js). */
const { test, expect, day, fits, chineseInput, onlyVue } = require('./app');
const { card, clone, openCards } = require('./cards');

const PICTURE = 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==';
const person = (name, f = {}) => ({ name, title: '', start: day(0), end: day(0), hours: 2.5, remarks: '', ...f });
const FILLED = {
  key: 'p1', project: { id: 1, title: '換機櫃' }, cards: [{ id: 1, title: '換機櫃' }], range: { start: day(0), end: day(0) },
  header: { employer: '甲公司', contractor: '', subcontractor: '', author: '測試主管', project_no: 'A-1', project_name: '換機櫃/二期', date: day(0), time: '09:00', location: '', pm: '測試甲', ehs: '' },
  risk_labels: ['高處作業', '感電'], risks: [true, false],
  sections: { before: [], live: [], work: [{ name: '拆線', date: day(0), author: '測試甲', done: true, ref: 's1' }, { name: '裝櫃', date: null, author: '', done: false, ref: 's2' }], issue: [{ name: '卡住：缺螺絲', date: day(-1), author: '測試乙', done: false, ref: 'b1' }], customer: [] },
  progress: { start_date: day(-2), start_time: '', end_date: null, end_time: '', delayed: '', pct: 50 }, note: '第一行\n第二行',
  photos: [1, 2, 3].map(id => ({ id, url: PICTURE, caption: `照片 ${id}`, date: day(0), include: true })),
  hseq: { itp: '', labels: [{ row: 6, label: '人數' }, { row: 8, label: '工時' }, { row: 12, label: '工具箱會議' }], groups: ['人力', '會議', '事件', '其他'], rows: { 6: [2, 5, ''], 8: ['5hr', '40hr', ''] }, team: [person('測試甲')], others: [] },
};
const SCOPES = [['card', '這張卡片'], ['project', '整個專案（含歸屬的卡片）', [4]]];

for (const vue of [true, false]) {
  test.describe(vue ? 'Vue' : 'before', () => {
    /** The dialog with what the server fills in. s.asked: what it was asked for, s.made: what is written into the template, s.fill / s.make: other answers */
    const open = async (page, { args = { scope: 'card', ids: [1], scopes: SCOPES }, ...more } = {}) => {
      const s = await openCards(page, { vue, at: '#/favorites', cards: [card(1, '換機櫃', 'ongoing')], notes: [] });
      Object.assign(s, { asked: [], made: [], fill: () => clone(FILLED), make: () => null }, more);
      await page.route('**/api/reports/daily/prefill?*', async r => {
        const q = Object.fromEntries(new URL(r.request().url()).searchParams);
        s.asked.push(q);
        const got = await s.fill(q, s.asked.length);
        return r.fulfill(got.refuse ? { status: 400, json: { detail: got.refuse } } : { json: got });
      });
      await page.route('**/api/reports/daily', async r => {
        s.made.push(r.request().postDataJSON());
        const no = await s.make(s.made.length);
        return r.fulfill(no ? { status: 400, json: { detail: no } } : { body: 'x', headers: { 'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent('日報 1.xlsx')}` } });
      });
      await page.evaluate(a => TTDaily.open(a), args);
      s.dlg = page.getByRole('dialog', { name: '日報' });
      s.go = s.dlg.locator('.modal-foot .btn-primary');
      await expect(s.dlg).toBeVisible();
      await expect(page.locator('body > .vue-page .dr-card, body > .modal .dr-card')).toHaveCount(1);
      return s;
    };
    const ready = async (page, more) => { const s = await open(page, more); await expect(s.go).toBeEnabled(); s.box = (label, n = 0) => s.dlg.getByLabel(label, { exact: true }).nth(n); return s; };
    const make = async (page, s) => { const n = s.made.length; await Promise.all([page.waitForEvent('download'), s.go.click()]); return s.made[n]; };
    const section = (s, name) => s.dlg.locator('.dr-sec', { hasText: name });
    const unfold = async s => { for (const x of ['潛在之風險評估 Risk Assessment', 'HSEQ']) await s.dlg.locator('summary', { hasText: x }).click(); await expect(s.dlg.locator('details:not([open])')).toHaveCount(0); };

    test('filled in, and written as it is', async ({ page }) => {
      const s = await ready(page);
      const zone = await page.evaluate(() => TT.zoneBody());
      expect(s.asked).toEqual([{ scope: 'card', ids: '1', start: day(0), end: day(0), ...Object.fromEntries(Object.entries(zone).map(([k, v]) => [k, String(v)])) }]);
      await expect(s.dlg.getByLabel('檔名').last()).toHaveValue(`${day(0)}_測試主管_換機櫃_二期`);
      await expect(s.box('業主 Employer')).toHaveValue('甲公司');
      await expect(s.box('時間 Time')).toHaveValue('09:00');
      await expect(s.box('總完成度 (%)')).toHaveValue('50');
      await expect(s.box('備註 Note')).toHaveValue('第一行\n第二行');
      await expect(section(s, '工作/Work').locator('.dr-row:not(.dr-head)')).toHaveCount(2);
      await expect(s.dlg.locator('summary')).toHaveText(['表頭', '潛在之風險評估 Risk Assessment', '施工工項 Construction items', '現場進度與備註', '現場照片 Onsite Picture（3 張）', 'HSEQ']);
      expect(await s.dlg.locator('details').evaluateAll(l => l.map(x => x.open))).toEqual([true, false, true, true, true, false]);
      await unfold(s);
      await expect(s.box('高處作業')).toBeChecked();
      await expect(s.box('感電')).not.toBeChecked();
      await expect(s.dlg.locator('.dr-hgroup')).toHaveCount(4);
      await expect(s.dlg.locator('.dr-hgroup').first().locator('.dr-hlabel')).toHaveText(['人數', '工時']);
      const sent = await make(page, s);
      expect(sent).toEqual({ key: 'p1', header: FILLED.header, risks: FILLED.risks, sections: FILLED.sections, progress: FILLED.progress, note: FILLED.note, photos: [1, 2, 3].map(id => ({ id, caption: `照片 ${id}` })),
        itp: '', hseq_rows: { ...FILLED.hseq.rows, 12: ['', '', ''] }, team: FILLED.hseq.team, others: [], filename: `${day(0)}_測試主管_換機櫃_二期` });
      await expect(page.getByText('已產出日報：日報 1.xlsx')).toBeVisible();
      await expect(s.go).toBeEnabled();
      await expect(s.go).toHaveText('產出 Excel');
      await expect(s.dlg).toBeVisible();
    });

    test('everything can be changed', async ({ page }) => {
      const s = await ready(page);
      await unfold(s);
      await s.box('地點 Location').fill('三樓');
      await s.box('感電').check();
      await s.box('高處作業').uncheck();
      const work = section(s, '工作/Work').locator('.dr-row:not(.dr-head)');
      await work.nth(1).locator('input').nth(0).fill('裝櫃完成');
      await work.nth(1).locator('input').nth(1).fill(day(1));
      await work.nth(1).locator('input[type="checkbox"]').check();
      await s.box('總完成度 (%)').fill('80');
      await s.box('結束日期').fill(day(1));
      await s.box('備註 Note').fill('改過');
      await s.box('7天ITP點預測').fill('無');
      const row = s.dlg.locator('.dr-hrow', { hasText: '工具箱會議' }).locator('input');
      await row.nth(0).fill('1');
      await row.nth(2).fill('準時');
      const team = s.dlg.locator('.dr-block', { hasText: 'HSEQ' }).locator('.dr-rows').first().locator('.dr-row:not(.dr-head)');
      await team.first().locator('input').nth(1).fill('工程師');
      await team.first().locator('input').nth(4).fill('3');
      await s.dlg.getByLabel('檔名').last().fill('  自己取的  ');
      const sent = await make(page, s);
      expect(sent.header.location).toBe('三樓');
      expect(sent.risks).toEqual([false, true]);
      expect(sent.sections.work[1]).toEqual({ name: '裝櫃完成', date: day(1), author: '', done: true, ref: 's2' });
      expect([sent.progress.pct, sent.progress.end_date, sent.note, sent.itp]).toEqual(['80', day(1), '改過', '無']);
      expect(sent.hseq_rows).toEqual({ 6: [2, 5, ''], 8: ['5hr', '40hr', ''], 12: ['1', '', '準時'] });
      expect(sent.team).toEqual([person('測試甲', { title: '工程師', hours: '3' })]);
      expect(sent.filename).toBe('自己取的');
    });

    test('rows are added and taken away, the others keep what was typed', async ({ page }) => {
      const s = await ready(page);
      await unfold(s);
      const live = section(s, '現場準備/Live Ready'), work = section(s, '工作/Work'), rows = x => x.locator('.dr-row:not(.dr-head)');
      await live.getByRole('button', { name: '新增一列' }).click();
      await expect(rows(live).locator('input').first()).toBeFocused();
      await page.keyboard.type('圍籬');
      await live.getByRole('button', { name: '新增一列' }).click();
      await page.keyboard.type('照明');
      await expect(rows(live)).toHaveCount(2);
      await rows(live).first().getByRole('button', { name: '刪除這一列' }).click();
      await expect(rows(live).locator('input').first()).toHaveValue('照明');
      await rows(work).nth(1).locator('input').first().fill('裝好了');
      await rows(work).first().getByRole('button', { name: '刪除這一列' }).click();
      await expect(rows(work).locator('input').first()).toHaveValue('裝好了');
      await s.dlg.getByRole('button', { name: '新增包商' }).click();
      await page.keyboard.type('乙包商');
      const sent = await make(page, s);
      expect(sent.sections.live).toEqual([{ name: '照明', date: day(0), author: '測試主管', done: false }]);
      expect(sent.sections.work.map(x => x.name)).toEqual(['裝好了']);
      expect(sent.others).toEqual([{ name: '乙包商', title: '', start: day(0), end: day(0), hours: '', remarks: '' }]);
    });

    test('the photos: which, in what order, and their words', async ({ page }) => {
      const s = await ready(page), tile = n => s.dlg.locator('.dr-photo').nth(n);
      await expect(tile(0).getByRole('button', { name: '往前' })).toBeDisabled();
      await expect(tile(2).getByRole('button', { name: '往後' })).toBeDisabled();
      await tile(2).getByRole('button', { name: '往前' }).click();
      await tile(0).getByRole('button', { name: '往後' }).click();
      await expect(s.dlg.locator('.dr-photo').getByLabel('照片說明')).toHaveCount(3);
      expect(await s.dlg.locator('.dr-photo').getByLabel('照片說明').evaluateAll(l => l.map(x => x.value))).toEqual(['照片 3', '照片 1', '照片 2']);
      await tile(1).getByRole('checkbox').uncheck();
      await expect(tile(1)).toHaveClass(/off/);
      await tile(2).getByLabel('照片說明').fill('門口');
      expect((await make(page, s)).photos).toEqual([{ id: 3, caption: '照片 3' }, { id: 2, caption: '門口' }]);
    });

    test('no photos', async ({ page }) => {
      const s = await ready(page, { fill: () => ({ ...clone(FILLED), photos: [] }) });
      await expect(s.dlg).toContainText('期間內這些卡片與留言沒有圖片');
      expect((await make(page, s)).photos).toEqual([]);
    });

    test('another range is read again: of the project, other days, or all of them', async ({ page }) => {
      const s = await ready(page, { fill: (q, n) => ({ ...clone(FILLED), note: `第 ${n} 次` }) });
      await s.box('範圍').selectOption('project');
      await s.box('開始日').fill(day(-7));
      await s.dlg.getByRole('button', { name: '重新帶入' }).click();
      await expect(s.box('備註 Note')).toHaveValue('第 2 次');
      expect(s.asked[1]).toMatchObject({ scope: 'project', ids: '4', start: day(-7), end: day(0) });
      await s.dlg.getByLabel('不限日期').check();
      await expect(s.box('開始日')).toBeDisabled();
      await expect(s.box('結束日')).toBeDisabled();
      await s.dlg.getByRole('button', { name: '重新帶入' }).click();
      await expect(s.box('備註 Note')).toHaveValue('第 3 次');
      expect(s.asked[2]).toMatchObject({ scope: 'project', ids: '4', start: '', end: '' });
      await s.dlg.getByLabel('不限日期').uncheck();
      await expect(s.box('開始日')).toBeEnabled();
      await expect(s.box('開始日')).toHaveValue(day(-7));
    });

    test('for one kind of range there is nothing to choose', async ({ page }) => {
      const s = await ready(page, { args: { scope: 'cards', ids: [1, 2] } });
      await expect(s.box('範圍').locator('option')).toHaveText(['選取的 2 張卡片']);
      expect(s.asked[0]).toMatchObject({ scope: 'cards', ids: '1,2' });
    });

    test('nothing to fill in with: why, and it can be tried again', async ({ page }) => {
      const s = await open(page, { fill: (q, n) => (n === 1 ? { refuse: '請選擇卡片或專案' } : clone(FILLED)) });
      await expect(s.dlg).toContainText('請選擇卡片或專案');
      await expect(s.go).toBeDisabled();
      await s.dlg.getByRole('button', { name: '重新帶入' }).click();
      await expect(s.go).toBeEnabled();
      await expect(s.dlg).not.toContainText('請選擇卡片或專案');
    });

    test('two readings: the last one asked for counts, whichever comes first', async ({ page }) => {
      let go = null;
      const s = await ready(page, { fill: async (q, n) => { if (n === 2) await new Promise(ok => { go = ok; }); return { ...clone(FILLED), note: `第 ${n} 次` }; } });
      await s.dlg.getByRole('button', { name: '重新帶入' }).click();
      await expect.poll(() => !!go).toBe(true);
      await expect(s.go).toBeDisabled();
      await s.dlg.getByRole('button', { name: '重新帶入' }).click();
      await expect(s.box('備註 Note')).toHaveValue('第 3 次');
      await s.box('備註 Note').fill('自己寫的');
      go();
      await page.waitForTimeout(200);
      await expect(s.box('備註 Note')).toHaveValue('自己寫的');
      expect((await make(page, s)).note).toBe('自己寫的');
    });

    test('not written: why, and what was typed is still there', async ({ page }) => {
      const s = await ready(page, { make: n => (n === 1 ? '範本缺少「工作」區塊' : null) });
      await s.box('備註 Note').fill('自己寫的');
      await s.go.click();
      await expect(page.getByText('產出失敗：範本缺少「工作」區塊')).toBeVisible();
      await expect(s.go).toBeEnabled();
      await expect(s.go).toHaveText('產出 Excel');
      expect((await make(page, s)).note).toBe('自己寫的');
    });

    test('Esc in a box or of an input method, or a press beside it, does not throw the report away; Esc elsewhere and 關閉視窗 do', async ({ page }) => {
      const s = await ready(page), box = s.box('備註 Note');
      await box.click();
      await (await chineseInput(page, []))('the note', box);
      await expect(s.dlg).toBeVisible();
      await page.mouse.click(5, 450);
      await expect(s.dlg).toBeVisible();
      await s.dlg.locator('summary').first().focus();
      await page.keyboard.press('Escape');
      await expect(s.dlg).toHaveCount(0);
      await page.evaluate(() => TTDaily.open({ scope: 'card', ids: [1] }));
      await s.dlg.getByRole('button', { name: '關閉視窗' }).click();
      await expect(s.dlg).toHaveCount(0);
    });

    test('on a phone it fits', async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 780 });
      const s = await ready(page);
      await fits(page);
      expect(await s.dlg.evaluate(x => { const r = x.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth; })).toBe(true);
    });

    test('a photo that is moved keeps the focus on its button', async ({ page }) => {
      onlyVue(vue, 'all photos are drawn again');
      const s = await ready(page);
      await s.dlg.locator('.dr-photo').nth(2).getByRole('button', { name: '往前' }).focus();
      await page.keyboard.press('Enter');
      await page.keyboard.press('Enter');
      expect(await s.dlg.locator('.dr-photo').getByLabel('照片說明').evaluateAll(l => l.map(x => x.value))).toEqual(['照片 3', '照片 1', '照片 2']);
    });
  });
}
