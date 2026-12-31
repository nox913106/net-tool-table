/* What every browser test starts from: a signed-in page, the API to prepare data, and "no script error" checked at the end. */
const base = require('playwright/test');
const { expect } = base;

/** The API as one of the accounts, to prepare data and to look at what was stored. */
async function client(playwright, baseURL, who) {
  const http = await playwright.request.newContext({ baseURL, extraHTTPHeaders: { 'X-Tool-Table': '1', Cookie: `tt_session=tok-${who}` } });
  const call = async (method, url, data) => {
    const r = await http.fetch(url, { method, data });
    expect(r.ok(), `${method} ${url} → ${r.status()} ${await r.text()}`).toBeTruthy();
    return r.json();
  };
  return [{
    call,
    card: (title, f = {}) => call('POST', '/api/tasks', { title, status: 'ongoing', ...f }).then(t => t.id),
    sub: async (card, title, { parent, ...f } = {}) => {
      const { id } = await call('POST', `/api/tasks/${card}/subtasks`, { title, ...(parent ? { parent } : {}) });
      if (Object.keys(f).length) await call('PUT', `/api/tasks/${card}/comments/${id}/task`, f);
      return id;
    },
    get: card => call('GET', '/api/tasks').then(l => l.find(t => t.id === card)),
    subs: async card => Object.fromEntries((await call('GET', `/api/tasks/${card}/comments`)).filter(c => c.task).map(c => [c.id, c.task])),
    comments: card => call('GET', `/api/tasks/${card}/comments`),
  }, () => http.dispose()];
}

const test = base.test.extend({
  who: ['boss', { option: true }],             // an account of tests/serve.py; null = not signed in

  reminded: [true, { option: true }],          // had today's 過期未結案提醒: it opens by itself once a day, over whatever a test is doing

  page: async ({ page, context, baseURL, who, reminded }, use) => {
    if (who) {
      await context.addCookies([{ name: 'tt_session', value: `tok-${who}`, url: baseURL }]);
      const r = await context.request.put('/api/profile', { headers: { 'X-Tool-Table': '1' }, data: { values: { 'board-overdue-day': reminded ? day(0) : null } } });
      expect(r.ok(), 'the reminder of the day marked as seen').toBeTruthy();
    }
    const errors = [];
    page.on('pageerror', e => errors.push(e.stack || e.message));
    await use(page);
    const seen = [...errors];
    // The page may still be asking for something: an answer that a test makes up from the server's would fail while everything is
    // being closed. From here on nothing the page does counts, and nothing it still saves gets to the server (it saves the last
    // choices when it is closed, and the tests share the accounts).
    await context.route('**/*', r => r.abort().catch(() => {})).catch(() => {});
    await page.unrouteAll({ behavior: 'ignoreErrors' }).catch(() => {});
    expect(seen, 'script errors on the page').toEqual([]);
  },

  api: async ({ playwright, baseURL, who }, use) => { const [api, end] = await client(playwright, baseURL, who || 'boss'); await use(api); await end(); },
  /** The same as somebody who may do everything, in a test whose page belongs to somebody else. */
  boss: async ({ playwright, baseURL }, use) => { const [api, end] = await client(playwright, baseURL, 'boss'); await use(api); await end(); },

  /** as('ben'): the API as any of the accounts. */
  as: async ({ playwright, baseURL }, use) => {
    const ends = [];
    await use(async somebody => { const [api, end] = await client(playwright, baseURL, somebody); ends.push(end); return api; });
    await Promise.all(ends.map(end => end()));
  },

  /** A title no other test uses (they share one database). */
  name: async ({}, use, info) => { await use(`測試-${info.workerIndex}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`); },
});

/** The date n days from today, in Taipei. Never a fixed date: it would be overdue one day. */
const day = n => new Date(Date.now() + (n * 24 + 8) * 3600e3).toISOString().slice(0, 10);

/** All tests share one server, and a page reads its data again when another test has changed some: not in a test whose answers are made up. */
const undisturbed = page => page.route(/\/api\/(sync\/wait|system\/live)\b/, () => {});

