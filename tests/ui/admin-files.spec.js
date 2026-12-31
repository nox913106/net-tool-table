/* 後台 教學影片, 報表範本, 備份還原: the same tests for the pages made with Vue and for those before them. */
const { test, expect, fits, onlyVue } = require('./app');
const { openAdmin, go, later, toast } = require('./admin');

const file = (name, text = 'x') => ({ name, mimeType: 'application/octet-stream', buffer: Buffer.from(text) });
const button = (page, name) => page.getByRole('button', { name, exact: true });
const dialog = page => page.getByRole('dialog');
const confirm = (page, name) => dialog(page).getByRole('button', { name, exact: true }).click();
const card = (page, title) => page.locator('.backup-card', { has: page.getByRole('heading', { name: title, exact: true }) });
const texts = l => l.evaluateAll(x => x.map(y => y.textContent));

const video = (id, title, more = {}) => ({ id, title, desc: '', seconds: 75, size: 2097152, vtt: true, audience: 'all', updated: '2026-01-05 09:00', missing: false, ...more });
const VIDEOS = () => ({ items: [video('a', '登入'), video('b', '看板', { desc: '拖曳', seconds: null, vtt: false, audience: 'admin' }), video('c', '甘特圖', { missing: true, audience: 'server' })] });

const TEMPLATE = (more = {}) => ({ exists: true, size: 20480, updated: '2026-01-05 09:00', problems: [], tags: ['甲案', '乙案'], ...more });

const copy = (name, more = {}) => ({ name, size: 2062810, created: '2026-01-05T03:30:00', kind: '完整', type: 'full', files: 46, added: 46, total: 2739768, check: '附件全部對得上', check_ok: true, chain: [], complete: true, needed_by: 0, ...more });
const BACKUP = (more = {}) => ({ enabled: true, time: '03:30', full_days: [6], inc_enabled: true, inc_every_hours: 6, keep_days: 14, last_run: '2026-01-05T03:30:00', last_result: '成功', dir: '/var/x/backups', backups: [
  copy('b3-inc.tar.gz', { created: '2026-01-05T09:30:00', kind: '增量', type: 'inc', size: 900, files: 50, added: 4, total: 5000, chain: ['b1'] }),
  copy('b2-inc.tar.gz', { created: '2026-01-05T06:30:00', kind: '增量', type: 'inc', check: '少了 1 個附件', check_ok: false, complete: false }),
  copy('b1 full.tar.gz', { needed_by: 2, size: 3221225472 })], ...more });
const DEMO = { loaded: false, people: 0, tasks: 0 };

