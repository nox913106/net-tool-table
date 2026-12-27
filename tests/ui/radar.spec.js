/* The radar in the corner of every page (made with Vue: ui/src/radar; the one before it: radar.js): what is late or in trouble, the radar of one project, and the list of the alerts. */
const { test, expect, day, onlyVue } = require('./app');
const { AMY, ANALYSIS, BEN, ME, card, clone, md, none, openCards, row, sub, subtasks } = require('./cards');

const CARDS = [
  card(1, '換機櫃', 'ongoing', { priority: 'high', due_at: day(-3) }),
  card(2, '盤點交換器', 'ongoing', { due_at: day(6), subtasks: subtasks([sub(21, '一樓', 'complete', AMY), sub(22, '二樓', 'new', BEN, { due_at: day(-1) }), sub(23, '三樓', 'new', null)], { below: [{ ...sub(24, '機櫃甲', 'new', BEN), parent: 23 }] }) }),
  card(3, '寫月報', 'new', { priority: 'low', due_at: day(0) }),
  card(4, '機房搬遷', 'ongoing', { kind: 'project', due_at: day(30), subtasks: subtasks([sub(41, '規劃', 'ongoing', AMY), sub(43, '搬運', 'new', BEN)]) }),
  card(5, '印標籤', 'pending', { project_id: 4, blocked: { reason: '缺標籤紙', since: '2026-01-05 02:00:00', by: '測試乙' } }),
  card(6, '續約', 'pending', { due_at: day(20) }),
  card(7, '舊合約', 'complete', { due_at: day(-9) }),
  card(8, '不做了', 'canceled', { due_at: day(-9) }),
];
const ROWS = [row(21, 2, '一樓', 'complete'), row(22, 2, '二樓', 'new', { due_at: day(-1) }), row(23, 2, '三樓', 'new'), row(24, 2, '機櫃甲', 'new', { parent: 23 }),
  row(41, 4, '規劃', 'ongoing'), row(42, 4, '看場地', 'ongoing', { parent: 41, due_at: day(-2) }), row(44, 4, '畫圖', 'new', { parent: 41, due_at: day(3) }), row(43, 4, '搬運', 'new'), row(45, 4, '搬完', 'new', { parent: 43, due_at: day(9), milestone: true })];
const bad = (type, key, on, title, f = {}) => ({ type, key, card: on, project: null, title, card_title: title, text: '', who: 2, who_name: '測試主管', ...f });
const PROBLEMS = [bad('overdue', 't:1', 1, '換機櫃', { text: '逾期 3 天' }), bad('overdue', 's:22', 2, '二樓', { card_title: '盤點交換器', text: '逾期 1 天', who: 4, who_name: '測試乙' }),
  bad('overdue', 's:42', 4, '看場地', { project: 4, card_title: '機房搬遷', text: '逾期 2 天', who: 3, who_name: '測試甲' }), bad('blocked', 't:5', 5, '印標籤', { project: 4, text: '缺標籤紙' }),
  bad('conflict', 's:44', 4, '畫圖', { project: 4, card_title: '機房搬遷', text: '比前置早開始', who: null, who_name: null }), bad('overload', 'u:3', null, '測試甲：本週超載', { card_title: '', text: '45 / 40 小時', who: 3, who_name: '測試甲' })];
const STATE = { ...clone(ANALYSIS), problems: PROBLEMS, load: [{ user: 3, name: '測試甲', over: true, weeks: [...Array(6)].map(() => ({ hours: 0, items: [] })) }], projects: [{ ...ANALYSIS.projects[0], problems: { ...none, overdue: 1, blocked: 1, conflict: 1 }, problem_items: 3, attached: [5] }] };