async function openBoard(page) {
  await page.goto('/#/board');
  await expect(page.locator('.kb-col').first()).toBeAttached();
  await page.waitForFunction(() => window.TTBoard?.load);
}

/** The full editor of a card, opened by a click on the card. */
async function openEditor(page, title) {
  await openBoard(page);
  await page.locator('.kb-card', { hasText: title }).locator('.kb-card-title').click();
  const ed = page.getByRole('dialog', { name: '編輯卡片' });
  await expect(ed).toBeVisible();
  await rightVersion(page);
  return ed;
}

/** The dialog on screen is the one that the page was started with (vue_pages): made with Vue, or the one before it. */
const rightVersion = async (page, dialog = '.kb-ed-modal') => expect(page.locator(`.vue-page > ${dialog}`), 'made with Vue').toHaveCount(await page.evaluate(() => TTProfile.vuePages) ? 1 : 0);

/** The same tests for the dialog made with Vue (ui/src/editor, ui/src/window) and for the one before it (board-editor*.js, board-window*.js). */
function bothVersions(tests) {
  for (const vue of [true, false]) {
    test.describe(vue ? 'Vue' : 'before', () => {
      test.beforeEach(({ page }) => startWith(page, { vue_pages: vue }));
      tests(vue);
    });
  }
}

/** Somebody else changes the card between the two answers that are read after a save here: its comments as they were before, the card itself as it is after. → a function to await, once that save was made */
async function betweenReads(page, card, change) {
  let on, go;
  const reached = new Promise(r => { on = r; }), until = new Promise(r => { go = r; });
  await page.route('**/api/sync/wait*', () => {});                          // no word from the server: only what is read after the save can show it
  await page.route(`**/api/tasks/${card}/comments`, async r => { if (r.request().method() !== 'GET') return r.fallback(); const a = await r.fetch(); on(); await until; await r.fulfill({ response: a }); });
  await page.route(`**/api/tasks/${card}`, async r => { if (r.request().method() !== 'GET') return r.fallback(); on(); await until; await r.fallback(); });
  return async () => { await reached; await page.waitForTimeout(300); await change(); go(); };
}

/** What the page asks the server to change on the cards, from now on: [['PUT /api/tasks/12', body], …] */
function sentBy(page) {
  const sent = [];
  page.on('request', q => { const u = new URL(q.url()).pathname; if (q.method() !== 'GET' && u.startsWith('/api/tasks/') && u !== '/api/tasks/sweep') sent.push([`${q.method()} ${u}`, u.endsWith('/images') ? 'a file' : q.postDataJSON()]); });
  return sent;
}

/** What is typed with a Chinese input method, in the box that has the focus: its Enter and Esc are not ours, and nothing is sent. → composing(what, box, { esc }) */
async function chineseInput(page, sent) {
  const ime = await page.context().newCDPSession(page);
  return async (what, box, { esc = true } = {}) => {
    await expect(box, what).toBeFocused();
    const mark = sent.length;
    await ime.send('Input.imeSetComposition', { text: 'ㄓㄨ', selectionStart: 2, selectionEnd: 2 });
    await box.evaluate((x, keys) => {
      for (const key of keys) {                                             // Chrome says isComposing, Safari only 229
        x.dispatchEvent(new KeyboardEvent('keydown', { key, code: key, keyCode: 229, isComposing: true, bubbles: true, cancelable: true }));
        x.dispatchEvent(new KeyboardEvent('keydown', { key, code: key, keyCode: 229, bubbles: true, cancelable: true }));
      }
    }, ['Enter', 'Escape']);
    await page.waitForTimeout(120);
    await expect(box, what).toBeFocused();
    await ime.send('Input.insertText', { text: '注' });
    expect(await box.evaluate(x => x.value ?? x.textContent), what).toContain('注');
    expect(sent.slice(mark), what).toEqual([]);
    if (esc) await page.keyboard.press('Escape');
  };
}

/** The next change of a card (PUT /api/tasks/…) is answered with this instead: { status, json }, or 'none' for no answer at all. */
const nextSave = (page, answer, url = /\/api\/tasks\/\d+$/) => {
  let done = false;
  return page.route(url, r => {
    if (done || r.request().method() === 'GET') return r.fallback();
    done = true;
    return answer === 'none' ? r.abort() : r.fulfill(answer);
  });
};

