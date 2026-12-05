// Concatenate the LICENSE of every package that ends up in the bundle.
const fs = require('fs'), path = require('path');
const seen = new Set(), out = [];
const walk = dir => { for (const d of fs.readdirSync(dir)) { if (d.startsWith('.')) continue; const p = path.join(dir, d);
  if (d.startsWith('@')) { walk(p); continue; } const pj = path.join(p, 'package.json'); if (!fs.existsSync(pj)) continue;
  const j = JSON.parse(fs.readFileSync(pj)); if (seen.has(j.name) || j.name === 'esbuild' || j.name.startsWith('@esbuild/')) continue; seen.add(j.name);
  const lf = fs.readdirSync(p).find(f => /^licen[cs]e/i.test(f)); out.push(`==== ${j.name}@${j.version} (${j.license})\n` + (lf ? fs.readFileSync(path.join(p, lf), 'utf8') : '')); } };
walk(path.join(__dirname, 'node_modules')); console.log(out.join('\n'));
