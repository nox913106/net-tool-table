/* =============================================================================
   IPMS — Gantt view of the board
   Cards (L1) and their subtasks (L2 and deeper) on a day scale: bars by status, milestones as diamonds,
   predecessor arrows (red when the schedule breaks them), the baseline as a thin line under a bar,
   the actual start as a small mark, today as a red line.
   Drag a bar to move it, drag its edges to change start / due (saved at once, the board follows).
   Linked: shows exactly the board's cards (filter, focus, tag, hidden closed) and points at the card
   on the board; independent: its own filter and search.
   ============================================================================= */
(() => {
  const { el, api, toast, svg } = TT;
  const ZOOM = { day: 26, week: 11, month: 4 };
  const CLOSED = new Set(['complete', 'canceled']);
  const DONE = { complete: 100, ongoing: 50, pending: 30, onhold: 20, overdue: 40 };
  const RH = 30;
  const dayNum = v => { if (!v) return null; const [y, m, d] = v.slice(0, 10).split('-').map(Number); return Date.UTC(y, m - 1, d) / 864e5; };
  const isoOf = n => new Date(n * 864e5).toISOString().slice(0, 10);
  const md = v => v ? `${+v.slice(5, 7)}/${+v.slice(8, 10)}` : '—';
  const ymd = v => v ? v.slice(0, 10).replaceAll('-', '/') : '';
  const todayNum = () => { const d = new Date(); return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 864e5; };
  const withDay = (orig, n) => isoOf(n) + (orig && orig.includes('T') ? orig.slice(10) : '');
  const statusOf = k => (TTBoard.STATUSES || []).find(s => s.key === k) || { color: '#64748b', zh: k };

  /** The drawing, and all that is the same for both versions of the frame around it (toolbar, panel): the one made with Vue (ui/src/gantt) and mount() below.
   *  well, tip: the boxes it draws into. board: the board it can follow; project: a project's page, with a fixed scope. The frame is told:
   *  painted() — drawn again (something changed), chosen() — another item was chosen, or none. */
  function chart({ well, tip, board = null, project = null, painted = () => {}, chosen: told = () => {} }) {
    const fixed = !!project;
    const kb = board?.root;                                // the same element for as long as there is a board
    const KEPT = { linked: 'gantt-linked', zoom: 'gantt-zoom', hideClosed: 'gantt-hide-closed', hideUndated: 'gantt-hide-undated' };      // kept for the account
    const state = {
      linked: !!board && TT.store.get('gantt-linked', true), zoom: TT.store.get('gantt-zoom', 'day'),
      q: '', who: 'all', hideClosed: TT.store.get('gantt-hide-closed', true),          // while not linked: its own filter
      hideUndated: !fixed && TT.store.get('gantt-hide-undated', true),
    };
    function set(part) {
      Object.assign(state, part);
      Object.keys(part).filter(k => KEPT[k]).forEach(k => TT.store.set(KEPT[k], state[k]));
      paint('zoom' in part);
    }
    const open = new Set(TT.store.get('gantt-open', []));
    if (project) open.add(`t:${project}`);
    let subs = [];
    let hot = null;                                        // hovered item key (its arrows light up)
    let drag = null, waiting = false;                      // waiting: something changed during a drag, drawn when it is over
    const saveOpen = () => TT.store.set('gantt-open', [...open].slice(-300));
    function unfoldAll() { const rec = x => { if (x.kids.length) { open.add(x.key); x.kids.forEach(rec); } }; items().forEach(rec); saveOpen(); paint(); }
    function foldAll() { open.clear(); saveOpen(); paint(); }
    function exportCards() {
      if (TT.store.get('export-format', 'xlsx') === 'xlsx') TT.store.set('export-format', 'gantt');   // from here the Gantt is what is wanted
      TTBoard.exportReport([...new Set(items().map(x => x.cardId))]);
    }

    // ---------------------------------------------------------------- data
    function cardsShown() {
      // one project's page: the project and the everyday cards attached to it, finished work included
      if (project) return TTBoard.all().filter(t => t.id === project || (t.project_id === project && (t.kind || 'ops') !== 'project'));
      if (state.linked && board) return board.cards();
      return TTBoard.tasks.filter(t => !(state.hideClosed && CLOSED.has(t.status))
        && (state.who !== 'mine' || t.mine !== false) && (!rangeOn() || TTBoard.rangeOf(t.id)));
    }
    // 時段搜尋 (the board page's date range): only the matching items and the ones above them, all unfolded
    const rangeOn = () => !!board && !!TTBoard.range;
    /** Flat list of items (cards and subtasks) with their tree, in display order. */
    function items() {
      const cards = cardsShown();
      const byCard = new Map();
      subs.forEach(r => { if (!byCard.has(r.card)) byCard.set(r.card, []); byCard.get(r.card).push(r); });
      const out = [];
      const q = !state.linked ? state.q : '';
      const built = [];
      cards.forEach(t => {
        const card = {
          key: `t:${t.id}`, kind: 't', id: t.id, cardId: t.id, card: t, depth: 1, title: t.title, status: t.status, priority: t.priority,
          start: t.milestone ? null : t.start_at, due: t.due_at, milestone: !!t.milestone, deps: t.deps || [], base_start: t.base_start,
          base_due: t.base_due, started_at: t.started_at, who: t.owner ? TT.nameOf(t.owner) : '', canEdit: t.can_edit !== false, canPlan: t.can_edit !== false || !!t.can_plan, kids: [],
        };
        const rows = byCard.get(t.id) || [];
        const nodes = new Map(rows.map(r => [r.id, {
          key: `s:${r.id}`, kind: 's', id: r.id, cardId: t.id, card: t, raw: r, title: r.title, status: r.status, priority: r.priority,
          start: r.milestone ? null : r.start_at, due: r.due_at, milestone: r.milestone, deps: r.deps || [], base_start: r.base_start,
          base_due: r.base_due, started_at: r.started_at, who: r.assignee ? TT.nameOf(r.assignee) : '', canEdit: t.can_edit !== false || r.mine_edit,
          canPlan: t.can_edit !== false || r.mine_edit || !!t.can_plan, kids: [],
        }]));
        rows.forEach(r => (r.parent && nodes.get(r.parent) ? nodes.get(r.parent) : card).kids.push(nodes.get(r.id)));
        if (rangeOn()) {
          const hit = TTBoard.rangeOf(t.id);
          if (!hit) return;
          const prune = x => { x.all = x.kids; x.kids = x.kids.filter(k => { prune(k); return hit.ids.has(k.id) || k.kids.length; }); };
          prune(card);
        }
        const match = x => !q || x.title.toLowerCase().includes(q) || x.kids.some(match);
        if (!match(card)) return;
        const [a] = span(card);
        if (state.hideUndated && a == null) return;
        built.push([a ?? Infinity, card]);
      });
      // scheduled cards by start date, then the rest in board order
      // 編號: the project (or card) is 0 and everything below it is numbered 1, 2, 3 … top to bottom (folded rows
      // included, so a number never changes when rows open or close). On a project's page the project and the cards
      // attached to it form one run; on the board every card starts again at 0. The level prefix before each title
      // follows the style chosen on the card or its project (A / A1 …, 1 / 1.1 …, 一、/（一）…, P1 / T1.2 …).
      let serial = 0;
      built.sort((x, y) => (project ? (y[1].id === project) - (x[1].id === project) : 0) || x[0] - y[0]).forEach(([, card]) => {
        if (!project) serial = 0;
        const style = TT.wbs.styleOf(card.card);
        const number = (x, lvl) => {
          x.code = String(serial++); x.lvl = lvl; x.prefix = TT.wbs.label(style, lvl);
          (x.all || x.kids).forEach((k, i) => number(k, [...lvl, i + 1]));   // a 時段 search leaves rows out: the numbers stay
        };
        number(card, []);
        const walk = (x, depth, path) => {
          x.depth = depth; x.path = path;
          out.push(x);
          if (isOpen(x.key)) x.kids.forEach(k => walk(k, depth + 1, [...path, k.id]));
        };
        walk(card, 1, []);
      });
      return out;
    }
    const isOpen = key => open.has(key) || (!state.linked ? !!state.q : false) || rangeOn();
    // a parent without its own dates spans its children (drawn as a bracket)
    function span(x) {
      if (x.start || x.due) return [dayNum(x.start || x.due), dayNum(x.due || x.start), false];
      // (the items a 時段 search left out still count: the bracket spans everything below)
      const all = []; const rec = y => { (y.all || y.kids).forEach(k => { if (k.start || k.due) all.push(dayNum(k.start || k.due), dayNum(k.due || k.start)); rec(k); }); };
      rec(x);
      return all.length ? [Math.min(...all), Math.max(...all), true] : [null, null, false];
    }
    function pct(x) {
      const kids = x.all || x.kids;                        // the items a 時段 search left out still count
      if (!kids.length) return DONE[x.status] || 0;
      const k = kids.filter(c => c.status !== 'canceled');
      return k.length ? Math.round(k.reduce((s, c) => s + pct(c), 0) / k.length) : (DONE[x.status] || 0);
    }
    const late = (x, end) => !CLOSED.has(x.status) && end != null && end < todayNum();

    // ---------------------------------------------------------------- paint (laid out like OpenProject's Gantt)
    // Left: a table — number, type, name (tree), status, owner, start, finish, duration; the columns that fit
    // the table's width are shown (drag the divider to widen it). Right: the time line — year, month and week
    // rows, today as a red dashed line, bars coloured by type with the start date on their left and the finish
    // date (red when late) and the name on their right.
    const COLS = [                                        // [key, label, width] — when the table is narrow, the first ones stay
      ['name', _t('名稱'), 200], ['code', _t('編號'), 58], ['status', _t('狀態'), 100], ['type', _t('類型'), 78],
      ['due', _t('完成日期'), 92], ['start', _t('起始日期'), 92], ['dur', _t('時長'), 58], ['who', _t('負責'), 92],
      ['prio', _t('優先'), 60], ['pct', _t('完成度'), 66]];
    const DEFAULT_ORDER = ['code', 'type', 'name', 'status', 'who', 'prio', 'start', 'due', 'dur', 'pct'];   // left to right
    // the order this person dragged the columns into (kept with their profile); new columns join at the end
    let ORDER = (() => {
      const saved = TT.store.get('gantt-col-order', null);
      const ok = Array.isArray(saved) ? saved.filter(k => DEFAULT_ORDER.includes(k)) : [];
      return [...ok, ...DEFAULT_ORDER.filter(k => !ok.includes(k))];
    })();
    const DEFAULT_COLS = ['code', 'type', 'status', 'start', 'due', 'dur', 'who'];
    // the columns this person chose (名稱 is always there); kept with their profile
    let chosen = new Set(Array.isArray(TT.store.get('gantt-cols', null)) ? TT.store.get('gantt-cols') : DEFAULT_COLS);
    const widthFor = set => 24 + COLS.filter(([k]) => k === 'name' || set.has(k)).reduce((n, c) => n + c[2], 0);
    let leftW = Math.max(260, Math.min(1400, Number(TT.store.get('gantt-lw', 0)) || widthFor(chosen)));
    const colsFor = w => {
      let used = 24;
      const keep = new Set();
      for (const [k, , cw] of COLS) {                     // by priority: stop at the first that no longer fits
        if (k !== 'name' && !chosen.has(k)) continue;
        if (k !== 'name' && used + cw > w) break;
        keep.add(k); used += cw;
      }
      return ORDER.filter(k => keep.has(k));
    };
    /** 「欄位」: which columns, in which order; the table widens to hold them (drag the divider to change it) */
    function setColumns(part) {
      if (part.order) { ORDER = part.order; TT.store.set('gantt-col-order', ORDER); }
      if (part.chosen) {
        chosen = part.chosen;
        TT.store.set('gantt-cols', [...chosen]);
        leftW = Math.max(260, Math.min(1400, widthFor(chosen)));
        TT.store.set('gantt-lw', leftW);
      }
      paint(true);
    }
    const columns = { get order() { return ORDER; }, get chosen() { return chosen; }, label: k => COLS.find(c => c[0] === k)[1], first: { order: DEFAULT_ORDER, chosen: DEFAULT_COLS }, set: setColumns };
    const typeOf = x => x.kind === 't' && (x.card?.kind === 'project') ? 'project' : x.milestone ? 'milestone' : (x.all || x.kids).length ? 'summary' : 'task';
    const TYPE_LABEL = { project: _t('專案'), summary: _t('摘要任務'), task: _t('工作'), milestone: _t('里程碑') };

    let range = null;
    let sel = null;                                        // the item shown in the side panel
    let shown = [], undated = 0;                           // the rows as they are drawn
    function paint(keepCenter = false) {
      if (drag) { waiting = true; return; }                  // the bar in the hand would be another one
      const list = shown = items();
      const dw = ZOOM[state.zoom] || 26;
      const T = todayNum();
      // range: everything shown (and their baselines), today, a margin
      let lo = T - 14, hi = T + 45;
      list.forEach(x => { const [a, b] = span(x); [a, b, dayNum(x.base_start), dayNum(x.base_due), dayNum(x.started_at)].forEach(n => { if (n != null) { lo = Math.min(lo, n - 10); hi = Math.max(hi, n + 30); } }); });
      const rg = rangeOn() ? TTBoard.range : null;
      if (rg?.from) { lo = Math.min(lo, dayNum(rg.from) - 7); hi = Math.max(hi, dayNum(rg.from) + 14); }
      if (rg?.to) { hi = Math.max(hi, dayNum(rg.to) + 14); lo = Math.min(lo, dayNum(rg.to) - 14); }
      if (state.zoom !== 'day') { lo -= (new Date(lo * 864e5).getUTCDay() + 6) % 7; }
      const center = keepCenter && range ? range.lo + (well.scrollLeft + (well.clientWidth - lw()) / 2) / range.dw : null;   // the day in the middle of the visible time line
      range = { lo, hi, dw };
      const days = hi - lo + 1, W = days * dw;
      const cw = well.clientWidth;
      const fit = !cw ? leftW                                 // leave room for the time line; on a phone the table is only the names
        : cw < 600 ? Math.max(120, Math.min(200, Math.round(cw * .4))) : Math.max(240, Math.round(cw * .62));
      const lwNow = Math.min(leftW, fit);
      const cols = colsFor(lwNow);

      // time scale: year / month / ISO week (/ day)
      const years = [], months = [], weeks = [], dcells = [];
      for (let n = lo; n <= hi; n++) {
        const d = new Date(n * 864e5), s = isoOf(n), dow = d.getUTCDay();
        if (!years.length || s.endsWith('-01-01')) years.push({ n: 0, label: s.slice(0, 4) });
        years[years.length - 1].n++;
        if (!months.length || s.endsWith('-01')) months.push({ n: 0, label: TT_LANG === 'en' ? d.toLocaleString(TTI18n.locale, { month: 'short', timeZone: 'UTC' }) : _t('{0}月', +s.slice(5, 7)) });
        months[months.length - 1].n++;
        if (!weeks.length || dow === 1) {
          const t = new Date(d); t.setUTCDate(t.getUTCDate() + 3 - ((dow + 6) % 7));
          const y0 = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
          weeks.push({ n: 0, label: String(Math.ceil(((t - y0) / 864e5 + 1) / 7)).padStart(2, '0') });
        }
        weeks[weeks.length - 1].n++;
        if (state.zoom === 'day') dcells.push(`<div class="${dow === 0 || dow === 6 ? 'we' : ''}${n === T ? ' now' : ''}${rg && (!rg.from || s >= rg.from) && (!rg.to || s <= rg.to) ? ' rg' : ''}" style="width:${dw}px">${+s.slice(8)}</div>`);
      }
      const scale = `<div class="gantt-scale" style="width:${W}px">
        <div class="gs-row gs-y">${years.map(m => `<div style="width:${m.n * dw}px">${m.label}</div>`).join('')}</div>
        <div class="gs-row gs-m">${months.map(m => `<div style="width:${m.n * dw}px">${m.label}</div>`).join('')}</div>
        ${state.zoom !== 'month' ? `<div class="gs-row gs-w">${weeks.map(w => `<div style="width:${w.n * dw}px">${w.n * dw >= 16 ? w.label : ''}</div>`).join('')}</div>` : ''}
        ${state.zoom === 'day' ? `<div class="gs-row gs-d">${dcells.join('')}</div>` : ''}</div>`;
      // week lines (and weekends at the day scale) as one background
      const bg = state.zoom === 'month'
        ? `repeating-linear-gradient(90deg, transparent 0 ${7 * dw - 1}px, var(--g-grid) ${7 * dw - 1}px ${7 * dw}px)`
        : `repeating-linear-gradient(90deg, transparent 0 ${5 * dw}px, var(--g-weekend) ${5 * dw}px ${7 * dw - 1}px, var(--g-grid) ${7 * dw - 1}px ${7 * dw}px)`;
      const bgOffset = ((lo - (lo - ((new Date(lo * 864e5).getUTCDay() + 6) % 7))) * -dw);   // align to Monday

      const at = new Map(list.map((x, i) => [x.key, i]));
      const head = cols.map(k => `<div class="g-h-${k}">${COLS.find(c => c[0] === k)[1]}</div>`).join('');
      const tmpl = cols.map(k => k === 'name' ? 'minmax(0, 1fr)' : `${COLS.find(c => c[0] === k)[2]}px`).join(' ');
      const rows = list.map(x => {
        const [a, b, derived] = span(x);
        const st = statusOf(x.status);
        const lt = late(x, b);
        const ty = typeOf(x);
        let bar = '';
        if (a != null) {
          const left = (a - lo) * dw, width = (b - a + 1) * dw;
          const endTxt = `<span class="g-d${lt ? ' is-late' : ''}">${ymd(isoOf(b))}</span>`;
          if (x.milestone) {
            bar = `<span class="g-ms${lt ? ' is-late' : ''}${x.canPlan ? ' can-drag' : ''}" data-drag="move" style="left:${left + dw / 2 - 7}px"></span>
                   <span class="g-lbl g-lbl-r" style="left:${left + dw / 2 + 12}px">${endTxt}<i>◆ ${esc(x.title)}</i></span>`;
          } else {
            const drag = x.canPlan && !derived && !x.kids.length;
            bar = `<span class="g-lbl g-lbl-l" style="right:${W - left + 6}px">${ymd(isoOf(a))}</span>
                   <span class="g-bar t-${ty}${CLOSED.has(x.status) ? ' is-closed' : ''}${x.status === 'canceled' ? ' is-canceled' : ''}${derived ? ' is-derived' : ''}${drag ? ' can-drag' : ''}"
                     data-drag="move" style="left:${left}px;width:${width}px">
                     ${drag ? '<span class="g-h g-h-l" data-drag="start"></span><span class="g-h g-h-r" data-drag="end"></span>' : ''}</span>
                   <span class="g-lbl g-lbl-r" style="left:${left + width + 6}px">${endTxt}<i>${esc(x.title)}</i></span>`;
          }
        }
        const bs = dayNum(x.base_start || x.base_due), be = dayNum(x.base_due || x.base_start);
        const base = bs != null ? `<span class="g-base" style="left:${(bs - lo) * dw}px;width:${(be - bs + 1) * dw}px"></span>` : '';
        const sa = dayNum(x.started_at);
        const started = sa != null ? _t("<span class=\"g-start\" style=\"left:{0}px\" title=\"實際開始 {1}\"></span>", (sa - lo) * dw, md(x.started_at)) : '';
        const caret = x.kids.length
          ? `<button class="g-tog" type="button" data-toggle="${x.key}" aria-expanded="${isOpen(x.key)}" aria-label="${isOpen(x.key) ? _t('收合') : _t('展開')}"${rg ? ' disabled' : ''}>${isOpen(x.key) ? '⌄' : '›'}</button>`
          : '<span class="g-tog"></span>';
        const cell = {
          code: `<span class="g-c-code" title="${esc(_t('第 {0} 層', x.depth))}">${esc(x.code ?? '')}</span>`,
          type: `<span class="g-type ty-${ty}">${TYPE_LABEL[ty]}</span>`,
          name: `<span class="g-c-name" style="--ind:${x.depth - 1}">${caret}<button class="g-name" type="button" data-open="${x.key}" title="${esc((x.prefix ? x.prefix + ' ' : '') + x.title)}">${x.prefix ? `<span class="g-pfx">${esc(x.prefix)}</span>` : ''}${x.milestone ? '◆ ' : ''}${esc(x.title)}</button></span>`,
          status: `<span class="g-st" style="--c:${st.color}"><i></i>${esc(st.zh || '')}</span>`,
          who: `<span class="g-who">${esc(x.who || '')}</span>`,
          start: `<span class="g-date${derived ? ' is-derived' : ''}">${x.milestone ? '' : a != null ? ymd(isoOf(a)) : ''}</span>`,
          due: `<span class="g-date${lt ? ' is-late' : ''}${derived ? ' is-derived' : ''}">${b != null ? ymd(isoOf(b)) : ''}</span>`,
          dur: `<span class="g-dur">${a != null && !x.milestone ? _t('{0} 天', b - a + 1) : ''}</span>`,
          prio: `<span class="g-prio pr-${x.priority || 'normal'}">${{ low: _t('低'), normal: _t('一般'), high: _t('高') }[x.priority || 'normal'] || ''}</span>`,
          pct: `<span class="g-pct-c"><i style="width:${pct(x)}%"></i><b>${pct(x)}%</b></span>`,
        };
        return `<div class="g-row g-l${x.depth}${hot && (hot === x.key) ? ' is-hot' : ''}${sel === x.key ? ' is-sel' : ''}" data-key="${x.key}">
          <div class="g-cell">${cols.map(k => cell[k]).join('')}</div>
          <div class="g-track" style="width:${W}px">${base}${started}${bar}</div></div>`;
      }).join('');
      undated = list.filter(x => span(x)[0] == null).length;
      const held = well.contains(document.activeElement) ? document.activeElement.dataset : {};      // the row with the focus keeps it
      well.innerHTML = `<div class="gantt" style="--dw:${dw}px;--g-bg:${bg};--g-bgx:${bgOffset}px;--g-lw:${lwNow}px;--g-cols:${tmpl}">
        <div class="g-head"><div class="g-corner">${head}<span class="g-split" title="${esc(_t('拖曳調整表格寬度'))}"></span></div>${scale}</div>
        <div class="g-body">${rg ? `<span class="g-range" style="left:calc(var(--g-lw) + ${(Math.max(lo, rg.from ? dayNum(rg.from) : lo) - lo) * dw}px);width:${(Math.min(hi, rg.to ? dayNum(rg.to) : hi) - Math.max(lo, rg.from ? dayNum(rg.from) : lo) + 1) * dw}px"></span>` : ''}
          ${rows || `<p class="hint g-empty">${esc(rg ? _t('這段時間沒有符合的工作') : _t('沒有可顯示的卡片'))}</p>`}
          <span class="g-today" style="left:calc(var(--g-lw) + ${(T - lo) * dw + dw / 2}px)"></span>
          <svg class="g-deps" width="${W}" height="${list.length * RH}"></svg></div></div>`;
      if (held.toggle || held.open) well.querySelector(held.toggle ? `[data-toggle="${CSS.escape(held.toggle)}"]` : `[data-open="${CSS.escape(held.open)}"]`)?.focus({ preventScroll: true });
      drawDeps(list, at);
      if (center != null) well.scrollLeft = (center - lo) * dw - (well.clientWidth - lw()) / 2;
      painted();
    }
    const countText = () => _t("{0} 張卡片{1}", shown.filter(x => x.kind === 't').length, undated ? _t("，{0} 項未排日期", undated) : '');
    const lw = () => parseFloat(getComputedStyle(well.querySelector('.gantt') || well).getPropertyValue('--g-lw')) || 0;
    const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

    function drawDeps(list, at) {
      const svgEl = well.querySelector('.g-deps');
      if (!svgEl) return;
      const { lo, dw } = range;
      const byKey = new Map(list.map(x => [x.key, x]));
      // a hidden (folded) item is drawn at its closest visible ancestor
      const all = new Map(); list.forEach(x => { const rec = y => { all.set(y.key, y); y.kids.forEach(rec); }; rec(x); });
      const parentOf = new Map(); all.forEach(y => y.kids.forEach(k => parentOf.set(k.key, y)));
      const shown = key => { let y = all.get(key); while (y && !at.has(y.key)) y = parentOf.get(y.key); return y; };
      const out = [];
      list.forEach(x => (x.deps || []).forEach(d => {
        const a = shown(d.key) || null;
        if (!a || a.key === x.key) return;
        const [as, ae] = span(a), [bs] = span(x);
        if (ae == null || bs == null) return;
        const real = all.get(d.key) || a;
        const realEnd = span(real)[1];
        // a milestone may fall on its predecessor's last day; other work starts the day after (+ lag)
        const bad = realEnd != null && bs < realEnd + (d.lag || 0) + (x.milestone ? 0 : 1) && !CLOSED.has(real.status);
        const x1 = (ae - lo + 1) * dw - (a.milestone ? dw / 2 : 0), y1 = at.get(a.key) * RH + RH / 2;
        const x2 = (bs - lo) * dw + (x.milestone ? dw / 2 - 8 : 0), y2 = at.get(x.key) * RH + RH / 2;
        const lit = hot && (hot === a.key || hot === x.key || hot === d.key);
        const path = x2 - 8 >= x1 + 6
          ? `M${x1} ${y1} H${x1 + 6} V${y2} H${x2 - 4}`
          : `M${x1} ${y1} H${x1 + 6} V${y2 + (y2 > y1 ? -RH / 2 : RH / 2)} H${x2 - 10} V${y2} H${x2 - 4}`;
        const cls = `${bad ? 'bad' : ''}${lit ? ' hot' : ''}`;
        out.push(`<path class="${cls}" d="${path}"><title>${esc(real.title)} → ${esc(x.title)}${d.lag ? _t("（間隔 {0} 天）", d.lag) : ''}${bad ? _t('：開始得比前置任務完成還早') : ''}</title></path>
                  <polygon class="${cls}" points="${x2 - 5},${y2 - 4} ${x2 + 1},${y2} ${x2 - 5},${y2 + 4}"/>`);
      }));
      svgEl.innerHTML = out.join('');
    }

    /** the range's first day (or its last, when open at the start) near the left of the time line */
    function scrollRange(smooth) {
      const rg = rangeOn() ? TTBoard.range : null;
      if (!range || !rg) return scrollToday(smooth);
      const n = dayNum(rg.from || rg.to);
      const x = (n - range.lo) * range.dw - (rg.from ? 2 * range.dw : (well.clientWidth - lw()) * .7);
      well.scrollTo({ left: Math.max(0, x), behavior: smooth ? 'smooth' : 'auto' });
    }
    function scrollToday(smooth) {
      if (!range) return;
      const x = (todayNum() - range.lo) * range.dw - (well.clientWidth - lw()) * .3;   // today a third into the time line, not under the table
      well.scrollTo({ left: Math.max(0, x), behavior: smooth ? 'smooth' : 'auto' });
    }

    // ---------------------------------------------------------------- interaction
    const find = key => { let hit = null; items().forEach(x => { const rec = y => { if (y.key === key) hit = y; y.kids.forEach(rec); }; rec(x); }); return hit; };
    const parentOfKey = key => { let hit = null; items().forEach(x => { const rec = y => { y.kids.forEach(k => { if (k.key === key) hit = y; rec(k); }); }; rec(x); }); return hit; };

    /** One change of an item, stored at once (the same permissions as the card / subtask editor). → was it taken? Then: refresh() */
    async function change(x, body, what) {
      try {
        if (x.kind === 't') await TTBoard.save(x.id, body);
        else await api(`/api/tasks/${x.cardId}/comments/${x.id}/task`, { method: 'PUT', body });
        toast(_t('已儲存：{0}', what));
        return true;
      } catch (e) { toast(e.message, true); return false; }
    }
    /** The baseline of a card and all its subtasks, as in the editor: their current dates, or none */
    async function cardBaseline(x, clear) {
      try {
        const fresh = await api(`/api/tasks/${x.id}/baseline`, { method: 'POST', body: { clear } });
        Object.assign(x.card, { base_start: fresh.base_start, base_due: fresh.base_due });     // the card in hand shows it at once
        toast(clear ? _t('已清除基準線') : _t('已設定基準線（卡片與所有子任務）'));
      } catch (e) { toast(e.message, true); }
      await TTBoard.load(true).catch(() => {});      // the card's own dates and baseline come from the board's list
    }
    let last = Promise.resolve();                    // baseline changes go one after another (a date left by pressing a button, then the button)
    const inOrder = fn => { last = last.then(fn, fn); return last; };

    // ---- the text of a subtask is not among the rows: it comes with the comments of its card
    const known = new Map(), asked = new Map();      // card id → its comments: as they were last read; being read (again after every change)
    /** show(text, may it be changed, as it is stored): what is known, at once; and what it is now. show(null): it cannot be read. */
    async function textOf(x, show) {
      const say = () => {
        const c = known.get(x.cardId).get(x.id), own = c?.body && c.body.trim() !== (x.title || '').trim();
        show(own ? c.body : '', !!c?.can_edit_body, c?.body);
      };
      if (known.has(x.cardId)) say();
      if (!asked.has(x.cardId)) {
        const wait = api(`/api/tasks/${x.cardId}/comments`).then(cs => { if (asked.get(x.cardId) === wait) known.set(x.cardId, new Map(cs.map(c => [c.id, c]))); }, () => { asked.delete(x.cardId); });
        asked.set(x.cardId, wait);
      }
      await asked.get(x.cardId);
      if (known.has(x.cardId)) say(); else show(null, false);
    }
    /** → was it stored? was: the text it began with: somebody else's newer one is not written over */
    async function saveText(x, text, was) {
      if (x.kind === 't') return change(x, { description: text, if_match: { description: was } }, _t('說明'));
      try { await api(`/api/tasks/${x.cardId}/comments/${x.id}`, { method: 'PUT', body: { body: text, if_match: { body: was } } }); toast(_t('已儲存：{0}', _t('說明'))); return true; }
      catch (e) { toast(e.message, true); return false; }
    }

    // ---- the item in the panel
    const markRow = () => well.querySelectorAll('.g-row').forEach(r => r.classList.toggle('is-sel', r.dataset.key === sel));
    function select(key) { sel = key; markRow(); told(); }
    /** to an item that may be folded away */
    function goTo(key) { for (let p = parentOfKey(key); p; p = parentOfKey(p.key)) open.add(p.key); saveOpen(); sel = key; paint(); told(); }
    /** What the panel says of it that is worked out here */
    function about(x) {
      const [a, b, derived] = span(x), above = [];
      for (let p = parentOfKey(x.key), n = 0; p && n < 50; p = parentOfKey(p.key), n++) above.push(p);
      const line = a == null ? _t('未排日期') : x.milestone ? ymd(isoOf(b)) : _t('{0} – {1}（{2} 天）', ymd(isoOf(a)), ymd(isoOf(b)), b - a + 1) + (derived || x.kids.length ? _t('，由下層推算') : '');
      let leaf = x; while (leaf.kids.length) leaf = leaf.kids[0];          // where the dates of a summary are set: the first item at the lowest level
      return { up: above[0] || null, type: typeOf(x), typeName: TYPE_LABEL[typeOf(x)], st: statusOf(x.status), late: late(x, b), days: a == null ? null : b - a + 1, line, leaf, pct: pct(x),
        canEdit: x.canEdit && !(project && TTBoard.find(project)?.history), canPlan: x.canPlan && !(project && TTBoard.find(project)?.history),
        owners: x.kind === 't' ? (x.card?.assignees || []) : (x.raw?.assignee ? [x.raw.assignee] : []),
        deps: (x.deps || []).map(d => d.title + (d.lag ? _t("（+{0} 天）", d.lag) : '')),
        above: [x.kind === 't' ? null : x.card?.status, ...above.filter(p => p.kind !== 't').map(p => p.status)] };
    }
    const named = x => (x.prefix ? x.prefix + ' ' : '') + x.title;
    /** a day from a date box, with the hour the item has: how it is stored */
    const dated = (x, field, v) => (v ? withDay(field === 'start_at' ? x.start : x.due, dayNum(v)) : x.kind === 't' ? null : '');
    const STATES = x => (TTBoard.STATUSES || []).filter(s => s.key !== 'recurring' && (s.key !== 'overdue' || x.status === 'overdue')).map(s => [s.key, s.zh || s.label]);
    // the divider between the table and the time line: drag to widen the table (more columns appear)
    well.addEventListener('pointerdown', e => {
      const h = e.target.closest('.g-split');
      if (!h || e.button !== 0) return;
      e.preventDefault(); e.stopPropagation();
      const x0 = e.clientX, w0 = lw(), g = well.querySelector('.gantt');
      h.setPointerCapture(e.pointerId);
      const move = ev => { leftW = Math.max(260, Math.min(1100, w0 + ev.clientX - x0)); g.style.setProperty('--g-lw', leftW + 'px'); };
      const up = () => { h.removeEventListener('pointermove', move); h.removeEventListener('pointerup', up); TT.store.set('gantt-lw', leftW); paint(true); };
      h.addEventListener('pointermove', move);
      h.addEventListener('pointerup', up);
    }, true);
    function openItem(x) {
      if (state.linked && board) board.flash(x.cardId);
      if (x.kind === 't') TTBoard.openEditor(TTBoard.find(x.id) || x.card);
      else TTBoard.openNavigator(x.card, x.path);
    }
    well.addEventListener('click', e => {
      if (drag?.moved) return;
      const t = e.target.closest('[data-toggle]');
      if (t) { const k = t.dataset.toggle; open.has(k) ? open.delete(k) : open.add(k); saveOpen(); paint(); return; }
      const o = e.target.closest('.g-row');
      if (!o || e.target.closest('.g-split')) return;
      if (state.linked && board) { const x = find(o.dataset.key); if (x) board.flash(x.cardId); }
      select(o.dataset.key);
    });
    well.addEventListener('dblclick', e => {
      const o = e.target.closest('.g-row');
      const x = o && find(o.dataset.key);
      if (x) openItem(x);
    });
    well.addEventListener('mousemove', e => {
      if (drag) return;
      const row = e.target.closest('.g-row');
      const key = row?.dataset.key || null;
      if (key !== hot) {
        hot = key;
        well.querySelectorAll('.g-row.is-hot').forEach(r => r.classList.remove('is-hot'));
        row?.classList.add('is-hot');
        const list = items(); drawDeps(list, new Map(list.map((x, i) => [x.key, i])));
        if (state.linked && board) {
          kb.querySelectorAll('.kb-card.gantt-hot').forEach(c => c.classList.remove('gantt-hot'));
          const x = key && find(key);
          if (x) kb.querySelector(`.kb-card[data-id="${x.cardId}"]`)?.classList.add('gantt-hot');
        }
      }
      const bar = e.target.closest('.g-bar, .g-ms');
      if (!bar || !key) { tip.hidden = true; return; }
      const x = find(key);
      if (!x) return;
      const [a, b] = span(x);
      const deps = (x.deps || []).map(d => d.title + (d.lag ? _t("（+{0} 天）", d.lag) : ''));
      tip.innerHTML = `<b>${x.milestone ? '◆ ' : ''}${esc(x.title)}</b>
        <div>${x.milestone ? md(x.due) : _t("{0} – {1}（{2} 天）", md(isoOf(a)), md(isoOf(b)), b - a + 1)} · ${esc(statusOf(x.status).zh || '')} · ${pct(x)}%${x.who ? ' · ' + esc(x.who) : ''}</div>
        ${x.base_due || x.base_start ? `<div>${esc(TTBoard.baselineText({ ...x, due_at: x.due }))}</div>` : ''}
        ${x.started_at ? _t("<div>實際開始 {0}</div>", md(x.started_at)) : ''}
        ${deps.length ? _t("<div>前置：{0}</div>", esc(deps.join(_t('、')))) : ''}
        ${x.kids.length ? _t('<div class="hint">期間由下層推算 · 點一下看詳情，雙擊開啟</div>') : x.canPlan && !span(x)[2] ? _t('<div class="hint">拖曳改日期 · 點一下看詳情，雙擊開啟</div>') : _t('<div class="hint">點一下看詳情，雙擊開啟</div>')}`;
      tip.hidden = false;
      const r = tip.getBoundingClientRect();
      tip.style.left = Math.min(innerWidth - r.width - 8, e.clientX + 14) + 'px';
      tip.style.top = Math.min(innerHeight - r.height - 8, e.clientY + 16) + 'px';
    });
    well.addEventListener('mouseleave', () => {
      tip.hidden = true; hot = null;
      kb?.querySelectorAll('.kb-card.gantt-hot').forEach(c => c.classList.remove('gantt-hot'));
    });

    // drag: move the bar, or one of its edges; saved when released
    well.addEventListener('pointerdown', e => {
      const h = e.target.closest('[data-drag]');
      const bar = h && h.closest('.g-bar, .g-ms');
      if (!bar || !bar.classList.contains('can-drag') || e.button !== 0) return;
      const x = find(bar.closest('.g-row').dataset.key);
      if (!x) return;
      const [a, b] = span(x);
      drag = { x, mode: h.dataset.drag, a, b, x0: e.clientX, bar, left: parseFloat(bar.style.left), width: parseFloat(bar.style.width) || 0, delta: 0, moved: false };
      bar.setPointerCapture(e.pointerId);
      tip.hidden = true;
      e.preventDefault();
    });
    well.addEventListener('pointermove', e => {
      if (!drag) return;
      const dw = range.dw;
      const delta = Math.round((e.clientX - drag.x0) / dw);
      if (delta === drag.delta && drag.moved) return;
      drag.delta = delta;
      if (Math.abs(e.clientX - drag.x0) > 3) drag.moved = true;
      const { mode, bar } = drag;
      if (mode === 'move') bar.style.left = `${drag.left + delta * dw}px`;
      else if (mode === 'end') bar.style.width = `${Math.max(dw, drag.width + delta * dw)}px`;
      else if (mode === 'start') { const d = Math.min(delta, drag.b - drag.a); bar.style.left = `${drag.left + d * dw}px`; bar.style.width = `${drag.width - d * dw}px`; }
      bar.classList.add('is-dragging');
      bar.title = dragText();
    });
    const dragText = () => {
      const { mode, a, b, delta, x } = drag;
      if (x.milestone) return md(isoOf(b + delta));
      const s = mode === 'end' ? a : Math.min(a + delta, mode === 'start' ? b : a + delta), e2 = mode === 'start' ? b : Math.max(a, b + delta);
      return `${md(isoOf(mode === 'move' ? a + delta : s))} – ${md(isoOf(mode === 'move' ? b + delta : e2))}`;
    };
    well.addEventListener('pointerup', async () => {
      if (!drag) return;
      const d = drag;
      setTimeout(() => { drag = null; if (waiting && !(d.moved && d.delta)) paint(true); waiting = false; }, 0);
      if (!d.moved || !d.delta) { d.bar.classList.remove('is-dragging'); return; }       // a plain click opens it (click handler)
      const { x, mode, a, b, delta } = d;
      const body = {};
      if (x.milestone) body.due_at = withDay(x.due, b + delta);
      else if (mode === 'move') { if (x.start) body.start_at = withDay(x.start, a + delta); if (x.due) body.due_at = withDay(x.due, b + delta); }
      else if (mode === 'end') { const n = Math.max(a, b + delta); if (x.due) body.due_at = withDay(x.due, n); else body.start_at = withDay(x.start, n); }
      else { const n = Math.min(b, a + delta); if (x.start) body.start_at = withDay(x.start, n); else body.due_at = withDay(x.due, n); }
      try {
        if (x.kind === 't') await TTBoard.save(x.id, body);
        else await api(`/api/tasks/${x.cardId}/comments/${x.id}/task`, { method: 'PUT', body });
        toast(_t("「{0}」改為 {1}", x.title, x.milestone ? md(body.due_at) : `${md(body.start_at || x.start || body.due_at)} – ${md(body.due_at || x.due || body.start_at)}`));
        const newEnd = x.milestone ? b + delta : mode === 'move' ? b + delta : mode === 'end' ? Math.max(a, b + delta) : b;
        if (newEnd > b) await offerShift(x, newEnd, newEnd - b);
        await refresh(true);
      } catch (err) { toast(err.message, true); paint(); }
    });

    well.addEventListener('pointercancel', () => { if (drag) { drag = null; waiting = false; paint(true); } });

    /** The successors (and theirs) that now start before their predecessor ends: shift them by the same days? */
    async function offerShift(x, newEnd, days) {
      const all = new Map();
      items().forEach(r => { const rec = y => { all.set(y.key, y); y.kids.forEach(rec); }; rec(r); });
      const succ = key => [...all.values()].filter(y => (y.deps || []).some(d => d.key === key));
      const direct = succ(x.key).filter(y => { const d = y.deps.find(v => v.key === x.key); const st = span(y)[0]; return st != null && st < newEnd + (d.lag || 0) + (y.milestone ? 0 : 1); });
      if (!direct.length) return;
      const chain = new Map(direct.map(y => [y.key, y]));
      const queue = [...direct];
      while (queue.length) { const y = queue.shift(); succ(y.key).forEach(z => { if (!chain.has(z.key) && z.key !== x.key) { chain.set(z.key, z); queue.push(z); } }); }
      const list = [...chain.values()];
      const names = list.slice(0, 5).map(y => _t('「{0}」', y.title)).join(_t('、')) + (list.length > 5 ? _t(" 等 {0} 項", list.length) : '');
      if (!confirm(_t("「{0}」延後了 {1} 天，後續 {2} 項會比它更早開始：\n{3}\n\n要把它們一起順延 {4} 天嗎？", x.title, days, list.length, names, days))) return;
      try {
        const r = await api('/api/tasks/shift', { method: 'POST', body: { keys: list.filter(y => !y.kids.length || y.kind === 't').map(y => y.key), days } });
        toast(_t("已順延 {0} 項", r.moved.length) + (r.skipped.length ? _t("；{0} 項你沒有權限修改，未順延", r.skipped.length) : ''));
      } catch (e) { toast(e.message, true); }
    }

    // ---------------------------------------------------------------- refresh
    let pending = null;
    async function refresh(force = false) {
      asked.clear();
      // a history project (歷史區) is not on the board: its own subtasks, history included
      const archived = project && !TTBoard.tasks.some(t => t.id === project);
      try { subs = archived ? await TT.api(`/api/tasks/gantt?project=${project}`) : await TTBoard.ganttRows(force); } catch { /* the rows from before stay */ }
      if (force) await TTBoard.load(true).catch(() => {});
      paint(true);
    }
    // the board's cards were just (re)loaded — that is what 'tt:tasks' says: fetch only the Gantt's own rows.
    // (Reloading the cards here would fire 'tt:tasks' again: an endless loop that redraws the radar, the alert
    // list and the board several times a second.)
    const onTasks = () => { clearTimeout(pending); pending = setTimeout(() => { if (!well.isConnected) return cleanup(); refresh(false); }, 250); };
    const onView = () => { if (!well.isConnected) return cleanup(); if (state.linked) paint(true); };
    // the 時段 was chosen, changed or cleared: draw again (linked: the board's kb:view just did) and bring its start into view
    const onRange = () => { if (!well.isConnected) return cleanup(); if (!state.linked) paint(); if (!well.closest('[hidden]')) scrollRange(true); else rangeMoved = true; };
    let rangeMoved = false;
    const cleanup = () => { document.removeEventListener('tt:tasks', onTasks); document.removeEventListener('tt:range', onRange); kb?.removeEventListener('kb:view', onView); kb?.removeEventListener('mouseover', onCard); size.disconnect(); clearTimeout(pending); };
    document.addEventListener('tt:tasks', onTasks);
    document.addEventListener('tt:range', onRange);
    kb?.addEventListener('kb:view', onView);
    // the board points back: hovering a card lights up its rows
    const onCard = e => {
      if (!state.linked) return;
      const c = e.target.closest('.kb-card');
      well.querySelectorAll('.g-row.is-linked').forEach(r => r.classList.remove('is-linked'));
      if (c) well.querySelectorAll(`.g-row[data-key="t:${c.dataset.id}"]`).forEach(r => r.classList.add('is-linked'));
    };
    kb?.addEventListener('mouseover', onCard);

    // the columns that fit depend on the width: lay out again when it changes (window, split view, side panel)
    let lastW = 0;
    const size = new ResizeObserver(() => {
      const w = well.clientWidth;
      if (!well.isConnected || Math.abs(w - lastW) < 40) return;
      lastW = w;
      if (range) paint(true);
      if (rangeMoved && w) { rangeMoved = false; scrollRange(false); }   // chosen while the Gantt was hidden
    });
    size.observe(well);
    TTBoard.load().catch(() => {}).then(async () => { await refresh(false); if (rangeOn()) scrollRange(false); else scrollToday(false); });
    return {
      state, fixed, set, columns, unfoldAll, foldAll, exportCards, today: () => scrollToday(true), countText, refresh: () => refresh(true), stop: cleanup,
      get sel() { return sel; }, find, select, goTo, open: openItem, ymd, about, named, dated, states: STATES, change, inOrder, cardBaseline, textOf, saveText,
      drafts: new Map(),                             // key → a text of the panel that is not stored yet: it is there again when the item is
    };
  }

  /** The frame of the version before Vue. → what the page may do with it */
  function mount(host, opts = {}) {
    const board = opts.board || null;
    const well = el('div', { class: 'gantt-well', tabindex: '-1' });
    const side = el('aside', { class: 'gantt-side', hidden: true, 'aria-label': _t('項目詳情') });
    const tip = el('div', { class: 'gantt-tip', hidden: true });
    const editing = () => side.contains(document.activeElement);
    const g = chart({ well, tip, board, project: opts.project, chosen: () => paintSide(), painted: () => {
      paintTools();
      count.textContent = g.countText();
      if (g.sel && !editing()) paintSide();                 // not while a field there is being edited
    } });
    const { fixed } = g;

    // ---------------------------------------------------------------- toolbar
    const button = (icon, text, fn, title) => { const b = el('button', { class: 'btn btn-sm', type: 'button', ...(title ? { title } : {}), html: svg(icon) + text }); b.addEventListener('click', fn); return b; };
    const flip = (text, on, fn, f = {}) => { const s = el('label', { class: 'switch', ...f }, el('input', { type: 'checkbox', checked: on }), el('span', { class: 'track' }), el('span', { text })); s.firstChild.addEventListener('change', e => fn(e.target.checked)); return s; };
    const linkSw = board ? flip(_t('與看板連動'), g.state.linked, on => setLinked(on), { class: 'switch gantt-link', title: _t('開啟：顯示與看板相同的卡片（篩選、人員專注、標籤），點長條會在看板上指出卡片；關閉：甘特圖獨立篩選') }) : null;
    const zoomSeg = el('div', { class: 'segmented', role: 'group', title: _t('時間刻度') },
      ...[['day', _tc('scale', '日')], ['week', _tc('scale', '週')], ['month', _tc('scale', '月')]].map(([v, l]) => {
        const b = el('button', { type: 'button', dataset: { v }, text: l });
        b.addEventListener('click', () => g.set({ zoom: v }));
        return b;
      }));
    const search = el('input', { class: 'input input-sm gantt-q', type: 'search', placeholder: _t('搜尋卡片或子任務'), 'aria-label': _t('搜尋') });
    const who = el('select', { class: 'select input-sm gantt-who', 'aria-label': _t('顯示誰的工作') },
      el('option', { value: 'all', text: _t('全部') }), el('option', { value: 'mine', text: _t('只看我的') }));
    const soloTools = el('span', { class: 'gantt-solo-tools' }, search, who, flip(_t('隱藏完成／取消'), g.state.hideClosed, on => g.set({ hideClosed: on })));
    const undatedSw = flip(_t('隱藏未排日期'), g.state.hideUndated, on => g.set({ hideUndated: on }), { title: _t('沒有開始日、到期日，子任務也都沒有日期的卡片不列出') });
    const colBtn = button('list', _t('欄位'), e => { e.stopPropagation(); columnMenu(); }, _t('選擇表格要顯示的欄位'));
    const count = el('span', { class: 'hint gantt-count' });
    const tools = el('div', { class: 'gantt-tools' }, linkSw, soloTools, undatedSw, el('span', { class: 'spacer' }),
      button('chevron-down', _t('全部展開'), g.unfoldAll), button('chevron-right', _t('全部收合'), g.foldAll), button('clock', _t('今天'), g.today), zoomSeg, colBtn,
      button('download', _t('匯出'), g.exportCards, _t('匯出目前甘特圖上的卡片：Excel 甘特圖或 MS Project')), count);
    const legend = el('div', { class: 'gantt-legend' },
      el('span', { class: 'gl gl-ms', text: _t('里程碑') }), el('span', { class: 'gl gl-dep', text: _t('前置相依') }),
      el('span', { class: 'gl gl-bad', text: _t('排程衝突') }), el('span', { class: 'gl gl-base', text: _t('基準線') }),
      el('span', { class: 'gl gl-start', text: _t('實際開始') }), el('span', { class: 'gl gl-late', text: _t('逾期') }),
      el('span', { class: 'hint', text: opts.project && TTBoard.find(opts.project)?.history ? _t('歷史案件，只能檢視') : _t('拖曳長條改日期，拖邊緣改開始／到期') }));
    host.classList.add('gantt-host');
    host.replaceChildren(tools, legend, el('div', { class: 'gantt-main' }, well, side), tip);
    search.addEventListener('input', () => g.set({ q: search.value.trim().toLowerCase() }));
    who.addEventListener('change', () => g.set({ who: who.value }));
    const paintTools = () => {
      soloTools.hidden = g.state.linked || fixed;
      undatedSw.hidden = fixed;
      zoomSeg.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === g.state.zoom)));
    };
    function setLinked(on) { opts.onLinked?.(on); g.set({ linked: on }); }
    paintTools();
    opts.onLinked?.(g.state.linked);
    /** 「欄位」: tick the columns to show; the table widens to hold them (drag the divider to change it). */
    function columnMenu() {
      document.querySelector('.gantt-colmenu')?.remove();
      const pop = el('div', { class: 'gantt-colmenu', role: 'dialog', 'aria-label': _t('表格欄位') });
      // drag the rows (⋮⋮) to change the order of the columns, left to right = top to bottom
      let dragKey = null;
      const rowOf = k => {
        const box = el('input', { type: 'checkbox', checked: k === 'name' || g.columns.chosen.has(k), disabled: k === 'name' });
        box.addEventListener('change', () => { const on = new Set(g.columns.chosen); if (box.checked) on.add(k); else on.delete(k); g.columns.set({ chosen: on }); });
        const r = el('label', { class: 'gcm-row' + (k === 'name' ? ' is-fixed' : ''), draggable: 'true', dataset: { k } },
          el('span', { class: 'gcm-grip', 'aria-hidden': 'true', text: '⋮⋮' }), box,
          el('span', { text: k === 'name' ? _t('名稱（固定）') : g.columns.label(k) }));
        r.addEventListener('dragstart', e => { dragKey = k; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', k); requestAnimationFrame(() => r.classList.add('is-drag')); });
        r.addEventListener('dragend', () => { dragKey = null; paintMenu(); });
        r.addEventListener('dragover', e => {
          if (!dragKey || dragKey === k) return;
          e.preventDefault();
          const b = r.getBoundingClientRect(), after = e.clientY > b.top + b.height / 2;
          const next = g.columns.order.filter(x => x !== dragKey);
          next.splice(next.indexOf(k) + (after ? 1 : 0), 0, dragKey);
          if (next.join() !== g.columns.order.join()) {
            g.columns.set({ order: next });
            list.replaceChildren(...next.map(rowOf));
            list.querySelector(`[data-k="${dragKey}"]`)?.classList.add('is-drag');
          }
        });
        return r;
      };
      const list = el('div', { class: 'gcm-list' });
      const paintMenu = () => pop.replaceChildren(
        el('div', { class: 'gcm-head', text: _t('表格欄位（拖曳 ⋮⋮ 調整順序）') }),
        (list.replaceChildren(...g.columns.order.map(rowOf)), list),
        (() => {
          const all = el('button', { class: 'btn btn-sm btn-ghost', type: 'button', text: _t('全選') });
          all.addEventListener('click', () => { g.columns.set({ chosen: new Set(g.columns.order.filter(k => k !== 'name')) }); paintMenu(); });
          const reset = el('button', { class: 'btn btn-sm btn-ghost', type: 'button', text: _t('恢復預設') });
          reset.addEventListener('click', () => { const { chosen, order } = g.columns.first; g.columns.set({ chosen: new Set(chosen), order: [...order] }); paintMenu(); });
          return el('div', { class: 'gcm-foot' }, all, reset);
        })(),
        el('p', { class: 'hint', text: _t('表格太窄時，次要的欄位會先收起來；拖曳表格與時間軸之間的分隔線可以加寬。') }));
      paintMenu();
      document.body.append(pop);
      const r = colBtn.getBoundingClientRect();
      pop.style.top = `${Math.min(r.bottom + 6, innerHeight - pop.offsetHeight - 8)}px`;
      pop.style.left = `${Math.max(8, Math.min(r.right - pop.offsetWidth, innerWidth - pop.offsetWidth - 8))}px`;
      const shut = () => { pop.remove(); document.removeEventListener('mousedown', off); window.removeEventListener('hashchange', shut); };
      const off = e => { if (!pop.contains(e.target) && e.target !== colBtn) shut(); };
      setTimeout(() => document.addEventListener('mousedown', off), 0);
      window.addEventListener('hashchange', shut);           // the page was left
    }

    // ---------------------------------------------------------------- the panel
    /** The details of one item on the right (as OpenProject's split view), edited in place: each field is saved as
     *  soon as it changes. Double-click a row for the full editor. */
    const leave = () => { if (editing()) document.activeElement.blur(); };        // so the panel shows what was saved
    async function saveItem(x, body, what) { await g.change(x, body, what); leave(); await g.refresh(); }
    /** The baseline of the selected item: its text; for someone who may edit the card also the planned dates (a subtask on its own),
     *  set / reset (a subtask: its current dates; a card: the card and all its subtasks, as in the editor) and clear. */
    function baselineBox(x, edit) {
      const has = !!(x.base_due || x.base_start);
      const txt = has ? TTBoard.baselineText({ ...x, due_at: x.due }) : _t('還沒有設定');
      if (!edit || x.card?.can_edit === false) return txt;
      const dayOf = v => (v || '').slice(0, 10);
      const sub = x.kind !== 't';
      const set = el('button', { class: 'btn btn-sm btn-ghost', type: 'button', html: svg('flag') + TT.esc(has ? _t('重設基準線') : _t('設定基準線')),
        title: sub ? _t('把這一項目前的開始／到期日存成原定日期，不影響其他項目') : _t('把這張卡片與所有子任務目前的開始／到期日存成原定日期，之後可以看延誤天數') });
      const clear = has ? el('button', { class: 'btn btn-sm btn-ghost', type: 'button', html: svg('x') + TT.esc(_t('清除')) }) : null;
      if (!sub) {
        const run = clearIt => g.inOrder(async () => { await g.cardBaseline(x, clearIt); leave(); await g.refresh(); });
        set.addEventListener('click', () => { if (has && !confirm(_t('用目前的日期取代原本的基準線？'))) return; run(false); });
        clear?.addEventListener('click', () => run(true));
        return el('div', { class: 'gs-base' }, el('b', { text: txt }), el('div', { class: 'gs-actions-inline' }, set, clear));
      }
      const save = (bs, bd) => {
        if (bs && bd && bs > bd) { toast(_t('原定開始不能晚於原定到期'), true); leave(); g.refresh(); return; }
        g.inOrder(() => saveItem(x, { base_start: bs || null, base_due: bd || null }, _t('基準線')));
      };
      const dateIn = (v, label) => el('input', { class: 'input gs-in gs-date', type: 'date', value: dayOf(v), 'aria-label': label, title: label });
      const inS = dateIn(x.base_start, _t('原定開始')), inD = dateIn(x.base_due, _t('原定到期'));
      TT.onDateCommit(inS, v => save(dayOf(v), dayOf(x.base_due)));
      TT.onDateCommit(inD, v => save(dayOf(x.base_start), dayOf(v)));
      set.addEventListener('click', () => {
        const due = dayOf(x.due);
        if (!due) { toast(_t('這一項沒有到期日，請先設定日期，或直接填原定日期'), true); return; }
        if (has && !confirm(_t('用目前的日期取代原本的基準線？'))) return;
        save(x.milestone ? due : (dayOf(x.start) || due), due);
      });
      clear?.addEventListener('click', () => g.inOrder(() => saveItem(x, { base_start: null, base_due: null }, _t('基準線'))));
      return el('div', { class: 'gs-base' }, el('b', { text: txt }), el('div', { class: 'gs-dates' }, inS, el('span', { text: '–' }), inD),
        el('div', { class: 'gs-actions-inline' }, set, clear));
    }
    function paintSide() {
      const x = g.sel && g.find(g.sel);
      if (!x) { side.hidden = true; host.classList.remove('has-side'); return; }
      const at = g.about(x), { up, owners, deps, canEdit: edit } = at;
      const tips = TTBoard.TIPS || {};
      // a field row; `tip` adds a「!」with the same explanations as the card editor
      const row = (k, v, tip) => v == null || v === '' ? null : el('div', { class: 'gs-f' },
        el('span', {}, k, tip && tips[tip] ? TT.helpTip(tips[tip]) : null), typeof v === 'string' ? el('b', { text: v }) : v);
      const close = el('button', { class: 'icon-btn', type: 'button', 'aria-label': _t('關閉面板'), html: svg('x') });
      close.addEventListener('click', () => g.select(null));
      const openBtn = el('button', { class: 'btn btn-sm', type: 'button', html: svg('external') + _t('開啟完整編輯') });
      openBtn.addEventListener('click', () => g.open(x));
      const upBtn = up ? el('button', { class: 'gs-up', type: 'button', text: g.named(up) }) : null;
      upBtn?.addEventListener('click', () => g.goTo(up.key));

      // ---- title
      let title;
      if (edit) {
        title = el('input', { class: 'input gs-title-in', value: x.title, maxlength: '200', 'aria-label': _t('名稱') });
        title.addEventListener('keydown', e => {
          if (e.isComposing || e.keyCode === 229) return;                 // the input method's own keys
          if (e.key === 'Enter') { e.preventDefault(); title.blur(); } else if (e.key === 'Escape') { title.value = x.title; title.blur(); }
        });
        title.addEventListener('change', () => { const v = title.value.trim(); if (v && v !== x.title) saveItem(x, { title: v }, _t('名稱')); else title.value = x.title; });
      } else title = el('h3', { text: x.title });
      // ---- status (an item with items below follows them)
      let status;
      if (edit && !x.kids.length) {
        status = el('select', { class: 'select gs-in', 'aria-label': _t('狀態') }, ...g.states(x).map(([v, text]) => el('option', { value: v, text, selected: v === x.status })));
        status.addEventListener('change', () => {
          if (TTBoard.canceledAbove(at.above, status.value)) { status.value = x.status; return; }
          saveItem(x, { status: status.value }, _t('狀態'));
        });
      } else status = el('span', { class: 'g-st', style: { '--c': at.st.color }, title: x.kids.length ? _t('由下層彙總') : '' }, el('i'), at.st.zh || x.status);
      // ---- owner
      let who = el('b', { text: owners.map(TT.nameOf).join(_t('、')) || x.who || '—' });
      if (edit && (x.kind !== 't' || x.card?.can_assign !== false)) {
        const pick = TT.mentionInput(el('input', { class: 'input gs-in', placeholder: owners.length ? _t('改派給…') : _t('輸入姓名或帳號指派…') }),
          { onPick: p => saveItem(x, x.kind === 't' ? { assignees: [p.username] } : { assignee: p.username }, _t('負責')) });
        const clear = owners.length ? el('button', { class: 'btn btn-sm btn-ghost', type: 'button', text: _t('取消指派') }) : null;
        clear?.addEventListener('click', () => saveItem(x, x.kind === 't' ? { assignees: [] } : { assignee: '' }, _t('負責')));
        who = el('div', { class: 'gs-who' }, owners.length ? el('b', { text: owners.map(TT.nameOf).join(_t('、')) }) : null, pick, clear);
      }
      // ---- priority
      const pr = x.priority || 'normal';
      const PR = { low: _t('低'), normal: _t('一般'), high: _t('高') };
      let prio = el('b', { text: PR[pr] || pr });
      if (edit) {
        prio = el('select', { class: 'select gs-in', 'aria-label': _t('優先') }, ...Object.entries(PR).map(([k, l]) => el('option', { value: k, text: l, selected: k === pr })));
        prio.addEventListener('change', () => saveItem(x, { priority: prio.value }, _t('優先')));
      }
      // ---- dates (an item with items below spans them: not set by hand here)
      const dateIn = (v, field, label) => {
        const inp = el('input', { class: 'input gs-in gs-date', type: 'date', value: v ? v.slice(0, 10) : '', 'aria-label': label });
        TT.onDateCommit(inp, v => saveItem(x, { [field]: g.dated(x, field, v) }, label));       // when the typing is finished, not on every digit
        return inp;
      };
      let dates = at.line;
      if (edit && !x.kids.length) {
        dates = x.milestone ? dateIn(x.due, 'due_at', _t('日期'))
          : el('div', { class: 'gs-dates' }, dateIn(x.start, 'start_at', _t('起始日期')), el('span', { text: '–' }), dateIn(x.due, 'due_at', _t('完成日期')),
            at.days != null ? el('small', { class: 'hint', text: _tc('span', '{0} 天', at.days) }) : null);
      } else if (x.kids.length) {
        // a summary spans its work: point to where the dates are set
        const go = el('button', { class: 'gs-up', type: 'button', text: g.named(at.leaf) });
        go.addEventListener('click', () => g.goTo(at.leaf.key));
        dates = el('div', { class: 'gs-derived' }, el('b', { text: dates }),
          el('small', { class: 'hint' }, _t('有下層工作，期間由下層推算，不能在這裡設定。請到最底層的工作設定日期，例如：'), go));
      }
      let ms = null;
      if (edit && !x.kids.length) {
        ms = el('label', { class: 'gs-check' }, el('input', { type: 'checkbox', checked: !!x.milestone }), el('span', { text: _t('里程碑（只有一個日期）') }), TT.helpTip(tips.milestone));
        ms.querySelector('input').addEventListener('change', e => saveItem(x, { milestone: e.target.checked }, _t('里程碑')));
      }
      // ---- description: what is typed and not stored yet is there again when the panel is drawn again
      const descBox = el('div', { class: 'gs-descbox' });
      const paintDesc = (text, canEdit, was = text) => {
        if (descBox.contains(document.activeElement)) return;
        if (text === null) { descBox.replaceChildren(el('p', { class: 'hint', text: _t('無法讀取資料') })); return; }
        if (!canEdit) { descBox.replaceChildren(text ? TT.richText(text, null, { cls: 'gs-desc' }) : el('p', { class: 'hint', text: _t('沒有說明') })); return; }
        const ta = el('textarea', { class: 'textarea gs-desc-in', rows: '4', placeholder: _t('細節、步驟、注意事項…（輸入 @ 提到同事）') });
        ta.value = g.drafts.get(x.key) ?? text;
        TT.mentionInput(ta);
        const ok = el('button', { class: 'btn btn-sm btn-primary', type: 'button', html: svg('check') + _t('儲存說明'), hidden: !g.drafts.has(x.key) });
        ta.addEventListener('input', () => { ok.hidden = ta.value === text; if (ok.hidden) g.drafts.delete(x.key); else g.drafts.set(x.key, ta.value); });
        ok.addEventListener('click', async () => {
          const v = ta.value;
          if (await g.saveText(x, v, was) && g.drafts.get(x.key) === v) g.drafts.delete(x.key);
          leave();
          await g.refresh();
        });
        descBox.replaceChildren(ta, el('div', { class: 'gs-actions-inline' }, ok));
      };
      if (x.kind === 't') paintDesc(x.card?.description || '', edit && x.card?.can_edit_body !== false, x.card?.description);
      else {
        descBox.append(el('p', { class: 'hint', text: _t('讀取中…') }));
        let shown;                                     // (it is told twice: what is known, then what it is now)
        g.textOf(x, (text, may, was) => { const now = JSON.stringify([text, may, was]); if (now !== shown) { shown = now; paintDesc(text, edit && may, was); } });
      }

      side.replaceChildren(...[
        el('div', { class: 'gs-head' }, up ? el('div', { class: 'gs-parent' }, el('span', { text: _t('上層：') }), upBtn) : el('span', { class: 'hint', text: x.kind === 't' ? _t('主卡') : '' }), el('span', { class: 'spacer' }), close),
        el('div', { class: 'gs-title' }, el('span', { class: `g-type ty-${at.type}`, text: at.typeName }), el('code', { text: `#${x.code}` }), x.prefix ? el('span', { class: 'g-pfx', text: x.prefix }) : null, title),
        el('div', { class: 'gs-status' }, status, TT.helpTip(tips.status), at.late ? el('span', { class: 'g-d is-late', text: _t('逾期') }) : null),
        el('h4', { text: _t('人員') }), row(_t('負責'), who, 'owner'),
        el('h4', { text: _t('日期與進度') }),
        row(x.milestone ? _t('日期') : _t('期間'), dates, x.kids.length ? 'derived' : x.milestone ? 'milestone' : null), ms,
        row(_t('優先'), prio),
        row(_t('完成度'), `${at.pct}%`, 'pct'),
        row(_t('實際開始'), x.started_at ? ymd(x.started_at) : _t('還沒開始'), 'started'),
        row(_t('基準線'), baselineBox(x, edit), 'baseline'),
        row(_t('前置'), deps.length ? deps.join(_t('、')) : _t('沒有'), 'deps'),
        x.kids.length ? row(_t('下層'), _t('{0} 項', x.kids.length), 'below') : null,
        el('h4', { text: _t('說明') }), descBox,
        el('div', { class: 'gs-actions' }, openBtn,
          edit ? el('span', { class: 'hint', text: _t('改了就存；前置、附件、提醒等請開完整編輯') }) : el('span', { class: 'hint', text: _t('你只能檢視這個項目') }))].filter(Boolean));
      side.hidden = false;
      host.classList.add('has-side');
    }

    return {
      refresh: g.refresh,
      setLinked(v) { v = !!v && !!board; if (linkSw) linkSw.querySelector('input').checked = v; setLinked(v); },
      get linked() { return g.state.linked; },
    };
  }
  window.TTGantt = { mount, chart };
})();