/** The task window, at a subtask. */
async function openWindow(page, card, sub) {
  await openBoard(page);
  await page.evaluate(([c, s]) => TTBoard.openTaskWindow(c, s), [card, sub]);
  const win = page.locator('.kb-nav');
  await expect(win.locator('[data-k="h1"]')).toBeVisible();
  await rightVersion(page, '.kb-nav-modal');
  return win;
}

/** The page does not scroll sideways, and nothing in it is cut off at the right edge of the screen
    (a table or chart that scrolls inside its own box is fine). */
async function fits(page) {
  const r = await page.evaluate(() => {
    const scrolls = x => { for (let p = x.parentElement; p && p !== document.body; p = p.parentElement) if (/auto|scroll/.test(getComputedStyle(p).overflowX)) return true; return false; };
    const cut = [...document.querySelectorAll('main *')].filter(x => {
      const q = x.getBoundingClientRect();
      return q.width && q.height && q.right > window.innerWidth + 1 && getComputedStyle(x).visibility !== 'hidden' && !x.closest('[aria-hidden=true]') && !scrolls(x);
    });
    return { over: Math.max(0, document.documentElement.scrollWidth - window.innerWidth), cut: cut.slice(0, 5).map(x => `${x.tagName}.${x.getAttribute('class') || ''}`) };
  });
  expect(r, 'wider than the screen').toEqual({ over: 0, cut: [] });
}

/** What the page is told when it starts (GET /api/profile): the language, and whether the pages made with Vue are on. Both
    are kept for everyone or for the account, so a test must not really change them; nor is what the page then saves kept
    (tests that run at the same time share the account). The radar is shut: it would lie over the cards of a long column. */
async function startWith(page, { lang, prefs = {}, ...site }) {
  await page.route('**/api/profile', async route => {
    if (route.request().method() !== 'GET') return route.fulfill({ json: { ok: true } });
    const res = await route.fetch(), was = await res.json();
    return route.fulfill({ response: res, json: { ...was, ...site, prefs: { 'board-overdue-day': was.prefs?.['board-overdue-day'], 'radar-open': false, ...(lang ? { lang } : {}), ...prefs } } });
  });
}

/** The standalone copy's page: it comes without the scripts of 賈維斯 (app/main.py, _page_without_jarvis). */
const withoutJarvis = page => page.route(/^[^#?]*:\d+\/$/, async route => {
  const res = await route.fetch();
  await route.fulfill({ response: res, body: (await res.text()).replace(/<script src="\/assets\/js\/aipm[\w-]*\.js" defer><\/script>/g, '') });
});

/** A test that only the page made with Vue passes. For the page before it this says nothing about what people get, and that page sometimes passes by luck:
    it is left out, unless IPMS_TEST_OLDER=1 asks for the proof that the test finds the fault there. */
const onlyVue = (vue, why) => (process.env.IPMS_TEST_OLDER ? test.fail : test.skip)(!vue, why);

/** The box of a dialog made with Vue (the hint for a dragged link is there all the time, without a data-page; so is the radar) */
const VUE_DIALOG = 'body > .vue-page[data-page]:not([data-page="radar"])';

/** The name of the field that has the focus as soon as the button is pressed. A window that sets the focus a moment later takes it
    away from the field somebody has gone to by then: on a slow computer that happened to these tests too. */
const focusAfter = button => button.evaluate(async b => {
  b.click();
  await new Promise(r => { const c = new MessageChannel(); c.port1.onmessage = r; c.port2.postMessage(0); });       // what was started by the click has run, no timer yet
  return document.activeElement.closest('label')?.querySelector('.field-label')?.textContent ?? document.activeElement.tagName;
});

module.exports = { VUE_DIALOG, focusAfter, test, expect, day, openBoard, openEditor, openWindow, fits, startWith, withoutJarvis, onlyVue, bothVersions, rightVersion, sentBy, betweenReads, nextSave, chineseInput, undisturbed };
