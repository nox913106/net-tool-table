/* 後台 首頁版面 and 外觀與設定: the same tests for the pages made with Vue and for the ones before them. */
const { test, expect, fits, onlyVue } = require('./app');
const { openAdmin, go, later, toast, picture } = require('./admin');

const button = (within, name) => within.getByRole('button', { name, exact: true });
const dialog = page => page.getByRole('dialog');
const bar = page => page.locator('.savebar');
const save = page => button(bar(page), '儲存變更');
const field = (within, name) => within.locator('.field', { has: (within.page?.() || within).locator(':scope > .field-label', { hasText: new RegExp(`^${name.replace(/[（）()/？?]/g, '.')}$`) }) });
const quick = { timeout: 1500 };

const node = (id, name, children) => ({ id, name, node_type: children ? 'folder' : 'link', url: children ? null : 'https://x.example.com', icon: null, is_active: true, children: children || [] });
const TREE = [node(1, '網路', [node(2, '設備', []), node(3, '監控')]), node(4, '文件', [])];
const DEFAULTS = {
  site_title: 'IPMS', site_subtitle: 'Infra Project Management System', favicon: '', theme: 'auto', language: 'zh-TW', accent_color: '', background: 'aurora', density: 'comfortable', default_view: 'grid', vue_pages: true,
  show_clock: true, clock_style: 'hud', clock_show_seconds: true, show_client_ip: false, show_public_ip: false, show_admin_button: false,
  search_placeholder: '搜尋…', sidebar_show_links: false, sidebar_default: 'expanded', sidebar_hover_expand: true, sidebar_show_icons: true, sidebar_show_counts: true, show_quick_filters: true, quick_filters_title: '快速篩選', quick_filters: [], quick_filters_auto_limit: 8,
  home_sections: [{ type: 'message' }, { type: 'quick_links' }, { type: 'board' }, { type: 'favorites' }, { type: 'recent' }, { type: 'roots' }], home_message: '', quick_links_title: '快速連結', quick_links_icon: '⚡', quick_links_group_label: '群組',
  show_descriptions: true, show_link_host: true, open_links_in_new_tab: true, enable_favorites: true, enable_recent: true, allow_drop_add: true, favicon_web_fallback: true,
  board_enabled: true, board_notify: true, board_due_soon_days: 2, board_history_hours: 72, board_overdue_remind_time: '09:30', public_dashboard: true, dashboard_projects: 'anon', dashboard_load: true, dashboard_health: false, dashboard_rotate_seconds: 20,
  board_supervisor: 'rw', board_wip_high: 6, board_wip_over: 9, board_tag_colors: {}, board_windows: [], board_load_hours: 40, board_default_estimate_hours: 4,
};
const HOME = ['home_sections', 'home_message', 'quick_links_title', 'quick_links_icon'];
/** As the server does it: what is stored after a save (a window without an id gets one, in the order of the dates). */
function server(site = {}) {
  let n = 0;
  const S = { ...DEFAULTS, ...site };
  return {
    'GET /api/settings': () => S, 'GET /api/settings/defaults': DEFAULTS, 'GET /api/nodes/tree': TREE, 'GET /api/icons': [{ name: 'a.png', size: 10 }], 'GET /api/local/status': { enabled: false, allowed: false },
    'GET /api/tasks/tags': [{ name: '資安', count: 3 }, { name: 'Net', count: 1 }],
    'PUT /api/settings': ({ values: v }) => {
      if (v.board_windows) v = { ...v, board_windows: v.board_windows.map(w => ({ ...w, id: w.id || `srv${++n}` })).sort((a, b) => a.from.localeCompare(b.from)) };
      return Object.assign(S, v);
    },
    'POST /api/settings/reset': () => Object.assign(S, DEFAULTS),
  };
}
const last = s => s.sent.at(-1)[1].values;

