/* =============================================================================
   IPMS — 每週回顧 (#/weekly)
   One week per person or per project: what to talk about, 本週異動, 本週新建, 下週預計. Made for going through it
   together in a meeting (next person, conclusions kept as comments), and for the weekly mail: the same
   lists as text to paste into the mail program, and as Excel. The lists are worked out by the server (app/weekly.py).
   ============================================================================= */
(() => {
  const { el, api, svg, toast, esc } = TT;
  const NARROW = matchMedia('(max-width: 860px)');
  // kept while the app is open: coming back to the page shows the same week and person
  const S = { week: null /* chosen with the arrows; null: the server's default */, by: TT.store.get('weekly-by', 'people') === 'projects' ? 'projects' : 'people', cur: undefined, dept: '', hot: false, meet: false, open: null, folds: new Set() /* unfolded */, data: null };
  const zone = () => { let n = ''; try { n = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch { /* old browser */ } return { tz: new Date().getTimezoneOffset(), tz_name: n }; };
  const md = d => `${+d.slice(5, 7)}/${+d.slice(8, 10)}`;
  const range = (a, b) => `${md(a)} – ${md(b)}`;
  const shift = (d, n) => { const [y, m, x] = d.split('-').map(Number); return new Date(Date.UTC(y, m - 1, x + n)).toISOString().slice(0, 10); };
  const COLOR = { blocked: '#d97706' };
  const color = s => COLOR[s] || (TTBoard.STATUSES || []).find(x => x.key === s)?.color || '#64748b';
  const gid = g => String(g.id ?? 'none');

  // ------------------------------------------------------------------ short lists: the page and the mail fold the same way
  const FOLD = 3;                                      // so many alike become one line
  const did = i => i.added ? i.changes.slice(1) : i.changes;      // the first one is 本週新增的子任務: 「新」 says it already
  /** 本週異動: the finished (canceled) items of one card are one line → [key | { id, keys, status, card, project }], by project, open items first */
  function foldDone(d, keys, keep = () => false /* these stay rows */) {
    const items = d.items, by = new Map(), out = new Map();
    const shut = k => (items[k].status === 'complete' || items[k].status === 'canceled') && !items[k].hot.length && !keep(items[k]) ? items[k].card + ':' + items[k].status : null;
    keys.forEach(k => { const f = shut(k); if (f) by.set(f, [...(by.get(f) || []), k]); });
    keys.forEach(k => {
      const i = items[k], f = shut(k), p = out.get(i.project) || out.set(i.project, { rows: [], folds: [] }).get(i.project);
      const all = f && by.get(f);
      if (!all || all.length < FOLD) p.rows.push(k);
      else if (all[0] === k) p.folds.push({ id: 'changed:' + f, keys: all, status: i.status, card: i.card_title, project: i.project });
    });
    return [...out.values()].flatMap(p => [...p.rows, ...p.folds]);
  }
  /** 下週預計: one line per card: many items of one card are { id, keys, why: 'card' }, one alone is its own row (its key). Cards with only
   *  one item that runs on (span, carry) are one line each when there are more than FOLD of them, below the others.
   *  `above`: keys the reader has seen already: 延續 does not list them again, nor what is counted in a new card there.
   *  Late or blocked ones not seen above stay rows. → { list, again: how many are not listed again } */
  function foldNext(d, keys, above) {
    const items = d.items, card = k => 't' + items[k].card, alone = k => items[k].hot.length > 0 && !above.has(k);
    const again = keys.filter(k => items[k].next === 'carry' && (above.has(k) || (above.has(card(k)) && items[card(k)].new && !alone(k))));
    const rest = keys.filter(k => !again.includes(k)), by = new Map();
    rest.forEach(k => { if (!alone(k)) by.set(card(k), [...(by.get(card(k)) || []), k]); });
    const list = [], on = { span: [], carry: [] };
    for (const k of rest) {
      const all = alone(k) ? [k] : by.get(card(k));
      if (all.length > 1) { if (all[0] === k) list.push({ id: 'next:' + card(k), keys: all, why: 'card', card: items[k].card_title, project: items[k].project }); }
      else if (!alone(k) && on[items[k].next]) on[items[k].next].push(k); else list.push(k);
    }
    for (const why of ['span', 'carry']) list.push(...(on[why].length > FOLD ? [{ id: 'next:' + why, keys: on[why], why }] : on[why]));
    return { list, again: again.length };
  }
  /** 規劃中 and 暫緩 (why: 'plan', 'hold'): always one line */
  const planSub = () => _t('狀態是「規劃中」的項目；不算進新建與下週');
  const holdSub = () => _t('這週新建或排在下週、但先暫緩的項目');
  const foldPlan = (keys, why = 'plan') => keys.length > 1 ? [{ id: why, keys, why }] : keys;
  const foldTitle = f => f.why === 'card' ? f.card : f.why === 'plan' ? _t('規劃中 {0} 項', f.keys.length) : f.why === 'hold' ? _t('暫緩 {0} 項', f.keys.length)
    : f.why === 'span' ? _t('排程跨過下週 {0} 項', f.keys.length) : f.why === 'carry' ? _t('延續 {0} 項', f.keys.length)
    : f.status === 'canceled' ? _t('取消 {0} 項', f.keys.length) : _t('完成 {0} 項', f.keys.length);
  /** The small text under it: the project, and the card when the title does not say it */
  const foldPlace = (d, f, people) => [people && f.project && d.items[f.keys[0]].project_title !== f.card ? d.items[f.keys[0]].project_title : '', f.why ? '' : f.card].filter(Boolean).join(' › ');
  /** What is in it: of a card next week how many start, are due …; the themes (first level below the card) with their counts; else the titles */
  function gist(d, f) {
    const list = f.keys.map(k => d.items[k]), n = new Map(), sep = _t('、');
    if (f.why === 'card') {
      const own = list.find(i => i.sub == null), many = why => list.filter(i => i.sub != null && i.next === why).length;
      const text = [['start', _t('下週開始 {0} 項', many('start'))], ['due', _t('下週到期 {0} 項', many('due'))], ['span', _t('排程跨過下週 {0} 項', many('span'))], ['carry', _t('延續 {0} 項', many('carry'))]]
        .filter(([why]) => many(why)).map(([, t]) => t).join(sep);
      return own ? _t('{0}；子任務：{1}', own.next_text, text) : text;
    }
    if (!f.why && list.some(i => i.theme)) {
      list.forEach(i => n.set(i.theme || _t('其他'), (n.get(i.theme || _t('其他')) || 0) + 1));
      return [...n].map(([t, c]) => n.size > 1 ? `${t} ${c}` : t).join(sep);
    }
    return list.slice(0, 5).map(i => i.title).join(sep) + (list.length > 5 ? ' ' + _t('等 {0} 項', list.length) : '');
  }
  /** Unfolded: [[theme, keys], …]; '' (no heading): the card itself, or all of them when there are no themes. null: not of one card, so each tells where it belongs. */
  function foldParts(d, f) {
    if (f.why && f.why !== 'card') return [[null, f.keys]];
    const own = k => f.why && d.items[k].sub == null, first = f.keys.filter(own), rest = f.keys.filter(k => !own(k));
    if (!rest.some(k => d.items[k].theme)) return [['', [...first, ...rest]]];                      // nothing to tell apart
    const theme = k => d.items[k].theme || _t('其他');
    return [...(first.length ? [['', first]] : []), ...[...new Set(rest.map(theme))].map(t => [t, rest.filter(k => theme(k) === t)])];
  }

  // what has been discussed: of one week, in my profile
  const seenOf = () => { const v = TT.store.get('weekly-seen', null); return v && v.week === S.data?.week.from ? v.keys : []; };
  const markSeen = k => TT.store.set('weekly-seen', { week: S.data.week.from, keys: [...new Set([...seenOf(), k])] });

  async function fetchFile(url, body, fallback) {
    const res = await TT.ask(url, { method: 'POST', headers: { 'X-Tool-Table': '1', 'X-Lang': TT_LANG, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    if (!res.ok) { let m = `HTTP ${res.status}`; try { m = (await res.json()).detail || m; } catch { /* not json */ } throw new Error(m); }
    const m = /filename\*=UTF-8''([^;]+)/i.exec(res.headers.get('Content-Disposition') || '');
    return { blob: await res.blob(), name: m ? decodeURIComponent(m[1]) : fallback };
  }
  function saveFile(blob, name) {
    const href = URL.createObjectURL(blob);
    const a = el('a', { href, download: name });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(href), 10000);
  }
  const excelBody = (d, g, all, by) => ({ week: d.week.from, ...zone(), by: by === 'projects' ? 'project' : 'person', id: g?.id ?? null, all });
  const excel = (d, g, all, by) => fetchFile('/api/weekly/export.xlsx', excelBody(d, g, all, by), 'weekly.xlsx')
    .then(x => saveFile(x.blob, x.name)).then(() => toast(_t('已下載 Excel'))).catch(e => toast(e.message, true));

  /** A dialog: Esc and a click outside close it, the focus goes back where it was. */
  function dialog(cls, title, icon, body, foot) {
    const back = document.activeElement, id = 'wk-dlg-' + Math.random().toString(36).slice(2, 8);
    const wrap = el('div', { class: 'modal wk-modal' }, el('div', { class: `modal-card ${cls}`, role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': id },
      el('div', { class: 'modal-head' }, el('h3', { id, html: svg(icon) + `<span>${esc(title)}</span>` })),
      el('div', { class: 'modal-body' }, ...body), el('div', { class: 'modal-foot' }, ...foot)));
    const close = () => { wrap.remove(); document.removeEventListener('keydown', onKey, true); if (back?.isConnected) back.focus({ preventScroll: true }); };
    const onKey = e => { if (e.key === 'Escape' && TT.topModal() === wrap && !document.querySelector('.wk-to-pop:not([hidden])')) { e.preventDefault(); e.stopPropagation(); close(); } };
    document.addEventListener('keydown', onKey, true);
    let down = null;                                   // a selection dragged out of the dialog does not close it
    wrap.addEventListener('mousedown', e => { down = e.target; });
    wrap.addEventListener('click', e => { if (e.target === wrap && down === wrap) close(); });
    document.body.append(wrap);
    return close;
  }

  function askExcel(g) {
    const d = S.data, by = S.by, list = d[by];
    if (list.length < 2) { excel(d, g, false, by); return; }
    const one = el('button', { class: 'btn btn-primary', type: 'button', html: svg('download') + esc(_t('只有{0}', g.name)) });
    const every = el('button', { class: 'btn', type: 'button', html: svg('download') + esc(S.by === 'people' ? _t('全部 {0} 人', list.length) : _t('全部 {0} 個專案', list.length)) });
    const no = el('button', { class: 'btn btn-ghost', type: 'button', text: _t('取消') });
    const close = dialog('wk-ask', _t('下載 Excel'), 'download', [el('p', { class: 'wk-p', text: _t('第一頁是這一週的異動、新建、下週預計、規劃中與暫緩，第二頁是同樣項目的工作報告。') })], [no, every, one]);
    one.addEventListener('click', () => { close(); excel(d, g, false, by); });
    every.addEventListener('click', () => { close(); excel(d, null, true, by); });
    no.addEventListener('click', close);
    one.focus({ preventScroll: true });
  }

  // ------------------------------------------------------------------ the mail (inline styles only: Outlook drops style sheets)
  const F = "font-family:'Microsoft JhengHei','Segoe UI',sans-serif;";
  const TD = F + 'font-size:13px;line-height:1.5;color:#1c231f;padding:6px 9px;border-bottom:1px solid #cfd6d0;vertical-align:top;';
  const TH = F + 'font-size:13px;font-weight:bold;color:#ffffff;background:#2c4c3f;padding:6px 9px;text-align:left;';
  const BADGE = { complete: ['#d5f0df', '#14532d'], ongoing: ['#dbeafe', '#1e3a8a'], pending: ['#fdf0c4', '#6b4a00'], blocked: ['#fbe0c8', '#7a3b00'], onhold: ['#eadcf5', '#4b2670'],
    new: ['#e9ecea', '#33403a'], overdue: ['#fbdad7', '#8f1d14'], recurring: ['#ccfbf1', '#115e59'], canceled: ['#e9ecea', '#5f6b64'] };
  const badge = i => { const [b, c] = BADGE[i.status] || BADGE.new; return `<span style="background:${b};color:${c};font-weight:bold;padding:1px 6px;white-space:nowrap">${esc(i.status_text)}</span>`; };
  const mute = t => `<span style="color:#5f6b64;font-size:12px">${t}</span>`;
  const red = t => `<span style="color:#b42318;font-weight:bold">${t}</span>`;
  const P = (t, x = '') => `<p style="${F}font-size:14px;line-height:1.6;color:#1c231f;margin:0 0 10px;${x}">${t}</p>`;
  const H = t => P(`<b>${t}</b>`, 'font-size:16px;margin:22px 0 6px;');

  function mailHtml(d, g, { hi, note, notes }) {
    const w = d.week, items = keys => keys.map(k => d.items[k]);
    const pctOf = id => d.projects.find(p => p.id === id)?.pct;
    const name = i => {
      const small = [i.trail && esc(i.trail), i.lead !== g.id && g.id != null && esc(_tc('role', '協作'))].filter(Boolean).join('　');
      const links = i.links.map(l => `<a href="${esc(l.url)}" style="color:#1d4ed8">${esc(l.key)}</a>`).join('　');
      return `<b style="font-weight:normal">${esc(i.title)}</b>` + (i.added ? '　' + mute(esc(_t('新'))) : '') + (small ? '<br>' + mute(small) : '') + (links ? '<br>' + links : '')
        + (notes && i.note ? '<br>' + mute(esc(i.note.body)) : '');
    };
    const table = (heads, width, list, cells) => {
      const many = list.some(i => i.project), wide = heads.length;
      let last;
      const rows = list.map(i => {
        let head = '';
        if (many && i.project !== last) {
          const pct = i.project ? pctOf(i.project) : null;
          head = `<tr><td colspan="4" style="${TD}background:#e6ebe5;font-weight:bold">${esc(i.project ? i.project_title : _t('一般工作'))}${pct != null ? `　<span style="font-weight:normal;color:#5f6b64">${esc(_t('完成 {0}%', pct))}</span>` : ''}</td></tr>`;
          last = i.project;
        }
        if (i.why === 'card' && i.project && i.card === i.project_title) return head + `<tr><td colspan="${wide}" style="${TD}">${esc(gist(d, i))}</td></tr>`;    // the line above is its name
        if (i.keys) return head + `<tr><td colspan="${wide}" style="${TD}"><b>${esc(foldTitle(i))}</b>${!i.why && i.card !== i.project_title ? '　' + esc(i.card) : ''}<br>${mute(esc(gist(d, i)))}</td></tr>`;
        return head + `<tr>${cells(i).map(v => `<td style="${TD}">${v}</td>`).join('')}</tr>`;
      }).join('');
      return `<table cellpadding="0" cellspacing="0" border="0" width="100%" style="border-collapse:collapse;width:100%"><tr>${heads.map((h, n) => `<td width="${width[n]}" style="${TH}">${esc(h)}</td>`).join('')}</tr>${rows}</table>`;
    };
    const when = (i, t) => i.late ? red(esc(t)) : esc(t);
    const lines = list => list.map(x => x.keys ? { ...x, project_title: d.items[x.keys[0]].project_title } : d.items[x]);
    const names = f => P(`<b>${esc(foldTitle(f))}</b>${esc(_tc('sep', '：'))}${esc(f.keys.map(k => d.items[k].title).join(_t('、')))}`, 'font-size:13px;margin:8px 0 0;');
    const chg = items(g.changed), fresh = items(g.new), next = items(g.next);
    const late = items(g.hot).filter(i => i.late);
    const B = n => `<b>${n}</b>`;
    let out = hi ? P(esc(_t('Hi {0}，', hi))) : '';
    out += P(_t('W{0}（{1}）異動 {2} 項，完成 {3} 項，新建 {4} 項；W{5} 預計 {6} 項。', w.no, range(w.from, w.to), B(chg.length), B(g.done), B(fresh.length), w.next_no, B(next.length))
      + (late.length ? ' ' + red(esc(_t('{0} 項過期未結案', late.length))) + esc(_tc('sep', '：')) + late.map(i => esc(i.title)).join(esc(_t('、'))) + esc(_t('。')) : ''));
    if (chg.length) out += H(esc(_t('本週異動'))) + table([_tc('col', '項目'), _t('本週異動'), _t('目前狀態'), _t('到期')], ['42%', '30%', '14%', '14%'],
      lines(foldDone(d, g.changed, i => notes && i.note)),
      i => [name(i), did(i).map(esc).join('<br>'), badge(i), when(i, i.due_text)]);
    if (fresh.length) out += H(esc(_t('本週新建'))) + table([_tc('col', '項目'), _tc('col', '建立'), _t('目前狀態'), _t('到期')], ['42%', '30%', '14%', '14%'], fresh,
      i => [name({ ...i, added: false }) + (i.subs ? '　' + mute(esc(subsText(i))) : ''), esc(madeText(i)), badge(i), when(i, i.due_text)]);
    const plan = foldNext(d, g.next, new Set([...g.changed, ...g.new].filter(k => !d.items[k].hot.length))), runs = f => f.why && f.why !== 'card';
    const soon = lines(plan.list.filter(x => !runs(x)));
    if (next.length) out += H(esc(_t('下週預計（{0}）', range(w.next_from, w.next_to))));
    if (soon.length) out += table([_tc('col', '項目'), _t('原因'), _t('目前狀態'), _t('預計日期')], ['42%', '20%', '14%', '24%'], soon,
      i => [name({ ...i, note: null, added: false }), [i.next_text, i.stuck].filter(Boolean).map(esc).join('<br>'), badge(i), when(i, i.span)]);
    out += plan.list.filter(runs).map(names).join('');
    if (plan.again) out += P(mute(esc(_t('另有 {0} 項延續，上面已列出。', plan.again))), 'margin:8px 0 0;');
    if (g.plan.length) out += H(esc(_t('規劃中'))) + P(mute(esc(planSub())), 'margin:0;') + names({ keys: g.plan, why: 'plan' });
    if (g.hold.length) out += H(esc(_tc('status', '暫緩'))) + P(mute(esc(holdSub())), 'margin:0;') + names({ keys: g.hold, why: 'hold' });
    if (note.trim()) out += H(esc(_t('補充說明'))) + P(esc(note.trim()).replace(/\n/g, '<br>'));
    return out + P(mute(esc(_t('完整清單請見附件 Excel。'))), 'margin-top:18px;');
  }
  /** What a row under 新建, 規劃中 and 暫緩 says: 規劃中 what was changed in the week, if anything was; else who made it when */
  const madeOf = i => [...(i.plan && did(i).length ? did(i) : [madeText(i)]), ...(i.subs ? [subsText(i)] : [])];
  const subsText = i => (i.is_project ? _t('專案，') : '') + (i.subs_done ? _t('含 {0} 項子任務，完成 {1} 項', i.subs, i.subs_done) : _t('含 {0} 項子任務', i.subs));
  const madeText = i => i.created.on + (i.created.by && i.created.by_id !== i.lead ? (TT_LANG === 'en' ? ` (${i.created.by})` : `（${i.created.by}）`) : '');

  /** One of "名字 <b@y>" / "b@y" → { name, email }; null when there is no address in it */
  const MAIL = /^[^\s@<>",;:()[\]\\]+@[^\s@<>",;:()[\]\\]+\.[^\s@<>",;:()[\]\\.]+$/;
  const person = v => {
    const m = /^([^<>]*)<([^<>]+)>$/.exec(v.trim()), email = (m ? m[2] : v).trim();
    return MAIL.test(email) ? { name: m ? m[1].replace(/["\\]/g, '').trim() : '', email } : null;
  };
  const SPLIT = /[;,；，、\n\r\t]+/;

  /** Recipients like in Outlook: typing searches the address book (accounts here, AD / Entra), a choice or a typed
   *  address becomes a bubble with ✕. value(): the people; flush(): what is still typed (text left over = not an address). */
  function mailBox(id, text) {
    let list = [], found = [], at = 0, moved = false, timer = null, seq = 0;
    const input = el('input', { id, type: 'text', autocomplete: 'off', spellcheck: 'false', role: 'combobox', 'aria-expanded': 'false', 'aria-autocomplete': 'list' });
    const box = el('div', { class: 'input wk-to' }, input);
    const pop = el('div', { class: 'mention-pop wk-to-pop', role: 'listbox', hidden: true });
    const hide = () => { pop.hidden = true; found = []; seq++; clearTimeout(timer); input.setAttribute('aria-expanded', 'false'); };
    const has = mail => list.some(x => x.email.toLowerCase() === mail.toLowerCase());
    const paint = () => {
      box.querySelectorAll('.wk-to-chip').forEach(x => x.remove());
      list.forEach(p => {
        const x = el('button', { class: 'wk-to-x', type: 'button', tabindex: '-1', 'aria-label': _t('移除 {0}', p.name || p.email), text: '✕' });
        x.addEventListener('click', () => { list = list.filter(o => o !== p); paint(); input.focus(); });
        input.before(el('span', { class: 'wk-to-chip', title: p.email }, el('span', { class: 'wk-to-name', text: p.name || p.email }), x));
      });
      input.placeholder = list.length ? '' : _t('輸入姓名或信箱搜尋');
    };
    const add = p => {
      if (has(p.email)) return;
      list.push(p); paint();
      if (!p.name) api('/api/weekly/mailbook?q=' + encodeURIComponent(p.email)).then(r => {        // a typed address: show whose it is
        const hit = (r || []).find(x => x.email.toLowerCase() === p.email.toLowerCase());
        if (hit && hit.name !== hit.email && list.includes(p)) { p.name = hit.name; paint(); }
      }).catch(() => {});
    };
    const flush = () => {                                   // every whole address typed becomes a bubble; the rest stays to be corrected
      const rest = [];
      input.value.split(SPLIT).map(x => x.trim()).filter(Boolean).forEach(v => { const p = person(v); if (p) add(p); else rest.push(v); });
      input.value = rest.join('; ');
      return rest;
    };
    const place = () => {
      const r = box.getBoundingClientRect(), w = Math.min(Math.max(r.width, 340), innerWidth - 16);
      pop.style.width = `${w}px`;
      pop.style.left = `${Math.max(8, Math.min(r.left, innerWidth - w - 8))}px`;
      pop.style.top = `${r.bottom + 4}px`;
    };
    const show = () => {
      pop.replaceChildren(...found.map((p, i) => {
        const row = el('div', { class: 'mention-item' + (i === at ? ' active' : ''), role: 'option', 'aria-selected': String(i === at) },
          TT.avatar({ username: p.email, display_name: p.name }, 24),
          el('span', { class: 'mention-text' }, el('strong', { text: p.name }), el('small', { text: p.email + (p.department ? ` · ${p.department}` : '') })),
          p.kind === 'group' ? el('em', { class: 'mention-rel', text: _t('群組') }) : p.kind === 'contact' ? el('em', { class: 'mention-rel', text: _t('聯絡人') }) : null);
        row.addEventListener('mousedown', e => { e.preventDefault(); pick(i); });
        return row;
      }));
      pop.hidden = !found.length;
      input.setAttribute('aria-expanded', String(!!found.length));
      if (found.length) place();
    };
    const pick = i => { const p = found[i]; input.value = ''; hide(); add({ name: p.name === p.email ? '' : p.name, email: p.email }); input.focus(); };
    input.addEventListener('input', e => {
      if (e.isComposing) return;
      if (SPLIT.test(input.value)) flush();
      const q = input.value.trim(), low = q.toLowerCase();
      clearTimeout(timer); seq++;                                                       // an answer still on its way is for older text
      if (!q) { hide(); return; }
      found = found.filter(p => `${p.name}\n${p.email}`.toLowerCase().includes(low)); at = 0; moved = false; show();
      timer = setTimeout(async () => {
        const my = ++seq;
        try {
          const r = await api('/api/weekly/mailbook?q=' + encodeURIComponent(q));
          if (my !== seq || document.activeElement !== input) return;
          found = (r || []).filter(p => !has(p.email)); at = 0; moved = false; show();
        } catch { hide(); }
      }, 180);
    });
    input.addEventListener('compositionend', () => input.dispatchEvent(new Event('input')));
    input.addEventListener('keydown', e => {
      if (e.isComposing || e.keyCode === 229) return;                                   // the IME's keys stay the IME's
      if (!pop.hidden && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) { e.preventDefault(); moved = true; at = (at + (e.key === 'ArrowDown' ? 1 : found.length - 1)) % found.length; show(); pop.children[at].scrollIntoView({ block: 'nearest' }); }
      else if (!pop.hidden && e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); hide(); }
      else if ((e.key === 'Enter' || (e.key === 'Tab' && !e.shiftKey)) && input.value.trim()) {
        // the highlighted row wins when it was chosen with the arrows, or the text is only the start of its address
        const typed = input.value.trim().toLowerCase(), hit = !pop.hidden && found[at];
        if (hit && (moved || (hit.email.length > typed.length && hit.email.toLowerCase().startsWith(typed)))) { e.preventDefault(); pick(at); }
        else if (person(input.value)) { hide(); flush(); if (e.key === 'Enter') e.preventDefault(); }
        else if (!pop.hidden) { e.preventDefault(); pick(at); }
        else if (e.key === 'Enter') e.preventDefault();
      } else if (e.key === ' ' && person(input.value)) { e.preventDefault(); hide(); flush(); }
      else if (e.key === 'Backspace' && !input.value && list.length) { e.preventDefault(); list.pop(); paint(); }
    });
    input.addEventListener('blur', () => { TTBoard.afterPress(flush); setTimeout(() => { if (document.activeElement !== input) hide(); }, 120); });
    box.addEventListener('mousedown', e => { if (e.target === box) { e.preventDefault(); input.focus(); } });
    document.body.append(pop);
    let shown = false;                                                                  // the list goes when the dialog does
    const gone = new MutationObserver(() => { if (box.isConnected) shown = true; else if (shown) { pop.remove(); gone.disconnect(); } });
    gone.observe(document.body, { childList: true, subtree: true });
    text.split(SPLIT).map(person).filter(Boolean).forEach(add);
    paint();
    return { box, input, add, has, flush, value: () => list, text: () => list.map(p => p.name ? `${p.name.replace(new RegExp(SPLIT, 'g'), ' ')} <${p.email}>` : p.email).join('; ') };
  }

  /** A finished mail as an .eml file: X-Unsent makes Outlook open it as a new mail to edit and send, from the person's own
   *  account (no From line). Every part is plain ASCII (base64), as some mail programs misread anything else. */
  async function mailFile({ to, cc, subject, html, file }) {
    const b64 = bytes => { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(s); };
    const utf8 = t => new TextEncoder().encode(t), lines = t => t.replace(/.{76}(?=.)/g, '$&\r\n');
    const word = t => {                                     // a header text: ASCII as it is, else encoded words of whole characters
      t = t.replace(/[\x00-\x1f\x7f]+/g, ' ').trim();
      if (/^[\x20-\x7e]*$/.test(t) && !t.includes('=?')) return t;
      const out = [''];
      for (const c of t) { if (utf8(out.at(-1) + c).length > 42) out.push(''); out[out.length - 1] += c; }
      return out.map(x => `=?UTF-8?B?${b64(utf8(x))}?=`).join('\r\n ');
    };
    const list = a => a.map(p => {
      const name = word(p.name);
      return !name || !/^[\x21-\x7e]+$/.test(p.email) ? p.email : `${name.startsWith('=?') ? name : `"${name.replace(/["\\]/g, '')}"`}\r\n <${p.email}>`;
    }).join(',\r\n ');
    const id = [...crypto.getRandomValues(new Uint8Array(16))].map(x => x.toString(16).padStart(2, '0')).join(''), mark = `=_${id}`;
    const name = word(file.name).replace(/"/g, "'");
    return [
      'X-Unsent: 1', ...(to.length ? [`To: ${list(to)}`] : []), ...(cc.length ? [`Cc: ${list(cc)}`] : []), `Subject: ${word(subject)}`,
      `Message-ID: <${id}@weekly.invalid>`, 'MIME-Version: 1.0', `Content-Type: multipart/mixed; boundary="${mark}"`, '',
      `--${mark}`, 'Content-Type: text/html; charset="utf-8"', 'Content-Transfer-Encoding: base64', '',
      lines(b64(utf8(`<html><head><meta http-equiv="Content-Type" content="text/html; charset=utf-8"></head><body>${html}</body></html>`))), '',
      `--${mark}`, `Content-Type: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet;\r\n name="${name}"`, 'Content-Transfer-Encoding: base64',
      `Content-Disposition: attachment;\r\n filename="${name}"`, '',
      lines(b64(new Uint8Array(await file.blob.arrayBuffer()))), '', `--${mark}--`, ''].join('\r\n');
  }

  function openMail(g) {
    const d = S.data, w = d.week, saved = TT.store.get('weekly-mail', {}) || {};
    const boss = d.manager?.email ? d.manager.email : '';
    const field = (label, input, hint) => el('label', { class: 'field' }, el('span', { class: 'field-label', text: label }), input, hint ? el('span', { class: 'hint', text: hint }) : null);
    const inp = (v, ph) => el('input', { class: 'input', type: 'text', value: v || '', placeholder: ph || '', autocomplete: 'off' });
    const who = (id, label, value) => {
      const b = mailBox(id, value);
      return Object.assign(b, { field: el('div', { class: 'field' }, el('label', { class: 'field-label', for: id, text: label }), b.box) });
    };
    const to = who('wk-to', _t('收件人'), saved.to || '');
    const cc = who('wk-cc', _t('副本'), saved.cc ?? (boss ? `${d.manager.name.replace(SPLIT, ' ')} <${boss}>` : ''));
    /** Everything typed is an address: else say which text is not, and stay */
    const allSet = () => {
      const rest = [...to.flush(), ...cc.flush()];
      if (rest.length) { toast(_t('「{0}」不是完整的信箱：請從清單選，或改成完整的信箱', rest[0]), true); (to.input.value ? to : cc).input.focus(); }
      return !rest.length;
    };
    const hi = inp(saved.hi, _t('例如：小明'));
    const subj = inp(_t('Weekly Output W{0} - {1} 工作進度', w.no, g.name));
    const note = el('textarea', { class: 'input wk-note', rows: '4', placeholder: _t('看板上沒有的工作，空白就不會出現在信裡') });
    const notes = el('input', { type: 'checkbox', checked: saved.notes === true });
    const mail = el('div', { class: 'wk-mail', lang: TT_LANG });
    const paint = () => { mail.innerHTML = mailHtml(d, g, { hi: hi.value.trim(), note: note.value, notes: notes.checked }); };
    const keep = () => TT.store.set('weekly-mail', { to: (to.flush(), to.text()), cc: (cc.flush(), cc.text()), hi: hi.value.trim(), notes: notes.checked });
    [hi, note, notes].forEach(x => x.addEventListener('input', paint));
    const phone = matchMedia('(hover: none) and (pointer: coarse)').matches;   // phones open an .eml only to read it
    const ready = el('button', { class: phone ? 'btn' : 'btn btn-primary', type: 'button', html: svg('send') + esc(_t('備妥整封信')), title: _t('下載一封完整的信：收件人、副本、主旨、內容與 Excel 附件都已放好，打開後按「傳送」') });
    const open = el('button', { class: phone ? 'btn btn-primary' : 'btn', type: 'button', html: svg('external') + esc(_t('開新信自己貼上')), title: _t('用這台電腦預設的郵件程式開一封新信，填好收件人、副本與主旨；信件內容同時複製好') });
    const xls = el('button', { class: 'btn', type: 'button', html: svg('download') + esc(_t('下載附件 Excel')) });
    const shut = el('button', { class: 'btn btn-ghost', type: 'button', text: _tc('close', '關閉') });
    paint();
    const close = dialog('wk-mail-card', _t('寄出我的週報'), 'send', [
      el('p', { class: 'wk-p', text: _t('按「備妥整封信」，再打開下載的檔案：收件人、副本、主旨、內容與 Excel 附件都已放好，在 Outlook 按「傳送」就用你自己的帳號寄出。打不開或不能編輯時（例如手機），改按「開新信自己貼上」。') }),
      el('div', { class: 'wk-mail-grid' },
        el('div', { class: 'wk-mail-form' }, to.field, cc.field, field(_t('稱呼'), hi), field(_t('主旨'), subj), field(_t('補充說明'), note),
          el('label', { class: 'check wk-check' }, notes, el('span', { text: _t('附上每個異動項目的最新留言') }))),
        el('div', { class: 'wk-mail-view' }, mail))], [shut, el('span', { class: 'spacer' }), xls, ...(phone ? [ready, open] : [open, ready])]);
    shut.addEventListener('click', () => { keep(); close(); });
    xls.addEventListener('click', () => excel(d, g, false, 'people'));
    open.addEventListener('click', () => {                                     // a mailto link carries no tables: the content is pasted
      if (!allSet()) return;
      keep();
      const join = b => b.value().map(p => encodeURIComponent(p.email)).join(',').replace(/%40/g, '@');
      const ok = copyMail(), c = join(cc);
      const a = el('a', { href: `mailto:${join(to)}?${c ? `cc=${c}&` : ''}subject=${encodeURIComponent(subj.value)}` });
      document.body.append(a); a.click(); a.remove();
      toast(ok ? _t('新信已開啟，內容已複製：在信裡按 Ctrl+V 貼上') : _t('瀏覽器不允許複製：內容已選取，請按 Ctrl+C，再到信裡貼上'), !ok);
    });
    ready.addEventListener('click', async () => {
      if (!allSet()) return;
      keep();
      ready.disabled = true;
      try {
        const x = await fetchFile('/api/weekly/export.xlsx', excelBody(d, g, false, 'people'), 'weekly.xlsx');
        const eml = await mailFile({ to: to.value(), cc: cc.value(), subject: subj.value, html: mail.innerHTML, file: x });
        saveFile(new Blob([eml], { type: 'message/rfc822' }), x.name.replace(/\.xlsx$/i, '') + '.eml');
        toast(_t('信已備妥並下載：打開它，按「傳送」就寄出'));
      } catch (e) { toast(e.message, true); }
      ready.disabled = false;
    });
    function copyMail() {
      const put = e => { e.preventDefault(); e.stopPropagation(); e.clipboardData.setData('text/html', mail.innerHTML); e.clipboardData.setData('text/plain', mail.innerText); };
      const sel = getSelection(), r = document.createRange();
      r.selectNodeContents(mail); sel.removeAllRanges(); sel.addRange(r);      // Safari copies nothing without a selection
      document.addEventListener('copy', put, true);
      let ok = false;
      try { ok = document.execCommand('copy'); } catch { /* refused */ }
      document.removeEventListener('copy', put, true);
      if (ok) sel.removeAllRanges();
      return ok;
    }
    to.input.focus({ preventScroll: true });
  }

  // ------------------------------------------------------------------ the page
  /** What the page made with Vue (ui/src/pages/Weekly.vue) uses too: the lists, the mail and the files are made in one place. */
  const kit = { zone, range, shift, color, gid, did, foldDone, foldNext, foldPlan, planSub, holdSub, foldTitle, foldPlace, foldParts, gist, subsText, madeText, madeOf, fetchFile, saveFile, excel, excelBody, mailHtml, mailFile, person, SPLIT };

  async function render(view) {
    if (window.TTVue && TTProfile.vuePages && TTVue.show(view, 'weekly', { board: TTBoard, kit }) !== false) return;
    const head = el('div', { class: 'page-head' }, el('div', { class: 'page-title-row' },
      el('span', { class: 'page-icon', html: svg('calendar') }),
      el('div', { class: 'page-title-text' }, el('h1', { class: 'page-title', text: _t('每週回顧') }),
        el('p', { class: 'page-desc', text: _t('一週的異動、新建與下週預計，開會時一位一位看過去。你看到的範圍和看板相同。') }))));
    const top = el('div', { class: 'wk-top' }), body = el('div', { class: 'wk-body' }, el('p', { class: 'hint', text: _t('載入中…') }));
    const root = el('div', { class: 'wk' }, top, body);
    view.replaceChildren(head, root);
    if (TTBoard.load) TTBoard.load().catch(() => {});
    let ask = 0;

    async function load(quiet = false) {
      const n = ++ask, z = zone();
      if (!quiet) root.classList.add('is-busy');
      try {
        const q = new URLSearchParams({ tz: z.tz, tz_name: z.tz_name, ...(S.week ? { week: S.week } : {}) });
        const d = await api('/api/weekly?' + q);
        if (n !== ask) return;
        S.data = d;
        paint();
      } catch (e) {
        if (n !== ask) return;
        if (quiet) return;
        body.replaceChildren(el('p', { class: 'hint', text: e.message }));
      } finally { if (n === ask) root.classList.remove('is-busy'); }
    }
    const depts = () => S.by === 'people' ? [...new Set(S.data.people.map(g => g.department).filter(Boolean))].sort() : [];
    const groups = () => {
      const list = S.data[S.by].filter(g => S.by === 'projects' || !S.dept || g.department === S.dept);
      const mine = S.by === 'people' ? list.findIndex(g => g.id === S.data.me && g.id != null) : -1;
      return mine > 0 ? [list[mine], ...list.filter((_, i) => i !== mine)] : list;       // my own first
    };
    const at = gs => Math.max(0, gs.findIndex(g => gid(g) === S.cur));
    const go = (gs, i) => { S.cur = gid(gs[i]); S.open = null; paint(); if (NARROW.matches || root.getBoundingClientRect().top < 0) root.scrollIntoView({ block: 'start' }); };
    const step = k => {
      if (!S.data) return;
      const gs = groups(); if (!gs.length) return;
      const i = at(gs);
      if (k > 0) markSeen(S.by + ':' + gid(gs[i]));
      if (k > 0 && i === gs.length - 1) { paint(); toast(S.by === 'people' ? _t('每一位都討論完了') : _t('每個專案都討論完了')); return; }
      go(gs, Math.min(gs.length - 1, Math.max(0, i + k)));
    };

    const btn = (label, on, fn, o = {}) => {
      const b = el('button', { class: 'btn btn-sm' + (o.cls ? ' ' + o.cls : ''), type: 'button', html: (o.icon ? svg(o.icon) : '') + (label ? `<span>${esc(label)}</span>` : ''),
        ...(on == null ? {} : { 'aria-pressed': String(on) }), ...(o.title ? { title: o.title, 'aria-label': o.title } : {}), disabled: !!o.off });
      b.addEventListener('click', fn);
      return b;
    };
    function paintTop(g) {
      const w = S.data.week, d = depts();
      const dept = d.length > 1 ? el('select', { class: 'select wk-dept', 'aria-label': _t('部門') }, el('option', { value: '', text: _t('所有部門') }), ...d.map(x => el('option', { value: x, text: x }))) : null;
      if (dept) { dept.value = S.dept; dept.addEventListener('change', () => { S.dept = dept.value; S.open = null; paint(); }); }
      const by = k => () => { S.by = k; S.cur = undefined; S.open = null; TT.store.set('weekly-by', k); paint(); };
      const mine = S.data.me != null ? S.data.people.find(p => p.id === S.data.me) : (S.by === 'people' ? g : S.data.people[0]);
      const week = n => () => { S.week = shift(w.from, n); S.open = null; load(); };
      top.replaceChildren(
        el('span', { class: 'wk-grp' }, btn('', null, week(-7), { icon: 'chevron-left', cls: 'btn-icon', title: _t('上一週') }),
          el('span', { class: 'wk-week' }, el('b', { text: `W${w.no}` }), el('span', { text: range(w.from, w.to) })),
          btn('', null, week(7), { icon: 'chevron-right', cls: 'btn-icon', title: _t('下一週'), off: w.current })),
        el('span', { class: 'wk-grp' }, btn(_t('依人員'), S.by === 'people', by('people')), btn(_t('依專案'), S.by === 'projects', by('projects'))),
        ...(dept ? [dept] : []),
        btn(_t('只看要討論的'), S.hot, () => { S.hot = !S.hot; S.open = null; paint(); }),
        el('span', { class: 'spacer' }),
        el('span', { class: 'wk-grp' },
          ...(S.meet ? [] : [btn(_t('寄出我的週報'), null, () => openMail(mine), { icon: 'send', off: !mine, title: mine ? '' : _t('這一週沒有與你有關的項目') }),
            btn(_t('下載 Excel'), null, () => askExcel(g), { icon: 'download', off: !g })]),
          btn(S.meet ? _t('結束開會模式') : _t('開會模式'), null, () => { S.meet = !S.meet; paint(); }, { cls: 'btn-primary', title: S.meet ? '' : _t('放大文字，隱藏寄信與下載，適合投影') })));
    }

    function row(k, key, g, sub = false) {
      const i = S.data.items[k], id = key + ':' + k, on = S.open === id;
      const small = sub ? '' : [S.by === 'people' && i.project && !i.is_project ? i.project_title : '', i.trail].filter(Boolean).join(' › ');
      const names = S.by === 'projects' ? i.people.map(p => S.data.people.find(x => x.id === p)?.name).filter(Boolean).join(_t('、')) : (g.id != null && i.lead !== g.id ? _tc('role', '協作') : '');
      const what = key === 'next' ? [i.next_text] : ['new', 'plan', 'hold'].includes(key) ? madeOf(i)
        : i.changed || (i.plan && i.changes.length) ? did(i) : i.new ? [madeText(i)] : i.brief.length ? [] : [_t('本週沒有異動')];
      const warn = key === 'hot' ? i.brief : key === 'next' ? [] : i.hot.length ? i.brief : [];
      const b = el('button', { class: 'wk-row' + (sub ? ' is-sub' : ''), type: 'button', 'aria-expanded': String(on), dataset: { key: id } },
        el('span', { class: 'wk-t' }, el('b', { text: i.title }), i.added && (key === 'hot' || key === 'changed') ? el('span', { class: 'wk-new', text: _t('新') }) : null,
          small || names ? el('small', { text: [small, names].filter(Boolean).join('　') }) : null),
        el('span', { class: 'wk-c' }, ...what.map(t => el('span', { text: t })), ...warn.map(t => el('span', { class: 'wk-late', text: t }))),
        el('span', { class: 'wk-s' }, el('span', { class: 'wk-st', style: { '--c': color(i.status) }, text: i.status_text }), i.now ? el('small', { text: _t('現在：{0}', i.now) }) : null),
        el('span', { class: 'wk-d' + (i.late ? ' wk-late' : key !== 'next' && !i.due_text ? ' wk-nil' : ''), text: ['next', 'plan', 'hold'].includes(key) ? i.span : i.due_text || '—' }));
      b.addEventListener('click', () => { S.open = on ? null : id; paint(id); });
      return on ? [b, more(i, id)] : [b];
    }
    /** One line for many items alike; a click shows them, finished ones under their theme */
    function fold(f, key, g) {
      const id = gid(g) + '|' + f.id, on = S.folds.has(id), place = foldPlace(S.data, f, S.by === 'people');
      const b = el('button', { class: 'wk-row wk-fold', type: 'button', 'aria-expanded': String(on), dataset: { key: id } },
        el('span', { class: 'wk-t' }, el('b', { text: foldTitle(f) }), place ? el('small', { text: place }) : null),
        el('span', { class: 'wk-c' }, el('span', { text: gist(S.data, f) })),
        el('span', { class: 'wk-more-btn', html: svg(on ? 'chevron-down' : 'chevron-right') + `<span>${esc(on ? _t('收合') : _t('展開'))}</span>` }));
      b.addEventListener('click', () => { if (on) S.folds.delete(id); else S.folds.add(id); paint(id); });
      if (!on) return [b];
      const box = el('div', { class: 'wk-folded' });
      foldParts(S.data, f).forEach(([t, keys]) => box.append(...(t ? [el('p', { class: 'wk-theme', text: t })] : []), ...keys.flatMap(k => row(k, key, g, t !== null))));
      return [b, box];
    }
    function more(i, id) {
      const open = el('button', { class: 'btn', type: 'button', html: svg('external') + esc(_t('開啟任務')) });
      open.addEventListener('click', () => TTBoard.openTaskWindow(i.card, i.sub));
      const box = el('div', { class: 'wk-more' },
        i.note ? el('p', {}, el('b', { text: _t('最新留言') + _tc('sep', '：') }), i.note.body, el('small', { text: `　${[i.note.by, i.note.day].filter(Boolean).join(' ')}` })) : el('p', { class: 'hint', text: _t('還沒有留言') }),
        i.links.length ? el('p', {}, ...i.links.flatMap(l => [el('a', { href: l.url, target: '_blank', rel: 'noopener noreferrer', text: l.key }), '　'])) : null);
      if (!i.can_comment) { box.append(el('div', { class: 'wk-in' }, el('span', { class: 'hint', text: i.history ? _t('已移到歷史區，只能檢視') : '' }), open)); return box; }
      const t = el('input', { class: 'input', type: 'text', maxlength: '2000', placeholder: _t('輸入會議結論，存成這個項目的留言'), 'aria-label': _t('會議結論') });
      const save = el('button', { class: 'btn btn-primary', type: 'button', text: _t('存成留言') });
      const run = async () => {
        const v = t.value.trim();
        if (!v) { t.focus(); return; }
        save.disabled = t.disabled = true;
        try {
          await api(`/api/tasks/${i.card}/comments`, { method: 'POST', body: { body: _t('會議結論') + _tc('sep', '：') + v, parent_id: i.sub } });
          toast(_t('已存成留言'));
          t.value = '';
          await load(true);
          root.querySelector('.wk-in input')?.focus({ preventScroll: true });
        } catch (e) { toast(e.message, true); save.disabled = t.disabled = false; }
      };
      save.addEventListener('click', run);
      t.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); run(); } });
      box.append(el('div', { class: 'wk-in' }, t, save, open));
      return box;
    }

    function paint(focus = null) {
      const d = S.data, w = d.week, gs = groups(), i = at(gs), g = gs[i];
      if (S.dept && !depts().includes(S.dept)) { S.dept = ''; return paint(focus); }
      root.classList.toggle('is-meet', S.meet);
      document.body.classList.toggle('wk-meeting', S.meet);
      const keepTop = body.querySelector('.wk-list')?.scrollLeft || 0;
      paintTop(g);
      const warn = d.log_since ? el('p', { class: 'wk-warn', text: _t('活動紀錄從 {0} 才開始，這一週的異動可能不完整。', d.log_since.replace(/-/g, '/')) }) : null;
      if (!g) { body.replaceChildren(el('div', { class: 'wk-main' }, warn, el('p', { class: 'wk-none', text: _t('這一週沒有項目。') }))); return; }
      S.cur = gid(g);
      const seen = new Set(seenOf());
      const list = el('nav', { class: 'wk-list', 'aria-label': S.by === 'people' ? _t('人員') : _t('專案') }, ...gs.map((x, n) => {
        const b = el('button', { class: 'wk-who', type: 'button', 'aria-current': String(n === i) },
          el('span', { class: 'wk-ck', text: seen.has(S.by + ':' + gid(x)) ? '✓' : '', title: seen.has(S.by + ':' + gid(x)) ? _t('已討論') : '' }),
          el('b', { text: x.name }), el('span', { class: 'wk-hot', text: x.hot.length ? _t('{0} 項討論', x.hot.length) : '' }),
          el('small', { text: _t('異動 {0}・完成 {1}・新建 {2}・下週 {3}', x.changed.length, x.done, x.new.length, x.next.length) }));
        b.addEventListener('click', () => go(gs, n));
        return b;
      }));
      const hot = new Set(g.hot);
      const sec = (t, sub, key, list) => list.length ? [el('h3', { class: 'wk-sec' }, t, el('small', { text: sub })), ...list.flatMap(x => x.keys ? fold(x, key, g) : row(x, key, g))] : [];
      const chg = foldDone(d, g.changed.filter(k => !hot.has(k))), plan = foldNext(d, g.next, new Set([...g.hot, ...g.changed, ...g.new])), later = foldPlan(g.plan.filter(k => !hot.has(k))), held = foldPlan(g.hold, 'hold');
      const ids = S.hot ? [] : [...chg, ...plan.list, ...later, ...held].filter(x => x.keys).map(f => gid(g) + '|' + f.id), open = ids.length > 0 && ids.every(x => S.folds.has(x));
      const again = plan.again ? _t('另有 {0} 項延續，上面已列出', plan.again) : '';
      const parts = [
        ...(g.hot.length ? sec(_t('要討論的'), _t('過期、卡住或一再延期'), 'hot', g.hot) : S.hot ? [el('p', { class: 'wk-none', text: _t('沒有過期、卡住或一再延期的項目。') })] : []),
        ...(S.hot ? [] : [...sec(_t('本週異動'), '', 'changed', chg), ...sec(_t('本週新建'), '', 'new', g.new.filter(k => !hot.has(k))),
          ...sec(_t('下週預計'), [range(w.next_from, w.next_to), again].filter(Boolean).join('　'), 'next', plan.list),
          ...(!plan.list.length && again ? [el('h3', { class: 'wk-sec' }, _t('下週預計'), el('small', { text: again }))] : []),
          ...sec(_t('規劃中'), planSub(), 'plan', later), ...sec(_tc('status', '暫緩'), holdSub(), 'hold', held)])];
      const last = i === gs.length - 1;
      body.replaceChildren(list, el('section', { class: 'wk-main', 'aria-label': g.name }, warn,
        el('div', { class: 'wk-h' }, el('h2', { text: g.name }), g.pct != null ? el('span', { text: _t('完成 {0}%', g.pct) }) : null, el('span', { text: `${i + 1} / ${gs.length}` }),
          w.current ? null : el('span', { class: 'hint', text: _t('狀態為該週結束時') }),
          ids.length ? el('span', { class: 'spacer' }) : null,
          ids.length ? btn(open ? _t('全部收合') : _t('全部展開'), null, () => { ids.forEach(x => open ? S.folds.delete(x) : S.folds.add(x)); paint(); }, { cls: 'btn-ghost' }) : null),
        ...parts,
        el('div', { class: 'wk-foot' }, btn(S.by === 'people' ? _t('← 上一位') : _t('← 上一個'), null, () => step(-1), { off: !i }),
          btn(last ? _t('討論完') : S.by === 'people' ? _t('討論完，下一位 →') : _t('討論完，下一個 →'), null, () => step(1), { cls: 'btn-primary' }))));
      list.scrollLeft = keepTop;
      if (NARROW.matches) { const c = list.children[i]; if (c && (c.offsetLeft < list.scrollLeft || c.offsetLeft + c.offsetWidth > list.scrollLeft + list.clientWidth)) list.scrollLeft = c.offsetLeft - 12; }
      if (focus) [...body.querySelectorAll('.wk-row')].find(x => x.dataset.key === focus)?.focus({ preventScroll: true });
    }

    const onKey = e => {
      if (!root.isConnected) { document.removeEventListener('keydown', onKey); return; }
      if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
      if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || TT.topModal() || e.target.closest?.('input, textarea, select, [contenteditable="true"], dialog')) return;
      e.preventDefault();
      step(e.key === 'ArrowRight' ? 1 : -1);
    };
    document.addEventListener('keydown', onKey);
    // something changed on the board: read the week again, never under someone's typing
    const stamp = () => TTBoard.tasks.reduce((a, t) => a + '|' + t.id + t.updated_at + t.status + t.comments, '');
    let timer = 0, mark = TTBoard.tasks.length ? stamp() : null;                          // null: the board is not there yet, and its first reading is no change
    const onTasks = () => {
      if (!root.isConnected) { document.removeEventListener('tt:tasks', onTasks); document.body.classList.remove('wk-meeting'); return; }
      const now = stamp();
      if (mark === null || now === mark) { mark = now; return; }
      mark = now;
      clearTimeout(timer);
      timer = setTimeout(() => { if (root.isConnected && S.data && !root.querySelector('.wk-in input')?.value) load(true); }, 400);
    };
    document.addEventListener('tt:tasks', onTasks);
    await load();
  }

  window.addEventListener('hashchange', () => { if (!/^#\/weekly/.test(TT.cardAt.page())) { S.meet = false; document.body.classList.remove('wk-meeting'); } });
  window.TTWeekly = { render };
})();
