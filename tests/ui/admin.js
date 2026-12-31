/* One page of the administration, with answers of its own: what the real server says about its host, its log or its versions is
   different on every machine, and an upgrade or a restore must not really happen. */
const { expect, startWith, undisturbed } = require('./app');

/** What was sent: the JSON, or of a form with files [[field, file name], …]. */
function sentBody(r) {
  if (/multipart/.test(r.headers()['content-type'] || '')) return [...(r.postDataBuffer() || '').toString().matchAll(/ name="([^"]*)"(?:; filename="([^"]*)")?/g)].map(x => [x[1], x[2]]);
  try { return r.postDataJSON(); } catch { return r.postData(); }
}

/** Opens /admin#hash. answers: { 'GET /api/system/status': … } — a value, or a function (body, url) that gives it (or a promise
    of it); { refuse: 'text' } is an error with that text. What is not listed: a GET goes to the real server; anything else is
    refused, because a restore, an import or a deletion there would take the data of the tests beside this one.
    What the browser remembers for the account (PUT /api/profile, sent a moment later) stays here and is not in `sent`.
    Gives back { sent: what was asked with other methods than GET, asked: the addresses of the GETs, answers }. */
async function openAdmin(page, vue, hash, answers, { lang, box = true } = {}) {
  const s = { sent: [], asked: [], answers };
  await startWith(page, { vue_pages: vue, lang });
  await undisturbed(page);
  await page.route('**/api/**', async route => {
    const r = route.request(), url = new URL(r.url()), what = `${r.method()} ${url.pathname}`;
    if (!(what in s.answers) && r.method() === 'GET') return route.fallback();
    if (what === 'PUT /api/profile') return route.fulfill({ json: null });
    const body = sentBody(r);
    if (r.method() === 'GET') s.asked.push(url.pathname + url.search); else s.sent.push([what, body]);
    const a = what in s.answers ? s.answers[what] : { refuse: `the test has no answer for ${what}` }, got = await (typeof a === 'function' ? a(body, url) : a);
    return route.fulfill(got?.refuse ? { status: 400, json: { detail: got.refuse } } : { json: got ?? null });
  });
  await page.goto('/admin' + hash);
  await expect(page.locator('#stage-body')).toBeVisible();
  if (box) await expect(page.locator('#stage-body .vue-page')).toHaveCount(vue ? 1 : 0);        // really that version
  return s;
}

/** Another page of the administration, as a click on the left does it. */
const go = (page, hash) => page.evaluate(h => { location.hash = h; }, hash);

/** An answer that waits: { promise, now(value) }. */
function later() {
  let now;
  const promise = new Promise(r => { now = r; });
  return { promise, now };
}

const toast = (page, text) => expect(page.locator('.toast', { hasText: text })).toBeVisible();

/** What came from the server is on the page. */
const drawn = page => page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r()))));

/** Something from outside the page is dropped there: { url, title } a link of the browser, { file: name }, or { text }. */
const dropOn = (to, what) => to.evaluate((x, { url, title, file, text }) => {
  const dt = new DataTransfer();
  if (file) dt.items.add(new File(['x'], file));
  if (url) { dt.setData('text/uri-list', url); dt.setData('text/html', `<a href="${url}">${title || ''}</a>`); }
  if (text) dt.setData('text/plain', text);
  for (const type of ['dragenter', 'dragover', 'drop']) x.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: dt }));
}, what);

/** Every icon of the library has a picture (the server of the tests has none). */
const picture = page => page.route('**/resource/icon/**', r => r.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><rect width="8" height="8" fill="teal"/></svg>' }));

module.exports = { openAdmin, go, later, toast, drawn, dropOn, picture };
