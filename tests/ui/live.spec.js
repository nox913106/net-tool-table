/* Changes made elsewhere reach an open page (frontend/assets/js/sync.js). */
const { test, expect } = require('./app');

/** The server reports a change every 200 ms for `ms`, faster than the page waits for a burst to end. → the times the board was read, from the first report. */
async function changes(page, ms) {
  const read = [];
  let seq = 1, start = 0;
  await page.route('**/api/sync/wait*', async r => {
    if (!start || Date.now() - start > ms) { if (start) return; start = Date.now(); return r.fulfill({ json: { seq } }); }          // then no more word
    await new Promise(done => setTimeout(done, 200));
    await r.fulfill({ json: { seq: ++seq } }).catch(() => {});
  });
  page.on('request', q => { if (start && new URL(q.url()).pathname === '/api/tasks' && q.method() === 'GET') read.push(Date.now() - start); });
  await page.goto('/#/board');
  await expect(page.locator('.kb')).toBeVisible();
  await expect.poll(() => start && Date.now() - start > ms + 1500, { timeout: ms + 8000 }).toBeTruthy();
  return { read, seq };
}

test('while others keep saving without a pause, the page goes on being updated', async ({ page }) => {
  const { read, seq } = await changes(page, 7000);
  expect(seq).toBeGreaterThan(15);
  expect(read.filter(t => t > 700 && t < 6500).length, `read at ${read.join(', ')} ms`).toBeGreaterThanOrEqual(2);
});

test('a short burst: read once, after it', async ({ page }) => {
  const { read } = await changes(page, 900);
  expect(read.filter(t => t > 700).length, `read at ${read.join(', ')} ms`).toBe(1);
});
