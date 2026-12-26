/* What the pages load exists: a missing script breaks a page, and one wrong path switches off the whole offline copy. */
const fs = require('fs');
const path = require('path');
const { test, expect } = require('./app');

const FRONT = path.join(__dirname, '../../frontend');
const read = f => fs.readFileSync(path.join(FRONT, f), 'utf8');

test('every file of the offline copy exists, and every script of the main pages is in it', async ({ page }) => {
  const shell = eval(/const SHELL = (\[[\s\S]*?\]);/.exec(read('sw.js'))[1]);
  for (const f of shell) expect((await page.request.get(f)).status(), f).toBe(200);
  for (const [html, least] of [['index.html', 7], ['admin.html', 2]]) {
    const loaded = new Set();
    const add = f => {                                   // a script and the modules it imports
      if (loaded.has(f)) return;
      loaded.add(f);
      for (const m of read(f).matchAll(/^(?:import|export)\b[^;]*?\bfrom ?['"]\.\/([^'"]+)['"]/gm)) add(`${path.posix.dirname(f)}/${m[1]}`);
    };
    for (const m of read(html).matchAll(/<script [^>]*src="([^"]+)"/g)) add(m[1]);
    const modules = [...loaded].filter(f => /\/board-|\/vue\/(vue|shared)\.js$/.test(f));
    expect(modules).toContain('/assets/vue/vue.js');
    expect(modules.length).toBeGreaterThanOrEqual(least);
    expect(modules.filter(f => !read(html).includes(`<link rel="modulepreload" href="${f}">`)), `not preloaded in ${html} (one more round trip)`).toEqual([]);
    expect([...loaded].filter(f => !shell.includes(f)), 'not in SHELL of sw.js').toEqual([]);
  }
});

/* The two dialogs of the board are made of parts that share an object (dlg, th, nav). A name misspelt there is only "undefined"
   when it runs, and ESLint does not see it. */
test('what the parts of a dialog share is provided by one of them', () => {
  const dir = path.join(FRONT, 'assets/js');
  const code = fs.readdirSync(dir).filter(f => /^board-(editor|window)/.test(f)).map(f => fs.readFileSync(path.join(dir, f), 'utf8').replace(/^\s*(\/\/|\/?\*).*$| {2,}\/\/ .*$/gm, '')).join('\n');
  for (const ctx of ['dlg', 'th', 'nav']) {
    const names = re => [...code.matchAll(re)].flatMap(m => m[1].split(',').map(x => x.trim()).filter(Boolean));
    const given = new Set([...names(new RegExp(`Object\\.assign\\(${ctx}, \\{([^}]*)\\}\\)`, 'g')), ...names(new RegExp(`const ${ctx} = \\{([^}]*)\\}`, 'g')), ...names(new RegExp(`\\b${ctx}\\.(\\w+) = `, 'g'))]);
    const used = new Set([...names(new RegExp(`const \\{([^}]*)\\} = ${ctx};`, 'g')), ...names(new RegExp(`(?<![.\\w])${ctx}\\.(\\w+)`, 'g'))]);
    expect(used.size, ctx).toBeGreaterThan(20);
    expect([...used].filter(n => !given.has(n)), `${ctx}: read but never provided`).toEqual([]);
  }
});