for (const vue of [true, false]) {
  test.describe(vue ? 'Vue' : 'before', () => {
    const open = async (page, more = {}) => {
      const { prefs, ...rest } = more, s = await openCards(page, { vue, at: '#/favorites', cards: CARDS, rows: ROWS, notes: [], analysis: STATE, prefs: { 'radar-open': true, ...prefs }, ...rest });
      const box = page.locator('.radar-float');
      await expect(box).toHaveCount(1);
      await expect(page.locator('.vue-page > .radar-float')).toHaveCount(vue ? 1 : 0);
      await expect(box.getByRole('tab', { name: /^警示/ })).toHaveText(`警示 ${(rest.analysis || STATE).problems.length}`);
      return Object.assign(s, { box, tip: box.locator('.radar-tip'), blip: k => box.locator('.radar-blips .radar-' + k), list: box.locator('.radar-alerts') });
    };
    /** The words of every item, in order (from the start again when it was all drawn anew meanwhile) */
    const tips = async (page, s) => {
      let out;
      await expect(async () => {
        out = [];
        for (const b of await s.box.locator('.radar-blip').all()) {
          await b.focus({ timeout: 1000 });
          await expect(s.tip).toBeVisible({ timeout: 700 });
          await expect(s.tip).not.toHaveText(out.at(-1) || '', { timeout: 700 });
          out.push(await s.tip.textContent());
        }
      }).toPass();
      return out.sort();
    };
    /** What was opened in the task window: [[card, path], …] (the window itself has its own tests) */
    const opened = async page => { await page.evaluate(() => { window.went = []; TTBoard.openNavigator = (c, path) => { went.push([c.id, path]); }; }); return () => page.evaluate(() => window.went); };
    const hexagon = async s => { await s.blip('proj').focus(); await s.blip('proj').press('Enter'); await expect(s.box.locator('.radar-crumb-t')).toHaveText('⬡ 機房搬遷'); };

    test('only what is late or in trouble is drawn, a project as one hexagon', async ({ page }) => {
      const s = await open(page);
      await expect(s.box.getByRole('img', { name: '任務雷達：越靠近中心越緊急；只畫出有問題的項目' })).toBeVisible();
      await expect(s.blip('card')).toHaveCount(2);                                          // 換機櫃, 盤點交換器 for its subtask
      await expect(s.blip('kid')).toHaveCount(1);
      await expect(s.blip('proj')).toHaveCount(1);
      await expect(s.blip('proj').locator('.radar-n')).toHaveText('3');
      await expect(s.blip('proj')).toHaveClass(/is-crit/);
      expect(await tips(page, s)).toEqual([`⬡ 機房搬遷　下個里程碑 到貨 ${md(3).replace(/^\d{4}\//, '')}　落後 5 天　問題 3（點一下看專案雷達）`, '◆ 換機櫃　逾期　逾期', '◆ 盤點交換器　7 天　有問題的子任務 1', '↳ 二樓　逾期　逾期（盤點交換器）'].sort());
      await expect(s.box.locator('.radar-normal')).toHaveText('3 正常');                     // 寫月報, 續約, 不做了
      await expect(s.box.locator('.radar-legend .radar-key').filter({ hasText: /\d$/ })).toHaveText([/逾期 2/, /今天 1/, /3 天 0/, /7 天 1/, /30 天 1/, /之後 6/, /超載 1/]);
      await expect(s.box.locator('.radar-qlabel')).toHaveText(['I 高優先', 'II 一般', 'III 低', 'IV 暫停']);
    });

    test('all of it, and back to the problems', async ({ page }) => {
      const s = await open(page);
      await s.box.locator('.radar-normal').click();
      await expect(s.box.locator('.radar-normal')).toHaveText('只看問題');
      await expect(s.blip('card')).toHaveCount(5);
      await expect(s.blip('kid')).toHaveCount(3);
      expect((await tips(page, s)).filter(x => /不做了|續約/.test(x))).toEqual(['◆ 不做了　已取消', '◆ 續約　30 天']);
      await s.box.locator('.radar-normal').press('Enter');
      await expect(s.blip('card')).toHaveCount(2);
    });

    test('a diamond opens the card, a dot the task window at the subtask', async ({ page }) => {
      const s = await open(page), went = await opened(page);
      await s.blip('kid').focus();
      await s.blip('kid').press('Enter');
      await expect.poll(went).toEqual([[2, [22]]]);
      await s.box.locator('.radar-card.is-crit').first().press('Enter');
      await expect(page.getByRole('dialog', { name: '編輯卡片' })).toContainText('換機櫃');
    });

    test('the radar of a project: its phases, what is wrong in each, and back', async ({ page }) => {
      const s = await open(page), went = await opened(page);
      await hexagon(s);
      await expect(s.box.locator('.radar-crumb-t')).toHaveAttribute('href', '#/project/4');
      await expect(s.box.locator('.radar-crumb-s')).toHaveText(`◆ 到貨 ${md(3).replace(/^\d{4}\//, '')}`);
      await expect(s.box.locator('.radar-phase')).toHaveText(['1規劃2', '2搬運', '＋歸屬卡片1']);
      await expect(s.box.locator('.radar-phase').first()).toHaveAttribute('title', '規劃：未完成 2 項，有問題 2 項');
      await expect(s.box.locator('.radar-phase').nth(1)).toHaveAttribute('title', '搬運：未完成 1 項，有問題 0 項');
      await expect(s.box.locator('.radar-phase-n')).toHaveText(['2', '1']);
      expect(await tips(page, s)).toEqual(['◆ 印標籤　未設到期日　卡住', '● 畫圖　7 天　排程衝突', '● 看場地　逾期　逾期']);
      await expect(s.box.locator('.radar-normal')).toHaveText('1 正常');
      await expect(s.box.getByRole('tab', { name: /^警示/ })).toHaveText('警示 3');
      await s.box.locator('.radar-normal').click();
      expect(await tips(page, s)).toContain('◆ 搬完　30 天');
      await s.box.locator('.radar-card.is-ok').press('Enter');
      await expect.poll(went).toEqual([[4, [43, 45]]]);
      await s.box.getByRole('button', { name: '‹ 全部' }).click();
      await expect(s.box.locator('.radar-crumb')).toBeHidden();
      await expect(s.blip('proj')).toHaveCount(1);
    });

    test('the alerts: by type, only mine, and where each one leads', async ({ page }) => {
      const s = await open(page), went = await opened(page), chips = s.box.locator('.radar-chip'), titles = s.list.locator('.radar-alert-b b');
      await s.box.getByRole('tab', { name: /^警示/ }).click();
      await expect(chips).toHaveText(['全部6', '逾期3', '卡住1', '排程衝突1', '超載1']);
      await expect(titles).toHaveText(PROBLEMS.map(p => p.title));
      await expect(s.list.locator('small').nth(1)).toHaveText('盤點交換器 · 逾期 1 天 · 測試乙');
      await chips.filter({ hasText: '逾期' }).click();
      await expect(titles).toHaveText(['換機櫃', '二樓', '看場地']);
      await expect(chips.filter({ hasText: '逾期' })).toHaveAttribute('aria-pressed', 'true');
      await s.box.getByLabel('只看我的').check();
      await expect(titles).toHaveText(['換機櫃']);
      await expect(chips).toHaveText(['全部2', '逾期1', '卡住1']);
      await expect.poll(() => s.kept['radar-mine']).toBe(true);
      await s.box.getByLabel('只看我的').uncheck();
      await s.list.locator('.radar-alert', { hasText: '看場地' }).click();
      await expect.poll(went).toEqual([[4, [41, 42]]]);
      await s.list.locator('.radar-alert', { hasText: '換機櫃' }).click();
      await expect(page.getByRole('dialog', { name: '編輯卡片' })).toContainText('換機櫃');
      await page.keyboard.press('Escape');
      await chips.filter({ hasText: '全部' }).click();
      await s.list.locator('.radar-alert', { hasText: '超載' }).click();
      await expect(page).toHaveURL(/#\/projects$/);
    });

    test('超載 below the radar leads to those alerts; in a project only its own', async ({ page }) => {
      const s = await open(page);
      await s.box.locator('.radar-over').click();
      await expect(s.list.locator('.radar-alert-b b')).toHaveText(['測試甲：本週超載']);
      await s.box.getByRole('tab', { name: '雷達', exact: true }).click();
      await hexagon(s);
      await s.box.getByRole('tab', { name: /^警示/ }).click();
      await expect(s.list).toHaveText('沒有警示');
      await s.box.locator('.radar-chip', { hasText: '全部' }).click();
      await expect(s.list.locator('.radar-alert-b b')).toHaveText(['看場地', '印標籤', '畫圖']);
    });

    test('an alert far down the tree opens at its place', async ({ page }) => {
      const deep = [...Array(9)].map((_, i) => row(60 + i, 2, `第 ${i + 1} 層`, 'new', { parent: i ? 59 + i : null }));
      const s = await open(page, { rows: [...ROWS, ...deep], analysis: { ...STATE, problems: [bad('overdue', 's:68', 2, '第 9 層')] } });
      const went = await opened(page);
      await s.box.getByRole('tab', { name: /^警示/ }).click();
      await s.list.locator('.radar-alert').click();
      await expect.poll(went).toEqual([[2, [60, 61, 62, 63, 64, 65, 66, 67, 68]]]);
    });

    test('smaller, with the number of late items, and that is remembered', async ({ page }) => {
      const s = await open(page), mini = page.getByRole('button', { name: '展開任務雷達' });
      await s.box.getByRole('button', { name: '縮小任務雷達' }).click();
      await expect(s.box).toHaveClass(/is-closed/);
      await expect(mini.locator('.radar-mini-n')).toHaveText('2');
      await expect(mini).toHaveAttribute('title', '展開任務雷達（2 項逾期）');
      await expect.poll(() => s.kept['radar-open']).toBe(false);
      s.cards[0].due_at = s.cards[1].subtasks.items[1].due_at = day(5);
      await page.evaluate(() => TTBoard.load(true));
      await expect(mini.locator('.radar-mini-n')).toBeHidden();
      await expect(mini).toHaveAttribute('title', '展開任務雷達');
      await mini.click();
      await expect(s.box).toHaveClass(/is-open/);
      await expect.poll(() => s.kept['radar-open']).toBe(true);
    });

    test('it follows the board', async ({ page }) => {
      const s = await open(page);
      s.cards[0].status = 'complete';
      s.cards[2].due_at = day(-1);
      await page.evaluate(() => TTBoard.load(true));
      await expect(s.box.locator('.radar-normal')).toHaveText('2 正常');
      expect((await tips(page, s)).filter(x => x.startsWith('◆'))).toEqual(['◆ 寫月報　逾期', '◆ 盤點交換器　7 天　有問題的子任務 1'].sort());
    });

    test('the radar of a project that is late with its answer does not come over the one with everything', async ({ page }) => {
      const s = await open(page);
      await hexagon(s);
      let go = null;
      s.on['GET /api/tasks/gantt'] = async () => { await new Promise(ok => { go = ok; }); return ROWS; };
      await page.evaluate(() => TTBoard.load(true));
      await expect.poll(() => !!go).toBe(true);
      await s.box.getByRole('button', { name: '‹ 全部' }).click();
      await expect(s.blip('proj')).toHaveCount(1);
      go();
      await page.waitForTimeout(200);
      await expect(s.blip('proj')).toHaveCount(1);
      await expect(s.box.locator('.radar-phase')).toHaveCount(0);
    });

    test('the words of an item that is no longer drawn go with it', async ({ page }) => {
      const s = await open(page);
      await s.box.locator('.radar-normal').hover();
      await expect(s.tip).toHaveText('3 項沒有問題（點一下全部顯示）');
      s.cards.splice(0, s.cards.length, clone(CARDS[0]));
      await page.evaluate(() => TTBoard.load(true));
      await expect(s.box.locator('.radar-normal')).toHaveCount(0);
      await expect(s.tip).toBeHidden();
    });

    test('a change of the board: the alert with the focus and the place in the list stay', async ({ page }) => {
      const many = [...Array(40)].map((_, i) => bad('overdue', 't:' + (100 + i), 100 + i, `第 ${i} 張`));
      const s = await open(page, { analysis: { ...STATE, problems: many } });
      await s.box.getByRole('tab', { name: /^警示/ }).click();
      const one = s.list.locator('.radar-alert', { hasText: '第 30 張' });
      await one.focus();
      const at = await s.list.evaluate(x => x.scrollTop);
      expect(at).toBeGreaterThan(100);
      s.analysis = { ...s.analysis, problems: many.slice(0, 35) };
      await page.evaluate(() => TTBoard.load(true).then(() => TTBoard.projectAnalysis(true)));
      await expect(s.list.locator('.radar-alert')).toHaveCount(35);
      expect(await s.list.evaluate(x => x.scrollTop)).toBe(at);
      if (vue) await expect(one).toBeFocused();
    });

    test('the item with the focus keeps it while the picture changes', async ({ page }) => {
      onlyVue(vue, 'all of it is drawn again at every change');
      const s = await open(page);
      await s.blip('kid').focus();
      await page.evaluate(() => { document.querySelector('.radar-float .radar-kid').mark = 1; });
      s.cards[2].due_at = day(-1);
      await page.evaluate(() => TTBoard.load(true));
      await expect(s.blip('card')).toHaveCount(3);
      expect(await page.evaluate(() => document.activeElement.mark)).toBe(1);
      await expect(s.tip).toContainText('↳ 二樓');
    });
  });
}
