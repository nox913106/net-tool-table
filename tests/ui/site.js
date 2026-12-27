/* A portal with links and folders of the test's own. */
const { expect } = require('./app');

/** A made-up tree: what is in the public area is the same for all tests, so they must not really change it. */
const link = (id, name, f = {}) => ({ id, name, node_type: 'link', url: `https://${name.toLowerCase().replace(/[^a-z]/g, '') || 'site'}${id}.example.com/start`, icon: null, color: null, description: null, new_tab: null, children: [], ...f });
const dir = (id, name, children = [], f = {}) => ({ id, name, node_type: 'folder', url: null, icon: null, color: null, description: null, new_tab: null, children, ...f });
const TREE = [
  dir(1, '網路設備', [
    dir(11, '交換器', [link(111, 'Core', { icon: '🔌', description: '核心交換器' }), link(112, 'Edge', { icon: '🔌', new_tab: false })], { icon: '🧰' }),
    link(12, 'Firewall', { icon: '🔥', description: '防火牆管理' }), link(13, 'Alpha', { color: '#22c55e' }),
  ], { color: '#3b82f6', description: '所有網路設備' }),
  dir(2, '空的資料夾'),
  link(3, 'Portal', { icon: '🔥' }),
  link(4, 'Notes', { url: 'file:///C:/Tools/notes.exe', icon: '📝' }),
];
const MINE = [dir(5, '我的資料夾', [link(51, 'Mine', { personal: true })], { personal: true }), link(6, 'Own', { personal: true })];

/** The page with that tree, and with settings of the site of the test's own. */
async function open(page, hash = '#/', { tree = [...TREE, ...MINE], settings = {}, quick = [], prefs = {} } = {}) {
  await page.route('**/api/nodes/tree', r => r.fulfill({ json: tree }));
  await page.route('**/api/auth-links', r => r.fulfill({ json: quick }));
  await page.route('**/api/settings', async r => { const res = await r.fetch(); await r.fulfill({ response: res, json: { ...await res.json(), ...settings } }); });
  await page.context().route(u => u.hostname.endsWith('example.com'), r => r.fulfill({ contentType: 'text/html', body: 'elsewhere' }));
  await page.addInitScript(p => { if (!sessionStorage.getItem('set')) { sessionStorage.setItem('set', '1'); for (const [k, v] of Object.entries(p)) localStorage.setItem('tt:' + k, JSON.stringify(v)); } }, prefs);
  await page.goto('/' + hash);
  await expect(page.locator('#view > *').first()).toBeAttached();
}

module.exports = { TREE, MINE, link, dir, open };
