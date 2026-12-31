/* IPMS service worker — makes the portal installable as an app.
   Network first: the portal always shows the latest data; when the server cannot be
   reached the last copy of the pages, scripts and icons is shown instead.
   API responses are never cached. */
const CACHE = 'tool-table-v192';
const SHELL = ['/', '/admin', '/assets/css/base.css', '/assets/css/portal.css', '/assets/css/admin.css', '/assets/css/tactical.css',
  '/assets/js/profile.js', '/assets/vendor/tiptap/tiptap.min.js', '/assets/i18n/en.js', '/assets/js/i18n.js', '/assets/js/common.js', '/assets/js/clock.js', '/assets/js/board.js', '/assets/js/board-core.js', '/assets/js/board-dates.js', '/assets/js/board-data.js', '/assets/js/board-files.js', '/assets/js/board-controls.js', '/assets/js/board-schedule.js', '/assets/js/board-subtask.js', '/assets/js/board-alerts.js', '/assets/js/board-period.js', '/assets/js/board-export.js', '/assets/js/board-editor.js', '/assets/js/board-editor-head.js', '/assets/js/board-editor-fields.js', '/assets/js/board-editor-files.js', '/assets/js/board-editor-kit.js', '/assets/js/board-editor-text.js', '/assets/js/board-editor-threads.js', '/assets/js/board-editor-tree.js', '/assets/js/board-window.js', '/assets/js/board-window-lists.js', '/assets/js/board-window-detail.js', '/assets/js/board-window-sides.js', '/assets/js/radar.js', '/assets/js/gantt.js', '/assets/js/projects.js', '/assets/js/weekly.js', '/assets/vue/vue.js', '/assets/vue/shared.js', '/assets/vue/pages.js', '/assets/vue/admin.js', '/assets/js/tutorials.js', '/assets/js/help-zh.js', '/assets/js/help-en.js', '/assets/js/help.js', '/assets/js/aiassist.js', '/assets/js/aipm.js', '/assets/js/aipm-my.js', '/assets/js/dailyreport.js', '/assets/js/portal.js', '/assets/js/sync.js', '/assets/js/admin-org.js', '/assets/js/admin.js',
  '/assets/app/icon-192.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).catch(() => {}).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  e.respondWith((async () => {
    try {
      const res = await fetch(req);
      if (res.ok && res.type === 'basic') {
        const copy = res.clone();
        caches.open(CACHE).then(c => c.put(req, copy)).catch(() => {});
      }
      return res;
    } catch (err) {
      const hit = await caches.match(req, { ignoreSearch: req.mode === 'navigate' });
      if (hit) return hit;
      if (req.mode === 'navigate') return (await caches.match(url.pathname.startsWith('/admin') ? '/admin' : '/')) || Response.error();
      throw err;
    }
  })());
});
