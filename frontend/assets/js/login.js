/* IPMS — sign-in page */
'use strict';
(async () => {
  const $ = id => document.getElementById(id);
  const form = $('login-form');
  const btn = $('login-btn');
  // From the first moment the form is ours: sent by the browser itself, the password would leave this page (it was
  // once in the address, and so in the server's log). Pressed before the page is ready: signed in as soon as it is.
  let ready = false, waiting = false;
  form.addEventListener('submit', e => {
    e.preventDefault();
    if (ready) { signIn(); return; }
    waiting = true;
    btn.disabled = true;
  });
  btn.disabled = false;
  // the page made with Vue (ui/src/front/Login.vue) goes on with what was typed meanwhile
  if (await TT.vueFront?.('login', () => ({ typed: { username: $('username').value, password: $('password').value, at: form.contains(document.activeElement) ? document.activeElement.id : '', sent: waiting } }))) return;
  const { api, el, tile, svg } = TT;
  const nextUrl = (() => {                     // same-origin paths only (no //host, /\host, javascript:)
    let n = new URLSearchParams(location.search).get('next') || '/';
    if (!n.includes('#')) n += location.hash;    // opened with a link such as /#/card/12: the server sends here without that part, the browser keeps it
    try {
      const u = new URL(n, location.origin);
      return /^\/(?![\/\\])/.test(n) && u.origin === location.origin ? u.pathname + u.search + u.hash : '/';
    } catch { return '/'; }
  })();

  const admin = /^\/admin(\.html)?(?=[/?#]|$)/.test(nextUrl);        // sent here by /admin: 後台登入
  // left side: what the system is (as DailyReportDocSys's sign-in page)
  const check = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.2 4.2L19 7" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  $('intro-points').replaceChildren(...[
    [_t('待辦看板'), _t('與多層子任務')], [_t('專案甘特圖'), _t('、里程碑與基準線')], [_tc('intro', 'AD 帳號'), _t('與組織架構')], [_t('賈維斯'), _t(' AI 專案經理')],
  ].map(([b, rest]) => el('li', { html: check }, el('span', {}, el('b', { text: b }), rest))));
  $('intro-flow').replaceChildren(...[_t('建立卡片'), _t('拆解子任務'), _t('指派負責人'), _t('甘特排程'), _t('追蹤進度'), _t('結案報告')]
    .map((s, i) => el('li', {}, el('span', { class: 'n', text: String(i + 1) }), s)));
  $('intro-flow').setAttribute('aria-label', _t('工作流程'));
  $('intro-lead').textContent = _t('基礎建設專案的規劃、派工、追蹤與結案，一站完成。');
  try {
    const b = await api('/api/public/branding');
    TTI18n.site(b.language || 'zh-TW');
    document.querySelector('.login-card')?.append(TT.langButton('btn btn-ghost btn-sm login-lang'));
    TT.applyAppearance(b);
    const name = b.site_title || 'IPMS';
    document.title = admin ? _t("後台登入 · {0}", name) : _t("登入 · {0}", name);
    $('login-title').textContent = name;
    $('intro-sub').textContent = b.site_subtitle || 'Infra Project Management System';
    $('login-mark').replaceChildren(tile({ icon: b.favicon || '', name, size: 36 }));
    $('login-dash').hidden = admin || b.public_dashboard === false;
    const foot = $('login-footer');
    foot.textContent = [name, b.version ? `v${b.version}` : '', _t('© {0} RallyTech 版權所有', new Date().getFullYear())].filter(Boolean).join(' · ');
    if (b.commit) foot.title = `commit ${b.commit}`;
  } catch { /* defaults */ }
  // AD: "@<domain>" is added to a bare account name by itself; not for a local account, nor when one was typed
  let suffix = '', localName = '';
  const method = () => document.querySelector('input[name=method]:checked')?.value || 'ad';
  const bare = () => { const v = $('username').value.trim(); return method() === 'ad' && v && !/[@\\]/.test(v) && v.toLowerCase() !== localName ? v : null; };
  function paintSuffix() {
    const tag = $('login-suffix');
    if (!tag) return;
    tag.textContent = suffix ? '@' + suffix : '';
    tag.hidden = !suffix || method() === 'local' || (!!$('username').value.trim() && !bare());     // shown empty too, as a hint
    tag.closest('.login-user')?.classList.toggle('has-suffix', !tag.hidden);
  }
  if (admin) {                                   // 後台登入: AD or the local break-glass account
    $('login-head-text').textContent = _t('後台登入');
    $('login-tag').hidden = false;
    $('login-btn').textContent = _t('登入後台');
    $('login-warn').hidden = false;
    $('login-seg').hidden = false;
    document.querySelectorAll('input[name=method]').forEach(r => r.addEventListener('change', () => {
      paintSuffix(); paintHint(); $('username').focus();
    }));
  }
  let status = {};
  function paintHint() {
    const st = status;
    const local = method() === 'local';
    $('login-sub').textContent = admin && local ? _t('本機帳號是緊急帳號，AD 無法使用時才用。')
      : st.ldap ? _t('請使用公司 AD 帳號與密碼（與電腦登入相同）')
      : st.entra ? _t('請用公司的 Microsoft 帳號登入')
      : _t('尚未設定 AD 連線，目前只能用本機管理員帳號登入');
    $('login-hint').innerHTML = admin && local ? _t('本機帳號的密碼可在右上角選單修改，忘記時在伺服器執行 <code>tool-table.sh reset-admin</code>。')
      : admin && st.ldap ? ''                    // 後台登入 with AD: the warning above says enough
      : st.ldap && suffix
      ? _t("密碼就是 AD 帳號密碼，變更請依公司 AD 密碼流程。只要輸入帳號，<code>@{0}</code> 會自動帶入；沒有使用權限請聯絡系統管理員。", TT.esc(suffix))
      : st.ldap
      ? _t("密碼就是 AD 帳號密碼，變更請依公司 AD 密碼流程（也可以輸入 <code>網域\\帳號</code> 或 <code>帳號@網域</code>）。沒有使用權限請聯絡系統管理員。")
      : st.entra ? _t('用公司的 Microsoft 帳號登入；本機管理員帳號只在緊急時使用。')
        : _t("尚未設定 AD 連線，目前只能用本機管理員帳號 <code>{0}</code> 登入。", TT.esc(st.local_admin || ''));
  }
  $('username').addEventListener('input', paintSuffix);
  try {
    const st = await api('/api/auth/status');
    if (!st.auth) { location.replace(nextUrl); return; }
    try {                                        // already signed in (a link from the war room): straight on
      const m = await api('/api/auth/me');
      if (m.user && !new URLSearchParams(location.search).get('change')) { location.replace(nextUrl); return; }
    } catch { /* not signed in */ }
    suffix = st.upn_suffix || '';
    localName = (st.local_admin || '').toLowerCase();
    status = st;
    if (admin && !st.ldap) {                     // no AD: only the local account
      document.querySelector('input[name=method][value=local]').checked = true;
      $('login-seg').hidden = true;
    }
    paintSuffix();
    paintHint();
    if (st.entra) {                            // Microsoft Entra ID: one click, the browser goes to Microsoft's sign-in page
      const ms = el('a', { class: 'btn login-btn login-ms', href: '/api/auth/entra/start?next=' + encodeURIComponent(nextUrl) },
        el('span', { class: 'ms-logo', 'aria-hidden': 'true' }, el('i'), el('i'), el('i'), el('i')),
        el('span', { text: st.entra_label || _t('以 Microsoft 帳號登入') }));
      const or = el('div', { class: 'login-or' }, el('span', { text: st.ldap ? _t('或用 AD 帳號密碼') : _t('或用本機帳號') }));
      if (!admin) $('login-sub').after(ms, or);
    }
  } catch { /* ignore */ }
  const back = new URLSearchParams(location.search).get('error');     // from the Microsoft sign-in
  if (back) { $('login-error').textContent = back; $('login-error').hidden = false; }

  // The local admin's generated password must be replaced on first sign-in
  function changePasswordStep(current) {
    const old = $('login-form');
    const card = old.cloneNode(false);              // fresh element: drops the sign-in submit handler
    old.replaceWith(card);
    const cur = el('input', { class: 'input', type: 'password', autocomplete: 'current-password' });
    const nw = el('input', { class: 'input', type: 'password', autocomplete: 'new-password', placeholder: _t('至少 12 個字元') });
    const nw2 = el('input', { class: 'input', type: 'password', autocomplete: 'new-password' });
    if (current) cur.value = current;
    const err = el('p', { class: 'login-error', hidden: true });
    const btn = el('button', { class: 'btn btn-primary login-btn', type: 'submit', text: _t('設定新密碼並繼續') });
    const field = (t, i) => el('label', { class: 'field' }, el('span', { class: 'field-label', text: t }), i);
    card.replaceChildren(
      el('div', { class: 'login-brand' }, el('div', {}, el('h1', { text: _t('設定新密碼') }), el('p', { text: _t('這是安裝時產生的密碼，第一次登入請換成你自己的。') }))),
      ...(current ? [] : [field(_t('目前的密碼'), cur)]), field(_t('新密碼'), nw), field(_t('再輸入一次'), nw2), err, btn);
    setTimeout(() => (current ? nw : cur).focus(), 30);
    card.onsubmit = async e => {
      e.preventDefault();
      err.hidden = true;
      if (nw.value !== nw2.value) { err.textContent = _t('兩次輸入的新密碼不一樣'); err.hidden = false; return; }
      btn.disabled = true;
      try {
        await api('/api/auth/password', { method: 'POST', body: { current: cur.value, new: nw.value } });
        location.replace(nextUrl);
      } catch (ex) { err.textContent = ex.message; err.hidden = false; btn.disabled = false; }
    };
  }
  if (new URLSearchParams(location.search).get('change') === '1') {
    try { const m = await api('/api/auth/me'); if (m.user?.must_change_password) { changePasswordStep(''); return; } } catch { /* not signed in */ }
  }

  const err = $('login-error');
  setTimeout(() => { if (!form.contains(document.activeElement)) $('username')?.focus(); }, 50);      // not away from the password being typed
  async function signIn() {
    err.hidden = true;
    const username = suffix && bare() ? `${bare()}@${suffix}` : $('username').value.trim();
    const password = $('password').value;
    if (!username || !password) { err.textContent = _t('請輸入帳號與密碼'); err.hidden = false; return; }
    btn.disabled = true;
    btn.textContent = _t('登入中…');
    try {
      const r = await api('/api/auth/login', { method: 'POST', body: { username, password } });
      if (r.user?.must_change_password) { changePasswordStep(password); return; }
      location.replace(nextUrl);
    } catch (ex) {
      err.textContent = ex.message;
      err.hidden = false;
      $('password').select();
      btn.disabled = false;
      btn.textContent = admin ? _t('登入後台') : _t('登入');
    }
  }
  ready = true;
  if (waiting) { btn.disabled = false; signIn(); }
})();