for (const vue of [true, false]) {
  test.describe(vue ? 'Vue' : 'before', () => {
    const quick = vue ? {} : { timeout: 1500 };
    const older = () => onlyVue(vue, 'the page before Vue does not');

    test.describe('教學影片', () => {
      const row = (page, n) => page.locator('.tut-a-row').nth(n), title = (page, n) => row(page, n).getByLabel('標題'), who = (page, n) => row(page, n).getByLabel('誰看得到');
      const open = (page, more = {}) => openAdmin(page, vue, '#tutorials', { 'GET /api/tutorials': VIDEOS(), ...more });
      const saved = s => (body, url) => ({ ...Object.assign(s.items.find(x => url.pathname.endsWith('/' + x.id)), body) });

      test('the videos', async ({ page }) => {
        const s = await open(page);
        await expect(page.getByRole('heading', { name: '影片（3）' })).toBeVisible();
        expect(s.asked).toEqual(['/api/tutorials?manage=1']);
        await expect(page.locator('#stage-body')).toContainText('共 6.0 MB。');
        expect(await texts(page.locator('.tut-a-row .hint'))).toEqual(['1:15 · 2.0 MB · 有字幕檔 · 2026-01-05 09:00', '2.0 MB · 沒有字幕檔 · 2026-01-05 09:00', '1:15 · 2.0 MB · 有字幕檔 · 2026-01-05 09:00']);
        await expect(row(page, 1).getByLabel('說明')).toHaveValue('拖曳');
        await expect(who(page, 1)).toHaveValue('admin');
        await expect(row(page, 2)).toContainText('檔案不見了，請重新上傳');
        await expect(row(page, 0).getByRole('link', { name: '觀看' })).toHaveAttribute('href', '/#/tutorials/a');
      });

      test('no videos, and an error', async ({ page }) => {
        const s = await open(page, { 'GET /api/tutorials': { items: [] } });
        await expect(page.locator('#stage-body')).toContainText('還沒有影片。');
        s.answers['GET /api/tutorials'] = { refuse: '讀不到影片' };
        await go(page, '#sysinfo');
        await go(page, '#tutorials');
        await expect(page.locator('#stage-body')).toContainText('讀不到影片');
      });

      test('title, explanation and audience are saved at once; refused, they are as before', async ({ page }) => {
        const s = await open(page), v = VIDEOS();
        s.answers['PUT /api/tutorials/a'] = saved(v);
        await title(page, 0).fill('登入系統');
        await title(page, 0).press('Enter');
        await toast(page, '已儲存');
        await expect(title(page, 0)).toHaveValue('登入系統');
        await title(page, 0).press('End');
        await title(page, 0).press('Enter');                                                 // nothing changed
        await row(page, 0).getByLabel('說明').fill('第一步');
        await row(page, 0).getByLabel('說明').press('Enter');
        await who(page, 0).selectOption('server');
        await expect.poll(() => s.sent.length).toBe(3);
        expect(s.sent.map(x => x[1])).toEqual([{ title: '登入系統' }, { desc: '第一步' }, { audience: 'server' }]);
        s.answers['PUT /api/tutorials/a'] = { refuse: '標題不能空白' };
        await title(page, 0).fill('');
        await title(page, 0).press('Enter');
        await toast(page, '標題不能空白');
        await expect(title(page, 0)).toHaveValue('登入系統');
        s.answers['PUT /api/tutorials/a'] = { refuse: '對象不正確' };
        await who(page, 0).selectOption('admin');
        await toast(page, '對象不正確');
        await expect(who(page, 0)).toHaveValue('server');
      });

      test('another order', async ({ page }) => {
        const s = await open(page), v = VIDEOS(), no = n => row(page, n).getByLabel('順序');
        s.answers['POST /api/tutorials/order'] = b => { v.items = b.ids.map(i => v.items.find(x => x.id === i)); return { ok: true }; };
        s.answers['GET /api/tutorials'] = () => v;
        await no(2).fill('1');
        await no(2).press('Enter');
        await expect(title(page, 0)).toHaveValue('甘特圖');
        expect(await page.locator('.tut-a-no').evaluateAll(l => l.map(x => x.value))).toEqual(['1', '2', '3']);
        await no(2).fill('99');                                                              // where it is already
        await no(2).press('Enter');
        await expect(no(2)).toHaveValue('3');
        await no(1).fill('');
        await no(1).press('Enter');
        await expect(no(1)).toHaveValue('2');
        s.answers['POST /api/tutorials/order'] = { refuse: '清單已經變了' };
        await no(0).fill('3');
        await no(0).press('Enter');
        await toast(page, '清單已經變了');
        await expect(no(0)).toHaveValue('1');
        expect(s.sent.map(x => x[1])).toEqual([{ ids: ['c', 'a', 'b'] }, { ids: ['a', 'b', 'c'] }]);
      });

      test('a video is removed only when that is confirmed', async ({ page }) => {
        const s = await open(page), v = VIDEOS();
        await row(page, 0).getByRole('button', { name: '刪除' }).click();
        await expect(dialog(page)).toContainText('刪除影片「登入」？');
        await confirm(page, '取消');
        expect(s.sent).toEqual([]);
        s.answers['DELETE /api/tutorials/a'] = { ok: true };
        s.answers['GET /api/tutorials'] = { items: v.items.slice(1) };
        await row(page, 0).getByRole('button', { name: '刪除' }).click();
        await confirm(page, '刪除');
        await toast(page, '已刪除');
        await expect(page.locator('.tut-a-row')).toHaveCount(2);
      });

      /** The upload, driven by the test: x(page, loaded) is a report of its progress, done(page, status, answer) its end. */
      const withUploads = page => page.evaluate(() => {
        window.UPLOADS = [];
        window.XMLHttpRequest = class extends EventTarget {
          upload = new EventTarget(); head = {};
          open(method, url) { this.to = `${method} ${url}`; }
          setRequestHeader(k, v) { this.head[k] = v; }
          send(form) { this.files = [...form].map(([k, f]) => [k, f.name]); window.UPLOADS.push(this); }
          abort() { this.aborted = true; }
        };
      });
      const progress = (page, loaded) => page.evaluate(n => { window.UPLOADS.at(-1).upload.dispatchEvent(new ProgressEvent('progress', { lengthComputable: true, loaded: n, total: 200 })); }, loaded);
      const done = (page, status, answer) => page.evaluate(([st, a]) => { const x = window.UPLOADS.at(-1); x.status = st; x.responseText = a; x.dispatchEvent(new Event('loadend')); }, [status, typeof answer === 'string' ? answer : JSON.stringify(answer)]);
      const RESULT = { added: ['x'], replaced: [], subtitles: ['y', 'z'], skipped: [{ name: 'a.txt', why: '不是影片' }] };

      test('files are uploaded: chosen, dropped, refused', async ({ page }) => {
        await open(page);
        await withUploads(page);
        const drop = page.locator('.dropzone'), up = page.locator('.tut-up'), input = page.locator('#stage-body input[type=file]');
        await expect(page.getByRole('heading', { name: '影片（3）' })).toBeVisible();
        for (const how of [() => drop.click(), () => drop.press('Enter'), () => drop.press('Space')]) { const w = page.waitForEvent('filechooser'); await how(); expect((await w).isMultiple()).toBe(true); }
        await input.setInputFiles([file('01.mp4'), file('01.vtt')]);
        await expect(up).toContainText('上傳中…');
        expect(await page.evaluate(() => [window.UPLOADS[0].to, window.UPLOADS[0].head, window.UPLOADS[0].files])).toEqual(['POST /api/tutorials/upload', { 'X-Tool-Table': '1', 'X-Lang': 'zh-TW' }, [['files', '01.mp4'], ['files', '01.vtt']]]);
        await progress(page, 81);
        await expect(up).toContainText('上傳中… 40%');
        expect(await up.locator('progress').evaluate(p => [p.value, p.max])).toEqual([40.5, 100]);
        await input.setInputFiles([file('02.mp4')]);                                         // one at a time
        expect(await page.evaluate(() => window.UPLOADS.length)).toBe(1);
        await progress(page, 200);
        await expect(up).toContainText('檢查檔案中…');
        await done(page, 200, RESULT);
        await expect(up).toContainText('完成：新增 1 支，取代 0 支，只換字幕 2 支。');
        await expect(up.locator('li')).toHaveText('沒有使用 a.txt：不是影片');
        const drag = what => drop.evaluate((d, w) => {
          const t = new DataTransfer();
          t.items.add(new File(['x'], 'all.zip'));
          return d.dispatchEvent(new DragEvent(w, { dataTransfer: t, bubbles: true, cancelable: true }));
        }, what);
        expect(await drag('dragover')).toBe(false);                                          // else the browser opens the file
        await expect(drop).toHaveClass(/over/);
        await drag('dragleave');
        await expect(drop).not.toHaveClass(/over/);
        await drag('dragenter');
        expect(await drag('drop')).toBe(false);
        expect(await page.evaluate(() => window.UPLOADS.length)).toBe(2);
        await expect(drop).not.toHaveClass(/over/);
        for (const [status, answer, why] of [[400, { detail: '沒有影片' }, '沒有影片'], [413, '<html>', '檔案太大，或伺服器的 nginx 設定還沒更新'], [502, '<html>', 'HTTP 502'], [0, '', '連線中斷']]) {
          await done(page, status, answer);
          await expect(up).toContainText('上傳失敗：' + why);
          await input.setInputFiles([file('01.mp4')]);
          await expect(up).toContainText('上傳中…');
        }
      });

      test('an upload goes on when another page is opened', async ({ page }) => {
        await open(page);
        await withUploads(page);
        await page.locator('#stage-body input[type=file]').setInputFiles([file('01.mp4')]);
        await expect(page.locator('.tut-up')).toContainText('上傳中…');
        await go(page, '#sysinfo');
        await expect(page.locator('.tut-up')).toHaveCount(0);
        await progress(page, 100);
        await done(page, 200, RESULT);
        expect(await page.evaluate(() => !window.UPLOADS[0].aborted)).toBe(true);
      });

      test('what is being typed stays while files are uploaded and when they are there', async ({ page }) => {
        older();
        await open(page);
        await withUploads(page);
        await page.locator('#stage-body input[type=file]').setInputFiles([file('01.mp4')]);
        await title(page, 1).fill('看板的用');
        await progress(page, 20);
        await title(page, 1).press('End');
        await title(page, 1).pressSequentially('法');
        await expect(title(page, 1)).toHaveValue('看板的用法');
        const s = page.waitForResponse('**/api/tutorials?manage=1');
        await done(page, 200, RESULT);
        await s;
        await page.waitForTimeout(150);
        await expect(title(page, 1)).toHaveValue('看板的用法', quick);
        await expect(title(page, 1)).toBeFocused(quick);
      });

      test('a list that comes late does not replace a newer one', async ({ page }) => {
        older();
        const s = await open(page), v = VIDEOS(), slow = later();
        await expect(page.locator('.tut-a-row')).toHaveCount(3);
        s.answers['DELETE /api/tutorials/a'] = s.answers['DELETE /api/tutorials/b'] = { ok: true };
        s.answers['GET /api/tutorials'] = async () => { await slow.promise; return { items: v.items.slice(1) }; };
        await row(page, 0).getByRole('button', { name: '刪除' }).click();
        await confirm(page, '刪除');
        await expect.poll(() => s.asked.length).toBe(2);
        s.answers['GET /api/tutorials'] = { items: v.items.slice(2) };
        await row(page, 1).getByRole('button', { name: '刪除' }).click();
        await confirm(page, '刪除');
        await expect(page.locator('.tut-a-row')).toHaveCount(1);
        slow.now();
        await page.waitForTimeout(250);
        await expect(page.locator('.tut-a-row')).toHaveCount(1, quick);
      });
    });

    test.describe('報表範本', () => {
      const open = (page, t) => openAdmin(page, vue, '#reports', { 'GET /api/reports/template': t });
      const tags = page => page.locator('.rpt-tag'), type = page => page.getByLabel('套用標籤'), input = page => page.locator('#stage-body input[type=file]');

      test('none yet: uploaded', async ({ page }) => {
        const s = await open(page, { exists: false });
        await expect(page.locator('.rpt-panel')).toContainText('還沒有上傳。');
        await expect(button(page, '移除範本')).toHaveCount(0);
        await expect(type(page)).toHaveCount(0);
        const chosen = page.waitForEvent('filechooser');
        await button(page, '上傳範本').click();
        s.answers['POST /api/reports/template'] = { refuse: '這個檔案不是日報範本' };
        await (await chosen).setFiles([file('a.xlsx')]);
        await toast(page, '這個檔案不是日報範本');
        await expect.poll(() => s.asked.length).toBe(2);
        s.answers['POST /api/reports/template'] = s.answers['GET /api/reports/template'] = TEMPLATE({ tags: [] });
        const again = page.waitForEvent('filechooser');
        await button(page, '上傳範本').click();
        await (await again).setFiles([file('a.xlsx')]);                                      // the same name, corrected meanwhile
        await toast(page, '已上傳日報範本');
        await expect(button(page, '更換範本')).toBeVisible();
        await expect(page.locator('.rpt-panel')).toContainText('2026-01-05 09:00 · 20 KB');
        await expect(page.locator('.rpt-tags')).toContainText('沒有設定：所有卡片都會出現「日報」按鈕');
        await expect(page.getByRole('link', { name: '下載目前的範本' })).toHaveAttribute('href', '/api/reports/template/file');
        expect(s.sent).toEqual([['POST /api/reports/template', [['file', 'a.xlsx']]], ['POST /api/reports/template', [['file', 'a.xlsx']]]]);
      });

      test('removed, and an error', async ({ page }) => {
        const s = await open(page, TEMPLATE({ problems: ['少了 HSEQ', '少了照片'] }));
        await expect(page.locator('.kb-readonly')).toHaveText('少了 HSEQ；少了照片');
        await button(page, '移除範本').click();
        await confirm(page, '取消');
        expect(s.sent).toEqual([]);
        s.answers['DELETE /api/reports/template'] = s.answers['GET /api/reports/template'] = { exists: false };
        await button(page, '移除範本').click();
        await confirm(page, '移除');
        await toast(page, '已移除');
        await expect(button(page, '上傳範本')).toBeVisible();
        s.answers['GET /api/reports/template'] = { refuse: '讀不到範本' };
        await go(page, '#sysinfo');
        await go(page, '#reports');
        await expect(page.locator('.rpt-panel')).toHaveText('讀不到範本');
      });

      test('the tags of the cards it is for', async ({ page }) => {
        const s = await open(page, TEMPLATE());
        s.answers['PUT /api/reports/template/tags'] = b => ({ tags: [...new Set(b.tags)] });
        await expect(tags(page)).toHaveText(['#甲案 ×', '#乙案 ×']);
        await type(page).press('Enter');                                                     // nothing typed
        await type(page).fill(' ＃丙案 ');
        await type(page).press('Enter');
        await toast(page, '已儲存套用標籤');
        await expect(tags(page)).toHaveText(['#甲案 ×', '#乙案 ×', '#丙案 ×']);
        await tags(page).nth(0).click();
        await expect(tags(page)).toHaveText(['#乙案 ×', '#丙案 ×']);
        s.answers['PUT /api/reports/template/tags'] = { refuse: '不能儲存' };
        await tags(page).nth(0).click();
        await toast(page, '不能儲存');
        await expect(tags(page)).toHaveCount(2);
        expect(s.sent.map(x => x[1].tags)).toEqual([['甲案', '乙案', '丙案'], ['乙案', '丙案'], ['丙案']]);
      });

      test('two tags removed quickly are both gone', async ({ page }) => {
        older();
        const s = await open(page, TEMPLATE({ tags: ['甲案', '乙案', '丙案'] })), slow = later();
        s.answers['PUT /api/reports/template/tags'] = async b => { await slow.promise; return { tags: b.tags }; };
        await tags(page).nth(0).click();
        await tags(page).nth(1).click();
        slow.now();
        await expect.poll(() => s.sent.length).toBe(2);
        expect(s.sent[1][1].tags).toEqual(['丙案']);
        await expect(tags(page)).toHaveText(['#丙案 ×'], quick);
      });

      test('after a tag is added the next can be typed at once, and the tags above follow', async ({ page }) => {
        older();
        const s = await open(page, TEMPLATE());
        s.answers['PUT /api/reports/template/tags'] = b => ({ tags: b.tags });
        await type(page).fill('丙案');
        await type(page).press('Enter');
        await expect(tags(page)).toHaveCount(3);
        await expect(type(page)).toBeFocused(quick);
        await expect(type(page)).toHaveValue('', quick);
        await expect(page.locator('.rpt-panel .badge')).toHaveText(['已上傳', '#甲案', '#乙案', '#丙案'], quick);
      });
    });

    test.describe('備份還原', () => {
      const auto = page => page.locator('.auto-backup'), row = (page, n) => auto(page).locator('.bk-row').nth(n);
      const open = (page, more = {}) => openAdmin(page, vue, '#backup', { 'GET /api/system/backup': BACKUP(), 'GET /api/system/demo': DEMO, ...more });
      const time = page => page.getByLabel('時間'), keep = page => page.getByLabel('保留天數'), dayBtn = (page, d) => auto(page).locator('.scope-chip', { hasText: d });

      test('the schedule and the copies', async ({ page }) => {
        const s = await open(page);
        await expect(auto(page).locator('.bk-row')).toHaveCount(3);
        expect(await texts(row(page, 0).locator('> span'))).toEqual(['2026-01-05 09:30:00', '增量', '1 KB', '新增／變更 4 個檔案，共 5 KB · 需要 1 份較早的備份✓ 附件全部對得上', '下載還原']);
        expect(await texts(row(page, 2).locator('> span'))).toEqual(['2026-01-05 03:30:00', '完整', '3.00 GB', '46 個檔案，共 2.6 MB · 2 份增量依賴它✓ 附件全部對得上', '下載還原']);
        await expect(row(page, 1).locator('.bk-check')).toHaveText('⚠ 少了 1 個附件');
        await expect(row(page, 1).getByRole('button', { name: '還原' })).toBeDisabled();
        const get = row(page, 2).getByRole('link', { name: '下載' });
        await expect(get).toHaveAttribute('href', '/api/system/backups/b1%20full.tar.gz');
        await expect(get).toHaveAttribute('download', 'b1 full.tar.gz');
        await expect(auto(page)).toContainText('上次自動備份：2026-01-05 03:30:00　成功');
        await expect(auto(page)).toContainText('備份存放在伺服器的 /var/x/backups。');
        await time(page).fill('02:15');
        await keep(page).fill('30');
        await dayBtn(page, '一').click();
        await dayBtn(page, '日').click();
        await dayBtn(page, '三').click();
        await expect(dayBtn(page, '日')).toHaveAttribute('aria-pressed', 'false');
        await auto(page).getByText('增量備份', { exact: true }).click();
        await page.getByLabel('間隔').selectOption('12');
        s.answers['PUT /api/system/backup'] = b => BACKUP(b);
        await button(page, '儲存排程').click();
        await toast(page, '已儲存');
        expect(s.sent).toEqual([['PUT /api/system/backup', { enabled: true, time: '02:15', keep_days: 30, full_days: [0, 2], inc_enabled: false, inc_every_hours: 12 }]]);
        await expect(time(page)).toHaveValue('02:15');
        s.answers['PUT /api/system/backup'] = { refuse: '至少選一天' };
        await button(page, '儲存排程').click();
        await toast(page, '至少選一天');
      });

      test('nothing yet, and an error', async ({ page }) => {
        const s = await open(page, { 'GET /api/system/backup': BACKUP({ backups: [], last_run: '' }) });
        await expect(auto(page)).toContainText('還沒有備份');
        await expect(auto(page)).toContainText('尚未執行過自動備份');
        s.answers['GET /api/system/backup'] = { refuse: '讀不到備份' };
        await go(page, '#sysinfo');
        await go(page, '#backup');
        await expect(auto(page)).toHaveText('讀不到備份');
        await expect(card(page, '匯出')).toBeVisible();
      });

      test('a copy made now, and one uploaded', async ({ page }) => {
        const s = await open(page), wait = later(), now = button(page, '立即完整備份');
        s.answers['POST /api/system/backups'] = () => wait.promise;
        await now.click();
        await expect(now).toBeDisabled();
        await expect(button(page, '立即增量備份')).toBeEnabled();
        s.answers['GET /api/system/backup'] = BACKUP({ backups: [copy('new.tar.gz')] });
        wait.now({ name: 'new.tar.gz', check: '附件全部對得上', check_ok: true });
        await toast(page, '已備份：new.tar.gz（附件全部對得上）');
        await expect(auto(page).locator('.bk-row')).toHaveCount(1);
        await expect(now).toBeEnabled();
        s.answers['POST /api/system/backups'] = { name: 'bad.tar.gz', check: '少了附件', check_ok: false };
        await button(page, '立即增量備份').click();
        await expect(page.locator('.toast.error', { hasText: '少了附件' })).toBeVisible();
        s.answers['POST /api/system/backups'] = { refuse: '磁碟滿了' };
        await now.click();
        await toast(page, '磁碟滿了');
        await expect(now).toBeEnabled();
        expect(s.sent.map(x => x[1])).toEqual([{ kind: 'full' }, { kind: 'inc' }, { kind: 'full' }]);
        const input = auto(page).locator('input[type=file]');
        s.answers['POST /api/system/backups/upload'] = { refuse: '不是備份檔' };
        await input.setInputFiles([file('x.tar.gz')]);
        await toast(page, '不是備份檔');
        s.answers['POST /api/system/backups/upload'] = { name: 'x.tar.gz' };
        await input.setInputFiles([file('x.tar.gz')]);
        await toast(page, '已上傳：x.tar.gz，可以按「還原」');
        expect(s.sent.at(-1)).toEqual(['POST /api/system/backups/upload', [['file', 'x.tar.gz']]]);
      });

      test('a copy is removed, also when others need it', async ({ page }) => {
        const s = await open(page);
        const asked = [];
        page.on('request', r => { if (r.method() === 'DELETE') asked.push(r.url().replace(/^.*backups\//, '')); });
        await row(page, 2).getByRole('button', { name: '刪除' }).click();
        await expect(dialog(page)).toContainText('有 2 份增量備份需要這份備份的檔案');
        await confirm(page, '取消');
        expect(asked).toEqual([]);
        s.answers['DELETE /api/system/backups/b1%20full.tar.gz'] = s.answers['DELETE /api/system/backups/b3-inc.tar.gz'] = { ok: true };
        await row(page, 2).getByRole('button', { name: '刪除' }).click();
        await confirm(page, '刪除');
        await expect.poll(() => s.asked.filter(x => x.endsWith('/backup')).length).toBe(2);
        await row(page, 0).getByRole('button', { name: '刪除' }).click();
        await expect(dialog(page).locator('.dialog-text')).toHaveText('b3-inc.tar.gz');
        await confirm(page, '刪除');
        await expect.poll(() => asked).toEqual(['b1%20full.tar.gz?force=true', 'b3-inc.tar.gz']);
      });

      for (const [what, leave, missing] of [['restored: the page loads itself again', false, 0], ['restored: also when another page is open by then', true, 0], ['restored without its videos: said long enough to read it', false, 2]]) {
        test(what, async ({ page }) => {
          await page.clock.install();
          const s = await open(page), wait = later();
          let loads = 0;
          page.on('load', () => { loads++; });
          s.answers['POST /api/system/backups/b1%20full.tar.gz/restore'] = { refuse: '檢查碼不符' };
          await row(page, 2).getByRole('button', { name: '還原' }).click();
          await expect(dialog(page)).toContainText('還原 2026-01-05 03:30:00 的備份？');
          await confirm(page, '取消');
          expect(s.sent).toEqual([]);
          await row(page, 2).getByRole('button', { name: '還原' }).click();
          await confirm(page, '還原');
          await toast(page, '檢查碼不符');
          s.answers['POST /api/system/backups/b1%20full.tar.gz/restore'] = () => wait.promise;
          await row(page, 2).getByRole('button', { name: '還原' }).click();
          await confirm(page, '還原');
          await expect.poll(() => s.sent.length).toBe(2);
          if (leave) { await go(page, '#sysinfo'); await expect(auto(page)).toHaveCount(0); }
          wait.now({ safety_backup: 'before.tar.gz', missing_videos: missing });
          await toast(page, '已還原（還原前的狀態存成 before.tar.gz）' + (missing ? ' 有 2 支教學影片' : ''));
          await page.clock.runFor(1100);
          expect(loads).toBe(0);
          if (missing) { await page.clock.runFor(3500); expect(loads).toBe(0); await page.clock.runFor(500); }
          await page.clock.runFor(200);
          await expect.poll(() => loads).toBe(1);
        });
      }

      test('a schedule that is not saved yet stays when a copy is made', async ({ page }) => {
        older();
        const s = await open(page);
        await time(page).fill('02:15');
        await dayBtn(page, '一').click();
        s.answers['POST /api/system/backups'] = { name: 'new.tar.gz' };
        s.answers['GET /api/system/backup'] = BACKUP({ backups: [copy('new.tar.gz')] });
        await button(page, '立即完整備份').click();
        await expect(auto(page).locator('.bk-row')).toHaveCount(1);
        await expect(time(page)).toHaveValue('02:15', quick);
        await expect(dayBtn(page, '一')).toHaveAttribute('aria-pressed', 'true', quick);
      });

      test('the portal as a file, and from a file', async ({ page }) => {
        const nodes = [{ title: 'a', children: [{ title: 'b' }, { title: 'c' }] }], s = await open(page, { 'GET /api/export': { nodes, settings: {} } });
        const got = page.waitForEvent('download');
        await button(page, '下載 JSON').click();
        const d = await got;
        expect(d.suggestedFilename()).toMatch(/^tool-table-\d{4}-\d\d-\d\d\.json$/);
        expect(JSON.parse(require('fs').readFileSync(await d.path(), 'utf8'))).toEqual({ nodes, settings: {} });
        await toast(page, '已匯出');
        const choose = async (name, text) => { const c = page.waitForEvent('filechooser'); await button(page, name).click(); await (await c).setFiles([file('a.json', text)]); };
        await choose('匯入並附加', 'not JSON');
        await toast(page, '不是有效的 JSON 檔');
        await choose('匯入並附加', JSON.stringify({ nodes }));
        await expect(dialog(page)).toContainText('附加匯入？');
        await expect(dialog(page)).toContainText('會把檔案中的 3 個項目與快速連結加到現有內容後面');
        await confirm(page, '取消');
        expect(s.sent).toEqual([]);
        s.answers['POST /api/import'] = { nodes: 3, quick_links: 1, tasks: 2 };
        const settings = page.waitForRequest('**/api/settings'), tree = page.waitForRequest('**/api/nodes/tree?include_inactive=true');
        await choose('匯入並取代全部', JSON.stringify({ nodes }));
        await expect(dialog(page)).toContainText('會刪除目前所有內容');
        await confirm(page, '取代');
        await toast(page, '匯入完成：3 個項目、1 個快速連結、2 張待辦卡片');
        await settings; await tree;                                                          // the other pages have the new contents
        expect(s.sent).toEqual([['POST /api/import', { data: { nodes }, replace: true }]]);
        s.answers['POST /api/import'] = { refuse: '版本太新' };
        await choose('匯入並附加', '{}');
        await confirm(page, '匯入');
        await toast(page, '版本太新');
        expect(s.sent.at(-1)[1]).toEqual({ data: {}, replace: false });
      });

      test('demo data: made and removed', async ({ page }) => {
        const s = await open(page), demo = card(page, '示範資料'), make = demo.getByRole('button', { name: '建立示範資料' }), drop = demo.getByRole('button', { name: '移除示範資料' });
        await expect(demo).toContainText('尚未建立');
        await expect(drop).toBeHidden();
        const wait = later();
        s.answers['POST /api/system/demo'] = () => wait.promise;
        await make.click();
        await confirm(page, '建立');
        await expect(make).toBeDisabled();
        s.answers['GET /api/system/demo'] = { loaded: true, people: 16, tasks: 24 };
        wait.now({ items: 80, people: 16 });
        await toast(page, '已建立示範資料：80 個專案項目、16 位人員');
        await expect(demo).toContainText('已建立：16 位示範人員、24 張卡片');
        await expect(make).toBeHidden();
        s.answers['DELETE /api/system/demo'] = { refuse: '刪不掉' };
        await drop.click();
        await confirm(page, '移除');
        await toast(page, '刪不掉');
        s.answers['DELETE /api/system/demo'] = { tasks: 24, people: 16 };
        s.answers['GET /api/system/demo'] = DEMO;
        await drop.click();
        await confirm(page, '移除');
        await toast(page, '已移除 24 張卡片、16 位示範人員');
        await expect(make).toBeVisible();
        await expect(make).toBeEnabled();
        expect(s.sent.map(x => x[0])).toEqual(['POST /api/system/demo', 'DELETE /api/system/demo', 'DELETE /api/system/demo']);
      });
    });

    test('at the width of a phone, and in English', async ({ page }) => {
      const answers = { 'GET /api/tutorials': VIDEOS(), 'GET /api/reports/template': TEMPLATE(), 'GET /api/system/backup': BACKUP(), 'GET /api/system/demo': DEMO };
      const heads = { tutorials: 'Tutorial videos', reports: 'Report templates', backup: 'Backup & restore' };
      for (const [width, lang] of [[390, 'zh-TW'], [1440, 'en'], [390, 'en']]) {
        await page.unrouteAll({ behavior: 'ignoreErrors' });
        await page.goto('about:blank');
        await page.setViewportSize({ width, height: 850 });
        await openAdmin(page, vue, '#tutorials', answers, { lang });
        for (const [id, wait] of [['tutorials', '.tut-a-row'], ['reports', '.rpt-tag'], ['backup', '.bk-row']]) {
          await go(page, '#' + id);
          await expect(page.locator(wait).first()).toBeVisible();
          if (lang === 'en') await expect(page.locator('h1')).toHaveText(heads[id]);
          await fits(page);
        }
      }
    });
  });
}
