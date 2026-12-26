/* One page of the administration, with answers of its own: what the real server says about its host, its log or its versions is
   different on every machine, and an upgrade or a restore must not really happen. */
const { expect, startWith } = require('./app');

/** Opens /admin#hash. answers: { 'GET /api/system/status': … } — a value, or a function (body, url) that gives it (or a promise
    of it); { refuse: 'text' } is an error with that text. What is not listed goes to the real server.
    Gives back { sent: what was asked with other methods than GET, asked: the addresses of the GETs, answers }. */
async function openAdmin(page, vue, hash, answers, { lang, box = true } = {}) {
  const s = { sent: [], asked: [], answers };
  await startWith(page, { vue_pages: vue, lang });
  await page.route('**/api/**', async route => {
    const r = route.request(), url = new URL(r.url()), what = `${r.method()} ${url.pathname}`;
    if (!(what in s.answers)) return route.fallback();
    let body = null;
    try { body = r.postDataJSON(); } catch { body = r.postData(); }
    if (r.method() === 'GET') s.asked.push(url.pathname + url.search); else s.sent.push([what, body]);
    const a = s.answers[what], got = await (typeof a === 'function' ? a(body, url) : a);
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

module.exports = { openAdmin, go, later, toast };
