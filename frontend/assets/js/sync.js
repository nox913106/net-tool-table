/* =============================================================================
   IPMS — live updates and server sync
   Both editions: the board refreshes as soon as anything changes (long poll on
   /api/sync/wait), so edits by other people — or arriving from a standalone copy —
   show up at once.
   Standalone copy (portable edition): a header pill shows the sync state
   (已同步 / 同步中 / 離線 · N 筆待同步 / 衝突) and opens a panel to link this
   computer to a server, sync now, and settle conflicts (both versions are kept
   until someone picks one).
   ============================================================================= */
(() => {
  const { el, svg, api, toast } = TT;
  let st = null;
  let pill = null;
  let panel = null;
  let vue = null;                                 // the button and all that opens from it, made with Vue (ui/src/sync/Sync.vue)
  let asked = 0, shown = 0;                       // a state that was asked for before the one on screen does not replace it
  const put = (s, turn = ++asked) => { if (turn < shown) return false; shown = turn; st = s; return true; };
  const panelOpen = () => (vue ? vue.open : !!panel?.isConnected);

  // --------------------------------------------------------------- live board refresh
  async function watch() {
    let since = -1, timer = null, first = 0, fails = 0;
    for (;;) {
      try {
        const r = await api('/api/sync/wait?since=' + since);
        fails = 0;
        if (since >= 0 && r.seq > since) {
          clearTimeout(timer);                                                      // a burst of changes → one reload, but not later than 2 s after the first of them:
          first = first || Date.now();                                              // on a busy server (an import, a standalone copy that syncs) they need not pause at all
          timer = setTimeout(() => {
            first = 0;
            if (window.TTBoard && TTBoard.refresh) TTBoard.refresh();
            if (window.TTPortal) TTPortal.reloadTree('live');
          }, Math.min(600, Math.max(0, first + 2000 - Date.now())));
          if (panelOpen()) refreshStatus();
        }
        since = r.seq;
      } catch {
        fails += 1;
        await new Promise(res => setTimeout(res, Math.min(30000, 2000 * fails)));
      }
      if (document.hidden) await new Promise(res => document.addEventListener('visibilitychange', res, { once: true }));
    }
  }

  // --------------------------------------------------------------- status pill (standalone copy)
  const ago = s => {
    if (!s) return _t('尚未同步');
    const d = Math.max(0, Math.round(Date.now() / 1000 - s));
    return d < 10 ? _t('剛剛') : d < 60 ? _t("{0} 秒前", d) : d < 3600 ? _t("{0} 分鐘前", Math.round(d / 60)) : new Date(s * 1000).toLocaleString(TTI18n.locale, { hour12: false });
  };

  function look(s) {
    if (!s.linked) return { cls: 'is-local', text: _t('單機'), title: _t('尚未連線到伺服器：點這裡設定同步') };
    const u = s.update && s.update.state;
    if (u === 'downloading' || u === 'restarting') return { cls: 'is-busy', text: _t('更新中…'), title: _t('正在更新到伺服器的版本') };
    if (u) return { cls: 'is-err', text: _t('需要更新'), title: s.update.error || _t('這份 IPMS 的版本與伺服器不同') };
    if (s.syncing) return { cls: 'is-busy', text: _t('同步中…'), title: _t('正在與伺服器同步') };
    if (s.online === false) return { cls: 'is-off', text: s.pending ? _t("離線 · {0} 筆待同步", s.pending) : _t('離線'), title: (s.error || _t('連不到伺服器')) + _t('\n恢復連線後會自動送出') };
    if (s.error) return { cls: 'is-err', text: _t('同步錯誤'), title: s.error };
    if (s.pending) return { cls: 'is-busy', text: _t("{0} 筆待同步", s.pending), title: _t('稍後自動送出') };
    return { cls: 'is-ok', text: _t('已同步'), title: _t("已與 {0} 同步（{1}）", s.server, ago(s.last_ok)) };
  }

  // --------------------------------------------------------------- attachments (standalone copy, app/syncfiles.py)
  const fmtSize = n => n == null ? '?' : n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : n >= 1024 ? `${Math.round(n / 1024)} KB` : `${n} B`;
  const hhmm = t => new Date(t * 1000).toLocaleTimeString(TTI18n.locale, { hour: '2-digit', minute: '2-digit', hour12: false });
  const pct = (a, b) => b ? Math.min(100, Math.floor(a * 100 / b)) : 0;

  /** The files still coming from the server, for the panel: what is downloading, how many wait, what failed. */
  function filesText(f) {
    if (!f) return '';
    const parts = [];
    if (f.active) parts.push(_t('下載中：{0}　{1}／{2}', f.active.name || '', fmtSize(f.active.done), fmtSize(f.active.size)));
    const waiting = f.left - (f.active ? 1 : 0) - f.failed;
    if (waiting > 0) parts.push(_t('{0} 個等待下載', waiting));
    if (f.failed) parts.push(_t('{0} 個下載失敗，{1} 重試（{2}）', f.failed, f.next_retry ? hhmm(f.next_retry) : '—', f.error || ''));
    if (f.bad) parts.push(_t('{0} 個無法使用（見同步紀錄）', f.bad));
    return parts.join(_t('；'));
  }

  /** Opening an attachment that is not here yet: say where it stands, offer 「立即下載」, open it when it arrives. */
  function pendingFile(item, open) {
    const id = item.id;
    if (!id) return;
    if (vue) { vue.set({ file: { item, open, key: ++vue.files } }); return; }
    const msg = el('p', {});
    const bar = el('div', { class: 'sync-bar', hidden: true }, el('span', {}));
    const note = el('p', { class: 'hint' });
    const now = el('button', { class: 'btn btn-primary', type: 'button', html: svg('download') + _t('立即下載') });
    const closeB = el('button', { class: 'btn btn-ghost', type: 'button', text: _t('關閉視窗') });
    const card = el('div', { class: 'modal-card sync-file-card', role: 'dialog', 'aria-modal': 'true', 'aria-label': _t('附件還沒下載到這台電腦') },
      el('div', { class: 'modal-head' }, el('h3', { html: svg('download') + _t('附件還沒下載到這台電腦') })),
      el('div', { class: 'modal-body' }, el('div', { class: 'sync-file-name', text: item.name || '' }), msg, bar, note),
      el('div', { class: 'modal-foot' }, el('span', { class: 'spacer' }), closeB, now));
    const wrap = el('div', { class: 'modal sync-file' }, card);
    let timer = null, gone = false, asking = false;
    const close = () => {
      gone = true; clearTimeout(timer); wrap.remove(); document.removeEventListener('keydown', onKey, true);
      if (!document.querySelector('.modal:not([hidden])')) document.body.classList.remove('modal-open');
    };
    const onKey = e => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
    document.addEventListener('keydown', onKey, true);
    wrap.addEventListener('mousedown', e => { if (e.target === wrap) close(); });
    closeB.addEventListener('click', close);
    const paint = r => {
      if (gone) return;                                    // closed, or opened, while it was asked
      if (r.state === 'done') {
        if (window.TTBoard && TTBoard.refresh) TTBoard.refresh();
        if (!open || open() !== false) { close(); return; }
        gone = true;                                       // the browser blocked the new tab: one click opens it
        clearTimeout(timer);
        bar.hidden = true; now.hidden = true;
        msg.textContent = _t('已下載完成。');
        note.textContent = '';
        const go = el('a', { class: 'btn btn-primary', href: item.url, target: '_blank', rel: 'noopener', html: svg('external') + _t('開啟') });
        go.addEventListener('click', () => setTimeout(close, 50));
        now.replaceWith(go);
        return;
      }
      bar.hidden = r.state !== 'active';
      bar.firstChild.style.width = pct(r.done, r.size) + '%';
      msg.textContent = !r.linked ? _t('這台電腦沒有連線到伺服器，無法下載附件。')
        : r.state === 'active' ? _t('正在從伺服器下載：{0}／{1}（{2}%）', fmtSize(r.done), fmtSize(r.size), pct(r.done, r.size))
        : r.state === 'wait' ? _t('下載失敗（{0}），將於 {1} 重試', r.error || '', r.retry_at ? hhmm(r.retry_at) : '—')
        : r.state === 'bad' ? _t('伺服器上的這個檔案無法使用：{0}', r.error || '')
        : r.state === 'queued' ? _t('附件還在從伺服器下載（第 {0} 個，共 {1} 個）', r.position || 1, r.total || 1)
        : _t('附件還在從伺服器下載');
      note.textContent = r.linked && r.online === false ? _t('目前連不到伺服器，恢復連線後會自動下載。')
        : r.state === 'bad' ? '' : _t('下載完成後會自動開啟。');
      now.hidden = !r.linked || r.state === 'active';
      now.disabled = asking;
    };
    const poll = async () => {
      if (gone) return;
      try { paint(await api(`/api/sync/client/file/${id}`)); } catch (ex) { msg.textContent = ex.message; }
      if (!gone) timer = setTimeout(poll, 1000);
    };
    now.addEventListener('click', async () => {
      now.disabled = asking = true;
      try { paint(await api(`/api/sync/client/file/${id}/now`, { method: 'POST' })); } catch (ex) { toast(ex.message, true); }
      now.disabled = asking = false;
    });
    document.body.append(wrap);
    document.body.classList.add('modal-open');
    poll();
  }

  function paintPill() {
    if (!pill || !st) return;
    const v = look(st);
    pill.className = 'sync-pill ' + v.cls;
    pill.title = v.title + (st.conflicts ? _t("\n{0} 筆衝突等你選擇保留哪個版本", st.conflicts) : '')
      + (st.linked && st.files && st.files.left ? '\n' + _t('附件：{0}', filesText(st.files)) : '');
    pill.replaceChildren(el('span', { class: 'sync-dot' }), el('span', { class: 'sync-text', text: v.text }),
      st.conflicts ? el('span', { class: 'sync-conf', text: _t("{0} 衝突", st.conflicts) }) : '');
  }

  async function refreshStatus() {
    const turn = ++asked;
    try {
      if (!put(await api('/api/sync/client'), turn)) return;
    } catch { return; }
    if (vue) { vue.set({ st }); return; }
    paintPill();
    paintUpdate();
    if (panel && panel.isConnected) TTBoard.afterPress(() => panel?.isConnected && panel.paint());         // a button that is held down stays until its click
  }

  // --------------------------------------------------------------- forced update (standalone copy)
  // A linked copy must run the server's version: while it differs this covers the page; the copy
  // downloads that version from the server and restarts itself, and the page reloads when it is back.
  let upd = null, upKey = '', waiting = false;
  function paintUpdate() {
    const u = st && st.linked && st.update;
    const state = u && u.state;
    if (!state) { if (upd) { upd.remove(); upd = null; upKey = ''; } return; }
    const key = state + '|' + (u.error || '');
    if (upd && upKey === key) return;
    upKey = key;
    const busy = state === 'downloading' || state === 'restarting';
    const card = el('div', { class: 'modal-card sync-update-card', role: 'alertdialog', 'aria-modal': 'true' },
      el('div', { class: 'modal-head' }, el('h3', { html: svg('refresh') + (busy ? _t('正在更新 IPMS') : _t('需要更新 IPMS')) })));
    const body = el('div', { class: 'modal-body' });
    const foot = el('div', { class: 'modal-foot' });
    const ver = el('p', { class: 'sync-update-ver', text: _t('這台電腦 {0} · 伺服器 {1}', u.build || '—', u.server || '—') });
    if (busy) {
      body.append(el('div', { class: 'sync-update-spin' }),
        el('p', { text: state === 'downloading' ? _t('伺服器已更新，正在下載同一版本…') : _t('下載完成，IPMS 正在重新啟動，畫面會自動重新整理。') }),
        el('p', { class: 'muted', text: _t('請勿關閉 IPMS 視窗。資料不會受影響。') }), ver);
    } else {
      body.append(el('p', { text: u.error || _t('這份 IPMS 的版本與伺服器不同') }),
        el('p', { class: 'muted', text: _t('更新完成前不會同步；你在這台電腦上的修改都會保留，更新後自動送出。') }), ver);
      const again = el('button', { class: 'btn btn-primary', type: 'button', html: svg('refresh') + (state === 'failed' ? _t('重試更新') : _t('重新檢查')) });
      again.addEventListener('click', async () => {
        again.disabled = true;
        try { put(await api('/api/sync/client/update', { method: 'POST' })); paintPill(); upKey = ''; paintUpdate(); }
        catch (ex) { toast(ex.message, true); again.disabled = false; }
      });
      if (state === 'installer' && u.installer) foot.append(el('a', { class: 'btn btn-ghost', href: u.installer, target: '_blank', rel: 'noopener', text: _t('下載完整安裝程式') }));
      foot.append(el('span', { class: 'spacer' }), again);
    }
    card.append(body);
    if (foot.childNodes.length) card.append(foot);
    const wrap = el('div', { class: 'modal sync-update' }, card);
    if (upd) upd.replaceWith(wrap); else document.body.append(wrap);
    upd = wrap;
    if (state === 'restarting') awaitRestart(u.build);
  }

  async function awaitRestart(oldBuild) {
    if (waiting) return;
    waiting = true;
    const end = Date.now() + 5 * 60 * 1000;
    let down = false;
    while (Date.now() < end) {
      await new Promise(res => setTimeout(res, 1000));
      try {
        const r = await fetch('/api/sync/client', { cache: 'no-store' });
        if (!r.ok) { down = true; continue; }
        const s = await r.json();
        if (down || (s.update && s.update.build !== oldBuild) || !(s.update && s.update.state)) {
          if (navigator.serviceWorker) {                       // the new version's pages, not the cached ones
            try { (await navigator.serviceWorker.getRegistrations()).forEach(x => x.update()); } catch { /* none */ }
          }
          location.reload();
          return;
        }
      } catch { down = true; }
    }
    waiting = false;
  }

  async function mountPill() {
    try { st = await api('/api/sync/client'); } catch { return; }
    if (!st.available) return;
    const right = document.querySelector('.topbar-right');
    if (!right) return;
    mountVue(right);
    if (!vue) drawPill(right);
    let n = 0;
    setInterval(() => {
      n += 1;
      const busy = st && (st.syncing || st.pending || (st.files && st.files.active && panelOpen()));
      if (st && (busy || n % 3 === 0) && !document.hidden) refreshStatus();
    }, 2000);
  }

  function mountVue(right) {
    if (!window.TTProfile?.vuePages || !window.TTVue?.has?.('sync')) return;
    const box = el('span', { class: 'vue-page sync-place' });
    right.prepend(box);
    const show = open => { vue.open = open; vue.set({ open }); if (open) refreshStatus(); };
    const part = TTVue.place(box, 'sync', { st, open: false, file: null, kit: { take(s) { put(s); vue.set({ st }); }, refresh: refreshStatus, show, noFile: () => vue.set({ file: null }), awaitRestart } });
    if (part) vue = { set: part.set, show, open: false, files: 0 };
    else box.remove();
  }

  function drawPill(right) {
    pill = el('button', { class: 'sync-pill', type: 'button', 'aria-label': _t('同步狀態') });
    right.prepend(pill);
    pill.addEventListener('click', openPanel);
    paintPill();
    paintUpdate();
  }

  // --------------------------------------------------------------- panel
  function openPanel() {
    if (vue) { vue.show(true); return; }
    if (panel && panel.isConnected) return;
    const body = el('div', { class: 'modal-body sync-body' });
    const foot = el('div', { class: 'modal-foot' });
    const wrap = el('div', { class: 'modal' },
      el('div', { class: 'modal-card sync-card', role: 'dialog', 'aria-modal': 'true', 'aria-label': _t('伺服器同步') },
        el('div', { class: 'modal-head' }, el('h3', { html: svg('refresh') + _t('伺服器同步') })), body, foot));
    const close = () => { wrap.remove(); document.removeEventListener('keydown', onKey, true); if (!document.querySelector('.modal:not([hidden])')) document.body.classList.remove('modal-open'); };
    const onKey = e => { if (e.key === 'Escape' && !e.isComposing && e.keyCode !== 229) { e.stopPropagation(); close(); } };          // not the Esc of an input method
    document.addEventListener('keydown', onKey, true);
    wrap.addEventListener('mousedown', e => { if (e.target === wrap) close(); });
    document.body.append(wrap);
    document.body.classList.add('modal-open');
    panel = wrap;
    let logRows = null, form = null, loading = false, status = null, rate = null, read = null, syncing = false;
    const settling = new Set();                                               // conflicts that are being settled: not asked twice

    const closeBtn = () => { const b = el('button', { class: 'btn btn-ghost', type: 'button', text: _t('關閉視窗') }); b.addEventListener('click', close); return b; };

    function connectForm() {
      const server = el('input', { class: 'input', type: 'url', placeholder: 'https://tools.corp.local', value: st.server || '', autocomplete: 'url' });
      const user = el('input', { class: 'input', type: 'text', placeholder: _t('AD 帳號'), value: (st.user && st.user.username) || '', autocomplete: 'username' });
      const pass = el('input', { class: 'input', type: 'password', placeholder: _t('密碼'), autocomplete: 'current-password' });
      const verify = el('input', { type: 'checkbox', checked: st.verify !== false });
      const go = el('button', { class: 'btn btn-primary', type: 'submit', html: svg('refresh') + _t('連線並同步') });
      const err = el('p', { class: 'sync-err', hidden: true });
      const f = el('form', { class: 'sync-form' },
        el('p', { class: 'hint', text: _t('連線後，這台電腦的看板會和伺服器雙向同步：有連線時即時同步；離線時照常使用，恢復連線後自動送出。看得到哪些卡片依帳號在伺服器上的權限而定。') }),
        st.was_linked ? null : el('p', { class: 'hint', text: _t('這台電腦上已有的卡片會歸到這個帳號，並上傳到伺服器。') }),
        el('label', { class: 'field' }, el('span', { class: 'field-label', text: _t('伺服器網址') }), server),
        el('div', { class: 'form-row' },
          el('label', { class: 'field' }, el('span', { class: 'field-label', text: _t('帳號') }), user),
          el('label', { class: 'field' }, el('span', { class: 'field-label', text: _t('密碼') }), pass)),
        el('label', { class: 'sync-check' }, verify, el('span', { text: _t('驗證伺服器憑證（伺服器用自簽憑證時才取消）') })),
        err, browserLink());
      // Microsoft account (or any sign-in): approve this computer in a browser; no password is typed here
      function browserLink() {
        const btn = el('button', { class: 'btn', type: 'button', html: svg('globe') + _t('改用瀏覽器登入（Microsoft 帳號）') });
        const out = el('div', { class: 'sync-browser', hidden: true });
        let timer = null;
        btn.addEventListener('click', async () => {
          err.hidden = true;
          if (!server.value.trim()) { err.textContent = _t('請輸入伺服器網址'); err.hidden = false; server.focus(); return; }
          btn.disabled = true;
          try {
            const r = await api('/api/sync/client/connect/start', { method: 'POST', body: { server: server.value, verify: verify.checked } });
            const open = el('a', { class: 'btn btn-primary', href: r.url, target: '_blank', rel: 'noopener', html: svg('external') + _t('開啟核准頁面') });
            out.hidden = false;
            out.replaceChildren(el('p', { text: _t('在開啟的頁面登入（可用 Microsoft 帳號），確認代碼後按「允許連結」：') }),
              el('div', { class: 'sync-code mono', text: r.code }), open, el('p', { class: 'hint', text: _t('等待核准…（10 分鐘內有效）') }));
            window.open(r.url, '_blank', 'noopener');
            const until = Date.now() + (r.expires_in || 600) * 1000;
            clearInterval(timer);
            timer = setInterval(async () => {
              if (!out.isConnected || Date.now() > until) { clearInterval(timer); btn.disabled = false; return; }
              try {
                const p = await api('/api/sync/client/connect/poll', { method: 'POST' });
                if (p.pending) return;
                clearInterval(timer);
                put(p); paintPill(); paint();
                toast(st.error ? _t('已連結，但同步失敗：') + st.error : _t('已連線，開始同步'), !!st.error);
                setTimeout(() => location.reload(), 1200);
              } catch (ex) { clearInterval(timer); btn.disabled = false; err.textContent = ex.message; err.hidden = false; out.hidden = true; }
            }, 2000);
          } catch (ex) { err.textContent = ex.message; err.hidden = false; btn.disabled = false; }
        });
        return el('div', { class: 'sync-alt' }, el('div', { class: 'login-or' }, el('span', { text: _t('或') })), btn, out);
      }
      f.addEventListener('submit', async e => {
        e.preventDefault();
        go.disabled = true; err.hidden = true;
        go.innerHTML = svg('refresh') + _t('連線中…');
        try {
          put(await api('/api/sync/client/connect', { method: 'POST', body: { server: server.value, username: user.value, password: pass.value, verify: verify.checked } }));
          paintPill(); paint();
          toast(st.error ? _t('已連結，但同步失敗：') + st.error : _t('已連線，開始同步'), !!st.error);
          setTimeout(() => location.reload(), 1200);       // the board now works as this account (people, assignees, @)
          window.TTBoard && TTBoard.refresh && TTBoard.refresh();
        } catch (ex) {
          err.textContent = ex.message; err.hidden = false;
        } finally {
          go.disabled = false; go.innerHTML = svg('refresh') + _t('連線並同步');
        }
      });
      go.setAttribute('form', 'sync-connect');
      f.id = 'sync-connect';
      queueMicrotask(() => (st.server ? (user.value ? pass : user) : server).focus());          // as soon as it is in the window
      return { f, go };
    }

    function statusRows() {
      const v = look(st);
      const row = (k, val) => el('div', { class: 'sync-kv' }, el('span', { text: k }), val);
      const rows = [
        row(_t('狀態'), el('span', { class: 'sync-pill sync-inline ' + v.cls }, el('span', { class: 'sync-dot' }), el('span', { text: v.text }))),
        row(_t('伺服器'), el('span', { text: st.server })),
        row(_t('帳號'), el('span', { text: _t('{0}（{1}）', st.user.display_name || st.user.username, st.user.username) })),
        row(_t('上次同步'), el('span', { text: ago(st.last_ok) })),
        st.error ? row(_t('訊息'), el('span', { class: 'sync-err-text', text: st.error })) : null,
        st.files && (st.files.left || st.files.bad) ? row(_t('附件'), el('span', { class: 'sync-files' },
          el('span', { text: filesText(st.files) }),
          st.files.active ? el('div', { class: 'sync-bar' }, el('span', { style: { width: pct(st.files.active.done, st.files.active.size) + '%' } })) : null)) : null].filter(Boolean);
      // the speed is not made again: its list may be open, or have the focus
      if (!status) { rate = rateSelect(); status = el('div', { class: 'sync-status' }, el('div', { class: 'sync-kv sync-kv-rate' }, el('span', { text: _t('下載速度') }), rate)); }
      while (status.children.length > 1) status.firstChild.remove();
      status.prepend(...rows);
      rate.paint();
      return status;
    }

    // the attachment speed cap of this copy: 「自動」 has no cap on the office network and keeps a VPN tunnel from
    // filling up (app/netkind.py tells which; help: 單機版與同步)
    function rateSelect() {
      const sel = el('select', { class: 'select input-sm sync-rate', 'aria-label': _t('附件下載速度') },
        [['auto', _t('自動（內網不限速、VPN 2 MB/s）')], ['1m', '1 MB/s'], ['512k', '512 KB/s'], ['off', _t('不限速')]]
          .map(([v, l]) => el('option', { value: v, text: l })));
      const now = el('small', { class: 'sync-net' });
      const paint = () => { sel.value = (st.files && st.files.rate) || 'auto'; now.textContent = netText(); };
      sel.addEventListener('change', async () => {
        try {
          put(await api('/api/sync/client/rate', { method: 'POST', body: { rate: sel.value } }));
          toast(_t('已更新附件下載速度'));
        } catch (ex) { toast(ex.message, true); }
        paint();
      });
      return Object.assign(el('span', { class: 'sync-files' }, sel, now, el('small', { class: 'hint', text: _t('附件在背景逐一下載，中斷後從斷點接續。') })), { paint });
    }

    /** 目前：內網，不限速 / VPN，最高 2 MB/s / 無法判斷 … (+ who decided; a manual choice applies as chosen) */
    function netText() {
      const net = ['lan', 'vpn'].includes(st.net) ? st.net : 'unknown';
      const by = st.net_source === 'server' ? _t('（依伺服器設定的網段）') : '';
      if (!st.files || (st.files.rate || 'auto') === 'auto') {
        return { lan: _t('目前：內網，不限速'), vpn: _t('目前：VPN，最高 2 MB/s'), unknown: _t('目前：無法判斷是內網或 VPN，最高 2 MB/s') }[net] + by;
      }
      return { lan: _t('目前：內網'), vpn: _t('目前：VPN'), unknown: _t('目前：無法判斷是內網或 VPN') }[net] + by + _t('；使用上面選的速度');
    }

    async function loadLog() {
      loading = true;
      try { logRows = await api('/api/sync/client/log'); } catch { logRows = logRows || []; }
      loading = false;
      if (wrap.isConnected) paint();
    }

    function conflictList() {
      const open = (logRows || []).filter(r => r.kind === 'conflict' && r.status === 'open');
      const past = (logRows || []).filter(r => !(r.kind === 'conflict' && r.status === 'open')).slice(0, 40);
      const box = el('div', { class: 'sync-log' });
      if (logRows === null) { box.append(el('p', { class: 'hint', text: _t('讀取中…') })); return box; }
      box.append(el('h4', { text: open.length ? _t("衝突：{0} 筆等你選擇", open.length) : _t('衝突') }));
      if (!open.length) box.append(el('p', { class: 'hint', text: _t('沒有衝突。兩邊改了同一個欄位時，會先套用時間較晚的修改，兩個版本都留在這裡讓你選。') }));
      open.forEach(r => {
        const pick = keep => async () => {
          settling.add(r.id);
          mineBtn.disabled = theirsBtn.disabled = true;
          try {
            await api('/api/sync/client/resolve', { method: 'POST', body: { id: r.id, keep } });
            toast(keep === 'mine' ? _t('已改回你的版本，會同步到伺服器') : _t('已保留對方的版本'));
            await loadLog(); refreshStatus();
            window.TTBoard && TTBoard.refresh && TTBoard.refresh();
          } catch (ex) { toast(ex.message, true); settling.delete(r.id); paint(); }
        };
        const mineBtn = el('button', { class: 'btn btn-sm', type: 'button', text: _t('用我的') });
        const theirsBtn = el('button', { class: 'btn btn-sm', type: 'button', text: _t('用對方的') });
        mineBtn.disabled = theirsBtn.disabled = settling.has(r.id);
        mineBtn.addEventListener('click', pick('mine'));
        theirsBtn.addEventListener('click', pick('theirs'));
        const ver = (label, val, who) => el('div', { class: 'sync-ver' + (r.winner === who ? ' is-now' : '') },
          el('span', { class: 'sync-ver-k', text: label + (r.winner === who ? _t('（目前）') : '') }), el('span', { class: 'sync-ver-v', text: val }));
        const open_ = r.card_id ? el('button', { class: 'link-btn', type: 'button', text: r.card || _t('（卡片）').trim() }) : el('strong', { text: r.card || _t('（已刪除）').trim() });
        if (r.card_id) open_.addEventListener('click', () => { close(); window.TTBoard && TTBoard.openTask(r.card_id); });
        box.append(el('div', { class: 'sync-conflict' },
          el('div', { class: 'sync-c-head' }, open_, el('span', { class: 'hint', text: `${r.what} · ${r.field}` })),
          el('div', { class: 'sync-vers' }, ver(_t('我的'), r.mine, 'mine'), ver(_t('對方'), r.theirs, 'theirs')),
          el('div', { class: 'sync-c-act' }, mineBtn, theirsBtn)));
      });
      if (past.length) {
        const det = el('details', { class: 'sync-past' }, el('summary', { text: _t("同步紀錄（{0}）", past.length) }));
        past.forEach(r => {
          const what = r.kind === 'conflict' ? (r.status === 'kept-mine' ? _t('衝突已處理：保留我的版本（{0}）', r.field) : _t('衝突已處理：保留對方的版本（{0}）', r.field))
            : r.kind === 'refused' ? _t("伺服器拒絕：{0}{1}", r.note || '', r.field ? _t("（{0}：{1} → 維持 {2}）", r.field, r.mine, r.theirs) : '')
            : r.note || r.kind;
          det.append(el('div', { class: 'sync-past-row' }, el('span', { class: 'hint', text: TT.utcLocalShort(r.at) }),
            el('span', { text: _t('{0}：{1}', r.card || r.what, what) })));
        });
        box.append(det);
      }
      return box;
    }

    function paint() {
      if (!st.linked) {
        // the status is re-read every few seconds: the form the person is typing in must stay put
        // (putting it back into the window, even the same element, drops the focus and an IME composition)
        if (form && form.f.parentNode === body) return;
        if (!form) form = connectForm();
        body.replaceChildren(form.f);
        foot.replaceChildren(closeBtn(), form.go);
        return;
      }
      form = null;
      if ((logRows === null || read !== st.conflicts) && !loading) { read = st.conflicts; loadLog(); }           // another conflict: it is on the list
      const now = el('button', { class: 'btn btn-primary', type: 'button', html: svg('refresh') + (syncing ? _t('同步中…') : _t('立即同步')) });
      const off = el('button', { class: 'btn btn-ghost btn-danger', type: 'button', text: _t('中斷連線') });
      now.disabled = syncing || !!st.syncing;
      now.addEventListener('click', async () => {
        now.disabled = syncing = true; now.innerHTML = svg('refresh') + _t('同步中…');
        try {
          put(await api('/api/sync/client/now', { method: 'POST' }));
          syncing = false;
          paintPill();
          toast(st.online === false ? _t('連不到伺服器，修改會保留到恢復連線') : st.error ? st.error : _t('同步完成'), st.online === false || !!st.error);
          await loadLog();
        } catch (ex) { syncing = false; toast(ex.message, true); paint(); }
      });
      off.addEventListener('click', async () => {
        if (!confirm(_t('中斷和伺服器的連線？\n這台電腦上的資料會保留，之後可以重新連線。') + (st.pending ? _t("\n注意：還有 {0} 筆修改沒送出，重新連線後才會送出。", st.pending) : ''))) return;
        try { put(await api('/api/sync/client/disconnect', { method: 'POST' })); } catch (ex) { toast(ex.message, true); return; }
        paintPill(); paint();
      });
      const s = statusRows(), log = conflictList();
      if (s.parentNode === body) { while (s.nextSibling) s.nextSibling.remove(); body.append(log); } else body.replaceChildren(s, log);
      foot.replaceChildren(off, el('span', { class: 'spacer' }), closeBtn(), now);
    }
    panel.paint = paint;
    paint();
    refreshStatus();
  }

  document.addEventListener('DOMContentLoaded', () => {
    setTimeout(async () => { mountPill(); const m = await TT.me().catch(() => null); if (!m?.guest) watch(); }, 300);
  });
  window.TTSync = { openPanel, refresh: refreshStatus, pendingFile };
})();
