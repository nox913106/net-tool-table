/* Mistakes in the scripts that only show when that line runs: a name that exists nowhere (a forgotten import), an imported
   name written to. Not a style guide. Run: npm run lint */
const fs = require('fs');
const path = require('path');
const globals = require('globals');
const vue = require('eslint-plugin-vue');

// what the scripts offer each other: TT, TTBoard, … (const TTx = … / window.TTx = …), and the text functions of i18n.js
const JS = path.join(__dirname, '../../frontend/assets/js');
const code = [...fs.readdirSync(JS).filter(f => f.endsWith('.js')).map(f => path.join(JS, f)), path.join(__dirname, '../../ui/src/mount.js')].map(f => fs.readFileSync(f, 'utf8')).join('\n');
const ours = Object.fromEntries(['_t', '_tc', 'TT_LANG', 'SwaggerUIBundle', ...[...code.matchAll(/^(?:const |(?:.*\b)?window\.)(TT\w*) = /gm)].map(m => m[1])].map(n => [n, 'readonly']));
const rules = { 'no-undef': 'error', 'no-import-assign': 'error', 'no-const-assign': 'error', 'no-dupe-keys': 'error', 'no-unreachable': 'error', 'no-redeclare': ['error', { builtinGlobals: false }] };

module.exports = [
  { files: ['**/*.js'], languageOptions: { ecmaVersion: 2023, sourceType: 'script', globals: { ...globals.browser, ...ours } }, rules },
  // the pages made with Vue: also a name in a template that the page does not have, and the usual slips (a missing key, a changed prop)
  ...vue.configs['flat/essential'].map(c => ({ ...c, files: ['ui/src/**'] })),
  { files: ['ui/src/**/*.{js,vue}'], languageOptions: { ecmaVersion: 2023, sourceType: 'module', globals: { ...globals.browser, ...ours } },
    rules: { ...rules, 'no-unused-vars': ['error', { args: 'none' }], 'vue/no-undef-properties': 'error', 'vue/no-undef-components': 'error', 'vue/no-unused-properties': 'error', 'vue/multi-word-component-names': 'off' } },
  { files: ['**/board*.js'], languageOptions: { sourceType: 'module' }, rules: { 'no-unused-vars': ['error', { vars: 'all', args: 'none', caughtErrors: 'none' }] } },
];