for (const vue of [true, false]) {
  test.describe(vue ? 'Vue' : 'before', () => {
    const older = () => onlyVue(vue, 'the page before Vue does not');
    const open = async (page, hash, site, more = {}, o) => { await picture(page); return openAdmin(page, vue, hash, { ...server(site), ...more }, o); };

    test.describe('外觀與設定', () => {
      const card = (page, title) => page.locator('.settings-card', { has: page.locator('.settings-card-title', { hasText: new RegExp(`^${title}$`) }) });
      const text = (page, name) => field(page, name).locator('input');
      const on = page => page.locator('#stage-body');

      test('what is stored is shown, and nothing counts as changed', async ({ page }) => {
        const s = await open(page, '#settings', { clock_style: 'flip', accent_color: '#6366f1', show_client_ip: true, board_windows: [{ id: 'w1', title: '停電', kind: 'freeze', from: '2026-12-30', to: '2026-12-31', capacity: 0 }], quick_filters: [{ label: '圖', icon: 'a.png' }] });
        await expect(page.locator('.settings-card')).toHaveCount(7);
        expect((await page.locator('.settings-card-title').allTextContents()).sort()).toEqual(['品牌', '外觀', '頁首', '公開進度看板', '待辦看板', '導覽與搜尋', '卡片與個人化'].sort());
        await expect(text(page, '網站名稱')).toHaveValue('IPMS');
        await expect(field(page, '時鐘樣式').locator('[aria-pressed=true]')).toHaveText('戰術數位 00:00:00.000');
        await expect(field(page, '主題色').locator('.swatch.on')).toHaveClass(/swatch-none/);
        await expect(field(page, '主題色').locator('.swatch-none')).toHaveAttribute('title', '主題預設（深色：戰術綠 #10B981，淺色：墨綠 #2B4C3F）');
        await expect(page.getByLabel('顯示使用者 IP（本伺服器看到的位址）')).toBeChecked();
        await expect(page.getByLabel('顯示 ⚙ 後台按鈕')).not.toBeChecked();
        await expect(text(page, '結案多久後移到歷史區（小時）')).toHaveValue('72');
        await expect(page.locator('.win-row input').nth(3)).toBeDisabled();                       // a change freeze has room for nothing
        await expect(page.locator('.filter-row')).toHaveCount(1);
        await expect(page.locator('.tagc-row .hint')).toHaveText(['3 張', '1 張']);
        await expect(bar(page)).not.toHaveClass(/show/);
        await go(page, '#versions');
        await expect(dialog(page)).toHaveCount(0);
        expect(s.sent).toEqual([]);
      });

      test('changed and saved', async ({ page }) => {
        const s = await open(page, '#settings', { clock_style: 'flip', accent_color: '#6366f1' });
        await text(page, '網站名稱').fill('維運站');
        await expect(bar(page)).toHaveClass(/show/);
        await page.getByText('顯示 ⚙ 後台按鈕').click();
        await button(field(page, '卡片密度'), '緊湊').click();
        await text(page, '幾天內到期算「即將到期」').fill('5');
        await save(page).click();
        await toast(page, '已儲存');
        await expect(bar(page)).not.toHaveClass(/show/);
        await expect(page.locator('#rail-title')).toHaveText('維運站');
        await expect(page).toHaveTitle('維運站 · 管理後台');
        expect(s.sent.length).toBe(1);
        const want = Object.fromEntries(Object.entries({ ...DEFAULTS, clock_style: 'flip', accent_color: '#6366f1', site_title: '維運站', show_admin_button: true, density: 'compact', board_due_soon_days: 5 }).filter(([k]) => !HOME.includes(k)));
        expect(last(s)).toEqual(want);                                                             // everything of this page, nothing of the home page
        await go(page, '#versions');
        await expect(dialog(page)).toHaveCount(0);
      });

      test('refused: what was changed stays, to be saved again', async ({ page }) => {
        const s = await open(page, '#settings', {}, { 'PUT /api/settings': { refuse: '每日提醒時間格式為 HH:MM，例如 09:30' } });
        await text(page, '過期未結案：每天提醒時間').fill('9點');
        await save(page).click();
        await toast(page, '每日提醒時間格式為');
        await expect(bar(page)).toHaveClass(/show/);
        await expect(text(page, '過期未結案：每天提醒時間')).toHaveValue('9點');
        s.answers['PUT /api/settings'] = server()['PUT /api/settings'];
        await text(page, '過期未結案：每天提醒時間').fill('10:00');
        await save(page).click();
        await toast(page, '已儲存');
        expect(last(s).board_overdue_remind_time).toBe('10:00');
      });

      test('back to what is stored', async ({ page }) => {
        const s = await open(page, '#settings', { accent_color: '#112233' }), root = page.locator('html');
        await text(page, '網站名稱').fill('別的');
        await button(field(page, '背景'), '純色').click();
        await expect(root).toHaveAttribute('data-bg', 'plain');
        await field(page, '主題色').locator('.swatch').nth(3).click();
        await expect.poll(() => root.evaluate(e => e.style.getPropertyValue('--accent'))).toBe('#06b6d4');
        await page.locator('.tagc-add input').fill('新標籤');
        await page.locator('.tagc-add button').click();
        await expect(page.locator('.tagc-row')).toHaveCount(3);
        await button(bar(page), '還原').click();
        await expect(bar(page)).not.toHaveClass(/show/);
        await expect(text(page, '網站名稱')).toHaveValue('IPMS');
        await expect(root).toHaveAttribute('data-bg', 'aurora');
        await expect.poll(() => root.evaluate(e => e.style.getPropertyValue('--accent'))).toBe('#112233');
        await expect(page.locator('.tagc-row')).toHaveCount(2);
        await expect(page.locator('.settings-card')).toHaveCount(7);
        await text(page, '網站名稱').fill('可以再改');
        await expect(bar(page)).toHaveClass(/show/);
        expect(s.sent).toEqual([]);
      });

      test('left without saving: the look goes back too', async ({ page }) => {
        older();
        await open(page, '#settings', { theme: 'light' });
        const root = page.locator('html');
        await button(field(page, '背景'), '純色').click();
        await expect(root).toHaveAttribute('data-bg', 'plain');
        await go(page, '#versions');
        await button(dialog(page), '取消').click();
        await expect(root).toHaveAttribute('data-bg', 'plain');
        await expect(bar(page)).toHaveClass(/show/);
        await go(page, '#versions');
        await button(dialog(page), '放棄變更').click();
        await expect(page.locator('#stage h1')).toHaveText('版本紀錄');
        await expect(root).toHaveAttribute('data-bg', 'aurora', quick);
      });

      test('a number can be typed: nothing jumps in between', async ({ page }) => {
        const s = await open(page, '#settings'), days = text(page, '結案多久後移到歷史區（小時）'), hours = text(page, '人員負載：每週上限（小時）');
        await days.fill('');
        await expect(days).toHaveValue('');
        await days.pressSequentially('48');
        await expect(days).toHaveValue('48');
        await hours.fill('');
        await hours.pressSequentially('0.5');
        await expect(hours).toHaveValue('0.5');
        await text(page, '工作量：每欄幾張起算「超量」').fill('');                                 // left empty: 1
        await save(page).click();
        await toast(page, '已儲存');
        expect(last(s)).toMatchObject({ board_history_hours: 48, board_load_hours: 0.5, board_wip_over: 1 });
      });

      test('the words of the server are shown in the reader’s language, and stay as they are', async ({ page }) => {
        const s = await open(page, '#settings', {}, {}, { lang: 'en' });
        const words = page.locator('.field', { hasText: 'Search box' }).first().locator('input');
        await expect(words).toHaveValue('Search…');
        await page.getByText('Show the ⚙ admin button').click();
        await button(bar(page), 'Save changes').click();
        await toast(page, 'Saved');
        expect(last(s)).toMatchObject({ search_placeholder: '搜尋…', quick_filters_title: '快速篩選', quick_links_group_label: '群組', show_admin_button: true });
        await expect(words).toHaveValue('Search…');
        await words.fill('Look for…');
        await button(bar(page), 'Save changes').click();
        await expect.poll(() => s.sent.length).toBe(2);
        expect(last(s).search_placeholder).toBe('Look for…');
        await expect(words).toHaveValue('Look for…');
      });

      test.describe('in Taipei', () => {
        test.use({ timezoneId: 'Asia/Taipei' });

        test('shared windows', async ({ page }) => {
          await page.clock.setFixedTime(new Date('2026-12-25T17:00:00Z'));                         // one in the morning of the 26th
          const s = await open(page, '#settings', { board_windows: [{ id: 'w1', title: '停電', kind: 'outage', from: '2026-12-30', to: '2026-12-31', capacity: 2 }] });
          const rows = page.locator('.win-row'), row = rows.nth(1), date = row.locator('input[type=date]'), room = row.locator('input[type=number]');
          await button(page, '新增時段').click();
          await expect(rows).toHaveCount(2);
          await expect(date.first()).toHaveValue('2026-12-26');
          await expect(date.last()).toHaveValue('2026-12-26');
          await row.locator('input').first().fill('凍結');
          await date.first().fill('2026-12-28');
          await expect(date.last()).toHaveValue('2026-12-28');                                     // it does not end before it begins
          await date.last().fill('2026-12-29');
          await room.fill('99');
          await row.locator('select').selectOption('freeze');
          await expect(room).toBeDisabled();
          await expect(room).toHaveValue('0');
          await row.locator('select').selectOption('maintenance');
          await expect(room).toHaveValue('0');
          await room.fill('3');
          await save(page).click();
          await toast(page, '已儲存');
          const first = last(s).board_windows;
          expect(first[0]).toEqual({ id: 'w1', title: '停電', kind: 'outage', from: '2026-12-30', to: '2026-12-31', capacity: 2 });
          expect(first[1]).toMatchObject({ title: '凍結', kind: 'maintenance', from: '2026-12-28', to: '2026-12-29', capacity: 3 });
          const id = (await page.evaluate(() => fetch('/api/settings').then(r => r.json()))).board_windows.find(w => w.title === '凍結').id;
          await text(page, '網站名稱').fill('再存一次');
          await save(page).click();
          await expect.poll(() => s.sent.length).toBe(2);
          expect(last(s).board_windows.find(w => w.title === '凍結').id).toBe(id);                 // the work that is planned in it keeps it
          await rows.filter({ has: page.locator('input[type=number]') }).first().getByRole('button').click();
          await expect(rows).toHaveCount(1);
        });
      });

      test('a shared window, typed on the keyboard, while it is being saved too', async ({ page }) => {
        const wait = later(), s = await open(page, '#settings', { board_windows: [{ id: 'w1', title: '停電', kind: 'outage', from: '2026-12-05', to: '2026-12-31', capacity: 2 }, { id: 'w2', title: '維護', kind: 'maintenance', from: '2026-12-06', to: '2026-12-07', capacity: 1 }] });
        const row = page.locator('.win-row').first(), to = row.locator('input[type=date]').last(), name = row.locator('input').first();
        await to.focus();                                                                         // on the first part of the date: the month
        await page.keyboard.press('ArrowRight');
        await page.keyboard.press('Backspace');                                                   // the day is empty for a moment
        await expect(to).toHaveValue('');
        await page.keyboard.type('28');
        await expect(to).toHaveValue('2026-12-28');
        await row.locator('input[type=date]').first().fill('2026-12-09');                         // by the date it now comes after the other one
        s.answers['PUT /api/settings'] = ({ values }) => wait.promise.then(() => ({ ...DEFAULTS, ...values, board_windows: [...values.board_windows].sort((a, b) => a.from.localeCompare(b.from)) }));
        await save(page).click();
        await name.click();
        await page.keyboard.press('End');
        wait.now();
        await toast(page, '已儲存');
        await expect(save(page)).toBeEnabled();
        await page.keyboard.type('施工');
        await expect(name).toBeFocused();
        await expect(name).toHaveValue('停電施工');
        expect(last(s).board_windows.map(w => [w.id, w.from, w.to])).toEqual([['w1', '2026-12-09', '2026-12-28'], ['w2', '2026-12-06', '2026-12-07']]);
      });

      test('refused after the page has been left: the next one does not get the look that was discarded', async ({ page }) => {
        const wait = later();
        await open(page, '#settings', { theme: 'light' }, { 'PUT /api/settings': () => wait.promise });
        const root = page.locator('html');
        await button(field(page, '背景'), '純色').click();
        await save(page).click();
        await go(page, '#versions');
        await button(dialog(page), '放棄變更').click();
        await expect(page.locator('#stage h1')).toHaveText('版本紀錄');
        wait.now({ refuse: '資料庫忙碌' });
        await toast(page, '資料庫忙碌');
        if (vue) await expect(root).toHaveAttribute('data-bg', 'aurora');                          // the page before Vue never takes it back (see above)
      });

      test('colours of the tags', async ({ page }) => {
        const s = await open(page, '#settings', { board_tag_colors: { net: '#ff0000', old: '#00ff00' } });
        const rows = page.locator('.tagc-row'), row = name => page.locator('.tagc-row', { has: page.locator(`.tagc-chip[title="${name}"]`) }), add = page.locator('.tagc-add input');
        await expect(rows).toHaveCount(3);
        await expect(row('old').locator('.hint')).toHaveText('尚未使用');
        await expect(row('Net').locator('.kb-tag')).toHaveClass(/custom/);
        await expect(row('資安').locator('.tagc-auto')).toHaveClass(/on/);
        await row('資安').locator('.tagc-color').fill('#123456');
        await expect(row('資安').locator('.tagc-auto')).not.toHaveClass(/on/);
        await button(row('Net'), '自動').click();
        await expect(row('Net').locator('.kb-tag')).not.toHaveClass(/custom/);
        await add.fill(' #備援 ');
        await add.press('Enter');
        await expect(add).toHaveValue('');
        await expect(rows).toHaveCount(4);
        await add.fill('NET');                                                                    // there already
        await add.press('Enter');
        await expect(rows).toHaveCount(4);
        await row('備援').locator('.tagc-color').fill('#abcdef');
        await save(page).click();
        await toast(page, '已儲存');
        expect(last(s).board_tag_colors).toEqual({ old: '#00ff00', 資安: '#123456', 備援: '#abcdef' });
      });

      test('quick filters and the icon of the site', async ({ page }) => {
        const s = await open(page, '#settings', { quick_filters: [{ label: '圖', icon: 'a.png' }] }), rows = page.locator('.filter-row'), d = dialog(page);
        await button(page, '新增篩選').click();
        await d.locator('.segmented button').last().click();
        await d.locator('.emoji-item').first().click();
        await expect(rows).toHaveCount(2);
        const emoji = await rows.nth(1).locator('.filter-icon-btn > span').last().textContent();
        await rows.nth(1).locator('input').fill('表情');
        await button(page, '新增篩選').click();
        await page.keyboard.press('Escape');                                                      // nothing chosen: nothing added
        await expect(rows).toHaveCount(2);
        await rows.first().getByTitle('移除').click();
        await expect(rows).toHaveCount(1);
        await expect(rows.locator('input')).toHaveValue('表情');
        await field(page, '網站圖示').locator('.icon-field-tools .btn').last().click();
        await d.locator('.picker-item[title="a.png"]').click();
        await expect(field(page, '網站圖示').locator('strong')).toHaveText('a.png');
        await save(page).click();
        await toast(page, '已儲存');
        expect(last(s)).toMatchObject({ favicon: 'a.png', quick_filters: [{ label: '表情', icon: emoji }] });
        await expect(page.locator('#rail-mark img')).toHaveAttribute('src', '/resource/icon/a.png');
      });

      test('everything as it comes', async ({ page }) => {
        const s = await open(page, '#settings', { site_title: '維運站', theme: 'dark', board_wip_high: 20 });
        await text(page, '副標題').fill('還沒存');
        await button(page, '全部還原預設').click();
        await expect(dialog(page)).toContainText('所有外觀與設定（含首頁版面）會回到預設值，內容資料不受影響。');
        await button(dialog(page), '取消').click();
        expect(s.sent).toEqual([]);
        await expect(text(page, '副標題')).toHaveValue('還沒存');
        await button(page, '全部還原預設').click();
        await button(dialog(page), '還原').click();
        await toast(page, '已還原預設');
        await expect(text(page, '網站名稱')).toHaveValue('IPMS');
        await expect(text(page, '副標題')).toHaveValue('Infra Project Management System');
        await expect(text(page, '工作量：每欄幾張起算「高負荷」')).toHaveValue('6');
        await expect(page.locator('#rail-title')).toHaveText('IPMS');
        expect(s.sent).toEqual([['POST /api/settings/reset', null]]);
        await go(page, '#versions');
        await expect(dialog(page)).toHaveCount(0);
      });

      test('everything as it comes: what was not saved yet is no longer to be saved', async ({ page }) => {
        older();
        await open(page, '#settings', { site_title: '維運站' });
        await text(page, '副標題').fill('還沒存');
        await expect(bar(page)).toHaveClass(/show/);
        await button(page, '全部還原預設').click();
        await button(dialog(page), '還原').click();
        await toast(page, '已還原預設');
        await expect(bar(page)).not.toHaveClass(/show/, quick);
      });

      test('everything as it comes, refused', async ({ page }) => {
        older();
        await open(page, '#settings', {}, { 'POST /api/settings/reset': { refuse: '資料庫忙碌' } });
        await button(page, '全部還原預設').click();
        await button(dialog(page), '還原').click();
        await expect(page.locator('.toast', { hasText: '資料庫忙碌' })).toBeVisible(quick);
      });

      test('what is changed while it is being saved is still to be saved', async ({ page }) => {
        older();
        const wait = later(), s = await open(page, '#settings', {}, { 'PUT /api/settings': () => wait.promise });
        await text(page, '網站名稱').fill('甲');
        await save(page).click();
        await expect(save(page)).toBeDisabled();
        await text(page, '副標題').fill('乙');
        wait.now({ ...DEFAULTS, site_title: '甲' });
        await toast(page, '已儲存');
        await expect(text(page, '副標題')).toHaveValue('乙');
        await expect(bar(page)).toHaveClass(/show/, quick);
        s.answers['PUT /api/settings'] = server()['PUT /api/settings'];
        await save(page).click();
        await expect.poll(() => s.sent.length).toBe(2);
        expect(last(s)).toMatchObject({ site_title: '甲', site_subtitle: '乙' });
      });

      test('saved late: it does not count for the page that is open by then', async ({ page }) => {
        older();
        const wait = later();
        await open(page, '#settings', {}, { 'PUT /api/settings': () => wait.promise });
        await text(page, '網站名稱').fill('甲');
        await save(page).click();
        await go(page, '#home');
        await button(dialog(page), '放棄變更').click();
        await expect(page.locator('#stage h1')).toHaveText('首頁版面');
        await page.locator('.section-card').first().getByTitle('移除').click();
        wait.now({ ...DEFAULTS, site_title: '甲' });
        await expect(page.locator('#rail-title')).toHaveText('甲');
        await go(page, '#versions');
        await expect(dialog(page)).toContainText('這一頁有尚未儲存的修改。', quick);
      });

      test('another width: the cards change their columns, and what is typed stays', async ({ page }) => {
        const s = await open(page, '#settings'), order = () => page.locator('.settings-card-title').allTextContents(), columns = page.locator('.settings-col');
        await page.setViewportSize({ width: 1440, height: 900 });
        await expect(page.locator('.tagc-row')).toHaveCount(2);
        const before = await columns.count(), was = await order(), hours = text(page, '結案多久後移到歷史區（小時）'), add = page.locator('.tagc-add input');
        expect(before).toBeGreaterThan(1);
        await add.fill('半個');
        await hours.fill('');
        await page.setViewportSize({ width: 800, height: 900 });
        await expect(columns).toHaveCount(1);
        expect(await order()).toEqual(['品牌', '外觀', '頁首', '公開進度看板', '待辦看板', '導覽與搜尋', '卡片與個人化']);
        await expect(add).toHaveValue('半個');
        await expect(hours).toHaveValue('');
        await page.setViewportSize({ width: 1440, height: 900 });
        await expect(columns).toHaveCount(before);
        expect((await order()).sort()).toEqual(was.sort());
        await expect(add).toHaveValue('半個');
        expect(s.asked.filter(a => a === '/api/tasks/tags').length).toBe(1);
        await expect(card(page, '待辦看板')).toHaveCount(1);
      });

      test('nothing sticks out', async ({ page }) => {
        await page.setViewportSize({ width: 390, height: 844 });
        await open(page, '#settings', { site_title: 'averyveryverylongname'.repeat(4), board_windows: [{ id: 'w1', title: '停電'.repeat(20), kind: 'outage', from: '2026-12-30', to: '2026-12-31', capacity: 2 }], quick_filters: [{ label: '圖'.repeat(20), icon: 'averylongname'.repeat(5) + '.png' }] }, { 'GET /api/tasks/tags': [{ name: 'abcdefghijklmnopqrstuvwx', count: 1200 }] });
        await expect(page.locator('.tagc-row')).toHaveCount(1);
        await fits(page);
        await expect(on(page)).toBeVisible();
      });
    });

    test.describe('首頁版面', () => {
      const cards = page => page.locator('.section-card'), names = page => page.locator('.section-card-title strong');
      const adder = (page, name) => page.locator('.adder', { has: page.locator('strong', { hasText: new RegExp(`^${name}$`) }) });
      const LONG = [{ type: 'message' }, { type: 'quick_links', title: '捷徑' }, { type: 'folder', node_id: 2, limit: 6, style: 'compact' }, { type: 'board', hide_closed: true }, { type: 'roots' }];

      test('the parts of the home page, with their options', async ({ page }) => {
        const s = await open(page, '#home', { home_sections: LONG, home_message: '停電公告' });
        await expect(names(page)).toHaveText(['公告', '快速連結', '指定資料夾', '待辦看板', '所有分類']);
        await expect(page.locator('.section-num')).toHaveText(['1', '2', '3', '4', '5']);
        await expect(cards(page).nth(0).locator('textarea')).toHaveValue('停電公告');
        await expect(field(cards(page).nth(1), '標題').locator('input')).toHaveValue('捷徑');
        await expect(field(cards(page).nth(1), '預設名稱').locator('input')).toHaveValue('快速連結');
        await expect(field(cards(page).nth(2), '資料夾').locator('select')).toHaveValue('2');
        await expect(field(cards(page).nth(2), '資料夾').locator('option')).toHaveText(['網路', '\u3000設備', '文件']);
        await expect(field(cards(page).nth(2), '最多顯示').locator('input')).toHaveValue('6');
        await expect(cards(page).nth(2).locator('[aria-pressed=true]')).toHaveText('精簡');
        await expect(cards(page).nth(3).locator('[aria-pressed=true]')).toHaveText('隱藏');
        await expect(field(cards(page).nth(4), '標題').locator('input')).toHaveAttribute('placeholder', '標題（預設：所有分類）');
        await expect(cards(page).first().getByTitle('上移')).toBeDisabled();
        await expect(cards(page).last().getByTitle('下移')).toBeDisabled();
        await expect(page.locator('#stage-actions a')).toHaveAttribute('href', '/');
        await expect(bar(page)).not.toHaveClass(/show/);
        await go(page, '#versions');
        await expect(dialog(page)).toHaveCount(0);
        expect(s.sent).toEqual([]);
      });

      test('changed, moved, removed and saved', async ({ page }) => {
        const s = await open(page, '#home', { home_sections: LONG });
        await field(cards(page).nth(4), '標題').locator('input').fill('分類');
        await button(cards(page).nth(4), '精簡').click();
        await cards(page).nth(4).getByTitle('上移').click();
        await expect(names(page)).toHaveText(['公告', '快速連結', '指定資料夾', '所有分類', '待辦看板']);
        await expect(field(cards(page).nth(3), '標題').locator('input')).toHaveValue('分類');
        await button(cards(page).nth(4), '顯示').click();
        await field(cards(page).nth(2), '資料夾').locator('select').selectOption('4');
        await field(cards(page).nth(2), '最多顯示').locator('input').fill('');
        await cards(page).nth(0).locator('textarea').fill('第一行\n第二行');
        await field(cards(page).nth(1), '圖示（emoji）').locator('input').fill('🔗');
        await cards(page).nth(0).getByTitle('下移').click();
        await cards(page).nth(0).getByTitle('移除').click();
        await expect(names(page)).toHaveText(['公告', '指定資料夾', '所有分類', '待辦看板']);
        await save(page).click();
        await toast(page, '已儲存');
        await expect(bar(page)).not.toHaveClass(/show/);
        expect(s.sent).toEqual([['PUT /api/settings', { values: {
          home_sections: [{ type: 'message' }, { type: 'folder', node_id: 4, style: 'compact' }, { type: 'roots', title: '分類', style: 'compact' }, { type: 'board', hide_closed: false }],
          home_message: '第一行\n第二行', quick_links_title: '快速連結', quick_links_icon: '🔗' } }]]);
      });

      test('something more', async ({ page }) => {
        const s = await open(page, '#home', { home_sections: [] });
        await expect(on(page)).toContainText('首頁目前是空的');
        for (const n of ['我的最愛', '最近使用', '公告', '待辦看板', '指定資料夾']) await adder(page, n).click();
        await expect(names(page)).toHaveText(['我的最愛', '最近使用', '公告', '待辦看板', '指定資料夾']);
        await expect(on(page)).not.toContainText('首頁目前是空的');
        await expect(cards(page).last()).toBeInViewport();
        await expect(field(cards(page).last(), '資料夾').locator('select')).toHaveValue('1');
        await field(cards(page).first(), '最多顯示').locator('input').fill('12');
        await button(bar(page), '還原').click();
        await expect(cards(page)).toHaveCount(0);
        await adder(page, '指定資料夾').click();
        await save(page).click();
        await toast(page, '已儲存');
        expect(last(s).home_sections).toEqual([{ type: 'folder', node_id: 1 }]);
      });
      const on = page => page.locator('#stage-body');

      test('no folder yet, and one that is gone', async ({ page }) => {
        const s = await open(page, '#home', { home_sections: [{ type: 'folder', node_id: 99, title: '舊的' }] }, { 'GET /api/nodes/tree': [] });
        await expect(field(cards(page).first(), '資料夾').locator('select')).toHaveValue('');
        await adder(page, '指定資料夾').click();
        await toast(page, '還沒有任何資料夾');
        await expect(cards(page)).toHaveCount(1);
        await field(cards(page).first(), '標題').locator('input').fill('還在');
        await save(page).click();
        await toast(page, '已儲存');
        expect(last(s).home_sections).toEqual([{ type: 'folder', node_id: 99, title: '還在' }]);
      });

      test('the words of the server are shown in the reader’s language, and stay as they are', async ({ page }) => {
        const s = await open(page, '#home', {}, {}, { lang: 'en' });
        await expect(cards(page).nth(1).locator('input').nth(1)).toHaveValue('Quick links');
        await cards(page).nth(0).locator('textarea').fill('Hello');
        await button(bar(page), 'Save changes').click();
        await toast(page, 'Saved');
        expect(last(s)).toMatchObject({ quick_links_title: '快速連結', home_message: 'Hello' });
      });

      test('what is changed while it is being saved is still to be saved', async ({ page }) => {
        older();
        const wait = later();
        await open(page, '#home', {}, { 'PUT /api/settings': () => wait.promise });
        await cards(page).nth(0).locator('textarea').fill('甲');
        await save(page).click();
        await cards(page).nth(2).getByTitle('移除').click();
        wait.now({ ...DEFAULTS, home_message: '甲' });
        await toast(page, '已儲存');
        await expect(cards(page)).toHaveCount(5);
        await expect(bar(page)).toHaveClass(/show/, quick);
      });

      test('someone goes on typing while it is being saved', async ({ page }) => {
        const wait = later();
        await open(page, '#home', { home_sections: LONG }, { 'PUT /api/settings': () => wait.promise });
        const words = cards(page).nth(0).locator('textarea'), title = field(cards(page).nth(2), '標題').locator('input');
        await title.fill('甲');
        await save(page).click();
        await words.click();
        await page.keyboard.type('停電');
        wait.now({ ...DEFAULTS, home_sections: [{ type: 'message' }, { type: 'quick_links', title: '捷徑' }, { type: 'folder', title: '甲', node_id: 2, style: 'compact', limit: 6 }, { type: 'board', hide_closed: true }, { type: 'roots' }] });
        await toast(page, '已儲存');
        await expect(save(page)).toBeEnabled();
        await page.keyboard.type('公告');
        await expect(words).toBeFocused();
        await expect(words).toHaveValue('停電公告');
        await expect(title).toHaveValue('甲');
      });

      test('nothing sticks out', async ({ page }) => {
        await page.setViewportSize({ width: 390, height: 844 });
        await open(page, '#home', { home_sections: LONG.map(x => ({ ...x, title: 'averyveryverylongname'.repeat(3) })), home_message: 'averyveryverylongname'.repeat(8) });
        await expect(cards(page)).toHaveCount(5);
        await fits(page);
      });
    });
  });
}

/* The switch that goes back to the older pages is on a page made with Vue: it must be reachable whatever happens to that page. */
test('a page made with Vue that cannot be drawn: the one before it comes instead', async ({ context, baseURL }) => {
  await context.addCookies([{ name: 'tt_session', value: 'tok-boss', url: baseURL }]);
  const page = await context.newPage(), errors = [];                                     // not the page of app.js: that one allows no error
  page.on('pageerror', e => errors.push(e.message));
  await openAdmin(page, true, '#versions', server());
  await page.evaluate(() => { const { show } = TTVue; TTVue.show = (view, name, props) => show(view, name, name === 'settings' ? {} : props); });      // without what it needs
  await go(page, '#settings');
  await expect(page.locator('.settings-card')).toHaveCount(7);
  await expect(page.locator('.vue-page')).toHaveCount(0);
  await expect(page.getByLabel('使用 Vue 新版頁面（試用）')).toBeChecked();
  expect(errors.length).toBeGreaterThan(0);
  await go(page, '#home');
  await expect(page.locator('.vue-page .section-card')).toHaveCount(6);
});
