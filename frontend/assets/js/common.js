/* =============================================================================
   IPMS — shared helpers (portal + admin)
   ============================================================================= */
'use strict';

const TT = (() => {
  // ---------------------------------------------------------------- storage
  // the person's profile, kept on the server (assets/js/profile.js) — never in the browser
  const store = {
    get(key, fallback = null) { return window.TTProfile ? TTProfile.get(key, fallback) : fallback; },
    set(key, value) { window.TTProfile?.set(key, value); },
    remove(key) { window.TTProfile?.remove(key); },
  };

  // -------------------------------------------------------------------- api
  /** fetch, and no answer at all (network or VPN gone, the server starting again) is said in words: browsers only
   *  say "Failed to fetch". Like theirs the error has no status. */
  const ask = (path, opts) => fetch(path, opts).catch(e => { throw e.name === 'AbortError' ? e : new Error(_t('連不到伺服器，請檢查網路或 VPN，再試一次'), { cause: e }); });

  async function api(path, { method = 'GET', body, form } = {}) {
    // X-Tool-Table forces a CORS preflight for cross-site requests (which the server never
    // approves), so other websites cannot call local-only endpoints such as /api/launch.
    const opts = { method, headers: { 'X-Tool-Table': '1', 'X-Lang': window.TT_LANG || 'zh-TW' } };
    if (method === 'GET' && api.unattended?.()) opts.headers['X-Unattended'] = '1';       // the page reads by itself (ui/src/admin/live.js): that does not keep the session alive
    if (form) opts.body = form;
    else if (body !== undefined) {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(body);
    }
    const res = await ask(path, opts);
    let data = null;
    const text = await res.text();
    try { data = text ? JSON.parse(text) : null; } catch { data = text; }
    if (res.status === 401 && !path.startsWith('/api/auth/') && location.pathname !== '/login') {
      location.href = '/login?next=' + encodeURIComponent(location.pathname + location.search + location.hash);   // session expired
      throw Object.assign(new Error(_t('請重新登入')), { signedOut: true });          // no status: a field that could not be saved keeps its text and 重試
    }
    if (!res.ok) {
      const detail = data && data.detail;
      const msg = typeof detail === 'string' ? detail
        : Array.isArray(detail) ? detail.map(d => d.msg).join(_t('；'))
        : detail && typeof detail.msg === 'string' ? detail.msg           // e.g. 409 {msg, field, current}
        : `HTTP ${res.status}`;
      const err = new Error(msg);
      err.status = res.status; err.detail = detail;                         // a network failure has no status
      throw err;
    }
    return data;
  }

  // ---------------------------------------------------------------- escape
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const el = (tag, attrs = {}, ...children) => {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (v === null || v === undefined || v === false) continue;
      if (k === 'class') node.className = v;
      else if (k === 'html') node.innerHTML = v;
      else if (k === 'text') node.textContent = v;
      else if (k === 'style' && typeof v === 'object') {
        for (const [prop, val] of Object.entries(v)) {
          if (prop.startsWith('--')) node.style.setProperty(prop, val); else node.style[prop] = val;
        }
      }
      else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2), v);
      else if (k === 'dataset') { for (const [dk, dv] of Object.entries(v)) if (dv != null) node.dataset[dk] = dv; }
      else node.setAttribute(k, v === true ? '' : v);
    }
    for (const c of children.flat()) {
      if (c === null || c === undefined || c === false) continue;
      node.append(c instanceof Node ? c : document.createTextNode(String(c)));
    }
    return node;
  };

  // ------------------------------------------------------------------ icons
  // Line icons (24×24, stroke = currentColor)
  const P = {
    search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
    sidebar: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16"/><path d="m15 10-2 2 2 2"/>',
    'sidebar-open': '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16"/><path d="m13 10 2 2-2 2"/>',
    repeat: '<path d="m17 2 4 4-4 4"/><path d="M3 11v-1a4 4 0 0 1 4-4h14"/><path d="m7 22-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/>',
    logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5"/><path d="M21 12H9"/>',
    user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
    users: '<circle cx="9" cy="8" r="4"/><path d="M1 21a8 8 0 0 1 16 0"/><path d="M17 4a4 4 0 0 1 0 8"/><path d="M23 21a8 8 0 0 0-5-7.4"/>',
    lock: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
    message: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
    bell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>',
    calendar: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>',
    kanban: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M8 7v7M12 7v4M16 7v9"/>',
    flag: '<path d="M4 22V4"/><path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/>',
    'folder-open': '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h6a2 2 0 0 1 2 2v1"/><path d="M3 19 5.6 11.4A2 2 0 0 1 7.5 10H20a1 1 0 0 1 1 1.3L18.6 18a2 2 0 0 1-1.9 1.4H5a2 2 0 0 1-2-2Z"/>',
    paperclip: '<path d="m21.4 11.1-9.2 9.2a6 6 0 0 1-8.5-8.5l9.2-9.2a4 4 0 0 1 5.7 5.7l-9.2 9.2a2 2 0 0 1-2.8-2.8l8.5-8.5"/>',
    file: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/>',
    link: '<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/>',
    unlink: '<path d="M10 13a5 5 0 0 0 7.5.5l1.2-1.2"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/><path d="m16 3 1 3M21 8l-3-1M3 21l18-18"/>',
    'list-ul': '<path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r="1"/><circle cx="4.5" cy="12" r="1"/><circle cx="4.5" cy="18" r="1"/>',
    'list-ol': '<path d="M10 6h10M10 12h10M10 18h10"/><path d="M4 4.5h1.5V9M4 9h3M4 14.5a1.5 1.5 0 0 1 3 .3c0 1.2-3 2.2-3 3.7h3"/>',
    external: '<path d="M14 4h6v6"/><path d="M20 4 10 14"/><path d="M19 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h4"/>',
    star: '<path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9Z"/>',
    help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6V14"/><path d="M12 17.5v.01"/>',
    archive: '<rect x="3" y="4" width="18" height="4" rx="1"/><path d="M5 8v11a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8"/><path d="M10 12h4"/>',
    history: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l3 2"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
    moon: '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z"/>',
    monitor: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>',
    zap: '<path d="M13 2 4 14h7l-1 8 9-12h-7Z"/>',
    'zap-off': '<path d="M12.4 6.6 13 2l-3 4M17.3 11.8 20 10h-5.6M8 8l-4 6h7l-1 8 5-6.7"/><path d="m2 2 20 20"/>',
    settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z"/>',
    grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
    list: '<path d="M8 6h13M8 12h13M8 18h13"/><circle cx="3.5" cy="6" r="1"/><circle cx="3.5" cy="12" r="1"/><circle cx="3.5" cy="18" r="1"/>',
    'chevron-right': '<path d="m9 6 6 6-6 6"/>',
    'chevron-down': '<path d="m6 9 6 6 6-6"/>',
    'chevron-up': '<path d="m6 15 6-6 6 6"/>',
    'chevron-left': '<path d="m15 6-6 6 6 6"/>',
    menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
    x: '<path d="M18 6 6 18M6 6l12 12"/>',
    home: '<path d="m3 11 9-8 9 8"/><path d="M5 10v10h14V10"/><path d="M10 20v-6h4v6"/>',
    'arrow-left': '<path d="M19 12H5M12 19l-7-7 7-7"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    trash: '<path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14"/>',
    edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
    upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m17 8-5-5-5 5M12 3v12"/>',
    download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5M12 15V3"/>',
    grip: '<circle cx="9" cy="6" r="1"/><circle cx="15" cy="6" r="1"/><circle cx="9" cy="12" r="1"/><circle cx="15" cy="12" r="1"/><circle cx="9" cy="18" r="1"/><circle cx="15" cy="18" r="1"/>',
    'eye-off': '<path d="M9.9 4.2A10 10 0 0 1 12 4c7 0 10 8 10 8a17 17 0 0 1-3.2 4.2M6.6 6.6C3.6 8.6 2 12 2 12s3 8 10 8a9.7 9.7 0 0 0 5.4-1.6"/><path d="m2 2 20 20M9.9 9.9a3 3 0 0 0 4.2 4.2"/>',
    image: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.1-3.1a2 2 0 0 0-2.8 0L6 21"/>',
    palette: '<circle cx="13.5" cy="6.5" r="1"/><circle cx="17.5" cy="10.5" r="1"/><circle cx="8.5" cy="7.5" r="1"/><circle cx="6.5" cy="12.5" r="1"/><path d="M12 2a10 10 0 0 0 0 20c1 0 1.5-.8 1.5-1.7 0-.4-.2-.8-.4-1.1-.3-.3-.4-.7-.4-1.1 0-.9.8-1.7 1.7-1.7H16a6 6 0 0 0 6-6c0-4.9-4.5-8.4-10-8.4Z"/>',
    toggles: '<path d="m4 4 4 3-4 3ZM12 7h8M8 14l4 3-4 3ZM16 17h4"/>',
    layout: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M9 21V9"/>',
    globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
    check: '<path d="M20 6 9 17l-5-5"/>',
    filter: '<path d="M3 5h18l-7 8v6l-4 2v-8Z"/>',
    sparkles: '<path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9Z"/><path d="M19 15l.9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9Z"/>',
    megaphone: '<path d="m3 11 15-6v14L3 13Z"/><path d="M11.6 16.8a3 3 0 1 1-5.8-1.6"/>',
    database: '<ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M3 5v14c0 1.7 4 3 9 3s9-1.3 9-3V5"/><path d="M3 12c0 1.7 4 3 9 3s9-1.3 9-3"/>',
    copy: '<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1"/>',
    refresh: '<path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/>',
    send: '<path d="M22 2 11 13"/><path d="M22 2 15 22l-4-9-9-4Z"/>',
    'rotate-ccw': '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>',
    play: '<path d="M7 4v16l13-8Z"/>',
    pause: '<path d="M8 5v14"/><path d="M16 5v14"/>',
    maximize: '<path d="M8 3H5a2 2 0 0 0-2 2v3"/><path d="M21 8V5a2 2 0 0 0-2-2h-3"/><path d="M3 16v3a2 2 0 0 0 2 2h3"/><path d="M16 21h3a2 2 0 0 0 2-2v-3"/>',
    app: '<rect x="3" y="4" width="18" height="16" rx="2.5"/><path d="M3 9h18"/><circle cx="6.5" cy="6.5" r=".6"/><circle cx="9" cy="6.5" r=".6"/>',
    wand: '<path d="m15 4 5 5L9 20H4v-5Z"/><path d="m13 6 5 5"/><path d="M19 2v3M20.5 3.5h-3"/>',
  };
  const svg = (name, attrs = '') =>
    `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" ${attrs}>${P[name] || ''}</svg>`;

  const ICON_FILE = /\.(png|jpe?g|svg|webp|gif)$/i;
  const isIconFile = icon => !!icon && ICON_FILE.test(icon);
  const iconUrl = icon => `/resource/icon/${encodeURIComponent(icon)}`;

  function initials(name) {
    const s = String(name || '').replace(/^[\d\-.\s]+/, '').trim();   // drop "3-2." style prefixes
    if (!s) return '?';
    const cjk = s.match(/[㐀-鿿]/);
    if (cjk && s.indexOf(cjk[0]) === 0) return s.slice(0, 1);
    const words = s.split(/[\s\-_/]+/).filter(Boolean);
    return (words.length > 1 ? words[0][0] + words[1][0] : s.slice(0, 2)).toUpperCase();
  }

  /** Icon tile: uploaded image, emoji/text icon, folder glyph or initials */
  function tile({ icon, name, color, folder = false, size = 44 } = {}) {
    const t = el('span', { class: 'tile' });
    t.style.setProperty('--tile', size + 'px');
    if (color) t.style.setProperty('--tile-color', color);
    const fallback = () => {
      t.innerHTML = folder ? svg('folder') : `<span class="initials">${esc(initials(name))}</span>`;
    };
    if (isIconFile(icon)) {
      const img = el('img', { src: iconUrl(icon), alt: '', loading: 'lazy', decoding: 'async' });
      img.addEventListener('error', fallback, { once: true });
      t.append(img);
    } else if (icon) {
      t.append(el('span', { class: 'emoji', text: icon }));
    } else {
      fallback();
    }
    return t;
  }

  // ------------------------------------------------------------------- misc
  function hostOf(url) {
    try { return new URL(url).host; } catch { return ''; }
  }

  function toast(msg, isError = false, ms = isError ? 4500 : 2400) {
    let box = document.querySelector('.toasts');
    if (!box) { box = el('div', { class: 'toasts', role: 'status', 'aria-live': 'polite' }); document.body.append(box); }
    const t = el('div', { class: 'toast' + (isError ? ' error' : ''), text: msg });
    box.append(t);
    setTimeout(() => { t.classList.add('leaving'); setTimeout(() => t.remove(), 300); }, ms);
  }

  // ----------------------------------------------------------- tactical scan line
  // a glowing line sweeps down the background grid only: it lives in the backdrop, so the header,
  // sidebar, panels and cards (all opaque) stay clear of it (styling: tactical.css)
  document.addEventListener('DOMContentLoaded', () => {
    const grid = document.querySelector('.backdrop');
    if (grid && !grid.querySelector('.tt-scan')) grid.append(el('div', { class: 'tt-scan', 'aria-hidden': 'true' }, el('i')));
  });

  // ----------------------------------------------------------- card tags
  // a tag without an administrator's colour always gets the same automatic hue from its name
  const TAG_HUES = [212, 145, 28, 280, 345, 188, 48, 100, 250, 0, 165, 312, 232, 120, 12, 295];
  const tagHue = name => { let h = 0; for (const ch of String(name).toLowerCase()) h = (h * 31 + ch.codePointAt(0)) >>> 0; return TAG_HUES[h % TAG_HUES.length]; };

  // ----------------------------------------------------------- appearance
  const media = window.matchMedia('(prefers-color-scheme: dark)');

  /** Effective theme: viewer override > site setting; "auto" follows the OS */
  function resolveTheme(siteTheme) {
    const pref = store.get('theme') || siteTheme || 'auto';
    return pref === 'auto' ? (media.matches ? 'dark' : 'light') : pref;
  }

  function applyAppearance(settings) {
    const root = document.documentElement;
    root.dataset.theme = resolveTheme(settings.theme);
    root.dataset.bg = settings.background || 'aurora';
    root.dataset.density = settings.density || 'comfortable';
    root.dataset.perf = store.get('perf') === 'low' ? 'low' : 'normal';
    // accent: the theme's own (戰術綠 / 墨綠) unless an administrator picked another; the old default violet counts as unset
    const ac = settings.accent_color || '';
    if (/^#[0-9a-f]{6}$/i.test(ac) && ac.toLowerCase() !== '#6366f1') root.style.setProperty('--accent', ac);
    else root.style.removeProperty('--accent');
    media.onchange = () => { root.dataset.theme = resolveTheme(settings.theme); document.dispatchEvent(new Event('tt:theme')); };
    syncThemeColor();
  }

  /** Cycle theme preference: auto → light → dark → auto */
  function cycleTheme(settings) {
    const order = ['auto', 'light', 'dark'];
    const cur = store.get('theme') || settings.theme || 'auto';
    const next = order[(order.indexOf(cur) + 1) % order.length];
    store.set('theme', next);
    document.documentElement.dataset.theme = resolveTheme(settings.theme);
    document.dispatchEvent(new Event('tt:theme'));
    return next;
  }
  const themePref = settings => store.get('theme') || settings.theme || 'auto';

  function togglePerf() {
    const next = store.get('perf') === 'low' ? 'normal' : 'low';
    store.set('perf', next);
    document.documentElement.dataset.perf = next;
    document.dispatchEvent(new Event('tt:perf'));
    return next;
  }

  function setFavicon(icon) {
    let link = document.querySelector('link[rel="icon"]');
    if (!link) { link = el('link', { rel: 'icon' }); document.head.append(link); }
    if (isIconFile(icon)) link.href = iconUrl(icon);
    else if (icon) {
      const s = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><text y=".9em" font-size="90">${esc(icon)}</text></svg>`;
      link.href = 'data:image/svg+xml,' + encodeURIComponent(s);
    }
  }

  // ------------------------------------------------------- dropped links
  /** Is this drag carrying a link from a browser (address bar, page link, bookmark)? */
  function isLinkDrag(e) {
    const types = [...(e.dataTransfer?.types || [])];
    return !types.includes('Files') && (types.includes('text/uri-list') || types.includes('text/x-moz-url'));
  }

  function nameFromUrl(url) {
    try {
      const host = new URL(url).hostname.replace(/^www\./, '');
      const first = host.split('.')[0] || host;
      return first.charAt(0).toUpperCase() + first.slice(1);
    } catch { return url; }
  }

  /** Read { url, title } from a drop event's dataTransfer (Chrome, Edge, Firefox, Safari) */
  function readDroppedLink(dt) {
    let url = '';
    let title = '';
    const moz = dt.getData('text/x-moz-url');                  // Firefox: "url\ntitle"
    if (moz) [url, title = ''] = moz.split(/\r?\n/);
    if (!url) url = (dt.getData('text/uri-list') || '').split(/\r?\n/).find(l => l && !l.startsWith('#')) || '';
    const html = dt.getData('text/html');                       // link text / page title
    if (html) {
      const a = new DOMParser().parseFromString(html, 'text/html').querySelector('a[href]');
      if (a) {
        url = url || a.getAttribute('href');
        title = title || a.textContent.trim() || a.getAttribute('title') || a.querySelector('img')?.alt || '';
      }
    }
    if (!url) {
      const t = (dt.getData('text/plain') || '').trim();
      if (/^https?:\/\/\S+$/i.test(t)) url = t;
    }
    url = (url || '').trim();
    if (!/^https?:\/\//i.test(url)) return null;
    title = title.replace(/\s+/g, ' ').trim();
    if (!title || title === url) title = nameFromUrl(url);
    return { url, title: title.slice(0, 200) };
  }

  /** Pick the uploaded icon whose name appears in the URL or title (e.g. grafana_icon.svg ↔ grafana.example.com) */
  function guessIcon(url, title, iconNames) {
    const host = hostOf(url).toLowerCase();
    const labels = host.split('.');
    const hay = `${host} ${url} ${title}`.toLowerCase();
    let best = '';
    let bestLen = 0;
    for (const name of iconNames) {
      const base = name.toLowerCase().replace(/\.[^.]+$/, '').replace(/([-_](icon|logo|color|org))+$/, '');
      const tokens = new Set([base, ...base.split(/[-_]/)]);
      for (const tok of tokens) {
        const hit = tok.length >= 4 ? hay.includes(tok) : tok.length === 3 && labels.includes(tok);
        if (hit && tok.length > bestLen) { best = name; bestLen = tok.length; }
      }
    }
    return best;
  }

  // ---------------------------------------------------- local programs
  // Only the Windows portable edition can launch programs / read shortcuts, and only for
  // the browser on that same PC. /api/local/status says whether that applies here.
  const isProgram = url => /^file:/i.test(url || '');
  const isFileDrag = e => [...(e.dataTransfer?.types || [])].includes('Files');

  /** file:///C:/Program Files/x.exe → C:\Program Files\x.exe (for display / editing) */
  function programPath(url) {
    if (!isProgram(url)) return url || '';
    let p = url.replace(/^file:/i, '');
    if (p.startsWith('///')) p = p.slice(3);
    else if (p.startsWith('//')) p = '\\\\' + p.slice(2);
    try { p = decodeURIComponent(p); } catch { /* keep */ }
    return /^[A-Za-z]:/.test(p) || p.startsWith('\\\\') ? p.replace(/\//g, '\\') : (p.startsWith('/') ? p : '/' + p);
  }
  // C:\…, \\server\share\…, file:…, or an absolute POSIX path (development on Linux / macOS)
  const looksLikePath = v => /^[A-Za-z]:[\\/]/.test(v || '') || /^\\\\/.test(v || '') || isProgram(v) || /^\/(?!\/)/.test(v || '');

  let localStatusCache = null;
  function localStatus() {
    // with sign-in, /api/local is for administrators only: nobody else asks (a 403 there is only a console error)
    if (!localStatusCache) localStatusCache = me().then(m => (m.auth && !m.is_admin ? { enabled: false, allowed: false } : api('/api/local/status')))
      .catch(() => ({ enabled: false, allowed: false }));
    return localStatusCache;
  }

  async function launchProgram(node) {
    const st = await localStatus();
    if (!st.allowed) {
      toast(st.enabled ? _t('程式只能在執行單機版的那台電腦上啟動') : _t('這是本機程式，只能在 Windows 單機版啟動'), true);
      return false;
    }
    try {
      await api(`/api/launch/${node.id}`, { method: 'POST' });
      toast(_t("已啟動「{0}」", node.name));
      return true;
    } catch (e) { toast(e.message, true); return false; }
  }

  const SHORTCUT_EXT = /\.(lnk|url)$/i;
  const PROGRAM_EXT = /\.(exe|bat|cmd|msc|cpl|ps1|vbs|jar|appref-ms)$/i;

  /**
   * A file dropped from Explorer → { kind: 'app'|'url', name, url, icon, args, cwd, found }.
   * Shortcuts are read on the server; for an .exe the server looks it up by name + size.
   */
  async function inspectDroppedFile(file) {
    if (SHORTCUT_EXT.test(file.name)) {
      const form = new FormData();
      form.append('file', file);
      return { found: true, ...(await api('/api/local/shortcut', { method: 'POST', form })) };
    }
    if (PROGRAM_EXT.test(file.name)) {
      return api('/api/local/resolve', { method: 'POST', body: { name: file.name, size: file.size } });
    }
    throw new Error(_t('請拖曳程式的捷徑（.lnk）、網址捷徑（.url）或執行檔（.exe）'));
  }

  /** Website favicon → icon library. Resolves to the icon name or '' */
  const fetchSiteIcon = url => api('/api/icons/fetch', { method: 'POST', body: { url } }).then(r => r.icon || '').catch(() => '');

  /* ---------- install as an app (Chrome / Edge) ---------- */
  let installPrompt = null;
  const installListeners = new Set();
  const installed = () => matchMedia('(display-mode: standalone)').matches || matchMedia('(display-mode: window-controls-overlay)').matches;
  document.addEventListener('tt:theme', () => syncThemeColor());
  if ('serviceWorker' in navigator && window.isSecureContext) {
    window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => { /* e.g. untrusted certificate */ }));
  }
  window.addEventListener('beforeinstallprompt', e => {
    e.preventDefault();               // show our own button instead of the mini-infobar
    installPrompt = e;
    installListeners.forEach(f => f(true));
  });
  window.addEventListener('appinstalled', () => {
    installPrompt = null;
    installListeners.forEach(f => f(false));
    toast(_t('已安裝為應用程式，可從開始功能表或桌面開啟'));
  });
  /** fn(available) is called whenever the browser offers / withdraws installation */
  function onInstallable(fn) { installListeners.add(fn); fn(!!installPrompt && !installed()); }
  async function installApp() {
    if (!installPrompt) return false;
    installPrompt.prompt();
    const { outcome } = await installPrompt.userChoice;
    installPrompt = null;
    installListeners.forEach(f => f(false));
    return outcome === 'accepted';
  }
  /** keep the window title bar of the installed app in the page colour */
  function syncThemeColor() {
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim() || '#0a0d1a';
  }

  /* ---------- accounts (server edition) ---------- */
  let mePromise = null;
  /** { user, auth, is_admin, needs_ad_admin } — portable / no-login: an implicit local admin */
  const me = () => (mePromise ||= api('/api/auth/me').then(m => {
    if (m.user?.must_change_password && location.pathname !== '/login') {     // first sign-in of the local admin
      location.replace('/login?change=1&next=' + encodeURIComponent(location.pathname + location.hash));
    }
    if (m.user?.lang && m.user.lang !== TTI18n.lang) TTI18n.set(m.user.lang);      // the account's language wins
    return m;
  }).catch(() => ({ user: { username: 'local', display_name: _t('本機'), role: 'superadmin' }, auth: false, is_admin: true, board: { view: 'all', edit: 'all', depts: [] } })));
  const ROLE = { superadmin: _t('本機最高管理員'), sysadmin: _t('系統管理'), board_admin: _t('看板總管理者（RW）'), board_viewer: _t('看板總管理者（RO）'),
    dept_admin: _t('部門看板管理者（RW）'), dept_viewer: _t('部門看板管理者（RO）'), pm: 'PM', user: _t('使用者'), guest: _t('訪客（未開通）') };
  /** “使用者＋系統管理”: the level, plus 系統管理 when the account has it (app/roles.py) */
  const roleText = u => (ROLE[u.role] || u.role) + (u.sys_admin && !['superadmin', 'guest'].includes(u.role) ? _t('＋系統管理') : '');
  /** The departments an account of that level looks after, of what /api/auth/me says ('' = no such level) */
  const scopeText = info => {
    const role = info.user?.role, depts = info.board?.depts || [];
    if (role === 'pm') return _t('看得到的範圍：') + (info.board?.view === 'all' ? _t('全公司') : depts.join(_t('、')) || _t('只有自己的卡片'));
    return ['dept_admin', 'dept_viewer'].includes(role) && depts.length ? _t('管理部門：') + depts.join(_t('、')) : '';
  };
  const nameOf = p => (p && (p.name || p.display_name || p.username)) || '';
  /** A time stamp the database wrote in UTC (CURRENT_TIMESTAMP, or one with its own Z / +08:00) → local 'YYYY-MM-DD HH:MM'.
   *  Not for columns stored in local time (稽核, AI and 備份 tables: strftime(…, 'localtime')). */
  const utcLocalFull = v => {
    const s = v ? String(v) : '';
    if (s.length <= 10) return s;
    const d = new Date(s.replace(' ', 'T') + (/(Z|[+-]\d\d:?\d\d)$/i.test(s) ? '' : 'Z')), p = n => String(n).padStart(2, '0');
    return isNaN(d) ? s.slice(0, 16) : `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
  };
  /** the same without the year: 'MM-DD HH:MM' (comments, 🔔, the sync log) */
  const utcLocalShort = v => utcLocalFull(v).slice(5);
  /** the day alone: 'YYYY-MM-DD' (when a case was closed) */
  const utcLocalDay = v => utcLocalFull(v).slice(0, 10);
  /** The browser's time zone, sent with a report: the server counts completions and comments on their local day */
  function zoneBody() {
    let n = '';
    try { n = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch { /* old browser */ }
    return { tz: new Date().getTimezoneOffset(), tz_name: n };
  }
  function avatar(person, size = 24) {
    const name = nameOf(person) || '?';
    let h = 0;
    for (const ch of person?.username || name) h = (h * 31 + ch.charCodeAt(0)) % 360;
    const text = /[\u3400-\u9fff]/.test(name) ? name.slice(-2) : name.split(/[\s._-]+/).map(w => w[0]).join('').slice(0, 2).toUpperCase();
    return el('span', { class: 'avatar', title: person?.department ? _t('{0}（{1}）', name, person.department) : name, text,
      style: { '--av': `hsl(${h} 62% 52%)`, width: size + 'px', height: size + 'px', fontSize: Math.round(size * 0.42) + 'px' } });
  }

  /** Language switch (中 ⇄ EN): saved to the account when signed in, and in this browser. Its label is in the language it switches to. */
  function langButton(cls = 'icon-btn lang-btn') {
    const to = TTI18n.lang === 'en' ? 'zh-TW' : 'en';
    const b = el('button', { class: cls, type: 'button', text: to === 'en' ? 'EN' : '中',
      title: to === 'en' ? 'Switch to English' : '切換為繁體中文', 'aria-label': to === 'en' ? 'Switch to English' : '切換為繁體中文' });
    b.addEventListener('click', async () => {
      try { await api('/api/auth/lang', { method: 'PUT', body: { lang: to } }); } catch (e) { /* not signed in: this browser only */ }
      TTI18n.set(to);
    });
    return b;
  }

  /** Header user menu: name / role, admin link, public dashboard, password (local account), sign out */
  async function userMenu(host) {
    const info = await me();
    if (!info.auth || !host) return info;
    const u = info.user;
    const btn = el('button', { class: 'user-btn', type: 'button', 'aria-haspopup': 'menu', title: _t('{0}（{1}）', nameOf(u), roleText(u)) },
      avatar(u, 30), el('span', { class: 'user-btn-name', text: nameOf(u) }));
    host.replaceChildren(btn);
    host.hidden = false;
    let pop = null;
    const close = () => { pop?.remove(); pop = null; document.removeEventListener('mousedown', outside); };
    const outside = e => { if (pop && !pop.contains(e.target) && !btn.contains(e.target)) close(); };
    btn.addEventListener('click', () => {
      if (pop) return close();
      const item = (icon, text, onClick, href) => {
        const a = el(href ? 'a' : 'button', { class: 'menu-item', type: href ? null : 'button', href: href || null, html: svg(icon) + `<span>${esc(text)}</span>` });
        if (onClick) a.addEventListener('click', e => { close(); onClick(e); });
        return a;
      };
      pop = el('div', { class: 'user-pop', role: 'menu' },
        el('div', { class: 'user-pop-head' }, avatar(u, 40),
          el('div', {}, el('strong', { text: nameOf(u) }), el('small', { text: [u.username, u.department].filter(Boolean).join(' · ') }),
            el('span', { class: `role-badge role-${u.role}`, text: roleText(u) }),
            scopeText(info) ? el('small', { text: scopeText(info) }) : null)),
        info.is_admin && location.pathname !== '/admin' ? item('settings', _t('管理後台'), null, '/admin') : null,
        location.pathname !== '/' ? item('home', _t('回到入口'), null, '/') : null,
        item('layout', _t('公開進度看板'), null, '/dashboard'),
        u.source === 'local' ? item('edit', _t('修改密碼'), () => changePassword()) : null,
        item('logout', _t('登出'), async () => { try { await api('/api/auth/logout', { method: 'POST' }); } finally { location.href = '/login'; } }));
      document.body.append(pop);
      // below the button when it fits, otherwise above it (the admin sidebar has it at the bottom of the
      // screen); kept inside the window both ways
      const r = btn.getBoundingClientRect(), w = pop.offsetWidth, h = pop.offsetHeight;
      const below = r.bottom + 8 + h <= innerHeight - 8;
      pop.style.top = `${Math.max(8, below ? r.bottom + 8 : r.top - 8 - h)}px`;
      pop.style.left = `${Math.min(Math.max(8, r.right - w), innerWidth - w - 8)}px`;
      pop.style.maxHeight = `${innerHeight - 16}px`;
      setTimeout(() => document.addEventListener('mousedown', outside), 0);
    });
    return info;
  }

  function changePassword() {
    const cur = el('input', { class: 'input', type: 'password', autocomplete: 'current-password' });
    const nw = el('input', { class: 'input', type: 'password', autocomplete: 'new-password', placeholder: _t('至少 12 個字元') });
    const nw2 = el('input', { class: 'input', type: 'password', autocomplete: 'new-password' });
    const ok = el('button', { class: 'btn btn-primary', type: 'button', text: _t('變更密碼') });
    const cancel = el('button', { class: 'btn btn-ghost', type: 'button', text: _t('取消') });
    const field = (t, i) => el('label', { class: 'field' }, el('span', { class: 'field-label', text: t }), i);
    const wrap = el('div', { class: 'modal' }, el('div', { class: 'modal-card', role: 'dialog', 'aria-modal': 'true' },
      el('div', { class: 'modal-head' }, el('h3', { text: _t('修改本機管理員密碼') })),
      el('div', { class: 'modal-body' }, field(_t('目前的密碼'), cur), field(_t('新密碼'), nw), field(_t('再輸入一次'), nw2)),
      el('div', { class: 'modal-foot' }, cancel, ok)));
    const close = () => wrap.remove();
    cancel.addEventListener('click', close);
    ok.addEventListener('click', async () => {
      if (nw.value !== nw2.value) return toast(_t('兩次輸入的新密碼不一樣'), true);
      ok.disabled = true;                      // a double click: the second one would be told that the former password is wrong
      try { await api('/api/auth/password', { method: 'POST', body: { current: cur.value, new: nw.value } }); close(); toast(_t('密碼已變更')); }
      catch (err) { toast(err.message, true); ok.disabled = false; }
    });
    document.body.append(wrap);
    cur.focus();
  }

  // ---------------------------------------------------------------- @mentions
  // People seen so far, by username (lower case), for the name bubbles.
  const peopleCache = new Map(), peopleAsk = new Map();
  function personOf(username) {
    const u = String(username || '').toLowerCase();
    if (peopleCache.has(u)) return Promise.resolve(peopleCache.get(u));
    if (!peopleAsk.has(u)) {
      peopleAsk.set(u, api('/api/people?q=' + encodeURIComponent(u)).then(res => {
        for (const p of res || []) if (p.username) peopleCache.set(p.username.toLowerCase(), p);
        return peopleCache.get(u) || null;
      }).catch(() => null));
    }
    return peopleAsk.get(u);
  }
  const MENTION_SPLIT = /(?<![\w@])(@[A-Za-z0-9._\-]*[A-Za-z0-9_\-])/;
  /** A mention as a bubble with the person's name (the text behind it stays "@username"). */
  function mentionBubble(username, { editable = false, keep = false } = {}) {
    const u = username.toLowerCase(), p = peopleCache.get(u);
    const b = el('span', { class: 'mention-bubble', 'data-u': p ? p.username : username, title: '@' + (p ? p.username : username), text: p ? nameOf(p) : '@' + username });
    if (editable) b.contentEditable = 'false';
    if (!p) personOf(u).then(x => {
      if (x) { b.textContent = nameOf(x); b.dataset.u = x.username; b.title = '@' + x.username; }
      else if (keep) b.classList.add('is-unknown');                  // inside the editor the piece stays (as "@name")
      else b.replaceWith(document.createTextNode('@' + username));     // not an account: plain text
    });
    return b;
  }
  /** Text for reading (comments, descriptions): every @username becomes a name bubble. */
  function mentionText(text, people) {
    for (const p of people || []) if (p && p.username && !peopleCache.has(p.username.toLowerCase())) peopleCache.set(p.username.toLowerCase(), p);
    const frag = document.createDocumentFragment();
    String(text || '').split(MENTION_SPLIT).forEach((part, i) => frag.append(i % 2 ? mentionBubble(part.slice(1)) : part));
    return frag;
  }

  /**
   * A textarea shown as an editor where a mention is a bubble with the person's name. The textarea stays
   * the source of truth (hidden): its value is the text with "@username", kept in sync both ways, and its
   * own keydown / input listeners keep working. A bubble is one piece — Backspace / Delete removes it whole.
   */
  function mentionEditor(ta) {
    const ed = el('div', { class: `${ta.className} mention-editor`, contenteditable: 'true', role: 'textbox', 'aria-multiline': 'true',
      'data-placeholder': ta.placeholder || '' });
    ed.style.minHeight = `calc(${Number(ta.getAttribute('rows')) || 2} * 1.5em + 22px)`;
    ta.style.display = 'none';
    const proto = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value');
    let syncing = false;
    const serialize = () => {
      let out = '';
      const walk = n => {
        for (const c of n.childNodes) {
          if (c.nodeType === 3) out += c.nodeValue;
          else if (c.dataset && c.dataset.u) out += '@' + c.dataset.u;
          else if (c.nodeName === 'BR') { if (c !== ed.lastChild) out += '\n'; }        // the last <br> is the browser's filler
          else { if (/^(DIV|P)$/.test(c.nodeName) && out && !out.endsWith('\n')) out += '\n'; walk(c); }
        }
      };
      walk(ed);
      return out.replace(/ /g, ' ');
    };
    const render = text => {
      const nodes = [];
      String(text || '').split('\n').forEach((line, i) => {
        if (i) nodes.push(document.createElement('br'));
        line.split(MENTION_SPLIT).forEach((part, k) => { if (part) nodes.push(k % 2 ? mentionBubble(part.slice(1), { editable: true }) : document.createTextNode(part)); });
      });
      if (String(text || '').endsWith('\n')) nodes.push(document.createElement('br'));
      ed.replaceChildren(...nodes);
    };
    const sync = () => {
      const v = serialize();
      if (!v) ed.replaceChildren();                 // empty: show the placeholder
      syncing = true; ta.value = v; syncing = false;
      ta.dispatchEvent(new Event('input', { bubbles: true }));
    };
    Object.defineProperty(ta, 'value', { configurable: true, get: () => proto.get.call(ta), set: v => { proto.set.call(ta, v); if (!syncing) render(v); } });
    const caretEnd = () => { const s = getSelection(), r = document.createRange(); r.selectNodeContents(ed); r.collapse(false); s.removeAllRanges(); s.addRange(r); };
    ta.focus = () => { ed.focus(); caretEnd(); };
    ta.blur = () => ed.blur();
    render(proto.get.call(ta));
    ed.addEventListener('input', sync);
    ed.addEventListener('keydown', e => {
      // the page's own shortcuts on the textarea (Ctrl+Enter sends, Esc cancels …)
      const k = new KeyboardEvent('keydown', { key: e.key, code: e.code, ctrlKey: e.ctrlKey, shiftKey: e.shiftKey, altKey: e.altKey, metaKey: e.metaKey,
        repeat: e.repeat, isComposing: e.isComposing, cancelable: true });
      Object.defineProperty(k, 'keyCode', { value: e.keyCode });         // 229: a key of the IME (the page's handlers check it)
      let stopped = false;
      k.stopPropagation = () => { stopped = true; };
      ta.dispatchEvent(k);
      if (stopped) e.stopPropagation();
      if (k.defaultPrevented) { e.preventDefault(); return; }
      if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); document.execCommand('insertLineBreak'); sync(); }
    });
    ed.addEventListener('paste', e => {
      if ([...(e.clipboardData?.items || [])].some(i => i.kind === 'file')) return;   // files: the page's paste handler
      e.preventDefault();
      document.execCommand('insertText', false, e.clipboardData.getData('text/plain'));
    });
    ed.addEventListener('drop', e => { if (![...(e.dataTransfer?.types || [])].includes('Files')) e.preventDefault(); });
    new MutationObserver(() => { ed.contentEditable = ta.disabled || ta.readOnly ? 'false' : 'true'; ed.classList.toggle('is-disabled', ta.disabled); })
      .observe(ta, { attributes: true, attributeFilter: ['disabled', 'readonly'] });
    if (ta.disabled) ed.contentEditable = 'false';
    /** the "@query" just before the caret: { q, node, start, end } */
    ed.query = () => {
      const s = getSelection();
      if (!s.rangeCount || !s.isCollapsed || !ed.contains(s.anchorNode) || s.anchorNode.nodeType !== 3) return null;
      const m = mentionAt(s.anchorNode.nodeValue.slice(0, s.anchorOffset));
      return m ? { q: m.q, node: s.anchorNode, start: s.anchorOffset - m.q.length - 1, end: s.anchorOffset } : null;
    };
    ed.insertMention = p => {
      peopleCache.set(p.username.toLowerCase(), p);
      const at = ed.query(), s = getSelection();
      const r = document.createRange();
      if (at) { r.setStart(at.node, at.start); r.setEnd(at.node, at.end); r.deleteContents(); }
      else if (s.rangeCount && ed.contains(s.anchorNode)) r.setStart(s.anchorNode, s.anchorOffset);
      else { r.selectNodeContents(ed); r.collapse(false); }
      const space = document.createTextNode(' ');
      r.insertNode(space);
      r.insertNode(mentionBubble(p.username, { editable: true }));
      s.removeAllRanges(); const c = document.createRange(); c.setStart(space, 1); c.collapse(true); s.addRange(c);
      sync();
    };
    return ed;
  }

  // ---------------------------------------------------------------- rich text (Markdown) — Tiptap, vendored as TTRich
  /*
   * Card descriptions, subtask descriptions and comments are Markdown: **bold**, *italic*, ~~strike~~, lists,
   * [name](url) named links (a URL typed or pasted on its own becomes a link and stays as typed), "@username"
   * mentions, and a single newline is a line break — so the plain text written before is already valid.
   * Editing: richEditor(textarea) mounts the editor (vendor/tiptap/tiptap.min.js) next to the textarea, which stays
   * the source of truth (hidden), exactly like mentionEditor: read and assign .value, listen to its input / keydown.
   * Reading: richText(markdown) renders through the editor's own schema, so raw HTML and unsafe links never reach
   * the page. Without the bundle (admin pages) both fall back to the plain-text versions.
   */
  const RT = () => window.TTRich || null;
  // http(s), mailto and links inside IPMS (#…, /…) only; "//host" and "/\\host" are other sites (as app/richtext.py _safe)
  const SAFE_HREF = { test: h => /^(https?:|mailto:|#|\/(?![\/\\]))/i.test(String(h || '').replace(/[\x00-\x20\x7f]+/g, '')) };
  // where a bare URL ends (app/richtext.py _NOT_URL): space, < > " \\, CJK and full-width characters
  const NOT_URL = '\\s<>"\\\\\u2e80-\u9fff\uac00-\ud7af\uf900-\ufaff\ufe30-\ufe4f\uff00-\uffef';
  const URL_STOP = new RegExp(`[${NOT_URL}]`);
  const HOSTPATH_END = new RegExp(`(?<![A-Za-z0-9@.\\-])(?:[A-Za-z0-9\\-]+\\.)+[A-Za-z]{2,}\\/[^${NOT_URL}]*$`);   // "medium.com/@alice"
  /**
   * "@query" at the end of the text before the caret → { q } or null. One rule for the people list, the reader and
   * the server (app/richtext.py MENTION_RE): not after an ASCII letter / digit / _ / "." / @, nor inside an address.
   */
  const MENTION_BEFORE = before => !/[A-Za-z0-9_@.]$/.test(before) && !HOSTPATH_END.test(before);
  function mentionAt(before) {
    const m = /@([A-Za-z0-9._\-㐀-鿿]{0,30})$/.exec(before);
    return m && MENTION_BEFORE(before.slice(0, m.index)) ? { q: m[1] } : null;
  }
  const RICHY = /[*_~`[\]<>#|\\]|^\s*(?:[-+]\s|\d+[.)]\s)|:\/\/|www\.|\S@|@\S*\./m;   // could hold Markdown, a link or an e-mail
  let rtKit = null;
  function richKit() {
    if (rtKit) return rtKit;
    const T = RT();
    // written as the bare address only when the reader turns it back into the same link: an http(s) URL that is its
    // own text (no CJK in it, no trailing punctuation the reader would leave out), an e-mail address, or "www.…"
    // a link written as the bare address only where the reader links it again as a whole (app/richtext.py
    // _URL / _MAIL_WHOLE): not "https://*.office.com", "_adm_@corp.com" — those get [text](address)
    // (marked's own "backpedal" decides where it ends a URL: not before an unclosed "(", nor inside "&amp;")
    const BACKPEDAL = /(?:[^?!.,:;*_'"~()&]+|\([^)]*\)|&(?![a-zA-Z0-9]+;$)|[?!.,:;*_'"~)]+(?!$))+/;
    const whole = u => { let p, q = u; do { p = q; q = (BACKPEDAL.exec(p) || [''])[0]; } while (q !== p); return q === u; };
    const MAIL = /^[A-Za-z0-9](?:[A-Za-z0-9._+-]*[A-Za-z0-9._])?@[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]*[A-Za-z0-9])+$/;   // not "a-@b.com": an @mention
    const bare = (text, href) => !!href && !URL_STOP.test(text) && !/[.,:;!?*_~'")]$/.test(text) && !/&#?[A-Za-z0-9]+;/.test(text) && (
      (text === href && /^https?:\/\/[A-Za-z0-9-]/i.test(href) && whole(text))
      || (href === 'mailto:' + text && MAIL.test(text))
      || (/^www\.[A-Za-z0-9-]/.test(text) && (href === 'http://' + text || href === 'https://' + text) && whole(text)));
    // numbered lists as Markdown reads them ("1." to 9 digits, then a space or tab), not Tiptap's own reader that
    // also takes "a." / "iv." / a full-width space and renumbers — the server reads the same (app/richtext.py)
    const regTok = T.MarkdownManager.prototype.registerTokenizer;
    T.MarkdownManager.prototype.registerTokenizer = function (t) { return t && t.name === 'orderedList' ? undefined : regTok.call(this, t); };
    // the reader (marked, shared by every editor): only what the editor writes. A single "~" is text (not strike);
    // no tables, task boxes or [label]: definitions (nothing in the editor makes them — older text showed them as
    // typed); a bare URL ends where the server's does.
    new T.MarkdownManager({}).instance.use({ tokenizer: {
      del(src) { return /^~(?!~)/.test(src) ? { type: 'text', raw: '~', text: '~' } : false; },
      table() { return undefined; },
      def() { return undefined; },
      list(src) {
        const g = this.options.gfm;
        this.options.gfm = false;                           // no "[x] " → checkbox; the list itself is the same
        // an empty first item ("1. " / "- " and the line ends, as the editor writes one) starts the list too
        const e = /^( {0,3}(?:[-+*]|\d{1,9}[.)]))[ \t]+(?=\n|$)/.exec(src);
        let tok;
        try { tok = Object.getPrototypeOf(this).list.call(this, e ? e[1] + src.slice(e[0].length) : src); } finally { this.options.gfm = g; }
        if (tok && e) tok.raw = src.slice(0, tok.raw.length + e[0].length - e[1].length);
        // an item whose text starts on the next line ("- " / "2. " and the line ends, the text indented below) is
        // that text; Tiptap's numbered list reads an item's first line as formatted text only when it is a
        // paragraph (an item that starts with no text — empty, or a code block, quote, heading or list — starts
        // with an empty paragraph, as a bullet item does; HTML is read as a paragraph of text)
        if (tok) tok.items.forEach(it => {
          it.tokens = it.tokens || [];
          const lead = it.tokens.findIndex(t => t.type !== 'space');
          if (tok.ordered || ['text', 'paragraph'].includes(it.tokens[lead]?.type)) it.tokens.splice(0, lead < 0 ? it.tokens.length : lead);
          if (!tok.ordered) return;
          it.tokens.forEach(t => { if (t.type === 'text' && t.tokens) t.type = 'paragraph'; });
          const first = it.tokens[0]?.type;
          if (first !== 'paragraph' && first !== 'html') {
            it.tokens.unshift({ type: 'paragraph', raw: '', text: '', tokens: [] });
          }
        });
        return tok;
      },
      url(src) {
        // not linked, nor the "www." / name@host in it: text (up to an "@" that starts an @mention there)
        const ftp = /^ftp:\/\/(?:[A-Za-z0-9._:%+-]|(?<=[A-Za-z0-9_.@])@)*/i.exec(src);
        if (ftp) return { type: 'text', raw: ftp[0], text: ftp[0] };
        if (!/^(?:https?:\/\/|www\.)/i.test(src)) {        // an e-mail address, not one whose name ends in - or +
          const t = Object.getPrototypeOf(this).url.call(this, src);   // ("ops-@john.doe": an @mention, as the server reads it)
          return t && /[-+]@/.test(t.raw) ? undefined : t;
        }
        const cut = src.search(URL_STOP);
        return cut > 0 ? Object.getPrototypeOf(this).url.call(this, src.slice(0, cut)) || false : false;
      },
    } });
    // the editor writes no HTML except <strong>/<em> where bold and italic overlap; any other HTML (typed, or in
    // text from elsewhere) is the text it is
    const parseHTML = T.MarkdownManager.prototype.parseHTMLToken;
    T.MarkdownManager.prototype.parseHTMLToken = function (t) {
      const s = t.text || t.raw || '';
      if (/^(?:<\/?(?:strong|em)>|[^<])*$/.test(s)) return parseHTML.call(this, t);
      if (!s.trim()) return null;
      return t.block ? this.htmlAsLiteralText(s, true) : { type: 'text', text: s };
    };
    // "@username" stays literal in the Markdown; in the editor it is one piece with the person's name
    const Person = T.Mention.extend({
      addProseMirrorPlugins() { return []; },              // our own popup (mentionInput) instead of the suggestion plugin
      addNodeView() { return ({ node }) => ({ dom: mentionBubble(node.attrs.id, { editable: true, keep: true }) }); },
      renderMarkdown: node => '@' + node.attrs.id,
      markdownTokenizer: {
        name: 'mention', level: 'inline',
        start: src => {
          const re = /@[A-Za-z0-9._-]/g;
          for (let m; (m = re.exec(src));) if (MENTION_BEFORE(src.slice(Math.max(0, m.index - 80), m.index))) return m.index;
          return -1;
        },
        tokenize: (src, tokens) => {
          if (!MENTION_BEFORE((tokens || []).slice(-4).map(t => t.raw || '').join('').slice(-80))) return undefined;
          const m = /^@([A-Za-z0-9._-]*[A-Za-z0-9_])/.exec(src);
          return m ? { type: 'mention', raw: m[0], attributes: { id: m[1] } } : undefined;
        },
      },
      parseMarkdown: (token, h) => h.createNode('mention', { id: token.attributes.id, label: null }),
    }).configure({ renderText: ({ node }) => '@' + node.attrs.id,
      renderHTML: ({ node }) => ['span', { 'data-type': 'mention', 'data-id': node.attrs.id }, '@' + node.attrs.id] });
    // a single newline is a line break, stored as a plain "\n" (Shift+Enter; Ctrl+Enter is the page's "send")
    const Break = T.HardBreak.extend({
      renderMarkdown: () => '\n',
      addKeyboardShortcuts() { return { 'Shift-Enter': () => this.editor.commands.setHardBreak() }; },
    });
    // a link whose text is its address is stored as the bare address; typing after a link is plain text again
    const Link = T.Link.extend({
      inclusive() { return false; },
      renderMarkdown: (node, h, ctx) => {
        const href = node.attrs?.href || '', text = h.renderChildren(node), raw = ctx?.meta?.markText;
        if (bare(raw, href)) return text;
        // the address as Markdown reads it back: spaces and < > encoded, "\\" escaped; ( ) encoded too unless they
        // pair up ("q(1).pdf")
        let d = 0;
        const paired = [...href].every(c => (c === '(' ? ++d : c === ')' ? --d : d) >= 0) && d === 0;
        return `[${text}](${href.replace(paired ? /[\s<>\\]/g : /[()\s<>\\]/g, c => (c === '(' ? '%28' : c === ')' ? '%29' : c === '\\' ? '\\\\' : encodeURIComponent(c)))})`;
      },
    }).configure({ autolink: true, linkOnPaste: true, openOnClick: false, defaultProtocol: 'https',
      // what the reader links again as typed (not "https://*.office.com", not "Www.")
      shouldAutoLink: u => /^(?:[Hh][Tt][Tt][Pp][Ss]?:\/\/|www\.)[A-Za-z0-9-]/.test(u) || MAIL.test(u),
      HTMLAttributes: { target: '_blank', rel: 'noopener noreferrer nofollow', title: _t('Ctrl+點選開啟連結') } });
    const Keys = T.Extension.create({
      name: 'ttKeys',
      addKeyboardShortcuts() {
        return { 'Mod-k': () => { this.editor.view.dom.dispatchEvent(new CustomEvent('tt-link', { bubbles: true })); return true; } };
      },
    });
    // escape only what would change the meaning when read back: no HTML entities, "a_b" and URLs stay as typed
    T.MarkdownManager.prototype.encodeTextForMarkdown = function (text, node, parent) {
      const marks = node.marks || [];
      if (marks.some(m => (m.type || m) === 'code') || (parent && parent.type === 'codeBlock')) return text;
      const link = marks.find(m => (m.type || m) === 'link');
      if (link && bare(text, link.attrs && link.attrs.href)) return text;
      let s = text
        .replace(/[\\`*[\]~]/g, '\\$&')
        .replace(/_/g, (m, i, t) => (/[A-Za-z0-9]/.test(t[i - 1] || '') && /[A-Za-z0-9]/.test(t[i + 1] || '') ? '_' : '\\_'))
        .replace(/<(?=[A-Za-z0-9/!?.#$%&'*+=^_`{|}~-]|$)/g, '\\<')        // a tag, or an <address> the reader would link
        .replace(/&(?=#?[A-Za-z0-9]+;)/g, '\\&');
      // at the start of a line (first in its block, or after Shift+Enter) "- x", "# x", "> x", "1. x" … stay text
      const sib = (parent && parent.content) || [], i = sib.indexOf(node);
      if (i <= 0 || (sib[i - 1] && (sib[i - 1].type === 'hardBreak' || sib[i - 1].type?.name === 'hardBreak')))
        s = s.replace(/^([ \t]*)([#>+\-=|])/, '$1\\$2').replace(/^([ \t]*\d{1,9})([.)])(?=[ \t]|$)/, '$1\\$2');
      return s;
    };
    rtKit = {
      exts: placeholder => [
        T.StarterKit.configure({ hardBreak: false, link: false, underline: false, trailingNode: false }),
        Break, Link, Person, Keys,
        T.Placeholder.configure({ placeholder: placeholder || '' }),
        T.Markdown.configure({ markedOptions: { gfm: true, breaks: true } }),
      ],
    };
    return rtKit;
  }

  let rtReader = null;
  const rtCache = new Map();
  const reader = () => (rtReader ||= new (RT().Editor)({ element: document.createElement('div'), extensions: richKit().exts(''), editable: false, content: '' }));
  /** true when reading the text would take the page seconds (emphasis, lists or quotes nested very deep): shown as plain text */
  function rtHeavy(md) {
    let toks;
    try { toks = reader().markdown.instance.lexer(md); } catch (e) { return true; }
    const st = toks.map(t => [t, 1]);
    while (st.length) {
      const [t, d] = st.pop();
      if (d > 32) return true;
      for (const c of t.tokens || []) st.push([c, d + 1]);
      for (const c of t.items || []) st.push([c, d + 1]);
    }
    return false;
  }
  /** What an editor loads: the Markdown, or (too heavy to read) the text as plain paragraphs. */
  function rtContent(md) {
    if (!md || !rtHeavy(md)) return { content: md, contentType: 'markdown' };
    return { contentType: 'json', content: { type: 'doc', content: md.split(/\n{2,}/).map(p => ({ type: 'paragraph', content: p ? [{ type: 'text', text: p }] : [] })) } };
  }
  /** Markdown → HTML through the editor schema (cached); null when it cannot be read. */
  function mdHtml(md) {
    if (rtCache.has(md)) return rtCache.get(md);
    let html = null;
    try {
      reader();
      if (rtHeavy(md)) { rtCache.set(md, null); return null; }
      const schema = rtReader.schema;
      html = RT().getHTMLFromFragment(schema.nodeFromJSON(rtReader.markdown.parse(md)).content, schema);
    } catch (e) { console.warn('rich text', e); }
    if (rtCache.size > 800) rtCache.delete(rtCache.keys().next().value);
    rtCache.set(md, html);
    return html;
  }

  /**
   * Text for reading (descriptions, comments): Markdown with clickable links and name bubbles for mentions.
   * inline: one flowing line (the description on a board card, clamped by CSS). cls: classes of the box.
   */
  // comments the server writes start with a fixed mark (⛔ 卡住：reason, ✅ 解除卡住, 【結案摘要】): shown in the reader's language
  const SYS_MARKS = [['⛔ 卡住：', '⛔ 卡住：'], ['✅ 解除卡住：', '✅ 解除卡住：'], ['✅ 解除卡住', '✅ 已解除卡住'], ['【結案摘要】', '【結案摘要】']];
  const sysMark = s => { if (TT_LANG === 'en') for (const [m, k] of SYS_MARKS) if (s.startsWith(m)) return _t(k) + s.slice(m.length); return s; };
  function richText(md, people, { inline = false, cls = '' } = {}) {
    for (const p of people || []) if (p && p.username && !peopleCache.has(p.username.toLowerCase())) peopleCache.set(p.username.toLowerCase(), p);
    const text = sysMark(String(md || '').replace(/\r\n?/g, '\n'));
    const box = el('div', { class: `rich${inline ? ' rich-inline' : ''}${cls ? ' ' + cls : ''}` });
    const html = RT() && RICHY.test(text) ? mdHtml(text) : null;
    if (html === null) {                                    // plain text: paragraphs, line breaks and mentions
      for (const par of text.split(/\n{2,}/)) {
        if (!par.trim() || par.trim() === '&nbsp;') continue;     // an empty paragraph as the editor writes it
        const p = el('p');
        par.split('\n').forEach((line, i) => { if (i) p.append(el('br')); p.append(mentionText(line)); });
        box.append(p);
      }
      return box;
    }
    box.innerHTML = html;
    box.querySelectorAll('span[data-type="mention"]').forEach(s => s.replaceWith(mentionBubble(s.dataset.id || '')));
    box.querySelectorAll('a').forEach(a => {
      const href = (a.getAttribute('href') || '').trim();
      if (!SAFE_HREF.test(href)) { a.replaceWith(...a.childNodes); return; }
      a.target = '_blank'; a.rel = 'noopener noreferrer nofollow'; a.removeAttribute('title');
      if (/^https?:/i.test(href) && a.textContent.trim() !== href) a.title = href;
      a.addEventListener('click', e => e.stopPropagation());          // a link on a card does not open the card
    });
    box.querySelectorAll('img, iframe, script, style').forEach(x => x.remove());
    return box;
  }

  /** "www.x.com" → https://…, "a@b.com" → mailto:…; '' when it is not an address we allow (http, https, e-mail, #/ in IPMS). */
  function linkHref(v) {
    v = String(v || '').trim();
    if (!v || /\s/.test(v)) return '';
    if (/^[^@/:]+@[^@/:]+\.[^@/:]+$/.test(v)) return 'mailto:' + v;
    if (/^(https?:\/\/[^/]|mailto:[^@]+@)/i.test(v)) return v;
    if (/^#\/|^\/(?![\/\\])/.test(v)) return v;
    if (/^[a-z][a-z0-9+.-]*:/i.test(v)) return '';
    if (/^(www\.)?[\w-]+(\.[\w-]+)+([/:?#]|$)/i.test(v)) return 'https://' + v;
    return '';
  }

  /** The link box: address + text shown. done({href, text}) / done({remove: true}) / done(null). */
  function linkDialog(anchor, { href = '', text = '' }, done) {
    document.querySelector('.rt-linkpop')?.dispatchEvent(new Event('rt-close'));
    const url = el('input', { class: 'input', type: 'text', value: href.replace(/^mailto:/, ''), placeholder: 'https://… ' + _t('或 e-mail'), spellcheck: 'false', autocomplete: 'off' });
    const name = el('input', { class: 'input', type: 'text', value: text, placeholder: _t('可留空：直接顯示網址') });
    const err = el('small', { class: 'rt-link-err', hidden: true });
    const ok = el('button', { class: 'btn btn-sm btn-primary', type: 'button', text: href ? _t('更新') : _t('插入連結') });
    const rm = href ? el('button', { class: 'btn btn-sm btn-ghost', type: 'button', html: svg('unlink') + _t('移除連結') }) : null;
    const no = el('button', { class: 'btn btn-sm btn-ghost', type: 'button', text: _t('取消') });
    const pop = el('div', { class: 'rt-linkpop', role: 'dialog', 'aria-label': _t('連結') },
      el('label', { class: 'rt-link-field' }, el('span', { text: _t('網址') }), url),
      el('label', { class: 'rt-link-field' }, el('span', { text: _t('顯示文字') }), name), err,
      el('div', { class: 'rt-link-btns' }, rm, el('span', { class: 'spacer' }), no, ok));
    let closed = false;
    const close = res => {
      if (closed) return;
      closed = true; pop.remove(); document.removeEventListener('mousedown', outside, true); done(res);
    };
    const outside = e => { if (!pop.contains(e.target)) close(null); };
    const apply = () => {
      const h = linkHref(url.value);
      if (!h) { err.textContent = _t('請輸入網址（http、https）或 e-mail'); err.hidden = false; url.focus(); return; }
      close({ href: h, text: name.value.trim() });
    };
    ok.addEventListener('click', apply);
    no.addEventListener('click', () => close(null));
    rm?.addEventListener('click', () => close({ remove: true }));
    pop.addEventListener('rt-close', () => close(null));
    pop.addEventListener('keydown', e => {
      e.stopPropagation();                                  // the dialog's keys are its own (not the card's Esc / Ctrl+Enter)
      if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); apply(); }
      else if (e.key === 'Escape') { e.preventDefault(); close(null); }
    });
    document.body.append(pop);
    const r = anchor.getBoundingClientRect(), w = Math.min(360, innerWidth - 16);
    pop.style.width = `${w}px`;
    pop.style.left = `${Math.max(8, Math.min(r.left, innerWidth - w - 8))}px`;
    const h = pop.offsetHeight;
    pop.style.top = `${r.top + 34 + h < innerHeight ? r.top + 34 : Math.max(8, r.top - h - 6)}px`;
    setTimeout(() => document.addEventListener('mousedown', outside, true), 0);
    (href && !text ? name : url).focus();
  }
  /** A popup of ours takes this key, not the dialog around it: the people list and the link box take every key,
   *  a「!」help bubble and an open menu (.kb-menu) only Esc (they close first). */
  const popupOpen = key => !!document.querySelector('.rt-linkpop, .mention-pop:not([hidden])' + (key === 'Escape' ? ', .help-bubble, .kb-menu:not([hidden])' : ''));
  /** The dialog on top (the highest one painted; the later one when equal): an open .modal or the image viewer. Its keys
   *  are its own: Esc / Ctrl+Enter typed in a dialog opened over another one must not close or save the one below. */
  const topModal = () => {
    let top = null, topZ = -Infinity;
    document.querySelectorAll('.modal:not([hidden]), .kb-viewer').forEach(m => {
      const z = parseInt(getComputedStyle(m).zIndex, 10) || 0;
      if (z >= topZ) { top = m; topZ = z; }
    });
    return top;
  };

  /**
   * The rich editor on a textarea (same contract as mentionEditor): returns the box shown instead of it, with
   * query() / insertMention() for the @ list. The textarea's value is the Markdown; text nobody changed is handed
   * back exactly as it was given, so opening and saving never rewrites a description.
   */
  function richEditor(ta) {
    const T = RT();
    const rows = Number(ta.getAttribute('rows')) || 2;
    const bar = el('div', { class: 'rt-bar', role: 'toolbar', 'aria-label': _t('文字格式') });
    const body = el('div', { class: 'rt-body' });
    body.style.minHeight = `${rows * 1.5}em`;
    const wrap = el('div', { class: `${ta.className} rt${rows <= 2 ? ' rt-compact' : ''}` }, bar, body);
    ta.style.display = 'none';
    ta.setAttribute('data-rt', '');                       // the page's keys reach it too: Ctrl+K here is the editor's
    const proto = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value');
    let syncing = false, orig = proto.get.call(ta), origMd = '';
    const editor = new T.Editor({
      element: body, extensions: richKit().exts(ta.placeholder), ...rtContent(orig),
      editable: !(ta.disabled || ta.readOnly),
      editorProps: {
        attributes: { class: 'rt-content', role: 'textbox', 'aria-multiline': 'true', 'aria-label': ta.getAttribute('aria-label') || ta.placeholder || '' },
        handleDOMEvents: {
          keydown: (view, e) => {                           // the page's own shortcuts on the textarea first (Ctrl+Enter sends, Esc cancels …)
            const k = new KeyboardEvent('keydown', { key: e.key, code: e.code, ctrlKey: e.ctrlKey, shiftKey: e.shiftKey, altKey: e.altKey, metaKey: e.metaKey,
              repeat: e.repeat, isComposing: e.isComposing, cancelable: true });
            Object.defineProperty(k, 'keyCode', { value: e.keyCode });       // 229: a key of the IME (the page's handlers check it)
            let stopped = false;
            k.stopPropagation = () => { stopped = true; };
            ta.dispatchEvent(k);
            if (stopped) e.stopPropagation();
            if (k.defaultPrevented) { e.preventDefault(); return true; }
            return false;
          },
        },
        handlePaste: (view, e) => [...(e.clipboardData?.items || [])].some(i => i.kind === 'file'),   // files: the page's paste handler
        handleClick: (view, pos, e) => {
          const a = e.target.closest?.('a[href]');
          if (a && (e.ctrlKey || e.metaKey) && SAFE_HREF.test(a.getAttribute('href') || '')) { window.open(a.href, '_blank', 'noopener'); return true; }
          return false;
        },
      },
    });
    // stray Enters at the start or end are not stored (the editor writes an empty paragraph as "&nbsp;"; a typed one is "\\&nbsp;")
    const md = () => (editor.isEmpty ? '' : editor.getMarkdown().replace(/^(?:[ \t]*\n|&nbsp;[ \t]*(?:\n|$))+/, '').replace(/(?:\n+&nbsp;[ \t]*)*\s*$/, ''));
    origMd = md();
    const sync = () => {
      const now = md();
      syncing = true; proto.set.call(ta, now === origMd ? orig : now); syncing = false;
      ta.dispatchEvent(new Event('input', { bubbles: true }));
      wrap.dispatchEvent(new Event('rt-query'));
    };
    editor.on('update', sync);
    Object.defineProperty(ta, 'value', { configurable: true, get: () => proto.get.call(ta), set: v => {
      proto.set.call(ta, v);
      if (syncing) return;
      orig = String(v ?? '');
      if (editor.isDestroyed) return;                      // the box left the page (a repaint while a save was under way): only the text is kept
      const c = rtContent(orig);
      editor.commands.setContent(c.content, { contentType: c.contentType, emitUpdate: false });
      origMd = md();
    } });
    ta.focus = () => { if (!editor.isDestroyed) editor.commands.focus('end'); };
    ta.blur = () => { if (!editor.isDestroyed) editor.commands.blur(); };

    // toolbar
    const tool = (html, title, run, on) => {
      const b = el('button', { class: 'rt-btn', type: 'button', title, 'aria-label': title, html, tabindex: '-1' });
      b.addEventListener('mousedown', e => e.preventDefault());           // keep the selection in the text
      b.addEventListener('click', () => { if (editor.isEditable) run(); });
      b.on = on;
      return b;
    };
    const openLink = () => {
      if (!editor.isEditable) return;
      if (editor.isActive('link')) editor.commands.extendMarkRange('link');
      let { from, to } = editor.state.selection;
      const doc = editor.state.doc, one = p => doc.textBetween(p, p + 1, '\n', n => (n.type.name === 'hardBreak' ? '\n' : '\ufffc'));
      // a double-click also takes the space after a word; a drag can start at the end of the line above
      const edge = (p, dir) => { const $p = doc.resolve(p); return !$p.parent.isTextblock || (dir > 0 ? $p.parentOffset >= $p.parent.content.size : $p.parentOffset === 0) || /^\s$/.test(one(dir > 0 ? p : p - 1)); };
      while (from < to && edge(from, 1)) from++;
      while (to > from && edge(to, -1)) to--;
      const href = editor.isActive('link') ? editor.getAttributes('link').href || '' : '';
      const text = doc.textBetween(from, to, ' ', n => (n.type.name === 'mention' ? '@' + n.attrs.id : ''));
      // a mention (or another piece) in the selection is never replaced, nor text over more than one line
      let atom = !doc.resolve(from).sameParent(doc.resolve(to));
      doc.nodesBetween(from, to, n => { if (n.isInline && !n.isText) atom = true; });
      linkDialog(wrap, { href, text }, res => {
        const ch = editor.chain().focus().setTextSelection({ from, to });
        if (!res) return ch.run();
        if (res.remove) return ch.unsetLink().run();
        if (from < to && (!res.text || res.text === text || atom)) return ch.setLink({ href: res.href }).setTextSelection(to).run();   // keeps bold etc.
        ch.insertContentAt({ from, to }, [{ type: 'text', text: res.text || res.href.replace(/^mailto:/, ''), marks: [{ type: 'link', attrs: { href: res.href } }] }]).run();
      });
    };
    const unlink = tool(svg('unlink'), _t('移除連結'), () => editor.chain().focus().extendMarkRange('link').unsetLink().run());
    const tools = [
      tool('<b>B</b>', _t('粗體') + ' (Ctrl+B)', () => editor.chain().focus().toggleBold().run(), () => editor.isActive('bold')),
      tool('<i>I</i>', _t('斜體') + ' (Ctrl+I)', () => editor.chain().focus().toggleItalic().run(), () => editor.isActive('italic')),
      tool('<s>S</s>', _t('刪除線'), () => editor.chain().focus().toggleStrike().run(), () => editor.isActive('strike')),
      el('span', { class: 'rt-sep' }),
      tool(svg('list-ul'), _t('項目清單'), () => editor.chain().focus().toggleBulletList().run(), () => editor.isActive('bulletList')),
      tool(svg('list-ol'), _t('編號清單'), () => editor.chain().focus().toggleOrderedList().run(), () => editor.isActive('orderedList')),
      el('span', { class: 'rt-sep' }),
      tool(svg('link'), _t('連結') + ' (Ctrl+K)', openLink, () => editor.isActive('link')),
      unlink,
    ];
    bar.append(...tools);
    const paintBar = () => {
      for (const b of tools) if (b.on) b.classList.toggle('on', !!b.on());
      unlink.disabled = !editor.isActive('link');
    };
    editor.on('transaction', paintBar);
    paintBar();
    body.addEventListener('tt-link', openLink);
    body.addEventListener('click', e => {                   // read only, a plain click follows a link: only the ones we allow
      const a = e.target.closest?.('a[href]');
      if (a && !SAFE_HREF.test(a.getAttribute('href') || '')) e.preventDefault();
    }, true);
    body.addEventListener('mousedown', e => { if (e.target === body) { e.preventDefault(); editor.commands.focus('end'); } });   // the empty area under the text

    const lock = () => {
      const off = ta.disabled || ta.readOnly;
      if (editor.isEditable === off) editor.setEditable(!off, false);
      wrap.classList.toggle('is-disabled', ta.disabled);
      wrap.classList.toggle('is-readonly', off);
    };
    new MutationObserver(lock).observe(ta, { attributes: true, attributeFilter: ['disabled', 'readonly'] });
    lock();

    // for the @ list (mentionInput)
    wrap.rich = true;
    wrap.editor = editor;
    editor.on('selectionUpdate', () => wrap.dispatchEvent(new Event('rt-query')));
    wrap.query = () => {
      const sel = editor.state.selection;
      if (!sel.empty || !sel.$from.parent.isTextblock) return null;
      const $f = sel.$from;
      if (($f.nodeBefore?.marks || []).some(m => m.type.name === 'link')) return null;   // in or right after a link (a pasted ".../@name")
      const before = $f.parent.textBetween(Math.max(0, $f.parentOffset - 80), $f.parentOffset, null, '\ufffc');
      const m = mentionAt(before);
      return m ? { q: m.q, from: sel.from - m.q.length - 1, to: sel.from } : null;
    };
    wrap.insertMention = p => {
      peopleCache.set(p.username.toLowerCase(), p);
      const at = wrap.query(), { from, to } = at || editor.state.selection;
      editor.chain().focus().insertContentAt({ from, to }, [{ type: 'mention', attrs: { id: p.username, label: null } }, { type: 'text', text: ' ' }]).run();
    };
    wrap.focus = () => { if (!editor.isDestroyed) editor.commands.focus(); };
    wrap.destroy = () => { document.querySelector('.rt-linkpop')?.dispatchEvent(new Event('rt-close')); editor.destroy(); };
    return wrap;
  }

  /** Keep an editor box right after its textarea; when the textarea leaves the page, so does the box. */
  function attachBox(input, box, gone) {
    if (input.isConnected) input.after(box);
    const obs = new MutationObserver(() => {
      if (input.isConnected && box.previousSibling !== input) input.after(box);
      if (!input.isConnected) { gone?.(); box.remove(); box.destroy?.(); obs.disconnect(); }
    });
    obs.observe(document.body, { childList: true, subtree: true });
  }

  /**
   * A card text box (description, comment, reply): the rich editor, with the @ list when people can be looked
   * up (people: false — the editor alone). Returns the textarea, which keeps working as before.
   */
  function richInput(ta, { people = true } = {}) {
    if (people) return mentionInput(ta);
    if (RT()) attachBox(ta, richEditor(ta));
    return ta;
  }

  /**
   * @mention autocomplete. A textarea becomes an editor where typing "@ab" lists accounts (known ones and,
   * when the AD service account is set, the directory) and the pick is a bubble with the person's name
   * (saved as "@username"). With onPick (assignee pickers) the input is a search box that hands back the person.
   */
  function mentionInput(input, { onPick } = {}) {
    const ed = !onPick && input.tagName === 'TEXTAREA' ? (RT() ? richEditor(input) : mentionEditor(input)) : null;
    const target = ed || input;
    const box = el('div', { class: 'mention-pop', hidden: true, role: 'listbox' });
    document.body.append(box);
    let items = [], index = 0, start = -1, timer = null, seq = 0;
    const hide = () => { box.hidden = true; items = []; start = -1; clearTimeout(timer); timer = null; seq++; };
    const place = () => {
      const r = target.getBoundingClientRect();
      box.style.left = `${r.left}px`;
      box.style.top = `${r.bottom + 4}px`;
      box.style.width = `${Math.min(340, r.width)}px`;
    };
    const paint = () => {
      box.replaceChildren(...items.map((p, i) => {
        const row = el('div', { class: 'mention-item' + (i === index ? ' active' : ''), role: 'option' },
          avatar(p, 24), el('span', { class: 'mention-text' }, el('strong', { text: nameOf(p) }), el('small', { text: `@${p.username}` + (p.department ? ` · ${p.department}` : '') })),
          p.relation ? el('em', { class: `mention-rel rel-${{ 上級: 'up', 下級: 'down', 同級: 'peer' }[p.relation] || 'x'}`, text: _t(p.relation) }) : null);
        row.addEventListener('mousedown', e => { e.preventDefault(); pick(i); });
        return row;
      }));
      box.hidden = !items.length;
      place();
    };
    const pick = i => {
      const p = items[i];
      if (!p) return;
      hide();
      if (onPick) { input.value = ''; onPick(p); input.focus(); return; }   // picker mode
      if (ed) { ed.insertMention(p); ed.focus(); return; }
      const v = input.value, caret = input.selectionStart, at = v.slice(0, caret).lastIndexOf('@');
      input.value = v.slice(0, at) + '@' + p.username + ' ' + v.slice(caret);
      const pos = at + p.username.length + 2;
      input.setSelectionRange(pos, pos);
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.focus();
    };
    target.addEventListener(ed?.rich ? 'rt-query' : 'input', () => {
      let q = null;
      if (ed) { const at = ed.query(); q = at ? at.q : null; }
      else {
        const before = input.value.slice(0, input.selectionStart);
        const m = onPick ? /^@?([A-Za-z0-9._\-㐀-鿿]{1,30})$/.exec(before) : null;     // picker: the whole box is the search
        q = onPick ? (m ? m[1] : null) : (mentionAt(before)?.q ?? null);
      }
      if (q === null) return hide();
      clearTimeout(timer);
      timer = setTimeout(async () => {
        const my = ++seq;
        try {
          const res = await api('/api/people?q=' + encodeURIComponent(q));
          if (my !== seq) return;
          for (const p of res || []) if (p.username) peopleCache.set(p.username.toLowerCase(), p);
          items = res; index = 0; paint();
        } catch { hide(); }
      }, 160);
    });
    target.addEventListener('keydown', e => {
      if (box.hidden || e.isComposing || e.keyCode === 229) return;          // the IME's keys (choosing a character) stay the IME's
      if (e.key === 'ArrowDown') { e.preventDefault(); e.stopImmediatePropagation(); index = (index + 1) % items.length; paint(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); e.stopImmediatePropagation(); index = (index - 1 + items.length) % items.length; paint(); }
      else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) hide();          // Ctrl+Enter sends: the list just closes
      else if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); e.stopImmediatePropagation(); e.stopPropagation(); pick(index); }
      else if (e.key === 'Escape') { e.stopImmediatePropagation(); e.stopPropagation(); hide(); }
    }, true);
    let leaving = null;                                                        // back in the box within that moment (a person picked): the next search goes on
    target.addEventListener(ed?.rich ? 'focusout' : 'blur', () => { clearTimeout(leaving); leaving = setTimeout(hide, 120); });
    target.addEventListener(ed?.rich ? 'focusin' : 'focus', () => clearTimeout(leaving));
    if (ed) { attachBox(input, ed, () => box.remove()); return input; }       // keep the editor right where the textarea is
    const obs = new MutationObserver(() => { if (!input.isConnected) { box.remove(); obs.disconnect(); } });
    obs.observe(document.body, { childList: true, subtree: true });
    return input;
  }

  /**
   * Save a date field once the person has finished with it — not on every keystroke. Typing "11" "30" into a date
   * field fires `change` at "3" already (11/03 is a valid date), so saving on `change` sent several saves that
   * raced each other and could keep the wrong date. Here: on leaving the field or Enter at once; while still typing,
   * 1.5 s after the last change (never an empty value then); and only when the value really changed.
   */
  /** 「立即從 AD 更新」 with when it last ran (帳號管理, 組織架構). AD / Entra is only read, never written. */
  function dirsyncBar(info, after) {
    if (!info) return el('span');
    const L = info.last;
    const every = () => {
      const m = info.every_minutes;
      return !m ? _t('自動更新已關閉（可在「AD 驗證」設定間隔）') : m < 60 ? _t('每 {0} 分鐘自動從 AD 更新', m) : m < 1440 ? _t('每 {0} 小時自動從 AD 更新', m / 60) : _t('每天自動從 AD 更新');
    };
    const usable = info.available || info.with_password;
    const btn = el('button', { class: 'btn btn-sm', type: 'button', html: svg('refresh') + _t('立即從 AD 更新'), disabled: !usable,
      title: usable ? _t('重新讀取所有 AD／Entra 帳號的姓名、信箱、部門與上級（只讀取，不寫回 AD）') : _t('需要先在「AD 驗證」設定服務帳號（或 Microsoft Entra 目錄查詢）') });
    const text = el('span', { class: 'hint' });
    const paintText = l => {
      text.textContent = !info.available ? (info.with_password
          ? _t('沒有設定 AD 服務帳號，所以不會自動更新：按左邊按鈕輸入你的 AD 帳號密碼，用你的權限讀取一次（密碼不保存）。') + (l ? _t('上次 {0}：檢查 {1} 人，變動 {2} 人', l.at, l.checked, l.changed) : '')
          : _t('沒有設定 AD 服務帳號：姓名、部門與上級只在本人登入時更新。'))
        : (every() + (l ? _t('；上次 {0}：檢查 {1} 人，變動 {2} 人', l.at, l.checked, l.changed)
          + (l.missing ? _t('，AD 找不到 {0} 人', l.missing) : '') + (l.error ? _t('（{0}）', l.error) : '') : _t('（還沒執行過）')));
      text.title = (l?.details || []).join('\n');
    };
    paintText(L);
    const askPassword = () => new Promise(resolve => {
      const who = el('input', { class: 'input', value: info.me || '', autocomplete: 'username', placeholder: _t('AD 帳號') });
      const pw = el('input', { class: 'input', type: 'password', autocomplete: 'current-password', placeholder: _t('密碼') });
      const ok = el('button', { class: 'btn btn-primary', type: 'button', text: _t('讀取') });
      const cancel = el('button', { class: 'btn btn-ghost', type: 'button', text: _t('取消') });
      const wrap = el('div', { class: 'modal' }, el('div', { class: 'modal-card', role: 'dialog', 'aria-modal': 'true' },
        el('div', { class: 'modal-head' }, el('h3', { text: _t('用你的 AD 帳號讀取') })),
        el('div', { class: 'modal-body' }, el('p', { class: 'hint', text: _t('沒有設定 AD 服務帳號：用你的 AD 帳號密碼查詢所有帳號一次（一般 AD 帳號就能讀取）。密碼只用這一次，不保存、不記錄；要自動定期更新，請在「AD 驗證」設定唯讀服務帳號。') }),
          el('label', { class: 'field' }, el('span', { class: 'field-label', text: _t('AD 帳號') }), who),
          el('label', { class: 'field' }, el('span', { class: 'field-label', text: _t('密碼') }), pw)),
        el('div', { class: 'modal-foot' }, cancel, ok)));
      const done = v => { wrap.remove(); resolve(v); };
      ok.addEventListener('click', () => pw.value && who.value.trim() ? done({ username: who.value.trim(), password: pw.value }) : (who.value.trim() ? pw : who).focus());
      cancel.addEventListener('click', () => done(null));
      wrap.addEventListener('mousedown', e => { if (e.target === wrap) done(null); });
      [who, pw].forEach(i => i.addEventListener('keydown', e => { if (e.key === 'Enter') ok.click(); if (e.key === 'Escape') done(null); }));
      document.body.append(wrap);
      (who.value ? pw : who).focus();
    });
    btn.addEventListener('click', async () => {
      let body;
      if (!info.available) { body = await askPassword(); if (!body) return; }
      btn.disabled = true;
      const was = btn.innerHTML;
      btn.innerHTML = svg('refresh') + _t('更新中…');
      try {
        const r = await api('/api/users/refresh', { method: 'POST', body });
        paintText(r);
        toast(r.error ? r.error : _t('已從 AD 更新：檢查 {0} 人，變動 {1} 人', r.checked, r.changed), !!r.error);
        after && after(r);
      } catch (e) { toast(e.message, true); }
      btn.disabled = false; btn.innerHTML = was;
    });
    // opening the page: read AD again first when the last read is older than a few minutes (service account only)
    if (info.available && (info.age == null || info.age > (info.open_minutes || 15) * 60)) {
      btn.disabled = true;
      text.textContent = _t('正在從 AD 讀取最新資料…');
      api('/api/users/refresh-if-stale', { method: 'POST' }).then(r => {
        btn.disabled = false;
        if (r && !r.skipped) { paintText(r); if (r.changed) { toast(_t('已從 AD 更新：檢查 {0} 人，變動 {1} 人', r.checked, r.changed)); after && after(r); } }
        else paintText(L);
      }).catch(() => { btn.disabled = false; paintText(L); });
    }
    return el('div', { class: 'dirsync-bar' }, btn, text);
  }

  function onDateCommit(inp, fn) {
    let last = inp.value, timer = null;
    const commit = () => {
      clearTimeout(timer); timer = null;
      if (inp.value === last || (inp.value && !/^\d{4}-\d{2}-\d{2}$/.test(inp.value))) return;
      last = inp.value;
      fn(inp.value);
    };
    inp.addEventListener('change', () => {
      clearTimeout(timer);
      if (document.activeElement !== inp) return commit();          // picked from the calendar, already left
      if (inp.value) timer = setTimeout(commit, 1500);
    });
    inp.addEventListener('blur', commit);
    inp.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); commit(); } });
  }

  /** A small「!」next to a field that is not obvious (基準線, 前置任務 …): its text shows on hover, focus or tap. */
  function helpTip(text) {
    const b = el('button', { class: 'help-tip', type: 'button', 'aria-label': _t('這是什麼？') + ' ' + text, text: '!' });
    b.dataset.tip = text;
    return b;
  }
  {
    let bubble = null, owner = null;
    const hide = () => { bubble?.remove(); bubble = null; owner = null; };
    const show = b => {
      if (owner === b) return;
      hide();
      owner = b;
      bubble = el('div', { class: 'help-bubble', role: 'tooltip', text: b.dataset.tip });
      document.body.append(bubble);
      const r = b.getBoundingClientRect(), w = bubble.offsetWidth, h = bubble.offsetHeight;
      const below = r.bottom + 8 + h <= innerHeight - 8;
      bubble.style.top = `${below ? r.bottom + 8 : Math.max(8, r.top - 8 - h)}px`;
      bubble.style.left = `${Math.min(Math.max(8, r.left + r.width / 2 - w / 2), innerWidth - w - 8)}px`;
    };
    document.addEventListener('mouseover', e => { const b = e.target.closest?.('.help-tip'); if (b) show(b); else if (owner && !e.target.closest?.('.help-bubble')) hide(); });
    document.addEventListener('focusin', e => { const b = e.target.closest?.('.help-tip'); if (b) show(b); });
    document.addEventListener('focusout', e => { if (e.target.closest?.('.help-tip')) hide(); });
    document.addEventListener('click', e => {
      const b = e.target.closest?.('.help-tip');
      if (!b) { if (!e.target.closest?.('.help-bubble')) hide(); return; }
      e.preventDefault(); e.stopPropagation();          // inside a <label>: do not focus or toggle the field
      show(b);                                          // (a tap on a phone; on a desktop hovering already showed it)
    }, true);
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && bubble) { e.preventDefault(); e.stopImmediatePropagation(); hide(); } }, true);   // only the bubble closes
    addEventListener('scroll', hide, true);
  }

  /** A solid, compact drag image centred on the pointer (the browser's default is a see-through copy of the
   *  whole element, held by the corner, so it looks offset from where it will land). */
  function dragGhost(e, title, sub, color) {
    const g = el('div', { class: 'kb-drag-ghost', style: { '--st': color || 'var(--accent)' } }, el('strong', { text: title }), sub ? el('small', { text: sub }) : null);
    document.body.append(g);
    e.dataTransfer.setDragImage(g, Math.round(g.offsetWidth / 2), Math.round(g.offsetHeight / 2));
    setTimeout(() => g.remove(), 0);
  }

  /** Outline numbers (app/numbering.py), as in OpenProject: the card (the project's head) has no number; its phases
   *  (direct subtasks) are A, B, C …; below them A1, then A1-1, then A1-1.1. Numbers restart in every card. */
  const wbs = {
    card(n) { let s = ''; for (; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + (n - 1) % 26) + s; return s; },
    /** the k-th child of `parent`; depth = the child's subtask depth (1 = directly under the card: a letter) */
    child(parent, depth, k) { return depth === 1 ? wbs.card(k) : depth === 2 ? `${parent}${k}` : depth === 3 ? `${parent}-${k}` : `${parent}.${k}`; },
    /** id → outline number for one card's subtasks, given in their order with their parent (null = under the card). */
    codes(rows, parentOf = r => r.parent || null) {
      const kids = new Map();
      rows.forEach(r => { const p = parentOf(r) || null; if (!kids.has(p)) kids.set(p, []); kids.get(p).push(r); });
      const out = new Map();
      const walk = (pid, code, depth) => (kids.get(pid) || []).forEach((r, i) => {
        const c = wbs.child(code, depth, i + 1);
        out.set(r.id, c);
        walk(r.id, c, depth + 1);
      });
      walk(null, '', 1);
      return out;
    },
    /** id → its path in the card ([2, 1, 3] = 2nd phase › its 1st item › its 3rd), same order as codes(). */
    paths(rows, parentOf = r => r.parent || null) {
      const kids = new Map();
      rows.forEach(r => { const p = parentOf(r) || null; if (!kids.has(p)) kids.set(p, []); kids.get(p).push(r); });
      const out = new Map();
      const walk = (pid, path) => (kids.get(pid) || []).forEach((r, i) => { const p = [...path, i + 1]; out.set(r.id, p); walk(r.id, p); });
      walk(null, []);
      return out;
    },
    /**
     * The level prefix shown before titles (a card / project chooses one; the cards of a project follow it):
     *   alpha  A / A1 / A1-1 / A1-1.1          num  1 / 1.1 / 1.1.1 / 1.1.1.1
     *   zh     一、/（一）/ 1. / (1) / a.       pts  P1 / T1.2 / S1.2.3 / D1.2.3.4 (phase, task, sub-task, detail)
     *   none   no prefix
     */
    STYLES: [['alpha', 'A / A1 / A1-1 / A1-1.1'], ['num', '1 / 1.1 / 1.1.1 / 1.1.1.1'], ['zh', '一、/（一）/ 1. / (1)'], ['pts', 'P1 / T1.2 / S1.2.3 / D1.2.3.4'], ['none', '']],
    label(style, path) {
      if (!path || !path.length) return '';
      const d = path.length, k = path[d - 1];
      switch (style) {
        case 'none': return '';
        case 'num': return path.join('.');
        case 'zh': return d === 1 ? `${zhNum(k)}、` : d === 2 ? `（${zhNum(k)}）` : d === 3 ? `${k}.` : d === 4 ? `(${k})` : `${wbs.card(k).toLowerCase()}.`;
        case 'pts': return `${'PTSD'[Math.min(d, 4) - 1]}${path.join('.')}`;
        default: { let c = ''; path.forEach((n, i) => { c = wbs.child(c, i + 1, n); }); return c; }
      }
    },
    /** the prefix style that applies to a card: its own, else its project's, else A / A1 … */
    styleOf(card) {
      if (card?.outline_style) return card.outline_style;
      const p = card?.project_id && window.TTBoard?.find?.(card.project_id);
      return p?.outline_style || 'alpha';
    },
  };
  function zhNum(n) {
    const D = '〇一二三四五六七八九';
    if (n < 10) return D[n];
    if (n < 20) return '十' + (n % 10 ? D[n % 10] : '');
    if (n < 100) return D[Math.floor(n / 10)] + '十' + (n % 10 ? D[n % 10] : '');
    return String(n);
  }

  /**
   * Before a delete that cannot be undone: an in-app dialog instead of confirm(). 取消 has the focus, so Enter or Esc
   * never deletes, and the red button is the only way through. With `type`, that button stays off until the word is
   * typed (used when more than the item itself goes: subtasks, a project, several cards); then Enter in that box,
   * with the word complete, is the same as the red button. Resolves true or false; false at once when one is open.
   */
  function confirmDanger({ title, lines = [], ok = _t('刪除'), type = '' } = {}) {
    return new Promise(resolve => {
      if (document.querySelector('.modal.tt-danger')) return resolve(false);     // a second click on 刪除: not a second dialog
      const back = document.activeElement;
      const uid = 'tt-danger-' + Math.random().toString(36).slice(2, 8);
      const word = type ? el('input', { class: 'input', autocomplete: 'off', spellcheck: 'false', 'aria-describedby': uid + '-b' }) : null;
      const go = el('button', { class: 'btn tt-danger-go', type: 'button', html: svg('trash') + esc(ok), disabled: !!type });
      const cancel = el('button', { class: 'btn', type: 'button', text: _t('取消') });
      const card = el('div', { class: 'modal-card tt-danger-card', role: 'alertdialog', 'aria-modal': 'true', 'aria-labelledby': uid + '-h', 'aria-describedby': uid + '-b' },
        el('div', { class: 'modal-head' }, el('h3', { id: uid + '-h', html: svg('trash') + `<span class="tt-danger-title">${esc(title)}</span>` })),
        el('div', { class: 'modal-body', id: uid + '-b' }, ...lines.filter(Boolean).map(t => el('p', { text: t })),
          word ? el('label', { class: 'field' }, el('span', { class: 'field-label', text: _t('請輸入「{0}」確認', type) }), word) : null),
        el('div', { class: 'modal-foot' }, go, el('span', { class: 'spacer' }), cancel));   // 取消 sits where 儲存 usually is
      const wrap = el('div', { class: 'modal tt-danger' }, card);
      const match = () => !word || word.value.trim().toLowerCase() === type.toLowerCase();
      const done = v => {
        wrap.remove(); document.removeEventListener('keydown', onKey, true);
        if (back && back.isConnected) back.focus({ preventScroll: true });
        resolve(v);
      };
      // capture: the dialog below never sees these keys (its Esc would close it, its Ctrl+Enter would save)
      const onKey = e => {
        if (topModal() !== wrap) return;
        e.stopPropagation();                                      // no shortcut of the page or dialog below (/, Ctrl+K …)
        if (e.isComposing || e.keyCode === 229) return;           // the Enter / Esc that ends an IME composition
        if (e.key === 'Escape') { e.preventDefault(); done(false); }
        else if (e.key === 'Enter') {
          if (e.target === word) { e.preventDefault(); if (match()) done(true); }
          else if (e.ctrlKey || e.metaKey) e.preventDefault();
        } else if (e.key === 'Tab') {                            // focus stays inside
          const all = [...card.querySelectorAll('input, button:not([disabled])')];
          const i = all.indexOf(document.activeElement);
          if (e.shiftKey ? i <= 0 : i === all.length - 1) { e.preventDefault(); all[e.shiftKey ? all.length - 1 : 0].focus(); }
        }
      };
      word?.addEventListener('input', () => { go.disabled = !match(); });
      // a double click (or double tap) on the button that opened it: its second click lands here and answers nothing
      const second = e => e.detail > 1;
      go.addEventListener('click', e => !second(e) && match() && done(true));
      cancel.addEventListener('click', e => !second(e) && done(false));
      wrap.addEventListener('mousedown', e => { if (e.target !== wrap) return; if (second(e)) e.preventDefault(); else done(false); });
      document.addEventListener('keydown', onKey, true);
      document.body.append(wrap);
      (word || cancel).focus();
    });
  }

  /* ---------- the address of an open card ---------- */
  /** While a card or a subtask is open (編輯視窗, 任務視窗) the address is its own, #/card/12 or #/card/12/s/34: it can be copied from the browser,
   *  a reload opens it again, and Back closes it. The page behind stays as it is; page() is the address of that page all the while.
   *  This file is read first, so this listener is the first to hear of a change: one that is only the card's goes no further. */
  const cardAt = (() => {
    const isCard = h => /^#\/card\/[\d~]/.test(h);
    let behind = isCard(location.hash) ? history.state?.page || '#/board' : '#/';
    let win = null, at = '', leaving = false;            // the window that is open, its address; on the way back to the page's own
    const page = () => (isCard(location.hash) ? behind : location.hash) || '#/';

    /** Window w ({ shut }: asks it to close, a promise) shows this card: '12', '12/s/34'. */
    function show(w, path) {
      win = w; at = '#/card/' + path;
      if (leaving || location.hash === at) return;
      if (isCard(location.hash)) { history.replaceState(history.state, '', at); return; }
      behind = page();
      history.pushState({ page: behind, pushed: true }, '', at);
    }
    /** … is closed. The one that opens right after it (在任務視窗開啟, 完整編輯) takes the address over. */
    function gone(w) {
      if (win !== w) return;
      win = null;
      setTimeout(settle);
    }
    /** The address says what is on the screen: the window that is open, or the page. */
    function settle() {
      if (leaving) return;
      if (win) show(win, at.slice('#/card/'.length));
      else if (!isCard(location.hash)) return;
      else if (history.state?.pushed) {                  // as if the card had never been opened: the next Back leaves the page
        leaving = true;
        history.back();
        setTimeout(() => {                               // the browser has nothing to go back to
          if (!leaving) return;
          leaving = false;
          if (isCard(location.hash)) history.replaceState(null, '', behind);
          settle();
        }, 3000);
      } else history.replaceState(null, '', behind);
    }
    addEventListener('hashchange', e => {
      const to = location.hash || '#/', was = new URL(e.oldURL).hash || '#/', back = leaving && to === behind;
      leaving = false;
      if (back) { e.stopImmediatePropagation(); settle(); return; }
      if (!isCard(was)) behind = was;
      if (isCard(to)) { if (!history.state) history.replaceState({ page: behind }, ''); return; }        // portal.js opens it
      if (!win) return;
      if (to === behind) e.stopImmediatePropagation();   // Back: the page is still there
      const w = win;
      Promise.resolve(w.shut()).then(() => { if (win === w) settle(); });      // not closed after all: something in it is not saved
    });

    /** 複製連結. A standalone copy is no address for anybody else: the server's, where the card has another number (its uid is the same).
     *  say(text): where the window tells that it is done */
    async function copy(id, sub = null, say = toast) {
      let url = `${location.origin}/#/card/${id}${sub ? '/s/' + sub : ''}`, done = _t('已複製連結');
      try {
        if (!(await me()).auth && /^(127\.|localhost$|\[::1\]$)/.test(location.hostname)) {
          const r = await api(`/api/tasks/${id}/link${sub ? '?sub=' + sub : ''}`);
          if (!r.server) { toast(_t('這份單機版還沒有連線到伺服器，沒有可以分享給別人的連結'), true); return; }
          url = r.server + r.path;
          if (!r.sent) done = _t('已複製連結；同步到伺服器之後，對方才打得開');
        }
      } catch (e) { toast(e.message, true); return; }
      try { await navigator.clipboard.writeText(url); say(done); } catch { prompt(_t('複製這個連結：'), url); }
    }
    return { isCard, page, show, gone, settle, copy };
  })();

  /** A page of its own (login.html, link.html, dashboard.html): the one made with Vue, from frontend/assets/vue/front.js, which the
   *  browser reads after this script. props: called when it is there. false: the page of the script that asks goes on */
  async function vueFront(name, props = () => ({})) {
    if (!window.TTProfile?.vuePages) return false;
    await new Promise(go => document.addEventListener('DOMContentLoaded', go, { once: true }));
    if (!window.TTVue?.has?.(name)) return false;
    const box = document.getElementById('front'), was = [...box.childNodes];
    if (TTVue.show(box, name, props()) !== false) return true;
    box.replaceChildren(...was);
    return false;
  }

  return {
    wbs, me, cardAt, vueFront, userMenu, avatar, nameOf, roleText, scopeText, utcLocalFull, utcLocalShort, utcLocalDay, zoneBody, mentionInput, mentionText, richInput, richText, popupOpen, topModal, confirmDanger, dragGhost, helpTip, onDateCommit, dirsyncBar, ROLE,
    onInstallable, installApp, installed, syncThemeColor,
    langButton, store, api, ask, esc, el, svg, tile, tagHue, isIconFile, iconUrl, initials, hostOf, toast, applyAppearance, cycleTheme, themePref,
    togglePerf, setFavicon, isLinkDrag, readDroppedLink, guessIcon, nameFromUrl,
    isProgram, isFileDrag, programPath, looksLikePath, localStatus, launchProgram, inspectDroppedFile, fetchSiteIcon,
  };
})();
