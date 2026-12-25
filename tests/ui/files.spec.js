/* What the pages load exists: a missing script breaks a page, and one wrong path switches off the whole offline copy. */
const fs = require('fs');
const path = require('path');
const { test, expect } = require('./app');

const FRONT = path.join(__dirname, '../../frontend');
const read = f => fs.readFileSync(path.join(FRONT, f), 'utf8');

test('every file of the offline copy exists, and every script of the main pages is in it', async ({ page }) => {
  const shell = eval(/const SHELL = (\[[\s\S]*?\]);/.exec(read('sw.js'))[1]);
  for (const f of shell) expect((await page.request.get(f)).status(), f).toBe(200);
  const loaded = new Set();
  const add = f => {                                     // a script and the modules it imports
    if (loaded.has(f)) return;
    loaded.add(f);
    for (const m of read(f).matchAll(/^(?:import|export)\b[^;]*? from '\.\/([^']+)'/gm)) add(`${path.posix.dirname(f)}/${m[1]}`);
  };
  for (const html of ['index.html', 'admin.html']) for (const m of read(html).matchAll(/<script [^>]*src="([^"]+)"/g)) add(m[1]);
  const modules = [...loaded].filter(f => /\/board-/.test(f));
  expect(modules.length).toBeGreaterThan(5);
  expect(modules.filter(f => !read('index.html').includes(`<link rel="modulepreload" href="${f}">`)), 'not preloaded in index.html (one more round trip)').toEqual([]);
  expect([...loaded].filter(f => !shell.includes(f)), 'not in SHELL of sw.js').toEqual([]);
});
