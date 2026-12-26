/* IPMS — 教學影片（#/tutorials、#/tutorials/<id>）
   影片由管理員在後台「教學影片」上傳，存在伺服器。單機版第一次播放時從伺服器下載一次，之後離線也能看。
   字幕預設不顯示，在播放器的字幕按鈕打開；選擇會記住。 */
(() => {
  const { el, svg, api, store } = TT;
  let data = { items: [], manage: false, linked: true, offline: false };

  const time = s => (s || s === 0 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : '');
  const fold = s => (s || '').normalize('NFKC').toLowerCase();

  const fetchList = async () => (data = await api('/api/tutorials'));
  async function load() {
    try { await fetchList(); } catch { /* the menu just stays without it */ }
    return data;
  }

  async function render(view, want) {
    // the page made with Vue (ui/src/pages/Tutorials.vue), unless an administrator switched back; below: the page before it
    if (window.TTVue && TTProfile.vuePages && TTVue.show(view, 'tutorials', { want, fetchList }) !== false) return;
    const stage = el('div', { class: 'tut-stage' });
    const list = el('ol', { class: 'tut-list' });
    const q = el('input', { class: 'input', type: 'search', placeholder: _t('搜尋影片…'), 'aria-label': _t('搜尋影片') });
    const none = el('p', { class: 'hint', hidden: true, text: _t('找不到符合的影片。') });
    const note = el('p', { class: 'hint tut-note', hidden: true });
    const wrap = el('div', { class: 'tut-wrap' }, stage, el('div', { class: 'tut-side' }, q, none, list));
    const manage = el('a', { class: 'btn', href: '/admin#tutorials', html: svg('settings') + _t('管理影片'), hidden: true });
    view.replaceChildren(el('div', { class: 'page-head' }, el('div', { class: 'page-title-row' },
      el('span', { class: 'page-icon', html: svg('play') }),
      el('div', { class: 'page-title-text' }, el('h1', { class: 'page-title', text: _t('教學影片') }),
        el('p', { class: 'page-desc', text: _t('每個功能一支短片。要看步驟說明，請打開播放器的字幕。') })), manage)), note, wrap);
    try { await fetchList(); } catch (e) { wrap.replaceChildren(el('p', { class: 'hint', text: e.message })); return; }
    if (!wrap.isConnected) return;
    manage.hidden = !data.manage;
    if (data.offline) { note.hidden = false; note.textContent = _t('目前連不到伺服器：已下載過的影片仍可以看。'); }
    const items = data.items;
    if (!items.length) {
      wrap.replaceChildren(el('p', { class: 'hint', text: !data.linked ? _t('連線到伺服器後，這裡會顯示伺服器的教學影片。')
        : data.manage ? _t('還沒有影片：請到後台「教學影片」上傳。') : _t('還沒有教學影片。') }));
      return;
    }
    let cur = null;
    const rows = items.map((it, i) => {
      const b = el('button', { type: 'button', class: 'tut-item' }, el('span', { class: 'tut-no', text: String(i + 1).padStart(2, '0') }),
        el('span', { class: 'tut-name', text: it.title }), el('span', { class: 'tut-time', text: time(it.seconds) }));
      b.addEventListener('click', () => show(i, true));
      const li = el('li', {}, b);
      li._text = fold(it.title + ' ' + (it.desc || ''));
      list.append(li);
      return { li, b };
    });
    q.addEventListener('input', () => {
      const words = fold(q.value).trim().split(/\s+/).filter(Boolean);
      rows.forEach(r => { r.li.hidden = !words.every(w => r.li._text.includes(w)); });
      none.hidden = rows.some(r => !r.li.hidden);
    });

    function show(i, play) {
      const it = items[i];
      cur = it.id;
      rows.forEach((r, n) => { r.b.classList.toggle('on', n === i); if (n === i) r.b.setAttribute('aria-current', 'true'); else r.b.removeAttribute('aria-current'); });
      history.replaceState(null, '', '#/tutorials/' + it.id);
      const box = el('div', { class: 'tut-video' });
      const go = (n, icon, label) => {
        const b = el('button', { type: 'button', class: 'btn', disabled: !items[n], html: svg(icon) + label });
        b.addEventListener('click', () => show(n, true));
        return b;
      };
      const dl = el('span', { class: 'tut-dl' });
      stage.replaceChildren(box, el('h2', { class: 'tut-title', text: it.title }),
        ...(it.desc ? [el('p', { class: 'tut-desc', text: it.desc })] : []),
        el('div', { class: 'tut-actions' }, go(i - 1, 'chevron-left', _t('上一支')), go(i + 1, 'chevron-right', _t('下一支')), dl));
      if (play && matchMedia('(max-width: 1000px)').matches) stage.scrollIntoView({ behavior: 'smooth', block: 'start' });
      const file = (kind, label) => el('a', { class: 'btn btn-ghost', href: `/api/tutorials/${it.id}/${kind}?download=1`, download: '', html: svg('download') + label });
      const ready = start => {
        box.replaceChildren(player(it, start));
        dl.replaceChildren(file('video', _t('下載影片')), ...(it.srt ? [file('srt', _t('下載字幕檔'))] : []));
      };
      if (it.here) ready(play);
      else if (play) fetchFirst(it, box, ready);
      else offer(it, box, ready, _t('播放（先從伺服器下載，{0} MB）', (it.size / 1048576).toFixed(1)));
    }

    function player(it, start) {
      const v = el('video', { controls: true, playsinline: true, preload: 'metadata', src: `/api/tutorials/${it.id}/video?v=${it.rev}`, 'aria-label': it.title });
      if (it.vtt) {
        v.append(el('track', { kind: 'subtitles', srclang: 'zh-Hant', label: _t('中文字幕'), src: `/api/tutorials/${it.id}/vtt?v=${it.rev}` }));
        const t = v.textTracks[0];
        t.mode = store.get('tut-cc', false) ? 'showing' : 'disabled';
        v.textTracks.addEventListener('change', () => { if (v.isConnected) store.set('tut-cc', t.mode === 'showing'); });
      }
      v.addEventListener('error', () => { if (v.isConnected) v.replaceWith(el('p', { class: 'tut-msg', text: _t('無法播放這支影片，請重新整理頁面再試一次。') })); });
      if (start) { v.autoplay = true; v.addEventListener('canplay', () => v.play().catch(() => {}), { once: true }); }
      return v;
    }

    /** A standalone copy: the video is on the server; one download, then it plays from here. */
    function offer(it, box, ready, label, why) {
      const b = el('button', { type: 'button', class: 'btn btn-primary', html: svg('play') + label });
      b.addEventListener('click', () => fetchFirst(it, box, ready));
      box.replaceChildren(el('div', { class: 'tut-msg' }, why ? el('p', { text: why }) : null, b));
    }

    async function fetchFirst(it, box, ready) {
      const bar = el('progress', { max: it.size, value: 0 });
      const text = el('p', { text: _t('正在從伺服器下載…') });
      box.replaceChildren(el('div', { class: 'tut-msg' }, text, bar));
      try {
        let s = await api(`/api/tutorials/${it.id}/fetch`, { method: 'POST' });
        while (s.state === 'active') {
          await new Promise(r => setTimeout(r, 400));
          if (!box.isConnected) return;
          s = await api(`/api/tutorials/${it.id}/state`);
          bar.value = s.done || 0;
          text.textContent = _t('正在從伺服器下載… {0}%', Math.floor(100 * (s.done || 0) / it.size));
        }
        if (s.state !== 'done') throw new Error(s.error || _t('下載失敗'));
        it.here = true;
        if (box.isConnected && cur === it.id) ready(true);
      } catch (e) {
        if (box.isConnected) offer(it, box, ready, _t('重試'), _t('下載沒有完成：{0}', e.message));
      }
    }

    show(Math.max(0, items.findIndex(x => x.id === want)), false);
    if (!items.some(x => x.id === want)) history.replaceState(null, '', '#/tutorials');
  }

  window.TTTutorials = { load, render, get on() { return data.items.length > 0 || data.manage; } };
})();
