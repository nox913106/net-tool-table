/* =============================================================================
   IPMS — 日報 (Daily Progress Report) from the company Excel template
   TTDaily.open({ scope: 'card' | 'project' | 'cards', ids: [..] })
   One window: the range, then every part of the template, filled in from the
   system and editable; 產出 Excel downloads the template with it written in.
   ============================================================================= */
'use strict';

(() => {
  const { el, svg, api, toast } = TT;
  const SECTIONS = [['before', _t('事前準備/Before Ready')], ['live', _t('現場準備/Live Ready')], ['work', _t('工作/Work')],
    ['issue', _t('問題/Issue')], ['customer', _t('客戶/Customer')]];
  const HEADER = [['employer', _t('業主 Employer')], ['contractor', _t('承包商 Contractor')], ['subcontractor', _t('分包商 Subcontractor')],
    ['author', _t('作者 Author')], ['project_no', _t('專案編號 Project No.')], ['project_name', _t('專案名稱 Project Name')],
    ['date', _t('日期 Date'), 'date'], ['time', _t('時間 Time'), 'time'], ['location', _t('地點 Location')],
    ['pm', _t('專案經理 Project Manager')], ['ehs', _t('環安衛經理 EHS Manager')]];
  const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

  function open({ scope = 'card', ids = [], scopes = null } = {}) {
    if (window.TTProfile?.vuePages && window.TTVue?.has?.('daily') && TTVue.open('daily', { scope, ids, scopes }) !== false) return;        // made with Vue: ui/src/report/Daily.vue
    let S = null;                                   // what the server filled in; edited in place
    let range = { start: today(), end: today(), all: false };
    const body = el('div', { class: 'dr-body' }, el('p', { class: 'hint', text: _t('讀取中…') }));
    const fname = el('input', { class: 'input', 'aria-label': _t('檔名'), placeholder: _t('檔名（不含 .xlsx）') });
    const go = el('button', { class: 'btn btn-primary', type: 'button', disabled: true, html: svg('download') + _t('產出 Excel') });
    const cancel = el('button', { class: 'btn btn-ghost', type: 'button', text: _t('關閉視窗') });
    const wrap = el('div', { class: 'modal' },
      el('div', { class: 'modal-card dr-card', role: 'dialog', 'aria-modal': 'true', 'aria-label': _t('日報') },
        el('div', { class: 'modal-head' }, el('h3', { html: svg('file') + _t('日報 Daily Progress Report') })),
        el('div', { class: 'modal-body' }, body),
        el('div', { class: 'modal-foot' }, el('label', { class: 'dr-fname' }, el('span', { text: _t('檔名') }), fname, el('span', { class: 'hint', text: '.xlsx' })),
          el('span', { class: 'spacer' }), cancel, go)));
    const close = () => { wrap.remove(); document.removeEventListener('keydown', onKey, true); };
    const onKey = e => { if (e.key === 'Escape' && !e.target.closest?.('input,textarea,select')) { e.stopPropagation(); close(); } };
    document.addEventListener('keydown', onKey, true);
    cancel.addEventListener('click', close);
    document.body.append(wrap);

    // ---- the range
    const scopeSel = el('select', { class: 'select', 'aria-label': _t('範圍') },
      ...(scopes || [[scope, scope === 'project' ? _t('整個專案（含歸屬的卡片）') : scope === 'cards' ? _t('選取的 {0} 張卡片', ids.length) : _t('這張卡片')]])
        .map(([v, l]) => el('option', { value: v, text: l })));
    scopeSel.value = scope;
    const startIn = el('input', { class: 'input', type: 'date', value: range.start, 'aria-label': _t('開始日') });
    const endIn = el('input', { class: 'input', type: 'date', value: range.end, 'aria-label': _t('結束日') });
    const allDays = el('label', { class: 'dr-check' }, el('input', { type: 'checkbox' }), el('span', { text: _t('不限日期') }));
    const reload = el('button', { class: 'btn btn-sm', type: 'button', html: svg('refresh') + _t('重新帶入') });
    const rangeBar = el('div', { class: 'dr-range' }, el('span', { class: 'field-label', text: _t('範圍') }), scopeSel,
      el('span', { class: 'field-label', text: _t('期間') }), startIn, el('span', { text: '~' }), endIn, allDays, reload,
      el('span', { class: 'hint', text: _t('期間內的子任務、照片與工時會帶進日報；帶入後每一格都可以修改。') }));
    let last = 0;                                   // the reading that counts: an earlier one can be answered later
    const load = async () => {
      const mine = ++last;
      S = null;
      range = { start: startIn.value, end: endIn.value, all: allDays.querySelector('input').checked };
      const scopeNow = scopeSel.value;
      const idsNow = scopeNow === 'project' && scopes ? (scopes.find(s => s[0] === 'project')?.[2] || ids) : ids;
      body.replaceChildren(rangeBar, el('p', { class: 'hint', text: _t('讀取中…') }));
      go.disabled = true;
      try {
        const q = new URLSearchParams({ scope: scopeNow, ids: idsNow.join(','), start: range.all ? '' : range.start, end: range.all ? '' : range.end, ...TT.zoneBody() });
        const got = await api('/api/reports/daily/prefill?' + q);
        if (mine !== last) return;
        S = got;
        fname.value = `${S.header.date || today()}_${S.header.author || ''}_${S.header.project_name || ''}`.replace(/[\\/:*?"<>|]+/g, '_');
        paint();
        go.disabled = false;
      } catch (e) { if (mine === last) body.replaceChildren(rangeBar, el('p', { class: 'kb-readonly', text: e.message })); }
    };
    reload.addEventListener('click', load);
    allDays.querySelector('input').addEventListener('change', e => { startIn.disabled = endIn.disabled = e.target.checked; });

    // ---- small builders
    const input = (obj, key, attrs = {}) => {
      const i = el('input', { class: 'input input-sm', value: obj[key] ?? '', ...attrs });
      i.addEventListener('input', () => { obj[key] = i.value; });
      return i;
    };
    const block = (title, open_, ...kids) => el('details', { class: 'dr-block', open: open_ }, el('summary', { text: title }), ...kids);

    function rowsTable(list, cols, addLabel, blank) {
      const box = el('div', { class: 'dr-rows' });
      const paintRows = () => {
        box.replaceChildren(el('div', { class: 'dr-row dr-head', style: { '--cols': cols.map(c => c[2] || '1fr').join(' ') + ' 28px' } },
          ...cols.map(c => el('span', { text: c[1] })), el('span')),
        ...list.map((r, i) => {
          const x = el('button', { class: 'icon-btn', type: 'button', 'aria-label': _t('刪除這一列'), html: svg('x') });
          x.addEventListener('click', () => { list.splice(i, 1); paintRows(); });
          return el('div', { class: 'dr-row', style: { '--cols': cols.map(c => c[2] || '1fr').join(' ') + ' 28px' } },
            ...cols.map(([k, , , type]) => {
              if (type === 'check') {
                const cb = el('input', { type: 'checkbox', checked: !!r[k], 'aria-label': k });
                cb.addEventListener('change', () => { r[k] = cb.checked; });
                return el('span', { class: 'dr-cbcell' }, cb);
              }
              return input(r, k, type ? { type } : {});
            }), x);
        }));
        const add = el('button', { class: 'kb-link-btn', type: 'button', html: svg('plus') + addLabel });
        add.addEventListener('click', () => { list.push({ ...blank }); paintRows(); box.querySelector('.dr-row:last-of-type input')?.focus(); });
        box.append(add);
      };
      paintRows();
      return box;
    }

    function paint() {
      const h = S.header;
      const headerGrid = el('div', { class: 'dr-grid' }, ...HEADER.map(([k, label, type]) =>
        el('label', { class: 'field' }, el('span', { class: 'field-label', text: label }), input(h, k, type ? { type } : {}))));
      const risks = el('div', { class: 'dr-risks' }, ...S.risk_labels.map((label, i) => {
        const cb = el('input', { type: 'checkbox', checked: !!S.risks[i] });
        cb.addEventListener('change', () => { S.risks[i] = cb.checked; });
        return el('label', { class: 'dr-check' }, cb, el('span', { text: label }));
      }));
      const secCols = [['name', _t('名稱 Name'), 'minmax(0, 3fr)'], ['date', _t('日期'), '140px', 'date'], ['author', _t('作者'), '130px'], ['done', _t('完成'), '48px', 'check']];
      const sections = el('div', { class: 'dr-sections' }, ...SECTIONS.map(([k, label]) => {
        S.sections[k] = S.sections[k] || [];
        return el('div', { class: 'dr-sec' }, el('h4', {}, label, el('small', { class: 'hint', text: _t('（範本 5 列，超過會自動加列）') })),
          rowsTable(S.sections[k], secCols, _t('新增一列'), { name: '', date: h.date || '', author: h.author || '', done: false }));
      }));
      const p = S.progress;
      const progress = el('div', { class: 'dr-grid' },
        ...[['start_date', _t('開始日期'), 'date'], ['start_time', _t('開始時間'), 'time'], ['end_date', _t('結束日期'), 'date'], ['end_time', _t('結束時間'), 'time'],
          ['delayed', _t('延誤日'), 'date'], ['pct', _t('總完成度 (%)'), 'number']]
          .map(([k, label, type]) => el('label', { class: 'field' }, el('span', { class: 'field-label', text: label }), input(p, k, { type, ...(type === 'number' ? { min: '0', max: '100' } : {}) }))));
      const note = el('textarea', { class: 'textarea', rows: '4' });
      note.value = S.note || '';
      note.addEventListener('input', () => { S.note = note.value; });
      // photos
      const photoBox = el('div', { class: 'dr-photos' });
      const paintPhotos = () => photoBox.replaceChildren(...(S.photos.length ? S.photos.map((ph, i) => {
        const cb = el('input', { type: 'checkbox', checked: ph.include !== false, 'aria-label': _t('放進日報') });
        cb.addEventListener('change', () => { ph.include = cb.checked; tile.classList.toggle('off', !cb.checked); });
        const up = el('button', { class: 'icon-btn', type: 'button', 'aria-label': _t('往前'), text: '▲', disabled: i === 0 });
        up.addEventListener('click', () => { [S.photos[i - 1], S.photos[i]] = [S.photos[i], S.photos[i - 1]]; paintPhotos(); });
        const down = el('button', { class: 'icon-btn', type: 'button', 'aria-label': _t('往後'), text: '▼', disabled: i === S.photos.length - 1 });
        down.addEventListener('click', () => { [S.photos[i + 1], S.photos[i]] = [S.photos[i], S.photos[i + 1]]; paintPhotos(); });
        const tile = el('div', { class: 'dr-photo' + (ph.include === false ? ' off' : '') },
          el('img', { src: ph.url, alt: ph.caption || '', loading: 'lazy' }),
          el('div', { class: 'dr-photo-tools' }, el('label', { class: 'dr-check' }, cb, el('span', { text: _t('放進日報') })), up, down),
          input(ph, 'caption', { placeholder: _t('照片說明'), 'aria-label': _t('照片說明') }));
        return tile;
      }) : [el('p', { class: 'hint', text: _t('期間內這些卡片與留言沒有圖片。在卡片或留言貼上截圖後，按「重新帶入」。') })]));
      paintPhotos();
      // HSEQ
      const hs = S.hseq;
      const groups = [[6, 10], [12, 19], [21, 30], [32, 36]];
      const hseqTable = el('div', { class: 'dr-hseq' }, ...groups.map(([a, b], gi) => el('div', { class: 'dr-hgroup' },
        el('div', { class: 'dr-hrow dr-head' }, el('span', { text: hs.groups[gi] || '' }), el('span', { text: _t('日報當天') }), el('span', { text: _t('累計') }), el('span', { text: _t('備註') })),
        ...hs.labels.filter(x => x.row >= a && x.row <= b).map(x => {
          const v = hs.rows[String(x.row)] = (hs.rows[String(x.row)] || ['', '', '']);
          const cell = k => { const i = el('input', { class: 'input input-sm', value: v[k] ?? '' }); i.addEventListener('input', () => { v[k] = i.value; }); return i; };
          return el('div', { class: 'dr-hrow' }, el('span', { class: 'dr-hlabel', text: x.label }), cell(0), cell(1), cell(2));
        }))));
      const itp = input(hs, 'itp');
      const personCols = [['name', _t('名字'), '1.2fr'], ['title', _t('職稱'), '1.2fr'], ['start', _t('日期(起)'), '140px', 'date'], ['end', _t('日期(迄)'), '140px', 'date'],
        ['hours', _t('小時數'), '80px'], ['remarks', _t('備註'), '1fr']];
      body.replaceChildren(rangeBar,
        el('p', { class: 'hint dr-note', text: _t('照公司日報範本原樣輸出：系統有的資料都已帶入，沒有的留空，可以在這裡補或產出後在 Excel 補。業主、專案編號、地點、環安衛經理、風險勾選與職稱會記在這個專案，下次自動帶入。') }),
        block(_t('表頭'), true, headerGrid),
        block(_t('潛在之風險評估 Risk Assessment'), false, risks),
        block(_t('施工工項 Construction items'), true, sections),
        block(_t('現場進度與備註'), true, progress, el('label', { class: 'field' }, el('span', { class: 'field-label', text: _t('備註 Note') }), note)),
        block(_t('現場照片 Onsite Picture（{0} 張）', S.photos.length), true, el('p', { class: 'hint', text: _t('範本 3 張，超過會自動往下加。') }), photoBox),
        block('HSEQ', false, el('label', { class: 'field' }, el('span', { class: 'field-label', text: _t('7天ITP點預測') }), itp), hseqTable,
          el('h4', { text: _t('現場 IT/SCADA 團隊（工時紀錄帶入）') }), rowsTable(hs.team, personCols, _t('新增人員'), { name: '', title: '', start: h.date, end: h.date, hours: '', remarks: '' }),
          el('h4', { text: _t('其他包商 Other Contractors') }), rowsTable(hs.others, personCols, _t('新增包商'), { name: '', title: '', start: h.date, end: h.date, hours: '', remarks: '' })));
    }

    go.addEventListener('click', async () => {
      if (!S) return;
      go.disabled = true;
      const was = go.innerHTML;
      go.innerHTML = svg('refresh') + _t('產出中…');
      try {
        const payload = { key: S.key, header: S.header, risks: S.risks, sections: S.sections, progress: S.progress, note: S.note || '',
          photos: S.photos.filter(p => p.include !== false).map(p => ({ id: p.id, caption: p.caption || '' })),
          itp: S.hseq.itp, hseq_rows: S.hseq.rows, team: S.hseq.team, others: S.hseq.others, filename: fname.value.trim() };
        const res = await TT.ask('/api/reports/daily', { method: 'POST', headers: { 'X-Tool-Table': '1', 'X-Lang': TT_LANG, 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
        if (!res.ok) { let m = `HTTP ${res.status}`; try { m = (await res.json()).detail || m; } catch { /* */ } throw new Error(m); }
        const blob = await res.blob();
        const m = /filename\*=UTF-8''([^;]+)/i.exec(res.headers.get('Content-Disposition') || '');
        const name = m ? decodeURIComponent(m[1]) : 'daily.xlsx';
        const url = URL.createObjectURL(blob);
        const a = el('a', { href: url, download: name });
        document.body.append(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 30000);
        toast(_t('已產出日報：{0}', name));
      } catch (e) { toast(_t('產出失敗：') + e.message, true); }
      go.disabled = !S; go.innerHTML = was;
    });
    load();
  }

  // which cards use the template: those carrying one of its tags (on the card, or on the project it belongs to)
  let config = { available: false, tags: [] };
  const norm = t => String(t || '').trim().replace(/^[#＃]/, '').trim().toLowerCase();
  const ready = api('/api/reports/daily/config').then(c => { config = c || config; }).catch(() => {});
  function applies(task) {
    if (!task || !config.available) return false;
    const want = new Set((config.tags || []).map(norm).filter(Boolean));
    if (!want.size) return true;
    const has = t => (t?.tags || []).some(x => want.has(norm(x)));
    if (has(task)) return true;
    const pj = task.project_id && window.TTBoard ? TTBoard.find(task.project_id) : null;
    return has(pj);
  }
  const tagText = () => (config.tags || []).map(t => '#' + t).join(_t('、'));

  window.TTDaily = { open, applies, ready, tagText };
})();
