/* =============================================================================
   IPMS — task board (kanban) + reminders
   Columns: 週期工作 (recurring) / New / On going / Pending / On hold / Complete / Canceled.
   Recurring cards: at their deadline a prompt asks whether to close them; closing
   creates the next occurrence (server side, once) in the 週期工作 column.
   One-off cards past due move to 過期未結案 (server /sweep with the viewer's local time)
   and are listed in a reminder every day at board_overdue_remind_time (09:30) until closed.
   Cards have optional start and due dates ("YYYY-MM-DD" = all day, or with a time)
   and a reminder relative to the due date. Reminders show as a badge on the header
   bell, in the sidebar, as highlighted cards and — when allowed — as desktop
   notifications.
   ============================================================================= */
'use strict';

const TTBoard = window.TTBoard = (() => {
  const { api, el, svg, toast, store } = TT;
  /** a key that belongs to the IME (the Enter / Esc that picks or ends a composition): never a save, send or close.
   *  Some browsers send it with isComposing already false, but always as keyCode 229. */
  const ime = e => e.isComposing || e.keyCode === 229;
  /** A box that saves when it loses the focus repaints only once the mouse / finger press that moved the focus is
   *  over: the click that left it (a row's ⋯, the window's More …) still lands on what it was aimed at. */
  let pressing = false;
  document.addEventListener('pointerdown', () => { pressing = true; }, true);
  for (const t of ['pointerup', 'pointercancel']) document.addEventListener(t, () => { pressing = false; }, true);
  const afterPress = fn => {
    if (!pressing) { setTimeout(fn, 0); return; }
    let done = false;
    const go = () => {
      if (done) return;
      done = true;
      document.removeEventListener('pointerup', go, true); document.removeEventListener('pointercancel', go, true);
      setTimeout(fn, 0);                                  // after the click that follows the pointer-up
    };
    document.addEventListener('pointerup', go, true); document.addEventListener('pointercancel', go, true);
    setTimeout(go, 1500);                                 // a press that never ends (left the window): repaint anyway
  };

  const STATUSES = [
    { key: 'recurring', label: 'Recurring', zh: _tc('status', '週期工作'), color: '#14b8a6' },
    { key: 'overdue', label: 'Overdue', zh: _tc('status', '過期未結案'), color: '#e11d48' },
    { key: 'new', label: 'New', zh: _tc('status', '新建'), color: '#64748b' },
    { key: 'ongoing', label: 'On going', zh: _tc('status', '進行中'), color: '#3b82f6' },
    { key: 'pending', label: 'Pending', zh: _tc('status', '待確認'), color: '#f59e0b' },
    { key: 'onhold', label: 'On hold', zh: _tc('status', '暫緩'), color: '#a855f7' },
    { key: 'complete', label: 'Complete', zh: _tc('status', '完成'), color: '#10b981' },
    { key: 'canceled', label: 'Canceled', zh: _tc('status', '取消'), color: '#ef4444' },
  ];
  /** "On going（進行中）" in Chinese; just "On going" in English */
  const stName = s => TT_LANG === 'en' ? s.label : `${s.label}（${s.zh}）`;
  const STATUS = Object.fromEntries(STATUSES.map(s => [s.key, s]));
  const CLOSED = new Set(['complete', 'canceled']);
  const SEP = _t('、');                   // between the items of a list: 、 in Chinese, ", " in English
  const DOT = _t('・');                   // between the parts of a summary line: ・ in Chinese, " · " in English
  const PRIORITIES = [['low', _t('低')], ['normal', _t('一般')], ['high', _t('高')]];
  const REMINDS = [['', _t('不提醒')], ['0', _t('到期時')], ['15', _t('15 分鐘前')], ['60', _t('1 小時前')], ['1440', _t('1 天前')], ['2880', _t('2 天前')], ['10080', _t('1 週前')]];
  const ALL_DAY_REMIND_HOUR = 9;          // all-day cards are reminded at 09:00
  const WEEK = [_t('日'), _t('一'), _t('二'), _t('三'), _t('四'), _t('五'), _t('六')];
  const CLOSE_PROMPT_HOUR = 18;           // all-day recurring cards ask "close it?" at 18:00 on the due day
  const REPEATS = [['', _t('不重複')], ['daily', _t('每天')], ['weekdays', _t('每個工作日（一～五）')], ['weekly', _t('每週')], ['monthly', _t('每月')], ['yearly', _t('每年')]];
  const UNIT = { daily: _t('天'), weekly: _t('週'), monthly: _t('個月'), yearly: _t('年') };

  let tasks = [];
  let settings = {};
  let loading = null;
  const boards = new Set();               // re-render functions of mounted boards
  const bells = new Set();

  // ------------------------------------------------------------ custom tags
  // Free-text labels on a card; each name always gets the same colour, so a tag is recognised at a glance.
  // Clicking one filters every board to that tag (store 'kb-tag'); click again or ✕ to clear.
  const tagHue = TT.tagHue;
  let tagFilter = TT.store.get('kb-tag', null);
  const tagPass = t => !tagFilter || (t.tags || []).some(x => x.toLowerCase() === tagFilter.toLowerCase());
  function setTagFilter(name) {
    tagFilter = name && (!tagFilter || tagFilter.toLowerCase() !== name.toLowerCase()) ? name : null;
    TT.store.set('kb-tag', tagFilter);
    boards.forEach(fn => fn());
  }
  /** an administrator's colour for this tag (後台 → 設定 → 待辦看板), else none: automatic */
  const tagColor = name => ((settings && settings.board_tag_colors) || {})[name.toLowerCase()] || null;
  function tagChip(name, { onClick, onRemove } = {}) {
    const on = tagFilter && tagFilter.toLowerCase() === name.toLowerCase();
    const custom = tagColor(name);
    const c = el(onClick ? 'button' : 'span', { class: 'kb-tag' + (on ? ' on' : '') + (custom ? ' custom' : ''), type: onClick ? 'button' : null,
      style: custom ? { '--tag-c': custom } : { '--tag-h': tagHue(name) }, title: onClick ? (on ? _t("取消篩選 #{0}", name) : _t("只看標籤 #{0}", name)) : `#${name}` },
      el('span', { class: 'kb-tag-hash', text: '#' }), el('span', { text: name }));
    if (onClick) c.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); onClick(name); });
    if (onRemove) {
      const x = el('button', { class: 'kb-tag-x', type: 'button', 'aria-label': _t("移除標籤 {0}", name), html: svg('x') });
      x.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); onRemove(name); });
      c.append(x);
    }
    return c;
  }
  /** every tag in use on the cards loaded here, most used first */
  const knownTags = () => {
    const n = new Map();
    tasks.forEach(t => (t.tags || []).forEach(x => { const k = x.toLowerCase(); const v = n.get(k) || [x, 0]; v[1]++; n.set(k, v); }));
    return [...n.values()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(v => v[0]);
  };

  const pad = n => String(n).padStart(2, '0');
  const now = () => (window.TTClock && TTClock.now ? TTClock.now() : new Date());

  // ------------------------------------------------ people on a card (focus mode)
  /** 主責: the creator when they are also an assignee, else the first assignee, else the creator. */
  const leadOf = t => (t.owner && (t.assignees || []).find(a => a.id === t.owner.id)) || t.assignees?.[0] || t.owner || null;
  /** Everyone involved in a card and in what role, each with the status that counts for them:
   *  main (主責, the card's status), sub (a subtask assigned to them, the subtask's status),
   *  collab (@mentioned / other assignee / creator without a subtask of their own, the card's status). */
  function involvement(t) {
    const out = [];
    const lead = leadOf(t);
    if (lead) out.push({ p: lead, kind: 'main', status: t.status });
    const subs = t.subtasks?.items || [];
    subs.forEach(s => { if (s.assignee) out.push({ p: s.assignee, kind: 'sub', status: s.status, sub: s }); });
    const withSub = new Set(subs.map(s => s.assignee?.id).filter(x => x != null));
    const seen = new Set([lead?.id]);
    [...(t.assignees || []), ...(t.mentions || []), t.owner].forEach(p => {
      if (!p || seen.has(p.id) || withSub.has(p.id)) return;
      seen.add(p.id);
      const why = (t.assignees || []).some(a => a.id === p.id) ? _t('共同負責') : (t.mentions || []).some(m => m.id === p.id) ? _t('@協作') : _t('建立者');
      out.push({ p, kind: 'collab', status: t.status, why, counts: why !== _t('建立者'), done: !!p.done });
    });
    return out;
  }
  /** A card with (non-canceled) subtasks is a summary task: its status is computed from them. */
  const isSummary = t => (t.subtasks?.items || []).some(s => s.status !== 'canceled');
  const SUMMARY_HINT = _t('有子任務：子任務或協作人有變動時，狀態會自動更新；也可以自己改');
  /** still open under a card, at every level */
  const openSubs = t => [...(t.subtasks?.items || []), ...(t.subtasks?.below || [])].filter(s => !CLOSED.has(s.status)).length;
  /** Closing (complete / canceled) also closes everything still open below: say so first. n: how many are open. */
  function confirmClosing(status, title, n) {
    if (!CLOSED.has(status) || !n) return true;
    return confirm(status === 'complete' ? _t('「{0}」底下還有 {1} 個子任務沒結案，會一起改成 Complete（完成）。要繼續嗎？', title, n)
      : _t('「{0}」底下還有 {1} 個子任務沒結案，會一起改成 Canceled（取消）。要繼續嗎？', title, n));
  }
  /** still open under an item, at every level (kids: id → the items right below; st: an item's status) */
  const openBelow = (kids, id, st) => kids(id).reduce((n, k) => n + !CLOSED.has(st(k) || 'new') + openBelow(kids, k.id, st), 0);
  /** An item under something canceled cannot be open: what is above it has to change first. above: the statuses of
   *  its card and of the items above it. */
  function canceledAbove(above, status) {
    if (CLOSED.has(status) || !above.includes('canceled')) return false;
    toast(_t('上層已取消，這一項不能重新打開；請先改上層的狀態'), true);
    return true;
  }
  /** 卡住: how long a card has been stuck ("今天" / "3 天"). since is a UTC SQLite timestamp. */
  const isBlocked = t => !!t.blocked && !CLOSED.has(t.status);
  function blockedDays(since) {
    const at = Date.parse(String(since || '').replace(' ', 'T') + (/[zZ+]/.test(since || '') ? '' : 'Z'));
    return Number.isFinite(at) ? Math.floor((Date.now() - at) / 864e5) : 0;
  }
  /** "⛔ 卡住 3 天：reason" / "⛔ 卡住 今天：reason" (one sentence each, so English can word it) */
  const blockedText = (since, reason) => { const d = blockedDays(since); return d > 0 ? _t('⛔ 卡住 {0} 天：{1}', d, reason) : _t('⛔ 卡住 今天：{0}', reason); };
  /** Column load: 高負荷 from board_wip_high cards, 超量 from board_wip_over (admin setting; default ≤5 normal). */
  function wipLevel(n) {
    const high = Number(settings.board_wip_high) || 6, over = Math.max(Number(settings.board_wip_over) || 9, high + 1);
    return n >= over ? { cls: 'over', text: _t('超量'), tip: _t("{0} 張：超量（≥ {1}）", n, over) }
      : n >= high ? { cls: 'high', text: _t('高負荷'), tip: _t("{0} 張：高負荷（{1}～{2}）", n, high, over - 1) } : null;
  }
  const expanded = new Set();             // cards whose task tree is open
  /** Main card %: finished subtasks + collaborators who marked their part done, over all of them
   *  (canceled subtasks and a creator who only handed the card out do not count). */
  function progressOf(t) {
    const subs = (t.subtasks?.items || []).filter(s => s.status !== 'canceled');
    const collab = involvement(t).filter(x => x.kind === 'collab' && x.counts);
    const total = subs.length + collab.length;
    if (!total) return null;
    // a finished card is 100 %, whoever did not tick their own part
    const done = t.status === 'complete' ? total : subs.filter(s => s.status === 'complete').length + collab.filter(x => x.done).length;
    return { done, total, pct: Math.round(done / total * 100), subs: subs.length, collab: collab.length };
  }
  async function setCollabDone(t, p, done) {
    try { await api(`/api/tasks/${t.id}/collab/${p.id}/done`, { method: 'POST', body: { done } }); await load(true); }
    catch (e) { toast(e.message, true); }
  }

  // -------------------------------------------------- multi-select + Excel export
  const selection = new Set();            // card ids
  let selecting = false;
  let selBar = null;
  let tabbing = false;   // focus is moving because of a Tab press (set for that one key, see below)
  function setSelecting(on) {
    selecting = on;
    if (!on) selection.clear();
    document.body.classList.toggle('kb-selecting', on);
    paintSelBar();
    boards.forEach(f => f());
  }
  function toggleSelect(id, on = !selection.has(id)) {
    if (on) selection.add(id); else selection.delete(id);
    document.querySelectorAll(`.kb-card[data-id="${id}"]`).forEach(c => {
      c.classList.toggle('is-selected', on);
      const box = c.querySelector('.kb-select input'); if (box) box.checked = on;
    });
    document.querySelectorAll('.kb-col').forEach(paintColCheck);
    paintSelBar();
  }
  const shownIds = (scope = document) => [...new Set([...scope.querySelectorAll('.kb .kb-card[data-id]')].map(c => Number(c.dataset.id)))];
  function paintColCheck(col) {
    const box = col.querySelector('.kb-col-select input');
    if (!box) return;
    const ids = shownIds(col);
    const n = ids.filter(i => selection.has(i)).length;
    box.checked = !!ids.length && n === ids.length;
    box.indeterminate = n > 0 && n < ids.length;
  }
  function paintSelBar() {
    noteSelection();
    if (!selecting) { selBar?.remove(); selBar = null; return; }
    if (!selBar) {
      const count = el('strong', { class: 'kb-selbar-count' });
      const all = el('button', { class: 'btn btn-sm btn-ghost', type: 'button', html: svg('check') + _t('全選目前顯示的') });
      const none = el('button', { class: 'btn btn-sm btn-ghost', type: 'button', text: _t('清除選取') });
      const xls = el('button', { class: 'btn btn-sm btn-primary', type: 'button', title: _t('工作進度報告：一個分頁，主任務 > 子任務／協作（可在 Excel 左側 +／− 折疊），可直接列印'), html: svg('download') + _t('匯出報告') });
      const imp = el('button', { class: 'btn btn-sm btn-ghost', type: 'button', title: _t('把匯出的報告（可在 Excel 修改、新增列）匯回看板，先預覽再套用'), html: svg('upload') + _t('匯入報告…') });
      const byPeople = el('button', { class: 'btn btn-sm', type: 'button', title: _t('選人員或部門，匯出他們參與的所有卡片'), html: svg('users') + _t('依人員匯出…') });
      byPeople.addEventListener('click', () => exportByPeople());
      const done = el('button', { class: 'icon-btn', type: 'button', title: _t('結束選取（Esc）'), 'aria-label': _t('結束選取'), html: svg('x') });
      all.addEventListener('click', () => shownIds().forEach(i => toggleSelect(i, true)));
      none.addEventListener('click', () => [...selection].forEach(i => toggleSelect(i, false)));
      xls.addEventListener('click', async () => {
        exportReport([...selection], { sel: true });
      });
      imp.addEventListener('click', () => importXlsx());
      const delSel = el('button', { class: 'btn btn-sm btn-danger', type: 'button', title: _t('刪除選取的卡片（有刪除權限的）'), html: svg('trash') + _t('刪除') });
      const dailySel = window.TTDaily ? el('button', { class: 'btn btn-sm', type: 'button', title: _t('用公司日報範本，把選取的卡片產出一份日報（Excel）'), html: svg('file') + _t('日報') }) : null;
      dailySel?.addEventListener('click', () => {
        if (!selection.size) { toast(_t('先勾選卡片'), true); return; }
        const ok = [...selection].filter(id => TTDaily.applies(find(id)));
        if (!ok.length) { toast(_t('日報範本只用於標籤 {0} 的卡片或專案；選取的卡片都沒有這個標籤', TTDaily.tagText()), true); return; }
        if (ok.length < selection.size) toast(_t('只有 {0} 張有標籤 {1}，其他略過', ok.length, TTDaily.tagText()));
        TTDaily.open({ scope: 'cards', ids: ok });
      });
      delSel.addEventListener('click', () => deleteSelected());
      done.addEventListener('click', () => setSelecting(false));
      // a 時段 is on: what the ticked cards mean for the 時段工作報告 (only them, or every card shown but them)
      const mode = el('select', { class: 'input input-sm', 'aria-label': _t('時段工作報告：勾選的卡片') },
        el('option', { value: 'only', text: _t('只匯出勾選的') }), el('option', { value: 'exclude', text: _t('排除勾選的') }));
      mode.addEventListener('change', () => { rangeSelMode = mode.value === 'exclude' ? 'exclude' : 'only'; noteSelection(); });
      const rg = el('label', { class: 'kb-selbar-rg', title: _t('時段工作報告（「時段內的工作」的匯出報表，和這裡「匯出報告」勾「只含時段」時）要用勾選的卡片做什麼') },
        el('span', { text: _t('時段報表') }), mode);
      rg.mode = mode;
      selBar = el('div', { class: 'kb-selbar', role: 'toolbar', 'aria-label': _t('已選取的卡片') },
        el('span', { class: 'kb-selbar-text' }, count, el('span', { class: 'hint', text: _t('點卡片或欄位標題的方框勾選') })),
        all, none, el('span', { class: 'spacer' }), rg, delSel, imp, byPeople, dailySel, xls, done);
      selBar.rg = rg;
      // Tab onto a button half hidden at the edge of the sideways row (narrow screens) brings it into view. Only a Tab:
      // a mouse press, or focus coming back with the window, must not move the row from under the pointer
      selBar.addEventListener('focusin', e => { if (tabbing) e.target.scrollIntoView({ block: 'nearest', inline: 'nearest' }); });
      selBar.count = count;
      document.body.append(selBar);
    }
    selBar.count.textContent = _t("已選 {0} 張", selection.size);
    selBar.rg.hidden = !(range && document.querySelector('.kb-rg-tool'));     // only where the 時段 tool is (the board page)
    selBar.rg.mode.value = rangeSelMode;
  }
  document.addEventListener('tt:range', () => { if (selBar) paintSelBar(); });
  // the 時段 tool's 匯出報表 follows the selection (「已選 N 張」); a microtask, so a 全選 of many cards announces once
  let selNote = false;
  const noteSelection = () => { if (selNote) return; selNote = true; queueMicrotask(() => { selNote = false; document.dispatchEvent(new CustomEvent('tt:selection')); }); };
  document.addEventListener('keydown', e => { if (selecting && e.key === 'Escape' && !document.querySelector('.modal:not([hidden])')) setSelecting(false); });
  // the focus move is the Tab's default action, run before this timer
  document.addEventListener('keydown', e => { if (e.key === 'Tab' && selecting) { tabbing = true; setTimeout(() => { tabbing = false; }); } }, true);

  /** Download the cards as a one-sheet progress report (.xlsx): 主任務 > 子任務／協作. */
  async function exportXlsx(ids, extra = null) {
    try {
      const res = await fetch('/api/tasks/export', { method: 'POST', headers: { 'X-Tool-Table': '1', 'X-Lang': TT_LANG, 'Content-Type': 'application/json' }, body: JSON.stringify({ ids, ...TT.zoneBody(), ...(extra || {}) }) });
      if (!res.ok) {
        let msg = `HTTP ${res.status}`;
        try { msg = (await res.json()).detail || msg; } catch { /* not json */ }
        throw new Error(msg);
      }
      const blob = await res.blob();
      const cd = res.headers.get('Content-Disposition') || '';
      const m = /filename\*=UTF-8''([^;]+)/i.exec(cd);
      const name = m ? decodeURIComponent(m[1]) : extra?.format === 'mspdi' ? 'project.xml' : 'cards.xlsx';
      const url = URL.createObjectURL(blob);
      const a = el('a', { href: url, download: name });
      document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
      toast(extra ? _t("已匯出：{0}", name) : _t("已匯出 {0} 張卡片：{1}", ids.length, name));
    } catch (e) { toast(_t('匯出失敗：') + e.message, true); }
  }

  /** Export format: the report (Excel), the report + a 甘特圖 sheet (Excel), or Microsoft Project XML. Remembers the last choice. */
  function formatField() {
    const FORMATS = [['xlsx', _t('工作進度報告（Excel）'), _t('樹狀表，可在 Excel 修改後匯回')],
      ['gantt', _t('報告＋甘特圖（Excel）'), _t('多一個「甘特圖」分頁：狀態色長條、里程碑、今天、基準線，A3 橫向列印')],
      ['mspdi', _t('MS Project（XML）'), _t('Microsoft Project、ProjectLibre 可直接開啟：階層、前置任務、里程碑、基準線、負責人')]];
    let fmt = TT.store.get('export-format', 'xlsx');
    if (!FORMATS.some(f => f[0] === fmt)) fmt = 'xlsx';
    const scale = el('select', { class: 'select input-sm', 'aria-label': _t('甘特圖刻度') },
      ...[['auto', _t('自動（依期間長短）')], ['day', _t('每欄一天')], ['week', _t('每欄一週')], ['month', _t('每欄一個月')]]
        .map(([v, l]) => el('option', { value: v, text: l, selected: v === TT.store.get('export-scale', 'auto') })));
    scale.addEventListener('change', () => TT.store.set('export-scale', scale.value));
    const box = el('div', { class: 'kb-fmt', role: 'radiogroup', 'aria-label': _t('匯出格式') });
    let noMs = false;                                   // 時段工作報告: no MS Project format
    const pick = () => (noMs && fmt === 'mspdi' ? 'xlsx' : fmt);
    const paint = () => box.replaceChildren(...FORMATS.map(([v, l, h]) => {
      const off = noMs && v === 'mspdi', on = v === pick();
      const r = el('input', { type: 'radio', name: 'kb-fmt', value: v, checked: on, disabled: off });
      r.addEventListener('change', () => { fmt = v; TT.store.set('export-format', v); paint(); });
      return el('label', { class: 'kb-fmt-opt' + (on ? ' is-on' : '') + (off ? ' is-off' : '') }, r,
        el('span', {}, el('strong', { text: l }), el('small', { text: off ? _t('時段工作報告只有 Excel 格式') : h }), v === 'gantt' && on ? scale : null));
    }));
    paint();
    return { el: box, value: () => ({ format: pick(), scale: scale.value }), period(on) { noMs = on; paint(); } };
  }

  /** Ask for the format, then export these cards. opts.sel: the multi-select bar's ticked cards (the 時段 path then
   *  follows the bar's 「時段報表」 choice and the list's left-out rows; other callers export exactly these ids). */
  function exportReport(ids, opts = {}) {
    if (!ids.length) { toast(_t('先勾選要匯出的卡片'), true); return; }
    const f = formatField();
    const go = el('button', { class: 'btn btn-primary', type: 'button', html: svg('download') + _t('匯出') });
    const cancel = el('button', { class: 'btn btn-ghost', type: 'button', text: _t('取消') });
    // a 時段 is on: the period report of these cards (時段摘要 first, then the report of the matching items only).
    // Only where the range is shown (the board page and what opens from it): a project page's export is the full report
    let only = null, onlyRow = null, plan = null, modeNote = null;
    const head = el('h3', { html: svg('download') + _t("匯出 {0} 張卡片", ids.length) });
    if (range && document.querySelector('.kb-rg-tool.is-on')) {
      // the board's 時段 tool: its list's left-out rows, and 排除勾選的 of the multi-select bar (this path only)
      plan = opts.sel && selecting && rangeLive?.alive() ? rangeLive.plan() : null;
      const n = plan ? plan.n : rangeItems(ids);
      only = el('input', { type: 'checkbox', checked: n > 0, disabled: !n });
      const left = plan && (plan.exSel ? plan.other : plan.outN);
      onlyRow = el('label', { class: 'kb-exp-range' + (n ? '' : ' is-off') }, only,
        el('span', {}, el('strong', { text: _t('只含時段 {0}（時段工作報告）', rangeText()) }),
          plan?.exSel ? el('small', { class: 'kb-exp-mode', text: _t('依多選列的「排除勾選的」：匯出看板目前顯示的卡片，不含已選的 {0} 張', ids.length) }) : null,
          el('small', { text: n ? _t('第一頁「時段摘要」：數量、人員、本期完成、逾期、進行中、下期預定；「工作報告」只列這段時間符合的 {0} 項和它們的上層', n)
            : plan?.outN ? _t('符合的工作都已排除：勾回要匯出的項目，或按「全部包含」')
            : plan?.exSel ? _t('這段時間沒有符合的工作，沒有可以匯出的內容') : _t('已選的卡片在這段時間沒有符合的工作') }),
          n && left ? el('small', { text: _t('「時段內的工作」取消勾選的 {0} 項不匯出', left) }) : null));
      // the old report (box unticked) is always the ticked cards: 排除勾選的 is for the 時段工作報告 only
      modeNote = plan?.exSel ? el('p', { class: 'hint kb-exp-modenote', text: _t('沒勾「只含時段」時是一般報告：匯出已選的 {0} 張卡片（「排除勾選的」只用於時段工作報告）', ids.length) }) : null;
      const sync = () => {
        f.period(only.checked);
        if (modeNote) modeNote.hidden = only.checked;
        head.innerHTML = svg('download') + TT.esc(only.checked && plan?.exSel ? _t('匯出看板顯示的卡片（不含已選的 {0} 張）', ids.length) : _t("匯出 {0} 張卡片", ids.length));
      };
      only.addEventListener('change', sync);
      sync();
    }
    const wrap = el('div', { class: 'modal' },
      el('div', { class: 'modal-card kb-exp', role: 'dialog', 'aria-modal': 'true', 'aria-label': _t('匯出') },
        el('div', { class: 'modal-head' }, head),
        el('div', { class: 'modal-body' }, onlyRow, modeNote, f.el),
        el('div', { class: 'modal-foot' }, cancel, go)));
    const close = () => { wrap.remove(); document.removeEventListener('keydown', onKey, true); };
    const onKey = e => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
    document.addEventListener('keydown', onKey, true);
    cancel.addEventListener('click', close);
    go.addEventListener('click', async () => {
      go.disabled = true;
      try {
        if (only?.checked && range && plan) await exportXlsx(plan.ids, { ...periodBody(plan.text, f.value()), ...(plan.exclude ? { exclude: plan.exclude } : {}) });
        else await exportXlsx(ids, only?.checked && range ? periodBody(_t('已選 {0} 張卡片', ids.length), f.value()) : f.value());
        close();
      } finally { go.disabled = false; }
    });
    document.body.append(wrap);
    go.focus();
  }

  /** 依人員匯出: pick people (or whole departments), statuses and the kind of work → one report of what they take part in. */
  function exportByPeople(preset = []) {
    if (selecting) setSelecting(false);
    const people = new Map();
    const add = p => { if (p && p.id != null && !people.has(p.id)) people.set(p.id, p); };
    tasks.forEach(t => { add(t.owner); (t.assignees || []).forEach(add); (t.mentions || []).forEach(add); (t.subtasks?.items || []).forEach(x => add(x.assignee)); });
    (meInfo.team || []).forEach(add);
    if (meInfo.user) add(meInfo.user);
    const noDept = _t('未設定部門');
    const byDept = new Map();
    [...people.values()].sort((a, b) => TT.nameOf(a).localeCompare(TT.nameOf(b), 'zh-Hant'))
      .forEach(p => { const d = p.department || noDept; if (!byDept.has(d)) byDept.set(d, []); byDept.get(d).push(p); });
    const depts = [...byDept.keys()].sort((a, b) => (a === noDept) - (b === noDept) || a.localeCompare(b, 'zh-Hant'));
    const chosen = new Set(preset.filter(id => people.has(id)));
    const pickedStatus = new Set();
    let kind = 'all';
    const search = el('input', { class: 'input', type: 'search', placeholder: _t('搜尋姓名或帳號…') });
    const list = el('div', { class: 'kb-exp-people' });
    const go = el('button', { class: 'btn btn-primary', type: 'button' });
    const only = el('label', { class: 'switch' }, el('input', { type: 'checkbox', checked: true }), el('span', { class: 'track' }),
      el('span', { text: _t('只列這些人負責的子任務（他們主責或共同負責的卡片列出全部）') }));
    const paintGo = () => { go.disabled = !chosen.size; go.innerHTML = svg('download') + _t("匯出 {0} 人的報告", chosen.size); };
    function paintList() {
      const q = search.value.trim().toLowerCase();
      list.replaceChildren(...depts.map(d => {
        const ps = byDept.get(d).filter(p => !q || TT.nameOf(p).toLowerCase().includes(q) || (p.username || '').toLowerCase().includes(q));
        if (!ps.length) return null;
        const all = ps.every(p => chosen.has(p.id));
        const head = el('label', { class: 'kb-exp-dept' }, el('input', { type: 'checkbox', checked: all }), el('strong', { text: d }), el('span', { class: 'hint', text: _t("{0} 人", ps.length) }));
        head.querySelector('input').addEventListener('change', e => { ps.forEach(p => e.target.checked ? chosen.add(p.id) : chosen.delete(p.id)); paintList(); });
        return el('div', { class: 'kb-exp-group' }, head, el('div', { class: 'kb-exp-names' }, ...ps.map(p => {
          const box = el('input', { type: 'checkbox', checked: chosen.has(p.id) });
          box.addEventListener('change', () => { box.checked ? chosen.add(p.id) : chosen.delete(p.id); paintList(); });
          return el('label', { class: 'kb-exp-name' }, box, TT.avatar(p, 20), el('span', { text: TT.nameOf(p) }));
        })));
      }).filter(Boolean));
      paintGo();
    }
    search.addEventListener('input', paintList);
    const stBox = el('div', { class: 'kb-exp-status' }, ...STATUSES.filter(x => x.key !== 'recurring').map(x => {
      const b = el('input', { type: 'checkbox' });
      b.addEventListener('change', () => { b.checked ? pickedStatus.add(x.key) : pickedStatus.delete(x.key); });
      return el('label', { class: 'kb-exp-st', style: { '--c': x.color } }, b, el('i'), el('span', { text: x.zh }));
    }));
    const kindSeg = el('div', { class: 'segmented', role: 'group' }, ...[['all', _t('全部')], ['ops', _t('一般')], ['project', _t('專案')]].map(([v, l]) => {
      const b = el('button', { type: 'button', dataset: { v }, text: l, 'aria-pressed': String(v === kind) });
      b.addEventListener('click', () => { kind = v; kindSeg.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', String(x.dataset.v === kind))); });
      return b;
    }));
    const cancel = el('button', { class: 'btn btn-ghost', type: 'button', text: _t('取消') });
    const fmtField = formatField();
    const wrap = el('div', { class: 'modal' },
      el('div', { class: 'modal-card kb-exp', role: 'dialog', 'aria-modal': 'true', 'aria-label': _t('依人員匯出') },
        el('div', { class: 'modal-head' }, el('h3', { html: svg('download') + _t('依人員匯出工作進度報告') })),
        el('div', { class: 'modal-body' },
          el('div', { class: 'field' }, el('span', { class: 'field-label', text: _t('人員（勾部門＝整個部門）') }), search, list),
          el('div', { class: 'field' }, el('span', { class: 'field-label', text: _t('狀態（不勾＝全部）') }), stBox),
          el('div', { class: 'field' }, el('span', { class: 'field-label', text: _t('類型') }), kindSeg),
          only,
          el('div', { class: 'field' }, el('span', { class: 'field-label', text: _t('格式') }), fmtField.el)),
        el('div', { class: 'modal-foot' }, cancel, go)));
    const close = () => { wrap.remove(); document.removeEventListener('keydown', onKey, true); };
    const onKey = e => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
    document.addEventListener('keydown', onKey, true);
    cancel.addEventListener('click', close);
    go.addEventListener('click', async () => {
      go.disabled = true;
      try {
        await exportXlsx([], { people: [...chosen], statuses: [...pickedStatus], kind, only_people: only.querySelector('input').checked, ...fmtField.value() });
        close();
      } finally { paintGo(); }
    });
    paintList();
    document.body.append(wrap);
    search.focus();
  }

  /** Import a report (same layout as the export): pick a file → preview what changes → apply. */
  function importXlsx() {
    if (selecting) setSelecting(false);          // the selection bar would sit on top of the dialog
    const KIND = { card: _t('主任務'), sub: _t('子任務'), collab: _t('協作') };
    const ACT = { create: [_t('新增'), 'create'], update: [_t('更新'), 'update'], unchanged: [_t('不變'), 'same'], error: [_t('錯誤'), 'error'], skip: [_t('略過'), 'skip'] };
    const input = el('input', { type: 'file', accept: '.xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', hidden: true });
    const pickBtn = el('button', { class: 'btn', type: 'button', html: svg('upload') + _t('選擇 Excel 檔…') });
    const fileName = el('span', { class: 'hint', text: _t('用「匯出報告」產生的檔案；可在 Excel 修改狀態、日期、負責人，或新增列（系統ID 留空＝新增）') });
    const body = el('div', { class: 'kb-imp-body' });
    const apply = el('button', { class: 'btn btn-primary', type: 'button', disabled: true, html: svg('check') + _t('套用') });
    const cancel = el('button', { class: 'btn btn-ghost', type: 'button', text: _t('關閉視窗') });
    let file = null;
    const wrap = el('div', { class: 'modal' },
      el('div', { class: 'modal-card kb-imp', role: 'dialog', 'aria-modal': 'true', 'aria-label': _t('匯入報告') },
        el('div', { class: 'modal-head' }, el('h3', { html: svg('upload') + _t('匯入工作進度報告') })),
        el('div', { class: 'modal-body' }, el('div', { class: 'kb-imp-pick' }, pickBtn, fileName, input), body),
        el('div', { class: 'modal-foot' }, cancel, apply)));
    const close = () => { wrap.remove(); document.removeEventListener('keydown', onKey, true); };
    const onKey = e => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
    document.addEventListener('keydown', onKey, true);
    cancel.addEventListener('click', close);
    pickBtn.addEventListener('click', () => input.click());
    async function send(doApply) {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('apply', doApply ? 'true' : 'false');
      const res = await fetch('/api/tasks/import.xlsx', { method: 'POST', headers: { 'X-Tool-Table': '1', 'X-Lang': TT_LANG }, body: fd });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || `HTTP ${res.status}`);
      return data;
    }
    function paint(r) {
      const c = r.counts || {};
      const ppl = r.people || { rows: [], create: 0, departments: [] };
      const todo = (c.create || 0) + (c.update || 0) + (r.applied ? 0 : ppl.create || 0);
      const chips = el('div', { class: 'kb-imp-counts' }, ...Object.entries(ACT).filter(([k]) => c[k]).map(([k, [label, cls]]) =>
        el('span', { class: `kb-imp-badge is-${cls}`, text: `${label} ${c[k]}` })));
      const rows = r.rows.map(o => {
        const [label, cls] = ACT[o.action] || [o.action, 'same'];
        const notes = [...o.changes.map(t => el('div', { text: t })), ...o.warnings.map(t => el('div', { class: 'warn', text: '⚠ ' + t })),
          ...o.errors.map(t => el('div', { class: 'err', text: '✕ ' + t }))];
        return el('tr', { class: `k-${o.kind}` + (o.done ? ' is-done' : '') },
          el('td', { class: 'num', text: o.row }), el('td', { text: KIND[o.kind] || o.kind }),
          el('td', { class: 'title', text: (o.kind === 'card' ? '' : '└ ') + (o.title || '') }),
          el('td', {}, el('span', { class: `kb-imp-badge is-${cls}`, text: o.done ? `✓ ${label}` : label })),
          el('td', { class: 'notes' }, ...notes));
      });
      body.replaceChildren(
        el('div', { class: 'kb-imp-sum' }, r.applied ? el('strong', { text: _t('已套用：') }) : el('strong', { text: _t('預覽：') }), chips,
          el('span', { class: 'hint', text: r.applied ? '' : (c.error ? _t('有錯誤的列不會匯入（底下的子任務一併略過），可以修正後重新選檔') : _t('確認無誤後按「套用」')) })),
        ppl.rows.length ? el('div', { class: 'kb-imp-people' },
          el('strong', { text: _t("人員（{0} 個部門）", ppl.departments.length) }),
          el('span', { text: _t('{0}：{1}', (r.applied ? _t("已建立 {0} 位", ppl.rows.filter(p => p.done).length) : _t("新增 {0} 位", ppl.create))
            + (ppl.rows.some(p => p.action === 'exists') ? _t("，{0} 位已存在", ppl.rows.filter(p => p.action === 'exists').length) : ''),
            ppl.departments.join(SEP)) }),
          ...ppl.rows.filter(p => p.errors.length).map(p => el('div', { class: 'err', text: '✕ ' + _t('{0}：{1}', p.username, p.errors.join(_t('；'))) })),
          el('span', { class: 'hint', text: _t('示範人員只存在這個系統，不能登入，也不會寫入 AD；可在後台「備份與匯入 → 示範資料」一鍵移除') })) : '',
        el('div', { class: 'kb-imp-table' }, el('table', {},
          el('thead', {}, el('tr', {}, ...[_t('列'), _t('類型'), _t('項目'), _t('動作'), _t('內容')].map(h => el('th', { text: h })))),
          el('tbody', {}, ...rows))));
      apply.disabled = r.applied || !todo;
      apply.innerHTML = svg('check') + (r.applied ? _t('已套用') : _t("套用 {0} 筆", todo));
    }
    input.addEventListener('change', async () => {
      file = input.files[0];
      input.value = '';
      if (!file) return;
      fileName.textContent = file.name;
      body.replaceChildren(el('p', { class: 'hint', text: _t('讀取中…') }));
      apply.disabled = true;
      try { paint(await send(false)); }
      catch (e) { body.replaceChildren(el('p', { class: 'kb-imp-error', text: e.message })); }
    });
    apply.addEventListener('click', async () => {
      apply.disabled = true;
      try {
        const r = await send(true);
        paint(r);
        await load(true);
        const n = r.rows.filter(o => o.done).length;
        toast(_t("已匯入 {0} 筆", n) + (r.counts.error ? _t("，{0} 筆有錯誤", r.counts.error) : ''), !!r.counts.error);
      } catch (e) { toast(_t('匯入失敗：') + e.message, true); apply.disabled = false; }
    });
    document.body.append(wrap);
  }

  // ------------------------------------------------------------------ data
  function load(force = false) {
    if (!loading || force) loading = api('/api/tasks').then(t => { tasks = t; changed(); return tasks; });
    return loading;
  }
  let anaCache = { at: 0, data: null, wait: null };
  async function projectAnalysis(force = false) {
    if (!force && anaCache.data && Date.now() - anaCache.at < 15000) return anaCache.data;
    if (!anaCache.wait) anaCache.wait = api('/api/tasks/projects/analysis').then(d => {
      const first = !anaCache.data;
      anaCache = { at: Date.now(), data: d, wait: null };
      if (first) boards.forEach(f => f());                 // project cards show their health once it is known
      document.dispatchEvent(new Event('tt:analysis'));
      return d;
    }).catch(e => { anaCache.wait = null; throw e; });
    return anaCache.wait;
  }
  const projHealth = id => anaCache.data?.projects.find(p => p.id === id) || null;
  const isProject = t => (t.kind || 'ops') === 'project';
  function changed() {
    anaCache.at = 0; ganttCache.at = 0;
    rangeMemo = null;                                         // 時段搜尋: a card saved in place keeps the same list
    setTimeout(() => projectAnalysis(true).catch(() => {}), 300);
    boards.forEach(f => f());
    // 時段搜尋 looks at every subtask: fetch them again, then the boards follow
    if (range) ganttRows(true).then(() => boards.forEach(f => f())).catch(() => {});
    refreshAlerts();
    document.dispatchEvent(new Event('tt:tasks'));            // e.g. the home page radar
  }
  const byStatus = s => tasks.filter(t => t.status === s).sort((a, b) => a.sort_order - b.sort_order || a.id - b.id);

  async function save(id, body) {
    const before = id && tasks.find(x => x.id === id);
    const t = id ? await api(`/api/tasks/${id}`, { method: 'PUT', body }) : await api('/api/tasks', { method: 'POST', body });
    const i = tasks.findIndex(x => x.id === t.id);
    if (i >= 0) tasks[i] = t; else tasks.push(t);
    changed();
    if (t.repeat && t.status === 'complete' && before && before.status !== 'complete') {
      await load(true);
      announceNext(t);
    }
    if (body.due_at !== undefined || body.status) sweep();
    return t;
  }
  async function remove(id) {
    await api(`/api/tasks/${id}`, { method: 'DELETE' });
    tasks = tasks.filter(t => t.id !== id);
    changed();
  }
  /** Ask, then delete a card / project (editor, project page). True when it was deleted.
   *  title: the one shown where 刪除 was pressed (the editor's, renamed a moment ago, before the board has it). */
  async function deleteCard(task, title = null) {
    task = find(task.id) || task;                                  // the board's copy: the editor's may be older (subtasks added since)
    const heavy = !!task.subtasks?.total || isProject(task);      // more than the card goes: the word must be typed
    if (!await TT.confirmDanger({ title: _t("刪除「{0}」？", title || task.title), type: heavy ? _t('刪除') : '',
      lines: [task.subtasks?.total ? _t('底下所有子任務（含各層下層）、工時、留言與附件會一併刪除。') : '',
        isProject(task) ? _t('歸屬這個專案的一般卡片會保留，只是不再屬於任何專案') : '', _t('刪除後無法復原。')] })) return false;
    try {
      await remove(task.id); toast(_t('已刪除'));
      if (location.hash === `#/project/${task.id}`) location.hash = '#/projects';     // its page is gone
      return true;
    } catch (err) { toast(err.message, true); return false; }
  }
  /** 選取模式 →「刪除」: the selected cards one may delete. */
  async function deleteSelected() {
    const picked = [...selection].map(id => tasks.find(t => t.id === id)).filter(Boolean);
    const ok = picked.filter(t => t.can_delete !== false && !t.history);
    if (!ok.length) { toast(_t('選取的卡片你都沒有刪除權限'), true); return; }
    const skip = picked.length - ok.length;
    const projects = ok.filter(isProject).length;
    if (!await TT.confirmDanger({ title: _t('刪除選取的 {0} 張卡片？', ok.length) + (projects ? _t('（含 {0} 個專案）', projects) : ''), type: _t('刪除'),
      lines: [skip ? _t('另外 {0} 張沒有刪除權限，會略過。', skip) : '', _t('底下所有子任務、工時、留言與附件會一併刪除，刪除後無法復原。')] })) return;
    let done = 0;
    for (const t of ok) {
      try { await api(`/api/tasks/${t.id}`, { method: 'DELETE' }); tasks = tasks.filter(x => x.id !== t.id); selection.delete(t.id); done++; }
      catch (e) { toast(_t('{0}：{1}', t.title, e.message), true); }
    }
    changed(); paintSelBar();
    toast(_t('已刪除 {0} 張卡片', done));
  }
  async function moveTo(id, status, index) {
    document.body.classList.remove('kb-is-dragging');
    const t = tasks.find(x => x.id === id);
    if (!t) return;
    const below = t.status !== status && CLOSED.has(status) ? openSubs(t) : 0;
    if (!confirmClosing(status, t.title, below)) { changed(); return; }
    const col = byStatus(status).filter(x => x.id !== id);
    col.splice(Math.max(0, Math.min(index, col.length)), 0, t);
    const wasClosed = CLOSED.has(t.status);
    t.status = status;
    col.forEach((x, i) => { x.sort_order = i; });
    changed();                                            // optimistic
    try {
      const r = await api('/api/tasks/reorder', { method: 'POST', body: { status, ids: col.map(x => x.id) } });
      if (r.created && r.created.length) { await load(true); announceNext(t); }
      else if (below) { await load(true); toast(status === 'complete' ? _t("「{0}」完成 🎉", t.title) : _t('「{0}」已取消', t.title)); }
      else if (status === 'complete' && !wasClosed) toast(_t("「{0}」完成 🎉", t.title));
    } catch (err) { toast(err.message, true); load(true); }
  }

  const localNow = () => { const d = now(); return `${isoDate(d)}T${hm(d)}`; };
  const isPast = (dueAt, at = now()) => {
    if (!dueAt) return false;
    const n = `${isoDate(at)}T${hm(at)}`;
    return dueAt.length === 10 ? dueAt < n.slice(0, 10) : dueAt < n;
  };
  /** Ask the server to move past-due one-off cards to 過期未結案 (and back when postponed) */
  let sweeping = null;
  function sweep() {
    if (sweeping) return sweeping;
    sweeping = api('/api/tasks/sweep', { method: 'POST', body: { now: localNow() } })
      .then(async r => {
        if (r.moved.length || r.restored.length) {
          await load(true);
          if (r.moved.length) toast(_t("⏰ {0} 張卡片已過期未結案，移到「過期未結案」", r.moved.length));
        }
      })
      .catch(() => {})
      .finally(() => { sweeping = null; });
    return sweeping;
  }

  /** Close a card through the server (recurring → next occurrence is created once) */
  async function complete(t, asked = false) {
    if (!asked && !confirmClosing('complete', t.title, openSubs(t))) return null;
    const r = await api(`/api/tasks/${t.id}/complete`, { method: 'POST', body: { today: isoDate(now()) } });
    await load(true);
    if (r.next) announceNext(r.task, r.next); else toast(_t("「{0}」完成 🎉", t.title));
    return r;
  }
  function announceNext(t, next) {
    next = next || tasks.find(x => x.id === (tasks.find(y => y.id === t.id) || t).next_id);
    toast(next ? _t("「{0}」已結案；下一次 {1} 已排入「週期工作」", t.title, fmt(next.due_at, true)) : _t("「{0}」完成 🎉", t.title));
  }

  // ----------------------------------------------------------------- dates
  function parse(v) {
    if (!v) return null;
    const [d, tm] = v.split('T');
    const [y, m, dd] = d.split('-').map(Number);
    const [h, mi] = tm ? tm.split(':').map(Number) : [0, 0];
    return { date: new Date(y, m - 1, dd, h, mi), allDay: !tm };
  }
  const endOfDay = d => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59);
  const dueMoment = v => { const p = parse(v); return p && (p.allDay ? endOfDay(p.date) : p.date); };
  function remindMoment(t) {
    if (t.remind === null || t.remind === undefined || !t.due_at) return null;
    const p = parse(t.due_at);
    const base = p.allDay ? new Date(p.date.getFullYear(), p.date.getMonth(), p.date.getDate(), ALL_DAY_REMIND_HOUR) : p.date;
    return new Date(base.getTime() - t.remind * 60000);
  }
  const dayDiff = (a, b) => Math.round((new Date(a.getFullYear(), a.getMonth(), a.getDate()) - new Date(b.getFullYear(), b.getMonth(), b.getDate())) / 86400000);
  const hm = d => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  function fmt(v, withWeekday = false) {
    const p = parse(v);
    if (!p) return '';
    const d = p.date;
    let s = `${d.getMonth() + 1}/${d.getDate()}`;
    if (d.getFullYear() !== now().getFullYear()) s = `${d.getFullYear()}/${s}`;
    if (withWeekday) s += _t('（{0}）', WEEK[d.getDay()]);
    if (!p.allDay) s += ` ${hm(d)}`;
    return s;
  }
  const fmtMin = m => { m = Math.round(m || 0); const h = Math.floor(m / 60); return h ? `${h}h${m % 60 ? ` ${m % 60}m` : ''}` : `${m}m`; };
  const isoDay = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const fmtMoment = d => _t('{0}（{1}）{2}', `${d.getMonth() + 1}/${d.getDate()}`, WEEK[d.getDay()], hm(d));
  const isoDate = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const dayOnly = d => new Date(d.getFullYear(), d.getMonth(), d.getDate());

  // ------------------------------------------------------------ recurrence
  // Same rules as the server (app/routes/tasks.py) — used for previews and labels.
  function stepDate(d, rule, every) {
    const add = n => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
    const isoDay = x => x.getDay() || 7;
    if (rule === 'daily') return add(every);
    if (rule === 'weekdays') { let n = 1; while ([0, 6].includes(add(n).getDay())) n++; return add(n); }
    if (rule.startsWith('weekly')) {
      const days = (rule.includes(':') ? rule.split(':')[1] : String(isoDay(d))).split(',').map(Number).sort((a, b) => a - b);
      const later = days.filter(x => x > isoDay(d));
      if (later.length) return add(later[0] - isoDay(d));
      return add(1 - isoDay(d) + 7 * every + days[0] - 1);
    }
    if (rule.startsWith('monthly')) {
      const day = rule.includes(':') ? Number(rule.split(':')[1]) : d.getDate();
      const y = d.getFullYear(), m = d.getMonth() + every;
      return new Date(y, m, Math.min(day, new Date(y, m + 1, 0).getDate()));
    }
    if (rule === 'yearly') {
      const y = d.getFullYear() + every;
      return d.getMonth() === 1 && d.getDate() === 29 && new Date(y, 1, 29).getMonth() !== 1 ? new Date(y, 1, 28) : new Date(y, d.getMonth(), d.getDate());
    }
    return null;
  }
  /** Next due string (missed periods skipped, like the server) */
  function nextDue(dueAt, rule, every = 1) {
    if (!dueAt || !rule) return null;
    const today = dayOnly(now());
    let d = stepDate(dayOnly(parse(dueAt).date), rule, every);
    for (let i = 0; d && d < today && i < 5000; i++) d = stepDate(d, rule, every);
    return d ? isoDate(d) + dueAt.slice(10) : null;
  }
  function repeatText(rule, every = 1, dueAt = null) {
    if (!rule) return '';
    const kind = rule.split(':')[0];
    const each = every > 1 ? _t("每 {0} {1}", every, UNIT[kind] || '') : { daily: _t('每天'), weekly: _t('每週'), monthly: _t('每月'), yearly: _t('每年') }[kind];
    if (kind === 'weekdays') return _t('每個工作日');
    if (kind === 'weekly') {
      const days = (rule.split(':')[1] || '').split(',').filter(Boolean).map(Number);
      return days.length ? _tc('repeat', '{0}{1}', each, days.map(x => WEEK[x % 7]).join(SEP)) : each;     // 每週一、四 / Weekly on Mon, Thu
    }
    if (kind === 'monthly') { const day = rule.split(':')[1] || (dueAt ? Number(dueAt.slice(8, 10)) : ''); return _t("{0} {1} 日", each, day); }
    if (kind === 'yearly' && dueAt) { const p = parse(dueAt).date; return `${each} ${p.getMonth() + 1}/${p.getDate()}`; }
    return each;
  }
  /** When a recurring card asks "close it?" */
  function closeMoment(t) {
    const p = parse(t.due_at);
    if (!p) return null;
    return p.allDay ? new Date(p.date.getFullYear(), p.date.getMonth(), p.date.getDate(), CLOSE_PROMPT_HOUR) : p.date;
  }

  /** How a card stands right now: due / start state and their labels */
  function timing(t, at = now()) {
    const out = { due: null, dueText: '', start: null, startText: '' };
    const closed = CLOSED.has(t.status);
    const soonDays = Number(settings.board_due_soon_days ?? 2);
    if (t.due_at) {
      const p = parse(t.due_at);
      const days = dayDiff(p.date, at);
      const time = p.allDay ? '' : ` ${hm(p.date)} `;
      if (closed) { out.due = 'done'; out.dueText = _t("{0} 到期", fmt(t.due_at)); }
      else if (at > dueMoment(t.due_at)) {
        out.due = 'overdue';
        const late = dayDiff(at, p.date);
        out.dueText = late >= 1 ? _t("逾期 {0} 天", late) : _t("已逾期（{0}）", hm(p.date));
      }
      else if (days === 0) { out.due = 'today'; out.dueText = _t("今天{0}到期", time); }
      else if (days === 1) { out.due = 'soon'; out.dueText = _t("明天{0}到期", time); }
      else if (days <= soonDays) { out.due = 'soon'; out.dueText = _t("{0} 天後到期", days); }
      else { out.due = 'later'; out.dueText = _t("{0} 到期", fmt(t.due_at)); }
    }
    if (t.start_at && !closed) {
      const p = parse(t.start_at);
      if (at < p.date) {
        const d = dayDiff(p.date, at);
        out.start = 'waiting';
        out.startText = d === 0 ? _t("今天 {0} 開始", hm(p.date)) : d === 1 ? _t('明天開始') : d <= 7 ? _t("{0} 天後開始", d) : _t("{0} 開始", fmt(t.start_at));
      } else if (t.status === 'new') {
        out.start = 'due';
        out.startText = _t('該開始了');
      }
    }
    return out;
  }

  // ---------------------------------------------------------------- alerts
  /** Cards that need attention: overdue, due today, reminder time passed, or should have started */
  function alerts(at = now()) {
    const list = [];
    for (const card of tasks) {                                     // subtasks assigned to me, on any card I can see
      for (const sub of card.subtasks?.mine || []) {
        if (CLOSED.has(card.status)) continue;
        const t = { id: card.id, sub: sub.id, title: _t('{0}（{1}）', sub.title, card.title), status: sub.status, due_at: sub.due_at, start_at: sub.start_at, remind: sub.remind ?? null };
        const tm = timing(t, at);
        const rm = remindMoment(t);
        if (tm.due === 'overdue') list.push({ t, card, kind: 'overdue', text: _t('子任務') + tm.dueText, rank: 0 });
        else if (rm && at >= rm) list.push({ t, card, kind: 'remind', text: _t('子任務') + (tm.dueText || _t("{0} 到期", fmt(t.due_at))), rank: 1 });
        else if (tm.due === 'today') list.push({ t, card, kind: 'today', text: _t('子任務') + tm.dueText, rank: 2 });
        else if (tm.start === 'due') list.push({ t, card, kind: 'start', text: _t("子任務開始日 {0}，還在 New", fmt(t.start_at)), rank: 3 });
      }
    }
    for (const t of tasks) {
      if (CLOSED.has(t.status) || t.mine === false) continue;     // admins see every card, but are reminded of their own
      const tm = timing(t, at);
      const rm = remindMoment(t);
      if (tm.due === 'overdue') list.push({ t, kind: 'overdue', text: tm.dueText, rank: 0 });
      else if (rm && at >= rm) list.push({ t, kind: 'remind', text: tm.dueText || _t("{0} 到期", fmt(t.due_at)), rank: 1 });
      else if (tm.due === 'today') list.push({ t, kind: 'today', text: tm.dueText, rank: 2 });
      else if (tm.start === 'due') list.push({ t, kind: 'start', text: _t("開始日 {0}，還在 New", fmt(t.start_at)), rank: 3 });
    }
    return list.sort((a, b) => a.rank - b.rank || (dueMoment(a.t.due_at) || 0) - (dueMoment(b.t.due_at) || 0));
  }
  const alertKey = a => [a.t.id + (a.t.sub ? `.${a.t.sub}` : ''), a.kind, a.t.due_at || '', a.t.start_at || '', a.t.remind ?? ''].join('|');
  const KIND = { overdue: _t('已逾期'), remind: _t('到期提醒'), today: _t('今天到期'), start: _t('該開始了') };

  let firstCheck = true;
  function refreshAlerts() {
    const list = alerts();
    const unread = notes.filter(n => !n.read).length;
    document.querySelectorAll('[data-board-badge]').forEach(b => { b.textContent = list.length + unread; b.hidden = !(list.length + unread); });
    bells.forEach(f => f(list));
    notify(list);
    checkClosePrompts();
  }

  // ----------------------------------------------- recurring: "close it?" prompt
  let prompting = null;                                   // { id, due, close }
  const snoozed = (t, at) => { const z = store.get('board-snooze', {})[t.id]; return z && z.due === t.due_at && z.until > at.getTime(); };
  function snooze(t, minutes) {
    const all = store.get('board-snooze', {});
    for (const [k, v] of Object.entries(all)) if (v.until < Date.now()) delete all[k];   // tidy
    all[t.id] = { due: t.due_at, until: Date.now() + minutes * 60000 };
    store.set('board-snooze', all);
  }
  function dueForClose(at = now()) {
    return tasks.filter(t => t.mine !== false && t.repeat && t.due_at && !CLOSED.has(t.status) && at >= closeMoment(t) && !snoozed(t, at))
      .sort((a, b) => closeMoment(a) - closeMoment(b));
  }
  function checkClosePrompts() {
    if (!started) return;
    if (prompting) {
      const t = tasks.find(x => x.id === prompting.id);
      if (!t || CLOSED.has(t.status) || t.due_at !== prompting.due) prompting.close();   // closed elsewhere
      return;
    }
    if (document.querySelector('.modal:not([hidden])')) return;                        // never interrupt another dialog
    const t = dueForClose()[0];
    if (t) showClosePrompt(t);
    else checkOverdueDaily();
  }

  // ------------------------------------- one-off cards past due: daily reminder
  const overdueOpen = () => tasks.filter(t => t.mine !== false && !t.repeat && t.due_at && !CLOSED.has(t.status) && isPast(t.due_at))
    .sort((a, b) => a.due_at.localeCompare(b.due_at));
  function remindTimeToday(at = now()) {
    const m = /^(\d{1,2}):(\d{2})$/.exec(settings.board_overdue_remind_time || '') || [0, 9, 30];
    return new Date(at.getFullYear(), at.getMonth(), at.getDate(), Number(m[1]), Number(m[2]));
  }
  function checkOverdueDaily() {
    const at = now();
    const list = overdueOpen();
    if (!list.length || at < remindTimeToday(at) || store.get('board-overdue-day') === isoDate(at)) return;
    if (document.querySelector('.modal:not([hidden])')) return;
    showOverdueDialog(list);
  }

  function showOverdueDialog(list) {
    store.set('board-overdue-day', isoDate(now()));            // once a day (also when the page is reloaded)
    const rows = el('div', { class: 'kb-od-list' });
    const paintRows = () => {
      const open = overdueOpen().filter(t => list.some(x => x.id === t.id));
      if (!open.length) { close(); toast(_t('過期的卡片都結案了 🎉')); return; }
      count.textContent = open.length;
      rows.replaceChildren(...open.map(t => {
        const tm = timing(t);
        const doneBtn = el('button', { class: 'btn btn-sm btn-primary', type: 'button', html: svg('check') + _t('結案') });
        const openBtn = el('button', { class: 'btn btn-sm', type: 'button', html: svg('edit') + _t('開啟') });
        doneBtn.addEventListener('click', async () => {
          doneBtn.disabled = openBtn.disabled = true;
          try { if (await complete(t)) paintRows(); else doneBtn.disabled = openBtn.disabled = false; } catch (err) { toast(err.message, true); doneBtn.disabled = openBtn.disabled = false; }
        });
        openBtn.addEventListener('click', () => { close(); openEditor(t); });
        return el('div', { class: 'kb-od-row' },
          el('div', { class: 'kb-od-text' },
            el('strong', {}, t.priority === 'high' ? el('span', { class: 'kb-flag', html: svg('flag') }) : null, t.title),
            el('span', { class: 'kb-od-meta' },
              el('span', { class: 'kb-chip due-overdue', html: svg('clock') + `<span>${tm.dueText}</span>` }),
              el('span', { text: _t("到期 {0} · {1}", fmt(t.due_at, true), STATUS[t.status]?.zh || '') }))),
          el('div', { class: 'kb-od-actions' }, openBtn, doneBtn));
      }));
    };
    const count = el('span', { class: 'badge badge-alert' });
    const ok = el('button', { class: 'btn btn-primary', type: 'button', text: _t('知道了') });
    const goBoard = el('a', { class: 'btn btn-ghost', href: '/#/board', html: svg('kanban') + _t('開啟看板') });
    const time = settings.board_overdue_remind_time || '09:30';
    const wrap = el('div', { class: 'modal kb-close kb-od' },
      el('div', { class: 'modal-card kb-close-card kb-od-card', role: 'alertdialog', 'aria-modal': 'true', 'aria-label': _t('過期未結案提醒') },
        el('div', { class: 'modal-head' }, el('h3', { html: svg('bell') + _t('過期未結案提醒') }), count),
        el('div', { class: 'modal-body' },
          el('p', { class: 'kb-close-q', text: _t('這些卡片已經過了到期日，還沒結案：') }),
          rows,
          el('p', { class: 'hint', text: _t("每天 {0} 會再提醒一次，直到結案為止。若要延後，請在卡片裡改到期日。", time) })),
        el('div', { class: 'modal-foot' }, goBoard, el('span', { class: 'spacer' }), ok)));
    function close() {
      if (!wrap.isConnected) return;
      wrap.remove();
      document.removeEventListener('keydown', onKey);
      if (!document.querySelector('.modal:not([hidden])')) document.body.classList.remove('modal-open');
    }
    const onKey = e => { if (e.key === 'Escape') close(); };
    ok.addEventListener('click', close);
    goBoard.addEventListener('click', close);
    document.addEventListener('keydown', onKey);
    document.body.append(wrap);
    document.body.classList.add('modal-open');
    paintRows();
    setTimeout(() => ok.focus(), 30);
    if (canNotify()) {
      const n = new Notification(_t("過期未結案：{0} 張卡片", list.length), {
        body: list.slice(0, 4).map(t => '• ' + _t('{0}（{1}）', t.title, timing(t).dueText)).join('\n') + (list.length > 4 ? '\n…' : ''),
        tag: 'tt-overdue-daily', icon: '/assets/app/icon-192.png', requireInteraction: true,
      });
      n.onclick = () => { window.focus(); n.close(); };
    }
  }

  function showClosePrompt(t) {
    const tm = timing(t);
    const next = nextDue(t.due_at, t.repeat, t.repeat_every || 1);
    const waiting = dueForClose().length - 1;
    const later = el('button', { class: 'btn btn-ghost', type: 'button', html: svg('clock') + _t('1 小時後再問') });
    const open = el('button', { class: 'btn', type: 'button', html: svg('edit') + _t('開啟卡片') });
    const done = el('button', { class: 'btn btn-primary', type: 'button', html: svg('check') + _t('結案並排下一次') });
    const wrap = el('div', { class: 'modal kb-close' },
      el('div', { class: 'modal-card kb-close-card', role: 'alertdialog', 'aria-modal': 'true', 'aria-label': _t('週期工作到期') },
        el('div', { class: 'modal-head' }, el('h3', { html: svg('repeat') + _t('週期工作到期') })),
        el('div', { class: 'modal-body' },
          el('div', { class: 'kb-close-title' }, t.priority === 'high' ? el('span', { class: 'kb-flag', html: svg('flag') }) : null, el('strong', { text: t.title })),
          t.description ? TT.richText(t.description, [t.owner, ...(t.assignees || []), ...(t.mentions || [])], { cls: 'kb-close-desc' }) : null,
          el('div', { class: 'kb-chips' },
            el('span', { class: `kb-chip due-${tm.due || 'later'}`, html: svg('clock') + `<span>${tm.dueText || fmt(t.due_at)}</span>` }),
            el('span', { class: 'kb-chip repeat', html: svg('repeat') + `<span>${repeatText(t.repeat, t.repeat_every, t.due_at)}</span>` })),
          el('p', { class: 'kb-close-q', text: _t('這一次完成了嗎？') }),
          el('p', { class: 'hint', text: _t("結案後這張會移到「Complete」，並自動複製一張到「週期工作」，到期日 {0}。", fmt(next, true)) }),
          waiting > 0 ? el('p', { class: 'hint', text: _t("還有 {0} 張週期工作等你確認。", waiting) }) : null),
        el('div', { class: 'modal-foot' }, later, el('span', { class: 'spacer' }), open, done)));

    const close = () => {
      wrap.remove();
      document.removeEventListener('keydown', onKey);
      if (!document.querySelector('.modal:not([hidden])')) document.body.classList.remove('modal-open');
      prompting = null;
      setTimeout(checkClosePrompts, 400);                 // next one in the queue
    };
    const onKey = e => { if (e.key === 'Escape') { snooze(t, 60); close(); } };
    prompting = { id: t.id, due: t.due_at, close };
    later.addEventListener('click', () => { snooze(t, 60); close(); toast(_t('1 小時後會再問一次')); });
    open.addEventListener('click', () => { snooze(t, 10); close(); openEditor(t); });
    done.addEventListener('click', async () => {
      if (!confirmClosing('complete', t.title, openSubs(t))) return;
      [done, later, open].forEach(b => { b.disabled = true; });
      done.innerHTML = svg('check') + _t('處理中…');
      try { await complete(t, true); close(); } catch (err) { toast(err.message, true); [done, later, open].forEach(b => { b.disabled = false; }); }
    });
    document.addEventListener('keydown', onKey);
    document.body.append(wrap);
    document.body.classList.add('modal-open');
    setTimeout(() => done.focus(), 30);

    // desktop notification once per occurrence
    const key = `${t.id}|${t.due_at}`;
    const told = store.get('board-close-told', []);
    if (canNotify() && !told.includes(key)) {
      const n = new Notification(_t("週期工作到期：{0}", t.title), { body: _t('這一次完成了嗎？點這裡結案並排下一次。'), tag: 'tt-close-' + key, icon: '/assets/app/icon-192.png', requireInteraction: true });
      n.onclick = () => { window.focus(); n.close(); };
      store.set('board-close-told', [...told.slice(-50), key]);
    }
  }

  function canNotify() {
    return settings.board_notify !== false && 'Notification' in window && Notification.permission === 'granted';
  }
  function notify(list) {
    const seen = new Set(store.get('board-notified', []));
    const fresh = list.filter(a => !seen.has(alertKey(a)));
    store.set('board-notified', list.map(alertKey));     // only keep what is still active
    if (!fresh.length) { firstCheck = false; return; }
    const open = () => { window.focus(); if (location.pathname === '/') location.hash = '#/board'; else location.href = '/#/board'; };
    // on page load, one summary instead of a burst
    if (firstCheck && fresh.length > 1) {
      const title = _t("{0} 個待辦需要注意", fresh.length);
      const body = fresh.slice(0, 4).map(a => _t('{0}：{1}', KIND[a.kind], a.t.title)).join('\n') + (fresh.length > 4 ? '\n…' : '');
      if (canNotify()) { const n = new Notification(title, { body, tag: 'tt-board-summary', icon: '/assets/app/icon-192.png' }); n.onclick = open; }
      else toast(`🔔 ${title}`);
    } else {
      fresh.forEach(a => {
        if (canNotify()) {
          const n = new Notification(_t('{0}：{1}', KIND[a.kind], a.t.title), { body: a.text, tag: 'tt-' + alertKey(a), icon: '/assets/app/icon-192.png' });
          n.onclick = open;
        } else toast(_t('🔔 {0}：{1}（{2}）', KIND[a.kind], a.t.title, a.text));
      });
    }
    firstCheck = false;
  }

  // ------------------------------------------------------------------ init
  let started = false;
  let meInfo = { auth: false, people: false, is_admin: true, user: {}, board: { view: 'all', edit: 'all', depts: [] } };
  let notes = [];
  async function loadNotes() {
    if (!meInfo.people) return;
    try {
      const list = await api('/api/notifications');
      const seen = store.get('board-notes-seen', 0);
      const fresh = list.filter(n => !n.read && n.id > seen);
      notes = list;
      if (fresh.length) {
        store.set('board-notes-seen', Math.max(...list.map(n => n.id)));
        if (seen) fresh.slice(0, 3).forEach(n => {           // not on the very first load
          if (canNotify()) { const x = new Notification('IPMS', { body: n.text, tag: 'tt-note-' + n.id, icon: '/assets/app/icon-192.png' }); x.onclick = () => { window.focus(); openTask(n.task_id); }; }
          else toast('💬 ' + n.text);
        });
      }
      refreshAlerts();
    } catch { /* ignore */ }
  }
  async function openTask(id) {
    let t = find(id);
    if (!t) { await load(true); t = find(id); }
    if (!t) t = await api(`/api/tasks/${id}`).then(x => { remember([x]); return x; }).catch(() => null);   // a history case
    if (t) openEditor(t); else toast(_t('這張卡片已被刪除，或你已經看不到它了'), true);
  }

  // 歷史區: cards closed longer ago than board_history_hours are not in `tasks` (the board); the ones a page has
  // fetched are kept here, so the editor, the task window and a history project's page find them.
  const extra = new Map();
  function remember(list) { (list || []).forEach(t => extra.set(t.id, t)); }
  function find(id) { return tasks.find(x => x.id === id) || extra.get(id); }
  /** How long after closing a main card goes to the 歷史區 (setting board_history_hours), as text. */
  function historyHours() { return Math.max(1, Number(settings.board_history_hours ?? 72) || 72); }
  function historyText() { const h = historyHours(); return h % 24 === 0 && h >= 48 ? _tc('span', '{0} 天', h / 24) : _t("{0} 小時", h); }
  function all() { return [...tasks, ...[...extra.values()].filter(t => !tasks.some(x => x.id === t.id))]; }

  // ------------------------------------------------------------------ 時段搜尋 (work in a date range)
  // One range for the board page, kept while the app is open: across the layouts (看板, 依人員, 甘特圖, 看板＋甘特)
  // and when coming back to the board. Not in the URL and not in the profile (the board keeps neither for filters).
  // An item — a card or a subtask at any depth — matches when one of its dates falls in the range (start, due,
  // milestone, actual start, completion) or its planned period runs across the whole range. A summary item (a
  // subtask with dated items below it, a project card with dated subtasks) has its planned dates worked out from
  // below (rollup_dates): those would only repeat the items below, so only its own actual start / completion count.
  // The data is what the board and the Gantt already load: the cards (GET /api/tasks) and every subtask of them
  // (GET /api/tasks/gantt), so the server's visibility rules apply and both editions behave the same.
  let range = null;                          // { from, to: 'YYYY-MM-DD' local (either may be null), open: only unfinished, preset }
  let rangeOpenPref = false;                 // 只看未完成, remembered while no range is on
  // 時段工作報告: the work left out of it — only the export (the board, the Gantt and the list's matching stay as they
  // are). The list's unticked rows by id: kept while the range is on (another range or layout keeps them; an id that
  // no longer has a row does nothing), cleared with the range or a reload.
  const rangeOut = { cards: new Set(), items: new Set() };
  let rangeSelMode = 'only';                 // multi-select's ticked cards in the period report: only (只匯出勾選的) | exclude (排除勾選的)
  let rangeLive = null;                      // the board page's 時段 tool (rangeTools): { alive(), plan() }
  const RANGE_WHY = { period: _t('期間重疊'), start: _t('開始'), due: _t('到期'), ms: _t('里程碑'), started: _t('實際開始'), done: _t('完成') };
  const dayOf = v => (v && /^\d{4}-\d{2}-\d{2}/.test(v) ? String(v).slice(0, 10) : null);
  /** completed_at is a UTC time stamp (CURRENT_TIMESTAMP): the local day it falls on */
  const doneDay = v => {
    const s = v ? String(v) : '';
    if (s.length <= 10) return dayOf(s);
    const d = new Date(s.replace(' ', 'T') + (/(Z|[+-]\d\d:?\d\d)$/i.test(s) ? '' : 'Z'));
    return isNaN(d) ? dayOf(s) : isoDate(d);
  };
  /** Why item x (a card, or a subtask row of GET /api/tasks/gantt) is in the range: { why: [{ k, d, d2 }], at } or null.
   *  derived: its planned dates come from the items below it (not counted). */
  function rangeMatch(x, derived) {
    const { from, to } = range;
    const inR = d => !!d && (!from || d >= from) && (!to || d <= to);
    const why = [];
    if (!derived) {
      const e = dayOf(x.due_at);
      if (x.milestone) { if (inR(e)) why.push({ k: 'ms', d: e }); }
      else {
        const s = dayOf(x.start_at);
        if (inR(s)) why.push({ k: 'start', d: s });
        if (inR(e)) why.push({ k: 'due', d: e });
        // neither end inside, but the period runs across the range
        if (s && e && s < e && !inR(s) && !inR(e) && (!to || s <= to) && (!from || e >= from)) why.push({ k: 'period', d: s, d2: e });
      }
    }
    const sa = dayOf(x.started_at), dn = doneDay(x.completed_at);
    if (inR(sa)) why.push({ k: 'started', d: sa });
    if (inR(dn)) why.push({ k: 'done', d: dn });
    if (!why.length) return null;
    // earliest first (a period across the range counts from the range's first day); the item sorts by that day
    const dayIn = w => (w.k === 'period' ? from : w.d);
    why.sort((a, b) => (dayIn(a) < dayIn(b) ? -1 : dayIn(a) > dayIn(b) ? 1 : 0));
    return { why, at: dayIn(why[0]) };
  }
  let rangeMemo = null;
  /** card id → { self: match of the card | null, subs: [{ row, m }], ids: Set of matching subtask ids, rows } (matching cards only) */
  function rangeIndex() {
    if (!range) return null;
    if (!ganttCache.rows && !ganttCache.wait) ganttRows().then(() => boards.forEach(f => f())).catch(() => {});
    const key = [tasks, ganttCache.rows, range];
    if (rangeMemo && rangeMemo.key.every((v, i) => v === key[i])) return rangeMemo.idx;
    const byCard = new Map();
    (ganttCache.rows || []).forEach(r => { if (!byCard.has(r.card)) byCard.set(r.card, []); byCard.get(r.card).push(r); });
    const live = x => !range.open || !CLOSED.has(x.status || 'new');
    const dated = r => r.status !== 'canceled' && !!(r.start_at || r.due_at);
    const idx = new Map();
    for (const t of tasks) {
      const rows = byCard.get(t.id) || [];
      const spans = new Set(rows.filter(r => r.parent && dated(r)).map(r => r.parent));   // parents that span dated items
      let self = rangeMatch(t, isProject(t) && rows.some(r => !r.parent && dated(r)));
      if (self && !live(t)) self = null;
      const subs = [];
      rows.forEach(r => { const m = live(r) && rangeMatch(r, spans.has(r.id)); if (m) subs.push({ row: r, m }); });
      if (self || subs.length) idx.set(t.id, { self, subs, ids: new Set(subs.map(s => s.row.id)), rows });
    }
    rangeMemo = { key, idx };
    return idx;
  }
  const rangeOf = id => (range ? rangeIndex().get(id) || null : null);
  /** Turn the range on (r: { from, to, open, preset }) or off (null); boards, the Gantt and the list follow. */
  async function setRange(r) {
    if (r && r.from && r.to && r.to < r.from) r = { ...r, from: r.to, to: r.from };
    range = r && (r.from || r.to) ? { from: r.from || null, to: r.to || null, open: !!r.open, preset: r.preset || null } : null;
    if (range) rangeOpenPref = range.open;
    else { rangeOut.cards.clear(); rangeOut.items.clear(); }
    if (range && !ganttCache.rows) await ganttRows().catch(() => {});
    boards.forEach(f => f());
    document.dispatchEvent(new CustomEvent('tt:range'));
  }
  /** 12/16, or 2027/1/5 outside this year */
  const rangeDay = d => { const [y, m, dd] = d.split('-').map(Number); return y === now().getFullYear() ? `${m}/${dd}` : `${y}/${m}/${dd}`; };
  function rangeText(r = range) {
    if (!r) return '';
    if (r.from && r.to) return r.from === r.to ? rangeDay(r.from) : _t('{0}～{1}', rangeDay(r.from), rangeDay(r.to));
    return r.from ? _t('{0}～', rangeDay(r.from)) : _t('～{0}', rangeDay(r.to));
  }
  /** The quick choices; weeks start on Monday (ISO weeks, as the Gantt's week numbers). */
  const RANGE_PRESETS = [['today', _t('今天')], ['week', _t('本週')], ['nextweek', _t('下週')], ['month', _t('本月')], ['nextmonth', _t('下個月')], ['past7', _t('過去 7 天')]];
  function presetRange(k, at = now()) {
    const d = dayOnly(at), add = (x, n) => new Date(x.getFullYear(), x.getMonth(), x.getDate() + n);
    const mon = add(d, -((d.getDay() + 6) % 7));
    const r = { today: [d, d], week: [mon, add(mon, 6)], nextweek: [add(mon, 7), add(mon, 13)], past7: [add(d, -6), d],
      month: [new Date(d.getFullYear(), d.getMonth(), 1), new Date(d.getFullYear(), d.getMonth() + 1, 0)],
      nextmonth: [new Date(d.getFullYear(), d.getMonth() + 1, 1), new Date(d.getFullYear(), d.getMonth() + 2, 0)] }[k];
    return { from: isoDate(r[0]), to: isoDate(r[1]), preset: k };
  }
  /** "12/17 到期" groups: the reasons of one item, those on the same day together. */
  function rangeWhyNodes(m) {
    const groups = [];
    m.why.forEach(w => {
      const label = w.k === 'period' ? _t('{0}～{1}', rangeDay(w.d), rangeDay(w.d2)) : rangeDay(w.d);
      const g = groups.find(x => x.label === label);
      if (g) g.ks.push(w.k); else groups.push({ label, ks: [w.k] });
    });
    return groups.map(g => el('span', { class: 'kb-rg-date' }, el('b', { text: g.label }),
      ...g.ks.map(k => el('span', { class: `kb-rg-why why-${k}`, text: RANGE_WHY[k] }))));
  }
  /** The chip on a card face: why the card itself matches, and how many of its items do. */
  function rangeChip(e) {
    const parts = [e.self ? e.self.why.map(w => RANGE_WHY[w.k]).join(DOT) : null, e.subs.length ? _t('{0} 項符合', e.subs.length) : null].filter(Boolean);
    const tip = [_t('時段 {0}', rangeText()), e.self ? _t('卡片：{0}', e.self.why.map(w => `${RANGE_WHY[w.k]} ${w.k === 'period' ? _t('{0}～{1}', rangeDay(w.d), rangeDay(w.d2)) : rangeDay(w.d)}`).join(SEP)) : null,
      ...e.subs.slice(0, 8).map(s => `· ${s.row.title}（${s.m.why.map(w => RANGE_WHY[w.k]).join(SEP)}）`), e.subs.length > 8 ? _t('…還有 {0} 項', e.subs.length - 8) : null].filter(Boolean).join('\n');
    return el('span', { class: 'kb-chip kb-chip-range', title: tip, html: svg('calendar') + `<span>${TT.esc(parts.join(DOT))}</span>` });
  }

  /** The export request's 時段 part: the range and what the board was showing. */
  function periodBody(scopeText, extra = {}) {
    return { format: 'xlsx', ...extra, range: { from: range.from, to: range.to, open: range.open }, scope_text: scopeText || null };
  }
  /** How many items of these cards match the range (the list's count for them). */
  const rangeItems = ids => ids.reduce((a, id) => { const e = rangeOf(id); return a + (e ? (e.self ? 1 : 0) + e.subs.length : 0); }, 0);

  /**
   * The board page's「時段」tool: a button in the toolbar (a chip「時段 12/16～12/31 ✕」while a range is on) that
   * opens the choices, and the list「時段內的工作」(the matching items of the cards the board shows).
   * boardOf() → the mounted board (filters, focus, hidden closed: the list follows what the board shows).
   */
  function rangeTools(boardOf) {
    const tool = el('span', { class: 'kb-rg-tool' });
    const listId = `kb-rg-list-${Math.random().toString(36).slice(2, 8)}`;
    const panel = el('section', { class: 'kb-rg-panel', hidden: true, 'aria-label': _t('時段內的工作') });
    let pop = null, shown = 150, openBtn = null, popExp = null;
    let listOpen = TT.store.get('kb-range-list', true) !== false;

    function paintTool() {
      openBtn = el('button', { class: 'btn kb-rg-btn' + (range ? ' is-on' : ''), type: 'button', 'aria-haspopup': 'dialog', 'aria-expanded': String(!!pop),
        title: range ? _t('時段 {0}{1}：點一下修改', rangeText(), range.open ? _t('（只看未完成）') : '') : _t('依日期範圍找工作：開始、到期、實際開始、完成或里程碑落在這段時間的卡片與子任務'),
        html: svg('calendar') + `<span>${TT.esc(_t('時段'))}</span>` + (range ? `<span class="kb-rg-btn-range">${TT.esc(rangeText())}</span>` : '') });
      openBtn.addEventListener('click', () => (pop ? closePop() : openPop()));
      const clear = range ? el('button', { class: 'kb-rg-x', type: 'button', title: _t('清除時段'), 'aria-label': _t('清除時段'), html: svg('x') }) : null;
      clear?.addEventListener('click', () => { closePop(false); setRange(null); requestAnimationFrame(() => openBtn?.focus()); });
      tool.classList.toggle('is-on', !!range);
      tool.replaceChildren(openBtn, ...(clear ? [clear] : []));
    }

    function closePop(focus = true) {
      if (!pop) return;
      pop.remove(); pop = null; popExp = null;
      document.removeEventListener('mousedown', outside, true);
      openBtn?.setAttribute('aria-expanded', 'false');
      if (focus) openBtn?.focus();
    }
    const outside = e => { if (pop && !pop.contains(e.target) && !tool.contains(e.target)) closePop(false); };
    function openPop() {
      const r = range || {};
      const apply = next => setRange(next);
      const presets = el('div', { class: 'kb-rg-presets', role: 'group', 'aria-label': _t('快速選擇') }, ...RANGE_PRESETS.map(([k, label]) => {
        const b = el('button', { class: 'btn btn-sm', type: 'button', 'aria-pressed': String(r.preset === k), text: label });
        b.addEventListener('click', () => { apply({ ...presetRange(k), open: openBox.checked }); closePop(); });
        return b;
      }));
      const fromIn = el('input', { class: 'input input-sm', type: 'date', value: r.from || '', 'aria-label': _t('從（開始日期）') });
      const toIn = el('input', { class: 'input input-sm', type: 'date', value: r.to || '', 'aria-label': _t('到（結束日期）') });
      const note = el('p', { class: 'kb-rg-note', role: 'status', 'aria-live': 'polite' });
      // typed dates apply when the typing is done (Enter, leaving the box, or a pause); an end before the start is not
      // applied while editing (the other box may be next) — 完成 swaps the two and applies them
      // a button of the popover is being pressed: the date box's blur does not apply anything (the button does:
      // 完成 applies the boxes, a preset its own range). Applying here would add or remove the warning above the
      // buttons, so the button would move away from under the pointer and the click would be lost.
      let pressing = false;
      const commit = (final = false) => {
        if (!final && pressing) return;
        let a = fromIn.value || null, b = toIn.value || null;
        note.textContent = '';
        note.classList.remove('is-warn');
        if (a && b && b < a) {
          if (!final) {
            note.textContent = _t('「到」早於「從」：請改其中一個日期，或按「完成」對調為 {0}', _t('{0}～{1}', rangeDay(b), rangeDay(a)));
            note.classList.add('is-warn');
            return;
          }
          [a, b] = [b, a]; fromIn.value = a; toIn.value = b;
          toast(_t('結束日早於開始日，已對調為 {0}', _t('{0}～{1}', rangeDay(a), rangeDay(b))));
        }
        if (!a && !b) return range ? apply(null) : undefined;
        const open = openBox.checked;
        if (range && range.from === a && range.to === b && range.open === open) return;
        return apply({ from: a, to: b, open, preset: range && range.from === a && range.to === b ? range.preset : null });
      };
      TT.onDateCommit(fromIn, () => commit());
      TT.onDateCommit(toIn, () => commit());
      const openBox = el('input', { type: 'checkbox', checked: range ? range.open : rangeOpenPref });
      openBox.addEventListener('change', () => { rangeOpenPref = openBox.checked; if (range) apply({ ...range, open: openBox.checked }); });
      const clear = el('button', { class: 'btn btn-sm btn-ghost', type: 'button', disabled: !range, html: svg('x') + _t('清除') });
      clear.addEventListener('click', () => { closePop(); setRange(null); });
      const done = el('button', { class: 'btn btn-sm btn-primary', type: 'button', text: _t('完成') });
      done.addEventListener('click', () => { commit(true); closePop(); });
      // 匯出報表: the dates typed in the boxes are applied first, then the report of what matches is downloaded
      const typed = () => !!(fromIn.value || toIn.value) && ((fromIn.value || null) !== (range?.from || null) || (toIn.value || null) !== (range?.to || null));
      popExp = el('button', { class: 'btn btn-sm kb-rg-exp', type: 'button' });
      popExp.typed = typed;
      popExp.addEventListener('click', async () => {
        if (popExp.getAttribute('aria-disabled') === 'true') return;
        await commit(true);
        closePop();
        exportPeriod();
      });
      [fromIn, toIn].forEach(i => i.addEventListener('input', () => paintExp(popExp)));
      pop = el('div', { class: 'kb-rg-pop', role: 'dialog', 'aria-label': _t('時段搜尋') },
        el('div', { class: 'kb-rg-pop-head' }, el('b', { text: _t('時段搜尋') }), el('span', { class: 'hint', text: _t('找出日期落在這段時間的卡片與子任務') })),
        presets,
        el('div', { class: 'kb-rg-custom' },
          el('label', { class: 'kb-rg-field' }, el('span', { text: _t('從') }), fromIn),
          el('span', { class: 'kb-rg-dash', 'aria-hidden': 'true', text: '～' }),
          el('label', { class: 'kb-rg-field' }, el('span', { text: _t('到') }), toIn)),
        el('p', { class: 'hint kb-rg-hint', text: _t('任一格可以留空＝不限（例如只填「從」就是這天以後）') }),
        note,
        el('label', { class: 'kb-rg-open' }, openBox, el('span', { text: _t('只看未完成') })),
        el('div', { class: 'kb-rg-pop-foot' }, clear, el('span', { class: 'spacer' }), popExp, done));
      paintExp(popExp);
      pop.addEventListener('keydown', e => {
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closePop(); }
      });
      pop.addEventListener('mousedown', e => {
        if (!e.target.closest('button')) return;
        pressing = true;
        addEventListener('mouseup', () => setTimeout(() => { pressing = false; }), { once: true, capture: true });   // after the click
      }, true);
      document.body.append(pop);
      place();
      new ResizeObserver(() => place()).observe(pop);        // a note appeared: still all on the screen
      openBtn.setAttribute('aria-expanded', 'true');
      document.addEventListener('mousedown', outside, true);
      (pop.querySelector('.kb-rg-presets [aria-pressed="true"]') || pop.querySelector('.kb-rg-presets button')).focus();
    }
    function place() {
      if (!pop || !openBtn) return;
      const b = openBtn.getBoundingClientRect(), w = Math.min(360, innerWidth - 16);
      pop.style.width = `${w}px`;
      pop.style.left = `${Math.max(8, Math.min(b.left, innerWidth - w - 8))}px`;
      const below = b.bottom + 6, h = pop.offsetHeight;
      pop.style.top = `${below + h > innerHeight - 8 && b.top - h - 6 > 8 ? b.top - h - 6 : Math.max(8, Math.min(below, innerHeight - h - 8))}px`;
    }
    // the page went away (another page, or the board drawn again): the choices close and these listeners go
    const onResize = () => { if (tool.isConnected) place(); else gone(); };
    const gone = () => { closePop(false); removeEventListener('resize', onResize); removeEventListener('hashchange', gone); document.removeEventListener('tt:range', repaint); document.removeEventListener('tt:selection', onSelection); };
    addEventListener('resize', onResize);
    addEventListener('hashchange', gone);

    // ---- the list (時段內的工作)
    function hits() {
      const board = boardOf();
      const cards = board ? board.cards() : tasks.filter(t => rangeOf(t.id));
      const out = [];
      cards.forEach(t => {
        const e = rangeOf(t.id);
        if (!e) return;
        if (e.self) out.push({ t, m: e.self });
        if (!e.subs.length) return;
        const style = TT.wbs.styleOf(t);
        const paths = TT.wbs.paths(e.rows, r => r.parent);
        const byId = new Map(e.rows.map(r => [r.id, r]));
        e.subs.forEach(s => {
          const up = [], ups = [];
          for (let p = byId.get(s.row.parent), n = 0; p && n < 50; p = byId.get(p.parent), n++) { up.unshift(p.title); ups.push(p.id); }
          out.push({ t, s: s.row, m: s.m, code: TT.wbs.label(style, paths.get(s.row.id)), path: [t.title, ...up], ups });
        });
      });
      return out.sort((a, b) => (a.m.at < b.m.at ? -1 : a.m.at > b.m.at ? 1 : 0) || a.t.sort_order - b.t.sort_order || a.t.id - b.t.id || (a.s ? 1 : 0) - (b.s ? 1 : 0));
    }
    // ---- left out of the 時段工作報告 (only the export: the board, the Gantt and this list's matching stay as they are)
    const selOut = () => selecting && selection.size > 0 && rangeSelMode === 'exclude';
    const keyOf = h => (h.s ? `s${h.s.id}` : `c${h.t.id}`);
    /** Why each list row is left out (its key → reason): 'self' its box is unticked, 'card' its card's row is,
     *  'up' a row above it is, 'sel' its card is ticked in multi-select with 排除勾選的. Only rows count, so an id
     *  unticked earlier that has no row now does nothing. */
    function outOf(list) {
      const subRows = new Set(list.filter(h => h.s).map(h => h.s.id));
      const cardRows = new Set(list.filter(h => !h.s).map(h => h.t.id));
      const sel = selOut(), why = new Map();
      list.forEach(h => {
        const w = sel && selection.has(h.t.id) ? 'sel'
          : !h.s ? (rangeOut.cards.has(h.t.id) ? 'self' : null)
          : rangeOut.cards.has(h.t.id) && cardRows.has(h.t.id) ? 'card'
          : h.ups.some(id => rangeOut.items.has(id) && subRows.has(id)) ? 'up'      // above its own box: 上層已排除 wins
          : rangeOut.items.has(h.s.id) ? 'self' : null;
        if (w) why.set(keyOf(h), w);
      });
      return why;
    }
    /** 匯出報表 (時段工作報告): the selected cards (multi-select with a selection, 只匯出勾選的), else every card the
     *  board shows (排除勾選的: without the selected ones); less what the list leaves out. n = the items exported. */
    function plan() {
      const list = hits(), out = outOf(list), board = boardOf();
      const sel = selecting && selection.size ? [...selection] : null, exSel = !!sel && selOut();
      const only = sel && !exSel;
      const inScope = h => !only || selection.has(h.t.id);
      // what the server gets: the rows that start an exclusion (the ones under them follow on the server)
      const cards = new Set(), items = [];
      let outN = 0, selN = 0;
      list.forEach(h => {
        const w = out.get(keyOf(h));
        if (!w || !inScope(h)) return;
        outN++;
        if (w === 'sel') { selN++; cards.add(h.t.id); } else if (w === 'self') { if (h.s) items.push(h.s.id); else cards.add(h.t.id); }
      });
      const total = only ? rangeItems(sel) : range ? list.length : 0;
      const exclude = cards.size || items.length ? { cards: [...cards], items } : null;
      return { list, out, ids: only ? sel : (board ? board.cards({ range: false }) : tasks).map(t => t.id),
        n: Math.max(0, total - outN), total, outN, other: outN - selN, sel: sel ? sel.length : 0, exSel, exclude,
        text: only ? _t('已選 {0} 張卡片', sel.length) : [board ? board.scopeText() : '', exSel ? _t('排除已選 {0} 張卡片', sel.length) : ''].filter(Boolean).join(SEP) };
    }
    rangeLive = { alive: () => tool.isConnected, plan };
    const nothingLeft = p => (p.outN ? _t('符合的工作都已排除：勾回要匯出的項目，或按「全部包含」')
      : p.sel && !p.exSel ? _t('已選的卡片在這段時間沒有符合的工作') : _t('這段時間沒有符合的工作，沒有可以匯出的內容'));
    /** One 匯出報表 button's label, state and tooltip (the list's header and the popover each have one). */
    function paintExp(b, p = plan()) {
      if (!b) return;
      const typed = b.typed ? b.typed() : false;
      const off = !typed && (!range || !p.n);
      const label = p.exSel ? (p.other ? _t('匯出報表（排除已選 {0} 張、另 {1} 項）', p.sel, p.other) : _t('匯出報表（排除已選 {0} 張）', p.sel))
        : p.sel ? (p.outN ? _t('匯出報表（已選 {0} 張，排除 {1} 項）', p.sel, p.outN) : _t('匯出報表（已選 {0} 張）', p.sel))
        : p.outN ? _t('匯出報表（排除 {0} 項）', p.outN) : _t('匯出報表');
      b.innerHTML = svg('download') + `<span>${TT.esc(label)}</span>`;
      b.classList.toggle('btn-primary', !off);
      b.setAttribute('aria-disabled', String(off));
      b.title = typed ? _t('先套用輸入的日期，再匯出這段時間的工作報表')
        : !range ? _t('先選擇時段，才能匯出這段時間的工作報表')
        : !p.n ? nothingLeft(p)
        : (p.exSel ? _t('把看板目前顯示、時段 {0} 內的 {1} 項工作（不含已選的 {2} 張卡片）匯出成 Excel（時段摘要＋工作報告）', rangeText(), p.n, p.sel)
          : p.sel ? _t('把已選 {0} 張卡片中，時段 {1} 內的 {2} 項工作匯出成 Excel（時段摘要＋工作報告）', p.sel, rangeText(), p.n)
          : _t('把看板目前顯示、時段 {0} 內的 {1} 項工作匯出成 Excel（時段摘要＋工作報告）', rangeText(), p.n))
          + (p.exSel ? (p.other ? _t('；另排除 {0} 項', p.other) : '') : p.outN ? _t('；已排除 {0} 項', p.outN) : '');
    }
    let exporting = false;
    async function exportPeriod() {
      const p = plan();
      if (!range) { toast(_t('先選擇時段，才能匯出這段時間的工作報表'), true); return; }
      if (!p.n) { toast(nothingLeft(p), true); return; }
      if (exporting) return;
      exporting = true;
      try { await exportXlsx(p.ids, { ...periodBody(p.text), ...(p.exclude ? { exclude: p.exclude } : {}) }); } finally { exporting = false; }
    }
    const onSelection = () => { paintOut(); paintExp(popExp); };
    document.addEventListener('tt:selection', onSelection);
    function openHit(h) {
      if (!h.s) {
        if (isProject(h.t)) location.hash = `#/project/${h.t.id}`;
        else openEditor(h.t);
      } else openTaskWindow(h.t.id, h.s.id);
    }
    function row(h) {
      const st = STATUS[h.s ? h.s.status : h.t.status] || STATUS.new;
      const who = h.s ? h.s.assignee : leadOf(h.t);
      const b = el('button', { class: 'kb-rg-row', type: 'button', title: h.s ? _t('開啟任務視窗') : isProject(h.t) ? _t('開啟專案頁') : _t('開啟卡片') },
        el('span', { class: 'kb-rg-when' }, ...rangeWhyNodes(h.m)),
        el('span', { class: 'kb-rg-main' },
          el('span', { class: 'kb-rg-title' },
            h.s ? (h.code ? el('span', { class: 'kb-rg-code', text: h.code }) : null)
              : el('span', { class: 'kb-rg-kind' + (isProject(h.t) ? ' is-project' : ''), text: isProject(h.t) ? _t('專案') : _tc('rg', '卡片') }),
            el('span', { class: 'kb-rg-name', text: h.s ? h.s.title : h.t.title })),
          h.s ? el('span', { class: 'kb-rg-path', text: h.path.join(' › ') }) : null,
          el('span', { class: 'kb-rg-outnote', hidden: true })),
        meInfo.people ? el('span', { class: 'kb-rg-who' }, who ? TT.avatar(who, 20) : null, el('span', { text: who ? TT.nameOf(who) : _t('未指派') })) : null,
        el('span', { class: 'kb-rg-st', style: { '--c': st.color } }, el('i'), el('span', { text: st.zh })));
      b.addEventListener('click', () => openHit(h));
      // ticked: in the 時段工作報告; unticked leaves it out with everything under it (a card row: the whole card)
      const name = h.s ? h.s.title : h.t.title;
      const box = el('input', { type: 'checkbox', checked: true, 'aria-label': _t('匯出時包含：{0}', name) });
      box.addEventListener('change', () => {
        const set = h.s ? rangeOut.items : rangeOut.cards, id = h.s ? h.s.id : h.t.id;
        if (box.checked) set.delete(id); else set.add(id);
        paintOut();
      });
      const li = el('li', { class: 'kb-rg-li', dataset: { k: keyOf(h) } },
        el('label', { class: 'kb-rg-inc', title: _t('匯出報表時包含這一項（取消勾選＝不匯出它和它下面的項目）') }, box), b);
      return li;
    }
    const OUT_NOTE = { self: _t('不匯出'), card: _t('整張卡片已排除'), up: _t('上層已排除'), sel: _t('已在多選中排除') };
    /** The left-out state of the rows drawn, the header's 已排除 count and its buttons, and the 匯出報表 buttons.
     *  Changes in place (no list redraw: the scroll position and the focus stay). */
    function paintOut() {
      if (!range || panel.hidden) { paintExp(popExp); return; }
      const p = plan();
      panel.querySelectorAll('.kb-rg-li').forEach(li => {
        const w = p.out.get(li.dataset.k) || null;
        const box = li.querySelector('.kb-rg-inc input'), note = li.querySelector('.kb-rg-outnote');
        li.classList.toggle('is-out', !!w);
        box.checked = !w;
        box.disabled = !!w && w !== 'self';
        li.querySelector('.kb-rg-inc').title = w && w !== 'self' ? OUT_NOTE[w] : _t('匯出報表時包含這一項（取消勾選＝不匯出它和它下面的項目）');
        note.hidden = !w;
        note.textContent = w ? OUT_NOTE[w] : '';
      });
      const xs = panel.querySelector('.kb-rg-xs');
      if (xs) {
        const had = document.activeElement?.closest?.('.kb-rg-xs') ? document.activeElement.dataset.act : null;
        const mine = [...p.out.values()].some(w => w !== 'sel');
        const all = el('button', { class: 'btn btn-sm btn-ghost', type: 'button', dataset: { act: 'all' }, text: _t('全部包含'), title: _t('勾回全部項目（多選中排除的卡片除外）') });
        all.addEventListener('click', () => { rangeOut.cards.clear(); rangeOut.items.clear(); paintOut(); });
        const none = el('button', { class: 'btn btn-sm btn-ghost', type: 'button', dataset: { act: 'none' }, text: _t('全部排除'), title: _t('取消勾選全部項目，再勾回要匯出的') });
        none.addEventListener('click', () => { p.list.forEach(h => (h.s ? rangeOut.items.add(h.s.id) : rangeOut.cards.add(h.t.id))); paintOut(); });
        xs.replaceChildren(...[p.out.size ? el('span', { class: 'kb-rg-xn', text: _t('已排除 {0} 項', p.out.size) }) : null,
          mine ? all : null, p.out.size < p.list.length ? none : null].filter(Boolean));
        if (had) (xs.querySelector(`[data-act="${had}"]`) || xs.querySelector('button') || panel.querySelector('.kb-rg-toggle'))?.focus();
      }
      paintExp(panel.querySelector('.kb-rg-exp'), p);
      paintExp(popExp, p);
    }
    function paintPanel() {
      panel.hidden = !range;
      if (!range) { panel.replaceChildren(); shown = 150; return; }
      const list = hits();
      const nCards = list.filter(h => !h.s).length;
      const toggle = el('button', { class: 'kb-rg-toggle', type: 'button', 'aria-expanded': String(listOpen), 'aria-controls': listId },
        el('span', { class: 'kb-rg-caret', 'aria-hidden': 'true', text: listOpen ? '▾' : '▸' }),
        el('b', { text: _t('時段內的工作') }), el('span', { class: 'kb-rg-span', text: rangeText() }));
      toggle.addEventListener('click', () => { listOpen = !listOpen; TT.store.set('kb-range-list', listOpen); paintPanel(); panel.querySelector('.kb-rg-toggle')?.focus(); });
      const clear = el('button', { class: 'btn btn-sm btn-ghost', type: 'button', html: svg('x') + _t('清除時段') });
      clear.addEventListener('click', () => { setRange(null); requestAnimationFrame(() => openBtn?.focus()); });
      const exp = el('button', { class: 'btn btn-sm kb-rg-exp', type: 'button' });
      exp.addEventListener('click', () => { if (exp.getAttribute('aria-disabled') !== 'true') exportPeriod(); });
      const bar = el('div', { class: 'kb-rg-bar' }, toggle,
        el('span', { class: 'kb-rg-sum', text: _t('共 {0} 項（卡片 {1}、子任務 {2}）', list.length, nCards, list.length - nCards) }),
        el('span', { class: 'kb-rg-xs', role: 'group', 'aria-label': _t('匯出報表排除的項目') }),
        range.open ? el('span', { class: 'kb-rg-flag', text: _t('只看未完成') }) : null,
        el('span', { class: 'spacer' }), el('span', { class: 'kb-rg-acts' }, exp, clear));
      const body = !listOpen ? null : list.length
        ? el('ul', { class: 'kb-rg-list' + (meInfo.people ? '' : ' no-who'), id: listId }, ...list.slice(0, shown).map(row))
        : el('p', { class: 'kb-rg-empty', id: listId, text: _t('這段時間沒有符合的工作（也套用看板目前的篩選）') });
      const more = listOpen && list.length > shown ? el('button', { class: 'btn btn-sm kb-rg-more', type: 'button', text: _t('再顯示 {0} 項', list.length - shown) }) : null;
      more?.addEventListener('click', () => { shown = Infinity; paintPanel(); });
      panel.replaceChildren(bar, ...(body ? [body] : []), ...(more ? [more] : []));
      paintOut();
    }
    function repaint() {
      if (!tool.isConnected && tool.dataset.placed) { gone(); return; }
      if (tool.isConnected) tool.dataset.placed = '1';
      const focusClear = document.activeElement?.closest?.('.kb-rg-tool');
      paintTool();
      panelSoon(true);
      paintExp(popExp);
      if (focusClear && range) openBtn.focus();
    }
    document.addEventListener('tt:range', repaint);
    // the list is drawn at most once a frame: the range changed (the boards draw again at the same moment), or
    // the board's filters or data changed (kb:view)
    let queued = false;
    const panelSoon = (force = false) => {
      if (queued || (!range && !force)) return;
      queued = true;
      requestAnimationFrame(() => { queued = false; if (panel.isConnected) paintPanel(); });
    };
    const follow = () => { panelSoon(); paintExp(popExp); };
    paintTool();
    paintPanel();
    return { button: tool, panel, follow };
  }

  async function init(s) {
    settings = s || {};
    if (started) return;
    started = true;
    meInfo = await TT.me();
    load().then(sweep).catch(() => {});
    loadNotes();
    setInterval(loadNotes, 60 * 1000);
    setInterval(refreshAlerts, 30 * 1000);                     // time moves on: re-evaluate
    setInterval(sweep, 60 * 1000);
    setInterval(() => load(true).catch(() => {}), 5 * 60 * 1000); // pick up edits from other people
    document.addEventListener('visibilitychange', () => { if (!document.hidden) { load(true).catch(() => {}); loadNotes(); } });
  }

  // ------------------------------------------------------------------ board
  /**
   * Render a board into `root`.
   * opts.hideClosed: hide Complete / Canceled columns; opts.full: page mode (taller columns)
   */
  function mount(root, opts = {}) {
    root.classList.add('kb');
    if (opts.full) root.classList.add('kb-full');
    let hideClosed = !!opts.hideClosed;
    let filter = opts.filter || 'all';                          // all | mine | user:<id>
    let kindFilter = opts.kind || 'all';                        // all | ops | project
    const teamIds = () => new Set([meInfo.user?.id, ...(meInfo.team || []).map(p => p.id)].filter(x => x != null));
    const useRange = !!opts.full;                               // the board page: 時段搜尋 applies (not the home page's board)
    const whoPass = t => filter === 'all' ? true : filter === 'mine' ? t.mine !== false
      : filter === 'team' ? [t.owner, ...(t.assignees || [])].some(p => p && teamIds().has(p.id))
      : filter.startsWith('user:') ? [t.owner, ...(t.assignees || [])].some(p => p && String(p.id) === filter.slice(5))
      : filter.startsWith('dept:') ? (t.departments || []).includes(filter.slice(5)) : true;
    // the board's filters without the 時段 (the 時段工作報告's 下期預定 looks at every card shown)
    const passNoRange = t => tagPass(t) && (kindFilter === 'all' || (t.kind || 'ops') === kindFilter) && whoPass(t);
    const pass = t => passNoRange(t) && !(useRange && range && !rangeOf(t.id));
    const inFocus = t => focusId == null || involvement(t).some(x => x.p.id === focusId);
    const colItems = key => byStatus(key).filter(t => pass(t) && (lanes || inFocus(t)));
    let drag = null;                                           // { id, from }
    let lanes = !!opts.lanes;                                  // 依人員: one row per person
    let focusId = null;                                        // focus mode: one person's work + what they are part of
    const opened = new Set();                                  // empty columns the user unfolded (until the page reloads)
    // created on first paint: on a direct page load the board can render before /me has answered
    let peopleBar = null;
    const placeholder = el('div', { class: 'kb-placeholder' }, el('span', { text: _t('放在這裡') }));
    // One drop target for the whole board (status columns): the column is the one under the pointer's x —
    // the gaps between columns count for the nearer one — so the card always lands where the highlight
    // and "放在這裡" are, and both follow the pointer (nothing is left behind in the column it came from).
    const colAt = x => {
      // layout positions (offsetLeft ignores the highlighted column's zoom, so a zoomed column never
      // covers its neighbour); the highlighted one keeps a few pixels of extra margin so it doesn't flicker
      const base = root.getBoundingClientRect().left + root.clientLeft - root.scrollLeft;
      let best = null, bd = Infinity;
      for (const c of root.querySelectorAll(':scope > .kb-col')) {
        const l = base + c.offsetLeft, r = l + c.offsetWidth;
        const d = (x < l ? l - x : x > r ? x - r : 0) - (c.classList.contains('drop-over') ? 6 : 0);
        if (d < bd) { bd = d; best = c; }
      }
      return bd <= 40 ? best : null;
    };
    const setOver = c => {
      root.querySelectorAll(':scope > .kb-col.drop-over').forEach(x => { if (x !== c) x.classList.remove('drop-over'); });
      if (c) c.classList.add('drop-over');
    };
    // While a card is dragged, empty columns behave live: the column it leaves folds at once when the card
    // was its only one, and an empty (folded) column opens while the card is over it and folds again
    // when the card moves on.
    const applyGrid = () => {
      const cs = [...root.querySelectorAll(':scope > .kb-col')];
      root.style.gridTemplateColumns = cs.some(x => x.classList.contains('kb-col-empty'))
        ? cs.map(x => x.classList.contains('kb-col-empty') ? '52px' : 'minmax(var(--kb-col-min), 1fr)').join(' ') : '';
    };
    const foldLive = col => { col.classList.remove('kb-drag-open'); col.classList.add('kb-col-empty', 'kb-drag-folded'); };
    const openLive = col => { col.classList.remove('kb-col-empty'); col.classList.add('kb-drag-open'); };
    const liveColumns = c => {
      let moved = false;
      root.querySelectorAll(':scope > .kb-drag-open').forEach(o => { if (o !== c) { foldLive(o); moved = true; } });
      if (c && c.classList.contains('kb-col-empty')) { openLive(c); moved = true; }
      if (moved) applyGrid();
    };
    root.addEventListener('dragover', e => {
      if (!drag || lanes) return;
      const c = colAt(e.clientX);
      liveColumns(c);
      if (!c) { setOver(null); placeholder.remove(); return; }
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      setOver(c);
      const list = c.querySelector('.kb-list');
      if (!list) { placeholder.remove(); return; }
      const after = [...list.querySelectorAll('.kb-card:not(.dragging)')].find(k => { const r = k.getBoundingClientRect(); return e.clientY < r.top + r.height / 2; });
      if (after) { if (placeholder.nextElementSibling !== after) list.insertBefore(placeholder, after); }
      else if (list.lastElementChild !== placeholder) list.append(placeholder);
      list.querySelectorAll('.kb-empty').forEach(x => { x.hidden = true; });
    });
    root.addEventListener('dragleave', e => {
      if (drag && !lanes && !root.contains(e.relatedTarget)) { setOver(null); placeholder.remove(); liveColumns(null); }
    });
    root.addEventListener('drop', e => {
      if (!drag || lanes) return;
      const c = colAt(e.clientX);
      if (!c) return;
      e.preventDefault();
      e.stopPropagation();
      const list = c.querySelector('.kb-list');
      const index = list && placeholder.parentElement === list
        ? [...list.children].filter(k => (k.classList.contains('kb-card') && !k.classList.contains('dragging')) || k === placeholder).indexOf(placeholder) : 0;
      const id = drag.id;
      drag = null;
      placeholder.remove();
      setOver(null);
      moveTo(id, c.dataset.status, Math.max(0, index));
    });

    const render = () => {
      // a board that was on the page and has been taken off stops listening; one not yet placed on the
      // page (the data can arrive first, e.g. the standalone copy's local server) keeps rendering
      if (!root.isConnected && root.dataset.mounted) { boards.delete(render); return; }
      if (root.isConnected) root.dataset.mounted = '1';
      const cols = STATUSES.filter(s => !(hideClosed && CLOSED.has(s.key)) && !(s.key === 'overdue' && !colItems('overdue').length));
      root.style.setProperty('--kb-cols', cols.length);
      root.classList.toggle('kb-lanes', lanes);
      root.classList.toggle('kb-focus', focusId != null && !lanes);
      // a column without cards folds into a slim strip so the others get the width; click it to unfold
      // (it stays unfolded until the page is reloaded; in focus mode empty columns always fold)
      const empty = s => !lanes && !colItems(s.key).length && (focusId != null || !opened.has(s.key));
      const anyEmpty = !lanes && cols.some(empty);
      root.style.gridTemplateColumns = anyEmpty ? cols.map(s => empty(s) ? '52px' : 'minmax(var(--kb-col-min), 1fr)').join(' ') : '';
      root.classList.toggle('kb-has-folded', anyEmpty);
      if (lanes) renderLanes(cols);
      else root.replaceChildren(...cols.map(s => {
        const c = column(s);
        if (empty(s)) {
          c.classList.add('kb-col-empty');
          c.title = _t('{0}：沒有卡片，點一下展開', stName(s));
          c.tabIndex = 0;
          const unfold = () => { opened.add(s.key); render(); };
          c.addEventListener('click', unfold);
          c.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); unfold(); } });
        } else if (opened.has(s.key) && !colItems(s.key).length && focusId == null) {
          const fold = el('button', { class: 'kb-col-fold', type: 'button', title: _t('收合這一欄'), 'aria-label': _t('收合這一欄'), html: svg('chevron-left') });
          fold.addEventListener('click', e => { e.stopPropagation(); opened.delete(s.key); render(); });
          c.querySelector('.kb-col-head').append(fold);
        }
        return c;
      }));
      paintPeople();
      paintTagBar();
      root.classList.toggle('is-selecting', selecting);
      if (selecting) root.querySelectorAll('.kb-col').forEach(paintColCheck);
      root.dispatchEvent(new CustomEvent('kb:view'));               // a linked Gantt follows
    };

    function column(s) {
      const items = colItems(s.key);
      const list = el('div', { class: 'kb-list', dataset: { status: s.key } }, items.map(card));
      if (!items.length) list.append(el('div', { class: 'kb-empty', text: s.key === 'recurring' ? _t('重複性工作會排在這裡') : CLOSED.has(s.key) ? '—' : _t('拖曳卡片到這裡') }));
      if (s.key === 'overdue' && items.length) list.prepend(el('p', { class: 'kb-col-note', text: _t('過了到期日還沒結案的卡片。拖到其他欄就不會再被移回來。') }));
      const add = el('button', { class: 'kb-add', type: 'button', html: svg('plus') + _t('<span>新增卡片</span>') });
      add.addEventListener('click', () => s.key === 'recurring'
        ? openEditor(null, { status: 'recurring', repeat: 'weekly' })
        : quickAdd(col, s.key, add));
      const col = el('section', { class: 'kb-col', dataset: { status: s.key }, style: { '--st': s.color } },
        el('header', { class: 'kb-col-head' },
          el('span', { class: 'kb-dot' }),
          el('span', { class: 'kb-name' }, el('strong', { text: s.label }), el('span', { class: 'kb-zh' }, TT_LANG === 'en' ? null : s.zh,
            ...(() => { const w = !CLOSED.has(s.key) && s.key !== 'recurring' ? wipLevel(items.length) : null;
              return w ? [el('span', { class: `kb-wip is-${w.cls}`, title: w.tip, text: w.text })] : []; })())),
          selecting && items.length ? (() => {
            const lab = el('label', { class: 'kb-col-select', title: _t('全選這一欄') }, el('input', { type: 'checkbox' }));
            // read the wanted state once: each toggleSelect repaints this box (partly ticked after the first card)
            lab.querySelector('input').addEventListener('change', e => { const on = e.target.checked; items.forEach(t => toggleSelect(t.id, on)); });
            return lab;
          })() : null,
          el('span', { class: 'kb-count', text: items.length })),
        list,
        CLOSED.has(s.key) || s.key === 'overdue' ? null : add);
      return col;
    }

    // ------------------------------------------------ tag filter bar
    let tagBar = null;
    function paintTagBar() {
      if (!tagFilter) { tagBar?.remove(); return; }
      if (!tagBar) tagBar = el('div', { class: 'kb-tagbar' });
      if (!tagBar.isConnected && root.isConnected) root.before(tagBar);
      const n = tasks.filter(t => tagPass(t) && !(hideClosed && CLOSED.has(t.status))).length;
      const clear = el('button', { class: 'btn btn-sm btn-ghost', type: 'button', html: svg('x') + _t('清除') });
      clear.addEventListener('click', () => setTagFilter(null));
      tagBar.replaceChildren(el('span', { class: 'kb-tagbar-label', text: _t('篩選標籤') }), tagChip(tagFilter, { onClick: () => setTagFilter(null) }),
        el('span', { class: 'hint', text: _t("{0} 張卡片", n) }), el('span', { class: 'spacer' }), clear);
    }

    // ------------------------------------------------ people bar (focus mode)
    function paintPeople() {
      if (!peopleBar && opts.full && meInfo.people) {
        peopleBar = el('div', { class: 'kb-people-bar' });
      }
      if (!peopleBar) return;
      if (!peopleBar.isConnected && root.isConnected) root.before(peopleBar);
      peopleBar.hidden = lanes;
      if (lanes) return;
      const counts = new Map();                                // person id → { p, byStatus }
      tasks.filter(pass).filter(t => !(hideClosed && CLOSED.has(t.status))).forEach(t => involvement(t).forEach(x => {
        if (x.p.id == null) return;
        const e = counts.get(x.p.id) || { p: x.p, n: {} };
        if (x.kind === 'main' && isBlocked(t)) e.blocked = (e.blocked || 0) + 1;
        if (x.kind === 'main' && isSummary(t)) { counts.set(x.p.id, e); return; }   // a summary card is not a task of its own
        const st = x.kind === 'collab' && x.done ? 'complete' : x.status;
        e.n[st] = (e.n[st] || 0) + 1;
        counts.set(x.p.id, e);
      }));
      const me = meInfo.user?.id;
      const team = new Set((meInfo.team || []).map(p => p.id));
      // a supervisor sees every person below them, also those with nothing on the board yet
      if (filter !== 'mine' && !tagFilter) (meInfo.team || []).forEach(p => { if (!counts.has(p.id)) counts.set(p.id, { p, n: {} }); });
      const rank = id => id === me ? 0 : team.has(id) ? 1 : 2;
      const people = [...counts.values()].sort((a, b) => rank(a.p.id) - rank(b.p.id) || TT.nameOf(a.p).localeCompare(TT.nameOf(b.p), 'zh-Hant'));
      if (focusId != null && !counts.has(focusId)) focusId = null;
      const pills = people.map(({ p, n, blocked }) => {
        const b = el('button', { class: 'kb-person-pill' + (focusId === p.id ? ' on' : focusId != null ? ' off' : ''), type: 'button',
          title: _t('{0}：{1}', TT.nameOf(p), STATUSES.filter(s => n[s.key]).map(s => `${s.zh} ${n[s.key]}`).join(SEP)) + _t('（主責、子任務、協作都算）') },
          TT.avatar(p, 26), el('span', { class: 'kb-pp-name', text: TT.nameOf(p) + (p.id === me ? _t('（我）') : '') }),
          team.has(p.id) && !Object.keys(n).length ? el('span', { class: 'kb-pp-zero', text: '0' }) : null,
          el('span', { class: 'kb-pp-counts' }, ...STATUSES.filter(s => n[s.key]).map(s => el('span', { class: 'kb-pp-sq', style: { '--c': s.color }, text: n[s.key] })),
            ...(blocked ? [el('span', { class: 'kb-pp-blocked', title: _t("{0} 張主責卡片卡住", blocked), text: `⛔${blocked}` })] : [])));
        b.addEventListener('click', () => setFocus(focusId === p.id ? null : p.id));
        return b;
      });
      const clear = focusId != null ? el('button', { class: 'btn btn-sm', type: 'button', html: svg('x') + _t('取消專注（Esc）') }) : null;
      clear?.addEventListener('click', () => setFocus(null));
      const teamN = people.filter(x => team.has(x.p.id)).length;
      peopleBar.replaceChildren(...[el('span', { class: 'kb-pp-label', text: focusId != null ? _t('專注：') : teamN ? _t("點人員專注（下級 {0} 人）：", teamN) : _t('點人員專注：') }), ...pills,
        el('span', { class: 'spacer' }), clear || el('span', { class: 'kb-pp-legend' }, ...STATUSES.filter(s => !(hideClosed && CLOSED.has(s.key))).map(s => el('span', {}, el('i', { style: { '--c': s.color } }), s.zh)))].filter(Boolean));
    }
    function setFocus(id) {
      focusId = id;
      if (id != null) expanded.clear();
      render();
    }
    if (opts.full) document.addEventListener('keydown', e => {
      if (e.key === 'Escape' && focusId != null && root.isConnected && !document.querySelector('.modal:not([hidden])')) setFocus(null);
    });

    // ------------------------------------------------ 依人員 view (swimlanes)
    /** Whose row a card goes in: its first assignee, else its creator. */
    const laneOf = t => leadOf(t);
    function renderLanes(cols) {
      const people = new Map();                                // id → person
      const me = meInfo.user?.id;
      const add = p => { if (p && !people.has(p.id ?? 'none')) people.set(p.id ?? 'none', p); };
      if (meInfo.people && me != null) add({ id: me, username: meInfo.user.username, name: meInfo.user.display_name || meInfo.user.username, department: meInfo.user.department });
      if (filter === 'all' || filter === 'team') (meInfo.team || []).forEach(add);   // the team shows even with nothing on it
      const visible = cols.flatMap(s => colItems(s.key));
      visible.forEach(t => add(laneOf(t) || { id: 'none', name: _t('未指派') }));
      if (filter.startsWith('user:')) [...people.keys()].forEach(k => { if (String(k) !== filter.slice(5)) people.delete(k); });
      const teamSet = new Set((meInfo.team || []).map(p => p.id));
      const rank = p => p.id === me ? 0 : teamSet.has(p.id) ? 1 : p.id === 'none' ? 3 : 2;
      const order = [...people.values()].sort((a, b) => rank(a) - rank(b) || TT.nameOf(a).localeCompare(TT.nameOf(b), 'zh-Hant'));
      const head = el('div', { class: 'kb-lane kb-lane-head' }, el('div', { class: 'kb-lane-who' }, el('strong', { text: _t('人員') })),
        ...cols.map(s => el('div', { class: 'kb-lane-col', style: { '--st': s.color } }, el('span', { class: 'kb-dot' }), el('strong', { text: s.label }), el('span', { class: 'kb-zh', text: s.zh }),
          el('span', { class: 'kb-count', text: colItems(s.key).length }))));
      const rows = order.map(p => {
        const mineCards = visible.filter(t => (laneOf(t)?.id ?? 'none') === p.id);
        const overdue = mineCards.filter(t => timing(t).due === 'overdue').length;
        const open = mineCards.filter(t => !CLOSED.has(t.status)).length;
        const addBtn = p.id !== 'none' && (p.id === me || meInfo.board?.edit !== 'own' || meInfo.board?.team_edit)
          ? el('button', { class: 'kb-link-btn', type: 'button', title: p.id === me ? _t('新增我的卡片') : _t("新增卡片並指派給 {0}", TT.nameOf(p)), html: svg('plus') + _t('<span>新增</span>') }) : null;
        addBtn?.addEventListener('click', () => openEditor(null, { status: 'new', assignees: p.id === me ? [] : [{ id: p.id, username: p.username, name: TT.nameOf(p), department: p.department }] }));
        const who = el('div', { class: 'kb-lane-who' },
          p.id === 'none' ? el('span', { class: 'kb-lane-none', html: svg('user') }) : TT.avatar(p, 30),
          el('div', { class: 'kb-lane-name' }, el('strong', { text: TT.nameOf(p) + (p.id === me ? _t('（我）') : '') }),
            el('small', { text: [p.department, teamSet.has(p.id) ? _t('下級') : null].filter(Boolean).join(' · ') || ' ' }),
            el('span', { class: 'kb-lane-stats' }, el('span', { text: _t("{0} 進行", open) }), overdue ? el('span', { class: 'is-late', text: _t("{0} 逾期", overdue) }) : null)),
          addBtn);
        return el('div', { class: 'kb-lane' + (overdue ? ' has-late' : ''), dataset: { person: p.id } }, who,
          ...cols.map(s => laneCell(s, mineCards.filter(t => t.status === s.key).sort((a, b) => a.sort_order - b.sort_order || a.id - b.id))));
      });
      root.replaceChildren(head, ...(rows.length ? rows : [el('p', { class: 'hint kb-lane-empty', text: _t('沒有卡片') })]));
    }
    function laneCell(s, items) {
      const list = el('div', { class: 'kb-list kb-lane-cell', dataset: { status: s.key }, style: { '--st': s.color } }, items.map(card));
      list.addEventListener('dragover', e => {
        if (!drag || drag.lane !== list.parentElement.dataset.person) return;      // move between statuses, not people
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        const after = [...list.querySelectorAll('.kb-card:not(.dragging)')].find(c => { const r = c.getBoundingClientRect(); return e.clientY < r.top + r.height / 2; });
        if (after) list.insertBefore(placeholder, after); else list.append(placeholder);
        list.classList.add('drop-over');
      });
      list.addEventListener('dragleave', e => { if (!list.contains(e.relatedTarget)) list.classList.remove('drop-over'); });
      list.addEventListener('drop', e => {
        if (!drag) return;
        e.preventDefault(); e.stopPropagation();
        const next = placeholder.nextElementSibling;
        const id = drag.id;
        drag = null;
        placeholder.remove();
        list.classList.remove('drop-over');
        // place it before the next card of this row in the column's overall order
        const colOrder = byStatus(s.key).filter(x => x.id !== id);
        const nextId = next?.classList.contains('kb-card') ? Number(next.dataset.id) : null;
        let index = nextId != null ? colOrder.findIndex(x => x.id === nextId) : -1;
        if (index < 0) {
          const last = [...list.querySelectorAll('.kb-card')].map(c => Number(c.dataset.id)).filter(x => x !== id).pop();
          index = last != null ? colOrder.findIndex(x => x.id === last) + 1 : colOrder.length;
        }
        moveTo(id, s.key, index);
      });
      return list;
    }

    function card(t) {
      const tm = timing(t);
      const chips = [];
      if (tm.start) chips.push(el('span', { class: `kb-chip start-${tm.start}`, title: _t("開始：{0}", fmt(t.start_at, true)), html: svg('play') + `<span>${tm.startText}</span>` }));
      if (tm.due) chips.push(el('span', { class: `kb-chip due-${tm.due}`, title: _t("到期：{0}", fmt(t.due_at, true)), html: svg('clock') + `<span>${tm.dueText}</span>` }));
      if (t.repeat) chips.push(el('span', { class: 'kb-chip repeat', title: _t("重複：{0}", repeatText(t.repeat, t.repeat_every, t.due_at)), html: svg('repeat') + `<span>${repeatText(t.repeat, t.repeat_every, t.due_at)}</span>` }));
      if (t.due_at && t.remind !== null && t.remind !== undefined && !CLOSED.has(t.status)) {
        const rm = remindMoment(t);
        chips.push(el('span', { class: 'kb-chip remind', title: _t("提醒：{0}", fmtMoment(rm)), html: svg('bell') }));
      }
      const rg = useRange && rangeOf(t.id);
      if (rg) chips.unshift(rangeChip(rg));
      const sub = t.subtasks;
      if (sub?.total) {
        const counted = sub.total - sub.canceled;
        const pct = counted ? Math.round(sub.done / counted * 100) : 0;
        chips.push(el('span', { class: 'kb-chip kb-chip-sub' + (counted && sub.done === counted ? ' all-done' : ''),
          title: _t("子任務 {0}/{1} 完成（{2}%）", sub.done, counted, pct) + (sub.spent || sub.estimate ? _t("\n工時 {0}{1}", fmtMin(sub.spent), sub.estimate ? _t(" / 預估 {0}", fmtMin(sub.estimate)) : '') : '')
            + (sub.start || sub.end ? _t("\n期間 {0} → {1}", sub.start ? fmt(sub.start) : '—', sub.end ? fmt(sub.end) : '—') : ''),
          style: { '--pct': `${pct}%` }, html: svg('check') + `<span>${sub.done}/${counted}</span>` }));
      }
      if (sub?.timer) chips.push(el('span', { class: 'kb-chip kb-chip-timer', title: _t("計時中：{0}", sub.timer.title), html: svg('clock') + _t('<span>計時中</span>') }));
      if (t.images?.length) chips.push(el('span', { class: 'kb-chip', title: _t("{0} 張圖片", t.images.length), html: svg('image') + `<span>${t.images.length}</span>` }));
      if (t.files?.length) chips.push(el('span', { class: 'kb-chip', title: _t('附件：') + t.files.map(f => f.name).join(SEP), html: svg('paperclip') + `<span>${t.files.length}</span>` }));
      const c = el('article', {
        class: `kb-card prio-${t.priority}` + (isProject(t) ? ' is-project' : '') + (tm.due ? ` is-${tm.due}` : '') + (tm.start === 'due' ? ' is-start' : '') + (CLOSED.has(t.status) ? ' is-closed' : '') + (isBlocked(t) ? ' is-blocked' : ''),
        draggable: t.can_edit === false || selecting ? 'false' : 'true', tabindex: '0', dataset: { id: t.id },
        title: t.can_edit === false ? _t('唯讀：你可以檢視與留言') : null,
      },
        selecting ? (() => {
          const box = el('input', { type: 'checkbox', checked: selection.has(t.id), tabindex: '-1' });
          box.addEventListener('change', () => toggleSelect(t.id, box.checked));
          return el('label', { class: 'kb-select', title: _t('選取') }, box);
        })() : null,
        t.images?.some(x => !x.missing) ? el('div', { class: 'kb-cover' }, el('img', { src: t.images.find(x => !x.missing).url, alt: '', loading: 'lazy', draggable: 'false' })) : null,
        el('div', { class: 'kb-card-title' },
          t.priority === 'high' ? el('span', { class: 'kb-flag', title: _t('高優先'), html: svg('flag') }) : null,
          el('span', { text: t.title }),
          t.team ? el('span', { class: 'kb-team-tag', title: _t('下級的卡片（你是上級，可以') + (meInfo.board?.team_edit ? _t('檢視、留言與增刪修）') : _t('檢視與留言）')), text: _t('下級') }) : null),
        t.tags?.length ? el('div', { class: 'kb-tags' }, t.tags.map(x => tagChip(x, { onClick: setTagFilter }))) : null,
        isProject(t) ? projectBlock(t) : null,
        !isProject(t) && t.project_id ? (() => {
          const pj = tasks.find(x => x.id === t.project_id);
          const a = el('a', { class: 'kb-belongs', href: `#/project/${t.project_id}`, title: _t('歸屬的專案：點一下開啟專案頁'), text: `↳ ${pj ? pj.title : _t('專案')}` });
          a.addEventListener('click', e => e.stopPropagation());
          return a;
        })() : null,
        isBlocked(t) ? el('div', { class: 'kb-blocked-bar', title: t.blocked.by ? _t("卡住（{0} 標記）：{1}", t.blocked.by, t.blocked.reason) : _t('卡住：{0}', t.blocked.reason),
          text: blockedText(t.blocked.since, t.blocked.reason) }) : null,
        t.description ? TT.richText(t.description, [t.owner, ...(t.assignees || []), ...(t.mentions || [])], { inline: true, cls: 'kb-card-desc' }) : null,
        chips.length ? el('div', { class: 'kb-chips' }, chips) : null,
        (() => {
          const pr = progressOf(t);
          if (!pr) return null;
          return el('div', { class: 'kb-progress' + (pr.pct === 100 ? ' full' : ''), title: _t("完成 {0} / {1}（子任務 {2}{3}）", pr.done, pr.total, pr.subs, pr.collab ? _t("、協作 {0}", pr.collab) : '') },
            el('span', { class: 'kb-progress-bar' }, el('span', { style: { width: pr.pct + '%' } })),
            el('span', { class: 'kb-progress-text', text: `${pr.pct}%` }));
        })(),
        meInfo.people ? cardPeople(t) : null,
        taskTree(t));
      const lead = leadOf(t);
      if (focusId != null && !lanes && lead?.id !== focusId) {               // someone else's task I am part of
        c.classList.add('kb-card-part');
        const mine = involvement(t).filter(x => x.p.id === focusId);
        const name = TT.nameOf(mine[0]?.p || {});
        c.prepend(el('div', { class: 'kb-part-head' }, el('span', { class: 'kb-part-badge', text: _t('協作') }), el('span', { text: _t("主責：{0}", TT.nameOf(lead || {})) })));
        const what = mine.map(x => x.kind === 'sub' ? _t("子任務「{0}」", x.sub.title) : x.why).join(SEP);
        c.querySelector('.kb-tree-bar')?.before(el('div', { class: 'kb-part-note', text: _t("{0} 在這個任務：{1}", name, what) }));
      }
      if (selection.has(t.id)) c.classList.add('is-selected');
      if (t.team) c.classList.add('is-team');
      c.addEventListener('click', e => {
        if (selecting) {
          // the checkbox itself: let it toggle natively (its change event updates the selection); preventing
          // the default here made the box snap back to unchecked although the card was selected
          if (e.target.closest('.kb-select')) return;
          e.preventDefault(); toggleSelect(t.id); return;
        }
        if (e.ctrlKey || e.metaKey) { setSelecting(true); toggleSelect(t.id, true); return; }     // Ctrl/⌘-click starts selecting
        if (isProject(t) && opts.full) { location.hash = `#/project/${t.id}`; return; }            // a project opens its page
        openEditor(t);
      });
      c.addEventListener('keydown', e => {
        if (e.key === 'Enter') { if (isProject(t) && opts.full) location.hash = `#/project/${t.id}`; else openEditor(t); }
        else if (e.key === ' ' && selecting) { e.preventDefault(); toggleSelect(t.id); }
      });
      c.addEventListener('dragstart', e => {
        if (t.can_edit === false) { e.preventDefault(); return; }
        drag = { id: t.id, lane: lanes ? String(laneOf(t)?.id ?? 'none') : null };
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('application/x-tool-table-task', String(t.id));
        // a solid, compact drag image (the browser's default is a see-through copy of the whole card)
        const st = STATUS[t.status] || STATUS.new;
        TT.dragGhost(e, t.title, _t('目前：{0}　放到要改的狀態', st.zh), st.color);
        placeholder.style.height = `${Math.max(52, Math.min(c.offsetHeight, 120))}px`;
        // after the drag has started: changing the layout inside dragstart makes the browser cancel the drag
        requestAnimationFrame(() => {
          if (!drag) return;
          c.classList.add('dragging');
          document.body.classList.add('kb-is-dragging');
          // the card was the last one in its column: the column folds right away (it opens again if the card comes back)
          const own = c.closest('.kb > .kb-col');
          if (!lanes && own && ![...own.querySelectorAll('.kb-card')].some(x => x !== c)) {
            foldLive(own);
            const n = own.querySelector('.kb-count');
            if (n) n.textContent = '0';
            applyGrid();
          }
        });
      });
      c.addEventListener('dragend', () => {
        document.body.classList.remove('kb-is-dragging');
        c.classList.remove('dragging');
        placeholder.remove();
        root.querySelectorAll('.drop-over').forEach(x => x.classList.remove('drop-over'));
        if (drag) { drag = null; render(); }
      });
      return c;
    }

    /** "子任務 2/4 · 協作 1 ▸" — opens the task tree (subtasks and collaborators) inside the card. */
    function taskTree(t) {
      const subs = t.subtasks?.items || [];
      const collab = involvement(t).filter(x => x.kind === 'collab');
      if (!subs.length && !collab.length) return null;
      const open = expanded.has(t.id);
      const done = subs.filter(s => s.status === 'complete').length;
      const btn = el('button', { class: 'kb-tree-toggle' + (open ? ' open' : ''), type: 'button', title: open ? _t('收合任務樹') : _t('展開任務樹：子任務與協作人') },
        el('span', { text: [subs.length ? _t("子任務 {0}/{1}", done, subs.length) : null, collab.length ? _t("協作 {0}/{1}", collab.filter(x => x.done).length, collab.filter(x => x.counts).length || collab.length) : null].filter(Boolean).join(' · ') }),
        el('span', { class: 'kb-tree-caret', text: '⧉' }));
      btn.title = _t('開啟任務視窗：整張卡片的子任務、工時與留言');
      btn.addEventListener('click', e => { e.stopPropagation(); openNavigator(t); });
      btn.addEventListener('mousedown', e => e.stopPropagation());
      const bar = el('div', { class: 'kb-tree-bar' }, btn);
      if (!open) return bar;
      const last = subs.length + collab.length - 1;
      const nodes = [
        ...subs.map((s, i) => {
          const st = STATUS[s.status] || STATUS.new;
          const tm = timing({ status: s.status, due_at: s.due_at });
          return el('div', { class: 'kb-tree-node' + (focusId != null && s.assignee?.id === focusId ? ' me' : '') + (tm.due === 'overdue' ? ' late' : '') },
            el('span', { class: 'kb-tree-branch', text: i === last ? '└' : '├' }),
            el('div', { class: 'kb-tree-sub' },
              el('div', { class: 'kb-tree-row' }, el('span', { class: 'kb-tree-st', style: { '--c': st.color }, text: st.label }), el('span', { class: 'kb-tree-kind', text: _t('子任務') })),
              el('div', { class: 'kb-tree-title', text: s.title }),
              el('div', { class: 'kb-tree-row' },
                s.assignee ? el('span', { class: 'kb-tree-who' }, TT.avatar(s.assignee, 18), el('span', { text: TT.nameOf(s.assignee) })) : el('span', { class: 'hint', text: _t('未指派') }),
                s.due_at ? el('span', { class: `kb-chip due-${tm.due || ''}`, html: svg('clock') + `<span>${tm.dueText || fmt(s.due_at)}</span>` }) : null,
                s.estimate || s.spent ? el('span', { class: 'kb-chip', html: svg('clock') + `<span>${fmtMin(s.spent)}${s.estimate ? ' / ' + fmtMin(s.estimate) : ''}</span>` }) : null)));
        }),
        ...collab.map((x, i) => {
          const can = x.counts && (x.p.id === meInfo.user?.id || t.can_edit !== false);
          const box = x.counts ? el('label', { class: 'kb-collab-done' + (x.done ? ' on' : ''), title: can ? _t('標記這位協作人的部分已完成（計入主卡完成度）') : _t('協作人或能編輯卡片的人可以標記') },
            el('input', { type: 'checkbox', checked: x.done, disabled: !can }), el('span', { text: x.done ? _t('已完成') : _t('完成') })) : null;
          box?.querySelector('input').addEventListener('change', e => setCollabDone(t, x.p, e.target.checked));
          return el('div', { class: 'kb-tree-node collab' + (focusId != null && x.p.id === focusId ? ' me' : '') + (x.done ? ' done' : '') },
            el('span', { class: 'kb-tree-branch', text: subs.length + i === last ? '└' : '├' }),
            el('div', { class: 'kb-tree-sub kb-tree-collab' },
              el('div', { class: 'kb-tree-row' }, el('span', { class: 'kb-part-badge', text: _t('協作') }), el('span', { class: 'hint', text: x.why }), el('span', { class: 'spacer' }), box),
              el('div', { class: 'kb-tree-row' }, el('span', { class: 'kb-tree-who' }, TT.avatar(x.p, 18), el('span', { text: TT.nameOf(x.p) })))));
        }),
      ];
      const tree = el('div', { class: 'kb-tree' }, ...nodes);
      tree.addEventListener('click', e => e.stopPropagation());       // reading the tree does not open the card
      tree.addEventListener('dblclick', () => openEditor(t));
      return el('div', {}, bar, tree);
    }

    /** Who is on the card: "<creator> 與其他 N 人" when the creator is one of them, else "N 位負責人". */
    function whoLine(t) {
      const seen = new Map();
      for (const p of [...(t.assignees || []), ...(t.mentions || [])]) if (p && !seen.has(p.id ?? p.username)) seen.set(p.id ?? p.username, p);
      const all = [...seen.values()];
      if (!all.length) return null;
      const title = _t('負責與協作：') + all.map(TT.nameOf).join(SEP);
      const owner = t.owner && all.find(p => (p.id ?? p.username) === (t.owner.id ?? t.owner.username));
      if (!owner) return el('span', { class: 'kb-meta kb-who', title, text: _t('{0} 位負責人', all.length) });
      return el('span', { class: 'kb-meta kb-who', title }, el('span', { class: 'mention-bubble', text: TT.nameOf(owner) }),
        all.length > 1 ? el('span', { text: _t(' 與其他 {0} 人', all.length - 1) }) : null);
    }

    function cardPeople(t) {
      const people = t.assignees?.length ? t.assignees : t.owner ? [t.owner] : [];
      if (!people.length && !t.comments && !t.mentions?.length) return null;
      return el('div', { class: 'kb-people' },
        t.comments ? el('span', { class: 'kb-meta', title: _t("{0} 則留言", t.comments), html: svg('message') + t.comments }) : null,
        whoLine(t),
        el('span', { class: 'spacer' }),
        el('span', { class: 'avatars' + (t.assignees?.length ? '' : ' is-owner'), title: (t.assignees?.length ? _t('負責：') : _t('建立：')) + people.map(TT.nameOf).join(SEP) },
          people.slice(0, 4).map(p => TT.avatar(p, 22))));
    }

    function quickAdd(col, status, btn) {
      const input = el('input', { class: 'input kb-quick', placeholder: _t('輸入標題，Enter 新增（Esc 取消）'), maxlength: '200' });
      const more = el('button', { class: 'btn btn-ghost btn-sm', type: 'button', text: _t('更多設定…') });
      const box = el('div', { class: 'kb-quick-box' }, input, more);
      btn.replaceWith(box);
      input.focus();
      const done = () => box.isConnected && render();
      more.addEventListener('mousedown', e => e.preventDefault());
      more.addEventListener('click', () => { openEditor(null, { status, title: input.value.trim() }); done(); });
      input.addEventListener('keydown', async e => {
        if (e.key === 'Escape') done();
        if (e.key !== 'Enter' || ime(e)) return;
        const title = input.value.trim();
        if (!title) return;
        input.disabled = true;
        try {
          await save(null, { title, status });
          setTimeout(() => col.isConnected && root.querySelector(`.kb-col[data-status="${status}"] .kb-add`)?.click(), 0);
        } catch (err) { toast(err.message, true); input.disabled = false; }
      });
      input.addEventListener('blur', () => setTimeout(() => { if (!input.disabled && !input.value.trim()) done(); }, 150));
    }

    boards.add(render);
    render();
    if (!loading) load().catch(() => {});
    return {
      setHideClosed(v) { hideClosed = v; render(); },
      setFilter(v) { filter = v; render(); },
      setLanes(v) { lanes = v; render(); },
      setKind(v) { kindFilter = v; render(); },
      setFocus,
      render,
      root,
      /** The cards this board shows right now (filter, focus, tag, hidden closed): the Gantt follows them when linked.
       *  o.range false: as if no 時段 were on. */
      cards(o = {}) {
        const ok = o.range === false ? passNoRange : pass;
        return STATUSES.filter(s => !(hideClosed && CLOSED.has(s.key))).flatMap(s => byStatus(s.key).filter(t => ok(t) && inFocus(t)));
      },
      /** What this board shows, in words (the 時段工作報告 writes it): whose cards, type, tag, focus, hidden closed. */
      scopeText() {
        const people = tasks.flatMap(t => [t.owner, ...(t.assignees || []), ...involvement(t).map(x => x.p)]).filter(Boolean);
        const nameOf = id => { const p = people.find(x => String(x.id) === String(id)); return p ? TT.nameOf(p) : `#${id}`; };
        const bits = [filter === 'mine' ? _t('只看我的') : filter === 'team' ? _t('我和下級') : filter.startsWith('user:') ? _t('人員：{0}', nameOf(filter.slice(5)))
          : filter.startsWith('dept:') ? _t('部門：{0}', filter.slice(5)) : null,
        kindFilter === 'project' ? _t('類型：專案') : kindFilter === 'ops' ? _t('類型：一般') : null,
        tagFilter ? _t('標籤：#{0}', tagFilter) : null,
        focusId != null ? _t('專注：{0}', nameOf(focusId)) : null,
        hideClosed ? _t('隱藏完成／取消') : null].filter(Boolean);
        return bits.length ? bits.join(SEP) : _t('看板上的全部卡片');
      },
      /** Bring a card into view and flash it (the Gantt's "show on the board"). */
      /** Unfold a column, bring it into view and flash it (links from the war room). */
      showStatus(key) {
        if (!STATUSES.some(s => s.key === key)) return;
        opened.add(key);
        render();
        const col = root.querySelector(`.kb-list[data-status="${key}"]`)?.closest('.kb-col');
        if (!col) return;
        col.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
        col.classList.add('kb-flash'); setTimeout(() => col.classList.remove('kb-flash'), 1600);
      },
      flash(id) {
        const c = root.querySelector(`.kb-card[data-id="${id}"]`);
        if (!c) return false;
        c.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'center' });
        c.classList.add('kb-flash'); setTimeout(() => c.classList.remove('kb-flash'), 1400);
        return true;
      },
    };
  }

  // ------------------------------------------------------------ attachments
  // Images show as thumbnails (click → viewer); documents as a list (click → open / download).
  // The server checks every file's content; these lists only spare a pointless upload.
  const IMAGE_MAX = 10 * 1024 * 1024;
  const FILE_MAX = 25 * 1024 * 1024;
  const IMAGE_TYPES = /^image\/(png|jpeg|gif|webp)$/;
  const FILE_EXT = ['pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'md', 'json', 'yaml', 'yml', 'toml', 'txt', 'py', 'rs', 'mmd', 'mermaid'];
  const ACCEPT = ['image/png', 'image/jpeg', 'image/gif', 'image/webp', ...FILE_EXT.map(e => '.' + e)].join(',');
  const ACCEPT_TEXT = _t('圖片（PNG、JPG、GIF、WebP，10 MB 內）、PDF、Word、Excel、PowerPoint、md、json、yaml、toml、txt、py、rs、mermaid（25 MB 內）');
  const extOf = name => ((name || '').includes('.') ? name.split('.').pop().toLowerCase() : '');
  const isImageFile = f => IMAGE_TYPES.test(f.type);
  const sizeText = n => (n == null ? '' : n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(n < 10240 ? 1 : 0)} KB` : `${(n / 1048576).toFixed(1)} MB`);
  const EXT_COLOR = { pdf: '#dc2626', doc: '#2563eb', docx: '#2563eb', xls: '#16a34a', xlsx: '#16a34a', ppt: '#ea580c', pptx: '#ea580c' };

  /** Accepted files out of a paste / drop / file-picker (others are skipped, with a message). */
  function attachFiles(list) {
    const files = [...(list || [])].filter(f => f && f.kind !== 'string').map(f => (f.getAsFile ? f.getAsFile() : f)).filter(Boolean);
    const ok = files.filter(f => (isImageFile(f) ? f.size <= IMAGE_MAX : FILE_EXT.includes(extOf(f.name)) && f.size <= FILE_MAX));
    if (files.length > ok.length) toast(_t("略過 {0} 個檔案。可以加入：{1}", files.length - ok.length, ACCEPT_TEXT), true);
    return ok;
  }

  function pickFiles(onFiles) {
    const input = el('input', { type: 'file', accept: ACCEPT, multiple: '' });
    input.addEventListener('change', () => { const f = attachFiles(input.files); if (f.length) onFiles(f); });
    input.click();
  }

  async function uploadFile(taskId, file, target = 'card') {
    const form = new FormData();
    form.append('file', file, file.name || 'image.png');
    form.append('target', target);
    return api(`/api/tasks/${taskId}/images`, { method: 'POST', form });
  }

  /** A local file waiting to upload, shaped like a server attachment. */
  const localItem = f => ({ name: f.name, kind: isImageFile(f) ? 'image' : 'file', size: f.size, preview: isImageFile(f) ? URL.createObjectURL(f) : null, file: f });

  /** A standalone copy: an attachment whose file is still coming from the server (item.missing) — say so, offer
   *  「立即下載」 and open it once it is here (sync.js). */
  function pendingFile(item, open) {
    if (window.TTSync && TTSync.pendingFile) TTSync.pendingFile(item, open);
    else toast(_t('附件還在從伺服器下載，請稍後再開'), true);
  }
  // false when the browser blocked the new tab (no click behind it): the waiting dialog then offers 「開啟」
  const openFile = f => () => { const w = window.open(f.url, '_blank'); if (!w) return false; try { w.opener = null; } catch { /* other origin */ } return true; };

  /** Thumbnails for images + rows for documents. onRemove(item) adds a × button. */
  function thumbs(list, { onRemove, size = 'md' } = {}) {
    const images = list.filter(x => x.kind !== 'file');
    const files = list.filter(x => x.kind === 'file');
    const ready = images.filter(x => !x.missing);
    const removeBtn = item => {
      const x = el('button', { type: 'button', class: 'kb-thumb-x', 'aria-label': _t('移除附件'), title: _t('移除'), html: svg('x') });
      x.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); onRemove(item); });
      return x;
    };
    const grid = images.length ? el('div', { class: `kb-thumbs size-${size}` }, images.map(im => {
      if (im.missing) {
        const wait = el('button', { type: 'button', class: 'kb-thumb-wait', 'aria-label': _t('{0}：尚未下載', im.name || _t('圖片')), html: svg('download') });
        const t = el('div', { class: 'kb-thumb is-missing', title: _t('{0}：尚未下載', im.name || '') }, wait);
        wait.addEventListener('click', e => { e.stopPropagation(); pendingFile(im, () => viewImages([{ ...im, missing: false }], 0)); });
        if (onRemove) t.append(removeBtn(im));
        return t;
      }
      const pic = el('img', { src: im.url || im.preview, alt: im.name || _t('圖片'), loading: 'lazy', draggable: 'false' });
      const t = el('div', { class: 'kb-thumb' + (im.uploading ? ' is-uploading' : ''), title: im.name || '' }, pic);
      pic.addEventListener('click', e => { e.stopPropagation(); viewImages(ready, ready.indexOf(im)); });
      if (onRemove && !im.uploading) t.append(removeBtn(im));
      return t;
    })) : null;
    const rows = files.length ? el('div', { class: 'kb-files' }, files.map(f => {
      const ext = extOf(f.name);
      const badge = el('span', { class: 'kb-file-ext', style: { '--ext': EXT_COLOR[ext] || 'var(--text-3)' }, text: (ext || 'file').slice(0, 4).toUpperCase() });
      const body = el('span', { class: 'kb-file-text' }, el('span', { class: 'kb-file-name', text: f.name || _t('檔案') }),
        el('small', { text: f.uploading ? _t('上傳中…') : f.missing ? _t('{0} · 尚未下載', sizeText(f.size)) : sizeText(f.size) }));
      const open = f.missing
        ? el('button', { type: 'button', class: 'kb-file-open', title: _t('{0}：尚未下載', f.name || '') }, badge, body)
        : f.url
        ? el('a', { class: 'kb-file-open', href: f.url, target: '_blank', rel: 'noopener', title: _t("開啟 {0}", f.name || '') }, badge, body)
        : el('span', { class: 'kb-file-open' }, badge, body);
      if (f.missing) open.addEventListener('click', e => { e.stopPropagation(); pendingFile(f, openFile(f)); });
      const row = el('div', { class: 'kb-file' + (f.url ? ' has-link' : '') + (f.uploading ? ' is-uploading' : '') + (f.missing ? ' is-missing' : '') }, open);
      if (f.url && !f.missing) {
        const dl = el('a', { class: 'kb-file-dl', href: f.url + '?download=1', download: f.name || '', title: _t('下載'), 'aria-label': _t('下載'), html: svg('download') });
        dl.addEventListener('click', e => e.stopPropagation());
        row.append(dl);
      }
      row.addEventListener('click', e => e.stopPropagation());
      if (onRemove && !f.uploading) row.append(removeBtn(f));
      return row;
    })) : null;
    return el('div', { class: 'kb-attach' }, grid, rows);
  }

  /** Full-size viewer (←/→ between images, Esc closes; does not close the card editor). */
  function viewImages(list, start = 0) {
    let i = start;
    const pic = el('img', { class: 'kb-viewer-img', alt: '' });
    const count = el('span', { class: 'kb-viewer-count' });
    const open = el('a', { class: 'btn btn-sm', target: '_blank', rel: 'noopener', html: svg('external') + _t('原圖') });
    const prev = el('button', { class: 'icon-btn kb-viewer-nav prev', type: 'button', 'aria-label': _t('上一張'), html: '‹' });
    const next = el('button', { class: 'icon-btn kb-viewer-nav next', type: 'button', 'aria-label': _t('下一張'), html: '›' });
    const closeBtn = el('button', { class: 'icon-btn', type: 'button', 'aria-label': _t('關閉視窗'), html: svg('x') });
    const box = el('div', { class: 'kb-viewer', role: 'dialog', 'aria-modal': 'true', 'aria-label': _t('圖片') },
      el('div', { class: 'kb-viewer-bar' }, count, el('span', { class: 'spacer' }), open, closeBtn),
      list.length > 1 ? prev : null, pic, list.length > 1 ? next : null);
    const show = () => {
      const im = list[i];
      pic.src = im.url || im.preview;
      pic.alt = im.name || _t('圖片');
      open.href = im.url || im.preview;
      count.textContent = (im.name ? im.name + _t('　') : '') + (list.length > 1 ? `${i + 1} / ${list.length}` : '');
    };
    const go = d => { i = (i + d + list.length) % list.length; show(); };
    const close = () => { box.remove(); window.removeEventListener('keydown', onKey, true); };
    const onKey = e => {
      if (e.key === 'Escape') close();
      else if (e.key === 'ArrowLeft') go(-1);
      else if (e.key === 'ArrowRight') go(1);
      else return;
      e.preventDefault(); e.stopImmediatePropagation();
    };
    prev.addEventListener('click', e => { e.stopPropagation(); go(-1); });
    next.addEventListener('click', e => { e.stopPropagation(); go(1); });
    closeBtn.addEventListener('click', close);
    box.addEventListener('click', e => { if (e.target === box || e.target === pic) close(); });
    window.addEventListener('keydown', onKey, true);
    show();
    document.body.append(box);
  }

  // --------------------------------------------------------- subtask editor
  /** Everything a card has, for one subtask: title, description, attachments, status, priority,
   *  start / due (date + time), reminder, assignee, estimate. The comment's text is the description. */
  // ----------------------------------------------------------------- schedule (Gantt fields)
  // every subtask of the visible cards, for the predecessor picker and the Gantt view (short cache)
  let ganttCache = { at: 0, rows: null, wait: null };
  async function ganttRows(force = false) {
    if (!force && ganttCache.rows && Date.now() - ganttCache.at < 15000) return ganttCache.rows;
    if (!ganttCache.wait) ganttCache.wait = api('/api/tasks/gantt').then(r => { ganttCache = { at: Date.now(), rows: r, wait: null }; return r; })
      .catch(e => { ganttCache.wait = null; throw e; });
    return ganttCache.wait;
  }
  const dayNum = v => { if (!v) return null; const [y, m, d] = v.slice(0, 10).split('-').map(Number); return Date.UTC(y, m - 1, d) / 864e5; };
  /** "原定 12/1–12/31，延誤 3 天" from the planned (baseline) and the current dates. */
  function baselineText(x) {
    if (!x.base_due && !x.base_start) return '';
    const md = v => v ? `${+v.slice(5, 7)}/${+v.slice(8, 10)}` : '—';
    const slip = x.base_due && x.due_at ? dayNum(x.due_at) - dayNum(x.base_due) : null;
    return _t("原定 {0}", x.milestone || x.base_start === x.base_due ? md(x.base_due) : `${md(x.base_start)}–${md(x.base_due)}`)
      + (slip == null ? '' : slip > 0 ? _t("，延誤 {0} 天", slip) : slip < 0 ? _t("，提前 {0} 天", -slip) : _t('，準時'));
  }
  /** Milestone, predecessors, actual start and baseline of a card ("t:id") or subtask ("s:id").
   *  opts: { key, item, editable, card (for the baseline buttons), onChange(body) → saves at once; omitted → value() } */
  /** 「!」 explanations for the fields that are not obvious (shown next to their labels). */
  const TIPS = {
    milestone: _t('里程碑是一個時間點，不是一段工作：例如「設備到貨」「驗收完成」。只看到期日，甘特圖畫成菱形，用來標出重要的檢查點。'),
    deps: _t('要等哪些工作完成才能開始。例如「上架」要等「到貨」，就把「到貨」設為前置。「+N 天」是前置完成後隔幾天才開始（0 = 隔天就開始）。排得比前置還早開始時，甘特圖的箭頭會變紅（排程衝突）。'),
    win: _t('停電、機房維護窗口這類大家要共用的時段（管理員在後台設定）。選了之後，系統會檢查同一個時段是否排了太多工作；「凍結期」裡不應該排工作。'),
    started: _t('真正動工的日子。第一次改成「進行中」或第一次記工時時自動記下來，也可以手動修正。用來和計畫的開始日比較，看是否晚開工。'),
    baseline: _t('把目前排好的日期「拍照存起來」當作原定計畫。之後日期再怎麼改，系統都會拿基準線來算延誤或提前幾天；甘特圖長條下方的細線就是基準線。通常在計畫核定後設定一次，計畫重新核定時再「重設」。'),
    sched: _t('這一區給甘特圖與排程用：里程碑、前置任務、共用時段、實際開始與基準線。一般的日常工作可以不用填。'),
    kind: _t('一般（維運）是日常工作；專案有自己的專案頁（甘特圖、專案看板、清單、雷達），在看板上顯示成一張專案卡，底下用子任務拆成階段與工作。'),
    project: _t('把這張一般卡片掛到某個專案底下：它會出現在該專案的甘特圖與專案看板，並算進專案進度。卡片本身還是留在你的看板上。'),
    style: _t('標題前面顯示的層級標示，方便一眼看出是第幾層（例如 A / A1 / A1-1，或 一、/（一）/ 1.）。在專案卡選一次，整個專案都套用。'),
    owner: _t('負責這項工作的人：看板、儀表板與提醒都算在他身上。被 @ 提到的人是「協作」，可以看到並收到通知，但不算負責人。'),
    remind: _t('到期前多久提醒負責人：右上角 🔔 會出現提醒，瀏覽器允許通知的話也會跳出通知。'),
    repeat: _t('週期工作：完成後依規則自動建立下一次（例如每週一、每月 5 號）。需要設定到期日。'),
    pct: _t('沒有下層的項目依狀態估算（完成 100%、進行中 50%、待確認 30%…）；有下層的項目是下層的平均（取消的不算）。'),
    derived: _t('這個項目底下還有工作，它的期間、狀態和完成度都由下層彙總：改下層的日期或狀態，這裡會跟著變。'),
    below: _t('直接在這個項目底下的工作數；點左邊表格的 › 可以展開。'),
    status: _t('沒有下層的項目可以直接改狀態；有下層的項目由下層彙總，不能在這裡改。'),
    timelog: _t('這項工作實際花的時間：按 ▶ 開始計時、■ 停止，或直接記錄時數。和預估工時比較，也算進每個人的負載。'),
  };

  function scheduleBlock(opts) {
    const { key, item, editable } = opts;
    if (!editable) return scheduleText(item, opts);
    let milestone = !!item.milestone;
    let deps = (item.deps || []).map(d => ({ key: d.key, lag: d.lag || 0, title: d.title }));
    let started = item.started_at || '';
    const changed = {};
    const emit = part => { Object.assign(changed, part); opts.onChange?.(part, { deps: deps.map(d => ({ ...d })) }); };
    const box = el('div', { class: 'kb-sched' });
    const ms = el('label', { class: 'kb-sched-ms' }, el('input', { type: 'checkbox', checked: milestone, disabled: !editable }),
      el('span', { html: svg('flag') + _t('里程碑') }), TT.helpTip(TIPS.milestone), el('small', { class: 'hint', text: _t('只看到期日，甘特圖畫成菱形') }));
    ms.querySelector('input').addEventListener('change', e => { milestone = e.target.checked; emit({ milestone }); });
    const chips = el('div', { class: 'kb-dep-chips' });
    const paintChips = () => {
      chips.replaceChildren(...deps.map((d, i) => {
        const lag = el('input', { class: 'input input-sm kb-dep-lag', type: 'number', min: '-365', max: '365', value: String(d.lag || 0), disabled: !editable,
          title: _t('前置完成後間隔幾天才開始（0 = 隔天就開始；可為負數）') });
        lag.addEventListener('change', () => { deps[i].lag = parseInt(lag.value, 10) || 0; emit({ deps: deps.map(({ key: k, lag: l }) => ({ key: k, lag: l })) }); });
        const x = editable ? el('button', { class: 'kb-person-x', type: 'button', 'aria-label': _t('移除前置任務'), html: svg('x') }) : null;
        x?.addEventListener('click', () => { deps.splice(i, 1); paintChips(); emit({ deps: deps.map(({ key: k, lag: l }) => ({ key: k, lag: l })) }); });
        return el('span', { class: 'kb-dep-chip' }, el('span', { class: 'kb-dep-kind', text: d.key.startsWith('t:') ? _t('卡') : _t('子') }),
          depTitle(d, opts.onDep), el('span', { class: 'hint', text: '+' }), lag, el('span', { class: 'hint', text: _t('天') }), x);
      }));
      if (!deps.length) chips.append(el('span', { class: 'hint', text: _t('沒有前置任務') }));
    };
    paintChips();
    const find = editable ? el('input', { class: 'input input-sm kb-dep-find', placeholder: _t('＋ 前置任務：輸入名稱搜尋卡片或子任務') }) : null;
    const sug = el('div', { class: 'kb-dep-sug', hidden: true });
    let pool = null;
    async function candidates() {
      if (pool) return pool;
      const rows = await ganttRows().catch(() => []);
      const byCard = new Map(tasks.map(t => [t.id, t]));
      pool = [...tasks.map(t => ({ key: `t:${t.id}`, title: t.title, where: _t('卡片') })),
        ...rows.map(r => ({ key: `s:${r.id}`, title: r.title, where: _t("「{0}」的子任務", byCard.get(r.card)?.title || _t('卡片')) }))]
        .filter(x => x.key !== key);
      return pool;
    }
    find?.addEventListener('input', async () => {
      const q = find.value.trim().toLowerCase();
      const list = (await candidates()).filter(x => !deps.some(d => d.key === x.key) && (!q || x.title.toLowerCase().includes(q))).slice(0, 8);
      sug.replaceChildren(...list.map(x => {
        const b = el('button', { type: 'button', class: 'kb-dep-opt' }, el('span', { text: x.title }), el('small', { class: 'hint', text: x.where }));
        b.addEventListener('mousedown', e => {
          e.preventDefault();
          deps.push({ key: x.key, lag: 0, title: x.title });
          find.value = ''; sug.hidden = true; paintChips();
          emit({ deps: deps.map(({ key: k, lag: l }) => ({ key: k, lag: l })) });
        });
        return b;
      }));
      sug.hidden = !list.length;
    });
    find?.addEventListener('focus', () => find.dispatchEvent(new Event('input')));
    find?.addEventListener('blur', () => setTimeout(() => { sug.hidden = true; }, 150));
    find?.addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); sug.hidden = true; } });
    const wins = settings.board_windows || [];
    const winSel = el('select', { class: 'select input-sm kb-win-sel', disabled: !editable, title: _t('這項工作要用的共用時段（停電、維護窗口）；排進凍結期也在這裡標記') },
      el('option', { value: '', text: _t('不使用共用時段') }),
      ...wins.map(w => el('option', { value: w.id, selected: w.id === item.win,
        text: w.title + _t('（{0}）', `${w.from.slice(5).replace('-', '/')}${w.to !== w.from ? '–' + w.to.slice(5).replace('-', '/') : ''}${w.kind === 'freeze' ? _t('，凍結期') : _t("，可容納 {0}", w.capacity)}`) })));
    if (item.win && !wins.some(w => w.id === item.win)) winSel.append(el('option', { value: item.win, selected: true, text: _t('（已刪除的時段）') }));
    winSel.addEventListener('change', () => emit({ win: winSel.value }));
    const st = el('input', { class: 'input input-sm', type: 'date', value: started.slice(0, 10), disabled: !editable, title: _t('第一次改成進行中或第一次記工時時自動記錄，也可以修正') });
    TT.onDateCommit(st, v => { started = v; emit({ started_at: started || null }); });
    const base = el('span', { class: 'kb-sched-base', text: baselineText(item) || _t('還沒有設定基準線') });
    let baseBtns = null, baseRow = null;
    if (opts.sub) {
      // a subtask on its own: set it to its dates now, type the planned dates, or clear it (the card's button sets the whole tree)
      let bs = (item.base_start || '').slice(0, 10), bd = (item.base_due || '').slice(0, 10);
      const dayOf = v => (v || '').slice(0, 10);
      const dateIn = (v, title) => el('input', { class: 'input input-sm kb-base-date', type: 'date', value: v, title, 'aria-label': title });
      const inS = dateIn(bs, _t('原定開始')), inD = dateIn(bd, _t('原定到期'));
      const set = el('button', { class: 'kb-link-btn', type: 'button', html: svg('flag') + `<span>${bs || bd ? _t('重設基準線') : _t('設定基準線')}</span>`,
        title: _t('把這一項目前的開始／到期日存成原定日期，不影響其他項目') });
      const clear = el('button', { class: 'kb-link-btn', type: 'button', html: svg('x') + _t('<span>清除</span>') });
      const show = () => {
        base.textContent = baselineText({ ...item, base_start: bs || null, base_due: bd || null }) || _t('還沒有設定基準線');
        inS.value = bs; inD.value = bd;
        set.querySelector('span').textContent = bs || bd ? _t('重設基準線') : _t('設定基準線');
        clear.hidden = !(bs || bd);
      };
      const save = (ns, nd) => {
        if (ns && nd && ns > nd) { toast(_t('原定開始不能晚於原定到期'), true); show(); return; }
        bs = ns; bd = nd; item.base_start = bs || null; item.base_due = bd || null;
        show(); emit({ base_start: bs || null, base_due: bd || null });
      };
      TT.onDateCommit(inS, v => save(dayOf(v), bd));
      TT.onDateCommit(inD, v => save(bs, dayOf(v)));
      set.addEventListener('click', () => {
        const due = dayOf(item.due_at);
        if (!due) { toast(_t('這一項沒有到期日，請先設定日期，或直接填原定日期'), true); return; }
        if ((bs || bd) && !confirm(_t('用目前的日期取代原本的基準線？'))) return;
        save(item.milestone ? due : (dayOf(item.start_at) || due), due);
      });
      clear.addEventListener('click', () => save('', ''));
      show();
      baseBtns = el('span', { class: 'kb-sched-btns' }, set, clear);
      baseRow = el('div', { class: 'kb-sched-row kb-sched-base-row' },
        el('span', { class: 'kb-sched-label', html: svg('calendar') + _t('基準線') }, TT.helpTip(TIPS.baseline)), base,
        el('span', { class: 'kb-base-dates' }, inS, el('span', { class: 'hint', text: '–' }), inD), baseBtns);
    }
    if (opts.card && editable) {
      const set = el('button', { class: 'kb-link-btn', type: 'button', html: svg('flag') + `<span>${item.base_due || item.base_start ? _t('重設基準線') : _t('設定基準線')}</span>`,
        title: _t('把這張卡片與所有子任務目前的開始／到期日存成原定日期，之後可以看延誤天數') });
      const clear = item.base_due || item.base_start ? el('button', { class: 'kb-link-btn', type: 'button', html: svg('x') + _t('<span>清除</span>') }) : null;
      const run = async clearIt => {
        if (!clearIt && (item.base_due || item.base_start) && !confirm(_t('用目前的日期取代原本的基準線？'))) return;
        try {
          const fresh = await api(`/api/tasks/${opts.card.id}/baseline`, { method: 'POST', body: { clear: !!clearIt } });
          Object.assign(item, { base_start: fresh.base_start, base_due: fresh.base_due });
          base.textContent = baselineText(fresh) || _t('還沒有設定基準線');
          ganttCache.at = 0; load(true).catch(() => {}); opts.onBaseline?.();
          toast(clearIt ? _t('已清除基準線') : _t('已設定基準線（卡片與所有子任務）'));
        } catch (e) { toast(e.message, true); }
      };
      set.addEventListener('click', () => run(false));
      clear?.addEventListener('click', () => run(true));
      baseBtns = el('span', { class: 'kb-sched-btns' }, set, clear);
    }
    box.append(...[
      el('div', { class: 'kb-sched-row' }, ms),
      el('div', { class: 'kb-sched-row' }, el('span', { class: 'kb-sched-label', html: svg('link') + _t('前置任務') }, TT.helpTip(TIPS.deps)), el('div', { class: 'kb-dep-box' }, chips, find, sug)),
      wins.length || item.win ? el('div', { class: 'kb-sched-row' }, el('span', { class: 'kb-sched-label', html: svg('zap') + _t('共用時段') }, TT.helpTip(TIPS.win)), winSel) : null,
      el('div', { class: 'kb-sched-row' }, el('span', { class: 'kb-sched-label', html: svg('play') + _t('實際開始') }, TT.helpTip(TIPS.started)), st,
        baseRow ? null : el('span', { class: 'kb-sched-label', html: svg('calendar') + _t('基準線') }, TT.helpTip(TIPS.baseline)), baseRow ? null : base, baseRow ? null : baseBtns),
      baseRow].filter(Boolean));
    return { el: box, value: () => ({ ...changed }) };
  }

  /** A predecessor's name; with onDep(d) a button that goes to it (the task window). */
  function depTitle(d, onDep) {
    if (!onDep) return el('span', { class: 'kb-dep-title', text: d.title || d.key });
    const b = el('button', { class: 'kb-dep-title is-link', type: 'button', text: d.title || d.key, title: _t('前往「{0}」', d.title || d.key) });
    b.addEventListener('click', () => onDep(d));
    return b;
  }

  /** The same block for someone who may only look: text, not a row of disabled boxes. opts: { onDep(d) } */
  function scheduleText(item, opts = {}) {
    const wins = settings.board_windows || [];
    const win = item.win ? wins.find(w => w.id === item.win) : null;
    const deps = (item.deps || []).map(d => el('span', { class: 'kb-dep-chip' }, el('span', { class: 'kb-dep-kind', text: d.key.startsWith('t:') ? _t('卡') : _t('子') }),
      depTitle(d, opts.onDep), d.lag ? el('span', { class: 'hint', text: _t('+{0} 天', d.lag) }) : null));
    const label = (icon, text, tip) => el('span', { class: 'kb-sched-label', html: svg(icon) + TT.esc(text) }, TT.helpTip(TIPS[tip]));
    const box = el('div', { class: 'kb-sched is-ro' },
      el('div', { class: 'kb-sched-row' }, label('flag', _t('里程碑'), 'milestone'), el('span', { class: 'kb-sched-val', text: item.milestone ? _t('是（只看到期日）') : _t('否') })),
      el('div', { class: 'kb-sched-row' }, label('link', _t('前置任務'), 'deps'), el('div', { class: 'kb-dep-chips' }, deps.length ? deps : el('span', { class: 'hint', text: _t('沒有前置任務') }))),
      wins.length || item.win ? el('div', { class: 'kb-sched-row' }, label('zap', _t('共用時段'), 'win'),
        el('span', { class: 'kb-sched-val', text: !item.win ? _t('不使用共用時段') : win ? win.title : _t('（已刪除的時段）') })) : null,
      el('div', { class: 'kb-sched-row' }, label('play', _t('實際開始'), 'started'), el('span', { class: 'kb-sched-val', text: item.started_at ? fmt(item.started_at, true) : '—' }),
        label('calendar', _t('基準線'), 'baseline'), el('span', { class: 'kb-sched-base', text: baselineText(item) || _t('還沒有設定基準線') })));
    return { el: box, value: () => ({}) };
  }

  /** Project card on the board: health from the analysis (behind / ahead of the baseline, next milestone, problems) and my part. */
  function projectBlock(t) {
    const h = projHealth(t.id);
    const mine = (t.subtasks?.mine || []).length;
    const slip = h?.slip;
    const md = v => v ? `${+v.slice(5, 7)}/${+v.slice(8, 10)}` : '';
    return el('div', { class: 'kb-proj' },
      el('div', { class: 'kb-proj-row' },
        el('span', { class: 'kb-proj-badge', text: _t('◇ 專案') }),
        h?.rank ? el('span', { class: 'kb-proj-rank', title: _t('主管排序'), text: `#${h.rank}` }) : null,
        slip != null ? el('span', { class: 'kb-chip ' + (slip > 0 ? 'due-overdue' : 'kb-chip-ok'), text: slip > 0 ? _t("落後 {0} 天", slip) : slip < 0 ? _t("提前 {0} 天", -slip) : _t('準時') }) : null,
        h?.problem_items ? el('span', { class: 'kb-chip due-overdue', title: Object.entries(h.problems).filter(([, n]) => n).map(([k, n]) => `${PROBLEM_ZH[k]} ${n}`).join(SEP), text: _t("問題 {0}", h.problem_items) }) : null),
      h?.next ? el('div', { class: 'kb-proj-next', text: `◆ ${h.next.title} ${md(h.next.due)}` }) : null,
      el('div', { class: 'kb-proj-row' },
        el('span', { class: 'kb-proj-bar' }, el('i', { style: { width: `${h?.pct ?? 0}%` } })), el('span', { class: 'kb-proj-pct', text: `${h?.pct ?? 0}%` })),
      mine ? el('div', { class: 'kb-proj-mine', text: _t("我在這個專案的工作 {0} 項 ›", mine) }) : null);
  }
  const PROBLEM_ZH = { overdue: _t('逾期'), blocked: _t('卡住'), conflict: _t('排程衝突'), xdep: _t('跨專案前置'), window: _t('時段衝突'), overload: _t('超載') };

  /** 「AI 建議」: suggested content, execution flow and screenshots for this card / subtask (app/ai_assist.py);
   *  「加到說明」 appends the text to descBox and fires its input event, so the box's own saving picks it up
   *  (the card editor's autosave, the task window's description draft). Shown only when AI is on. */
  function aiSuggestBtn(target, descBox) {
    if (!window.TTAI?.on) return null;
    const b = el('button', { class: 'btn btn-ghost', type: 'button', title: _t('AI 建議：這項工作的內容、執行流程與需要保留的截圖'), html: svg('sparkles') + _t('AI 建議') });
    b.addEventListener('click', () => TTAI.suggest(target, descBox ? text => { descBox.value = (descBox.value.trim() ? descBox.value.trimEnd() + '\n\n' : '') + text; descBox.dispatchEvent(new Event('input')); } : null));
    return b;
  }

  // ----------------------------------------------------------------- autosave
  /**
   * Per-field autosave for one card: one save at a time, in the order they were made. A field edited again
   * before its save went out sends only the newest value, and its if_match is taken when it goes out (so it is
   * the value the server holds after the save before it).
   *   put(key, { body, match, view, onOk(result), onFail(err, kind) }) — body / match: objects or functions.
   *   fail(key, msg, job): a check in the browser refused it (shown like a refused save, nothing is sent).
   *   kind: 'error' (400 / 403 …), 'conflict' (409: someone changed it), 'net' (no answer: kept for 重試), 'local'.
   */
  function fieldSaver(send, onState = () => {}) {
    const queue = new Map(), failed = new Map();
    let running = null, savedAt = null;
    const val = v => (typeof v === 'function' ? v() : v);
    const state = () => onState({ busy: !!running || queue.size > 0, failed: [...failed.entries()], savedAt });
    const later = e => setTimeout(() => { throw e; });           // a bug in a callback shows, the queue goes on
    async function run() {
      while (queue.size) {
        const [key, job] = queue.entries().next().value;
        queue.delete(key);
        let res;
        try { res = await send(val(job.body), job.force ? null : val(job.match) || null); }
        catch (err) {
          const kind = err.status === 409 ? 'conflict' : err.status ? 'error' : 'net';
          if (!queue.has(key)) failed.set(key, { job, err, kind });  // a newer value for it is already waiting
          try { job.onFail?.(err, kind); } catch (e) { later(e); }
          state();
          continue;
        }
        if (!queue.has(key)) failed.delete(key);
        savedAt = new Date();
        try { job.onOk?.(res); } catch (e) { later(e); }
        state();
      }
    }
    const kick = () => {
      if (!running) running = run().finally(() => { running = null; if (queue.size) kick(); else state(); });
      state();
      return running;
    };
    return {
      put(key, job) { queue.set(key, job); failed.delete(key); kick(); },
      /** send a failed field again (force: without if_match, i.e. 用我的) */
      retry(key, force = false) { const f = failed.get(key); if (!f || !f.job.body) return; failed.delete(key); queue.set(key, { ...f.job, force }); kick(); },
      retryNet() { [...failed.entries()].filter(([, f]) => f.kind === 'net').forEach(([k]) => this.retry(k)); },
      /** forget a field's waiting or failed save (Esc, 用對方的); a waiting one is told, so it stops showing its value */
      drop(key) {
        const job = queue.get(key);
        const had = queue.delete(key) | failed.delete(key);
        if (job) { try { job.onDrop?.(); } catch (e) { later(e); } }
        if (had) state();
      },
      fail(key, msg, job = {}) { queue.delete(key); failed.set(key, { job, err: new Error(msg), kind: 'local' }); state(); },
      get: key => failed.get(key) || null,
      async flush() { while (running) await running.catch(() => {}); },
      pending: () => queue.size + (running ? 1 : 0),
      failed: () => [...failed.entries()],
      savedAt: () => savedAt,
      state,
    };
  }

  // ----------------------------------------------------------------- menus
  /** A small menu under a button (status, priority, ⋯). ↑/↓ move, Enter picks; Esc or a click outside closes it
   *  (Esc closes the menu first, not the dialog under it: TT.popupOpen counts an open .kb-menu).
   *  items: { text | html, run, on (true / false = a ✓ item), c (colour dot), indent (levels), danger, disabled } | { hint } | { sep: true } */
  function kbMenu(anchor, items, { label = '' } = {}) {
    document.querySelectorAll('.kb-menu').forEach(m => m.close?.(false));
    const box = el('div', { class: 'kb-menu', role: 'menu', 'aria-label': label });
    const btns = [];
    for (const it of items.filter(Boolean)) {
      if (it.hint) { box.append(el('div', { class: 'kb-menu-hint', text: it.hint })); continue; }
      if (it.sep) { box.append(el('div', { class: 'kb-menu-sep', role: 'separator' })); continue; }
      const radio = it.on !== undefined;
      const b = el('button', { class: 'kb-menu-item' + (it.danger ? ' is-danger' : ''), type: 'button', role: radio ? 'menuitemradio' : 'menuitem',
        'aria-checked': radio ? String(!!it.on) : null, disabled: !!it.disabled, tabindex: '-1',
        style: it.c || it.indent ? { ...(it.c ? { '--c': it.c } : {}), ...(it.indent ? { '--i': it.indent } : {}) } : null },
        el('span', { class: 'kb-menu-check', 'aria-hidden': 'true', text: it.on ? '✓' : '' }),
        it.c ? el('span', { class: 'kb-menu-dot', 'aria-hidden': 'true' }) : null,
        el('span', { class: 'kb-menu-text', html: it.html ?? TT.esc(it.text) }));
      b.addEventListener('click', () => { close(true); it.run?.(); });
      btns.push(b); box.append(b);
    }
    const live = () => btns.filter(b => !b.disabled);
    const move = d => { const l = live(); if (!l.length) return; const i = l.indexOf(document.activeElement); l[(i + d + l.length) % l.length].focus(); };
    box.addEventListener('keydown', e => {
      if (e.key === 'ArrowDown') { e.preventDefault(); move(1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1); }
      else if (e.key === 'Home') { e.preventDefault(); live()[0]?.focus(); }
      else if (e.key === 'End') { e.preventDefault(); live().at(-1)?.focus(); }
      else if (e.key === 'Tab') { e.preventDefault(); close(true); }
    });
    const onEsc = e => { if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); close(true); } };
    const outside = e => { if (!box.contains(e.target) && !anchor.contains(e.target)) close(false); };
    let closed = false;
    function close(refocus) {
      if (closed) return;
      closed = true;
      box.remove();
      anchor.setAttribute('aria-expanded', 'false');
      document.removeEventListener('keydown', onEsc, true);
      document.removeEventListener('mousedown', outside, true);
      if (refocus && anchor.isConnected) anchor.focus({ preventScroll: true });   // where it was clicked: the pane does not jump
    }
    box.close = close;
    document.body.append(box);
    anchor.setAttribute('aria-expanded', 'true');
    const r = anchor.getBoundingClientRect(), w = box.offsetWidth, h = box.offsetHeight;
    box.style.left = `${Math.max(8, Math.min(r.left, innerWidth - w - 8))}px`;
    box.style.top = `${r.bottom + 4 + h <= innerHeight - 8 ? r.bottom + 4 : Math.max(8, r.top - h - 4)}px`;
    document.addEventListener('keydown', onEsc, true);
    setTimeout(() => !closed && document.addEventListener('mousedown', outside, true), 0);
    (live().find(b => b.getAttribute('aria-checked') === 'true') || live()[0])?.focus();
    return box;
  }
  /** After a question was declined: the focus back on the button it came from, or on the one painted in its place
   *  meanwhile (the same data-k inside root). */
  function refocus(from, root) {
    if (!from || from === document.body) return;
    const k = from.dataset?.k;
    const n = from.isConnected ? from : k && root ? root.querySelector(`[data-k="${CSS.escape(k)}"]`) : null;
    n?.focus({ preventScroll: true });
  }
  /** A button that opens kbMenu(items()) and closes it again on a second click. */
  function menuButton(btn, items, label) {
    btn.setAttribute('aria-haspopup', 'menu');
    btn.setAttribute('aria-expanded', 'false');
    btn.addEventListener('click', e => {
      e.stopPropagation();
      if (btn.getAttribute('aria-expanded') === 'true') { document.querySelector('.kb-menu')?.close(true); return; }
      kbMenu(btn, items(), { label });
    });
    return btn;
  }

  /** A yes / no question whose default (Enter, Esc, a click outside) is 取消. Resolves true for yes.
   *  msg: one line per paragraph (the first is the question); primary: the yes button is not a red one. */
  function askBox(msg, yes, { primary = false } = {}) {
    return new Promise(done => {
      const no = el('button', { class: 'btn', type: 'button', text: _t('取消') });
      const ok = el('button', { class: 'btn ' + (primary ? 'btn-primary' : 'btn-danger'), type: 'button', text: yes });
      const [first, ...more] = String(msg).split('\n');
      const box = el('div', { class: 'modal kb-ask' }, el('div', { class: 'modal-card kb-ask-card', role: 'alertdialog', 'aria-modal': 'true', 'aria-label': first },
        el('div', { class: 'modal-body' }, el('p', { class: 'kb-ask-msg', text: first }), ...more.map(x => el('p', { class: 'kb-ask-msg is-note', text: x }))),
        el('div', { class: 'modal-foot' }, no, ok)));
      const end = v => { box.remove(); document.removeEventListener('keydown', key, true); done(v); };
      const key = e => {
        if (TT.topModal() !== box) return;
        if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); end(false); }
        else if (e.key === 'Tab') { e.preventDefault(); (document.activeElement === no ? ok : no).focus(); }
      };
      no.addEventListener('click', () => end(false));
      ok.addEventListener('click', () => end(true));
      box.addEventListener('mousedown', e => { if (e.target === box) end(false); });
      document.addEventListener('keydown', key, true);
      document.body.append(box);
      no.focus();
    });
  }

  // ----------------------------------------------------------------- 移到其他主項…
  // Shared by the card editor's tree row ⋯ and the task window's ⋯. t: { cardId, kids(pid) → the items under pid in
  // order, codeOf(x), titleOf(x), dates(x) → [start, due] as shown, status(x) as shown, canTo(pid) → may put things under
  // pid (null: the top level), done(answer, pid) → after the move }
  /** every item c may go below: the card's tree without c and what is below c, top first, with its depth */
  function moveTargets(c, t) {
    const out = [];
    const walk = (pid, depth) => t.kids(pid).forEach(k => { if (k.id !== c.id) { out.push({ k, depth }); walk(k.id, depth + 1); } });
    walk(null, 0);
    return out;
  }
  /** 移到其他主項… is offered: c may leave where it is and there is somewhere else it may go */
  function canMoveSub(c, t) {
    const from = c.task_parent_id || null;
    return t.canTo(from) && ((from !== null && t.canTo(null)) || moveTargets(c, t).some(({ k }) => k.id !== from && t.canTo(k.id)));
  }
  /** c going below k makes k's own dates follow what is below it (the server's roll-up, rollup_dates, spans the items
   *  below that are not canceled and have a date): k has dates, nothing below it counts for them yet (no item, or only
   *  canceled ones or ones without dates) and c counts */
  function datesFollow(k, c, t) {
    if (!k || !t.dates(k).some(Boolean)) return false;
    const counts = x => (t.status(x) || 'new') !== 'canceled' && t.dates(x).some(Boolean);
    return counts(c) && !t.kids(k.id).some(x => x.id !== c.id && counts(x));
  }
  /** The picker: a menu under anchor with 最上層 and the card's tree (numbers and names; c's own place ticked).
   *  Where the move replaces an item's own dates with what is below it (datesFollow), it asks first. */
  function movePicker(anchor, c, t) {
    const from = c.task_parent_id || null;
    const name = x => t.codeOf(x) || t.titleOf(x);
    const here = ` <small class="kb-menu-note">${TT.esc(_t('目前位置'))}</small>`;
    const label = x => { const code = t.codeOf(x); return (code ? `<span class="kb-menu-code">${TT.esc(code)}</span>` : '') + `<span>${TT.esc(t.titleOf(x))}</span>`; };
    kbMenu(anchor, [
      { hint: _t('把 {0}（連同下層）移到：', name(c)) },
      { html: TT.esc(_t('最上層')) + (from === null ? here : ''), on: from === null, disabled: from === null || !t.canTo(null), run: () => pick(null) },
      ...moveTargets(c, t).map(({ k, depth }) => ({ html: label(k) + (k.id === from ? here : ''), indent: depth + 1, on: k.id === from,
        disabled: k.id === from || !t.canTo(k.id), run: () => pick(k) })),
    ], { label: _t('移到其他主項') });
    async function pick(k) {
      if (datesFollow(k, c, t)
          && !(await askBox(_t('{0} 的日期會改成由下層推算。仍要移過去？', name(k)), _t('移過去')))) {
        if (anchor.isConnected) anchor.focus({ preventScroll: true });     // not moved: back on ⋯, not lost on the page
        return;
      }
      try {
        const res = await api(`/api/tasks/${t.cardId}/comments/${c.id}/move`, { method: 'POST', body: { parent: k ? k.id : null } });
        await t.done(res, k ? k.id : null);
      } catch (e) { toast(e.message, true); }
    }
  }

  /** What goes with item c (t.below(id) → every item under id): those items, and the time, comments and files on c and them. */
  function goesWith(c, t) {
    const items = t.below(c.id), all = [c, ...items];
    const filesOf = x => (x.images?.length || 0) + (x.replies || []).reduce((n, r) => n + (r.images?.length || 0), 0);
    return { items, mins: all.reduce((n, x) => n + (x.task?.spent_minutes || 0), 0), files: all.reduce((n, x) => n + filesOf(x), 0),
      notes: all.reduce((n, x) => n + (x.replies?.length || 0), 0) };
  }

  // ----------------------------------------------------------------- 刪除 a subtask
  // Shared by the card editor's tree row ⋯ and the task window's ⋯. t: { below(id) → every item under id, titleOf(x) }
  /** 刪除 a comment (not a subtask), in the card editor and the task window alike: the app's question (Enter / Esc
   *  cancel), saying so when its n replies go too. */
  const askDeleteComment = (n = 0) => TT.confirmDanger({ title: n ? _t('刪除這則留言與 {0} 則回覆？', n) : _t('刪除這則留言？'), lines: [_t('刪除後無法復原。')] });
  /** Ask first (TT.confirmDanger): what goes with item c; with items below it (any level) the word must be typed. */
  function askDeleteSub(c, t) {
    const { items, mins, files, notes } = goesWith(c, t);
    const parts = [mins ? _t('記錄的工時 {0}', fmtMin(mins)) : '', notes ? _t('留言 {0} 則', notes) : '', files ? _t('附件 {0} 個', files) : ''].filter(Boolean);
    return TT.confirmDanger({ title: _t('刪除「{0}」？', t.titleOf(c)), type: items.length ? _t('刪除') : '',
      lines: [items.length ? _t('底下 {0} 個子任務也會一起刪除。', items.length) : '',
        parts.length ? _t('一起刪除：{0}。', parts.join(SEP)) : '', _t('刪除後無法復原。')] });
  }
  /** Where to go once item c is deleted: the next item at its level, else the one before, else the one above (null: the card). */
  function afterDelete(c, kids) {
    const pid = c.task_parent_id || null, sib = kids(pid), i = sib.findIndex(x => x.id === c.id);
    return (sib[i + 1] || sib[i - 1])?.id ?? pid;
  }

  // ----------------------------------------------------------------- 轉成卡片
  // Shared by the card editor's tree row ⋯ and the task window's ⋯ (card editors only). t: { cardId, below(id) → every
  // item under id, titleOf(x), flush() → the saves on their way, done(newId, title) → after the conversion }
  /** The question: what moves with item c (the items below it, their time, files and comments), and what happens to
   *  time logged on c itself (kept on a subtask of its name on the new card) or to its own estimate (a card has none). */
  function toCardQuestion(c, t) {
    const { items, mins, files, notes } = goesWith(c, t), title = t.titleOf(c);
    const parts = [items.length ? _t('下層 {0} 項', items.length) : '', mins ? _t('記錄的工時 {0}', fmtMin(mins)) : '',
      files ? _t('附件 {0} 個', files) : '', notes ? _t('留言 {0} 則', notes) : ''].filter(Boolean);
    const lines = [_t('把「{0}」轉成一張新卡片？', title),
      parts.length ? _t('一起移到新卡片：{0}。', parts.join(SEP)) : _t('它底下沒有子任務、工時、附件或留言。')];
    if (c.task.entries?.length) lines.push(_t('「{0}」自己記錄的工時（{1}）會留在新卡片上同名的子任務「{0}」，狀態與負責人相同。', title, fmtMin(c.task.spent_minutes || 0)));
    else if (c.task.estimate_minutes) lines.push(_t('「{0}」自己的預估時間（{1}）不會保留：卡片沒有預估時間。', title, fmtMin(c.task.estimate_minutes)));
    lines.push(_t('前置任務的關聯會改指向新卡片。這個動作不能復原。'));
    return lines.join('\n');
  }
  async function toCard(c, t) {
    const back = document.activeElement;           // the ⋯ the menu came from: where the focus returns when nothing happens
    const refocus = () => { if (back?.isConnected && back !== document.body) back.focus({ preventScroll: true }); };
    if (!(await askBox(toCardQuestion(c, t), _t('轉成卡片'), { primary: true }))) { refocus(); return; }
    const title = t.titleOf(c);
    let res;
    try {
      await t.flush?.();
      res = await api(`/api/tasks/${t.cardId}/comments/${c.id}/to-card`, { method: 'POST' });
    } catch (e) { toast(e.message, true); refocus(); return; }
    try { await t.done(res.id, title); } catch (e) { toast(e.message, true); }
  }

  // ----------------------------------------------------------------- subtask fields
  // Shared by the card editor's 子任務 tree (a row opens its fields in place) and the task window.
  const SUB_STATUSES = STATUSES.filter(x => x.key !== 'recurring' && x.key !== 'overdue');
  const SUB_NAMES = { title: _t('名稱'), status: _t('狀態'), assignee: _t('負責'), estimate_minutes: _t('預估'), start_at: _t('開始'), due_at: _t('到期'), priority: _t('優先'),
    remind: _t('提醒'), milestone: _t('里程碑'), deps: _t('前置任務'), win: _t('共用時段'), started_at: _t('實際開始'), base_start: _t('基準線'), base_due: _t('基準線') };

  /**
   * A card's subtasks saved one field at a time: one fieldSaver per subtask (PUT …/comments/{c}/task with only that
   * field and if_match). A second change of the same field is based on the value the first one saved, so it is not
   * taken for someone else's change. after(c, ok): the caller refreshes (ok) or shows the refused value (not ok).
   * row(cid): the subtask as last fetched (a box painted before a refetch still saves against the fresh values).
   */
  function subtaskSaver(cardId, { after = () => {}, onState = () => {}, row = () => null } = {}) {
    // cid → saver; "cid:field" → { v (as shown: a person for 負責), at (ms) } saved last / the value on its way
    const savers = new Map(), base = new Map(), sent = new Map();
    const k = (cid, f) => `${cid}:${f}`;
    const matchOf = (s, f) => (f === 'assignee' ? s.assignee?.username || null : s[f] ?? null);
    const toMatch = (f, v) => (f === 'assignee' ? (v && typeof v === 'object' ? v.username : v) || null : v);
    const of = cid => {
      if (!savers.has(cid)) {
        savers.set(cid, fieldSaver((body, match) => api(`/api/tasks/${cardId}/comments/${cid}/task`,
          { method: 'PUT', body: match ? { ...body, if_match: match } : body }), onState));
      }
      return savers.get(cid);
    };
    const all = () => [...savers.entries()];
    return {
      /** save body (one field) of subtask c; view: what to show meanwhile (a person for 負責); done(): saved */
      put(c, body, view = body, done = null) {
        const fields = Object.keys(body), key = fields.join('+'), s = (row(c.id) || c).task;
        fields.forEach(f => sent.set(k(c.id, f), view[f]));
        const clear = () => fields.forEach(f => { if (sent.get(k(c.id, f)) === view[f]) sent.delete(k(c.id, f)); });
        of(c.id).put(key, { body, view,
          match: () => Object.fromEntries(fields.map(f => [f, base.has(k(c.id, f)) ? toMatch(f, base.get(k(c.id, f)).v) : matchOf(s, f)])),
          onOk: () => { const at = Date.now(); fields.forEach(f => base.set(k(c.id, f), { v: view[f], at })); clear(); after(c, true); done?.(); },
          onFail: () => { clear(); after(c, false); },
          onDrop: () => { clear(); after(c, false); } });
      },
      /** the value to show: refused (kept as typed), on its way, else the saved one */
      view(c, f) {
        const bad = savers.get(c.id)?.get(f);
        if (bad?.job?.view && f in bad.job.view) return bad.job.view[f];
        if (sent.has(k(c.id, f))) return sent.get(k(c.id, f));
        if (base.has(k(c.id, f))) return base.get(k(c.id, f)).v;
        return (row(c.id) || c).task[f] ?? null;
      },
      /** [key, { job, err, kind }] of one subtask, or [label, …] of all (for the save status line) */
      failed: cid => (cid == null ? all().flatMap(([, s]) => s.failed()) : savers.get(cid)?.failed() || []),
      pending: () => all().reduce((n, [, s]) => n + s.pending(), 0),
      savedAt: () => all().map(([, s]) => s.savedAt()).filter(Boolean).sort((a, b) => b - a)[0] || null,
      flush: () => Promise.all(all().map(([, s]) => s.flush())),
      drop: (cid, key) => savers.get(cid)?.drop(key),
      retry: (cid, key, force = false) => savers.get(cid)?.retry(key, force),
      retryNet: () => all().forEach(([, s]) => s.retryNet()),
      /** the rows were fetched again (asked at `since`, ms): they hold what was saved before that. A save that came
       *  back while they were on their way stays, or the box would show the value from before it. */
      fresh: (since = Infinity) => { for (const [key, b] of base) if (b.at < since) base.delete(key); },
    };
  }

  /** A running timer's clock (h:mm:ss), counting on by itself; elapsed (s) as of `at` (ms). */
  let clockTicker = null;
  const paintClock = x => {
    const sec = Math.max(0, Math.floor((Date.now() - Number(x.dataset.from)) / 1000));
    x.textContent = `${Math.floor(sec / 3600)}:${pad(Math.floor(sec / 60) % 60)}:${pad(sec % 60)}`;
  };
  function liveClock(elapsed, at = Date.now()) {
    const c = el('span', { class: 'kb-sf-clock', role: 'timer', dataset: { from: String(at - (Number(elapsed) || 0) * 1000) } });
    paintClock(c);
    clockTicker ||= setInterval(() => {
      const list = document.querySelectorAll('.kb-sf-clock');
      if (!list.length) { clearInterval(clockTicker); clockTicker = null; return; }
      list.forEach(paintClock);
    }, 1000);
    return c;
  }

  const noteAsked = new WeakSet();     // entries whose note box took the focus once: a repaint of the form does not take it again
  /** Log time on subtask c, or (entry given) fix an entry. After ■ 停止 it opens by itself with the note focused
   *  (prompt: 「計時已停止…這段時間做了什麼？」). done(): saved (the caller reloads); cancel(): closed unsaved. */
  function timeForm(cardId, c, { entry = null, prompt = false, done, cancel }) {
    const mins = entry ? entry.minutes || 0 : 60;
    const h = el('input', { class: 'input input-sm', type: 'number', min: '0', max: '24', step: '1', value: String(Math.floor(mins / 60)), 'aria-label': _t('小時') });
    const m = el('input', { class: 'input input-sm', type: 'number', min: '0', max: '59', step: '5', value: String(mins % 60), 'aria-label': _t('分鐘') });
    const day = el('input', { class: 'input input-sm', type: 'date', value: entry?.work_date || isoDay(now()), 'aria-label': _t('日期') });
    const note = el('input', { class: 'input input-sm kb-time-note-in', maxlength: '200', value: entry?.note || '', 'aria-label': _t('做了什麼'),
      placeholder: entry ? _t('這段時間做了什麼？例如：編寫腳本、測試、與廠商確認') : _t('做了什麼（選填）') });
    const ok = el('button', { class: 'btn btn-sm btn-primary', type: 'button', text: entry ? _t('儲存') : _t('記錄') });
    const skip = el('button', { class: 'btn btn-sm btn-ghost', type: 'button', text: prompt ? _t('略過') : _t('取消') });
    skip.addEventListener('click', () => cancel?.());
    ok.addEventListener('click', async () => {
      const minutes = (parseInt(h.value, 10) || 0) * 60 + (parseInt(m.value, 10) || 0);
      if (minutes < 1) { toast(_t('請輸入工時'), true); return; }
      ok.disabled = true;
      const base = `/api/tasks/${cardId}/comments/${c.id}/time`;
      try {
        if (entry) await api(`${base}/${entry.id}`, { method: 'PUT', body: { minutes, note: note.value, work_date: day.value || null } });
        else await api(base, { method: 'POST', body: { minutes, note: note.value, work_date: day.value || null } });
        await done?.();
      } catch (e) { toast(e.message, true); ok.disabled = false; }
    });
    note.addEventListener('keydown', e => { if (e.key === 'Enter' && !ime(e)) { e.preventDefault(); e.stopPropagation(); ok.click(); } });
    const form = el('div', { class: 'kb-time-form' + (entry ? ' is-edit' : ''), role: 'group', 'aria-label': _t('工時') });
    form.addEventListener('keydown', e => { if (e.key === 'Escape' && !ime(e)) { e.preventDefault(); e.stopPropagation(); skip.click(); } });
    if (entry) setTimeout(() => { if (note.isConnected && !noteAsked.has(entry)) { noteAsked.add(entry); note.focus(); } }, 40);
    const head = entry ? el('div', { class: 'kb-time-form-head', text: prompt ? _t("計時已停止：{0}。這段時間做了什麼？", fmtMin(entry.minutes)) : _t('修改這筆工時') }) : null;
    form.append(...[head, h, el('span', { text: _t('小時') }), m, el('span', { text: _t('分') }), day, note, skip, ok].filter(Boolean));
    return form;
  }

  /**
   * One subtask's fields, each saving on its own (only that field, with if_match). A field the person may not change
   * is text (can_update: status and the timer; can_edit: the rest; can_assign: 負責).
   *   compact (the card editor's open row): 狀態 (6), 負責 (指派 / 改派 / ×), 預估（小時）, 開始 / 到期 (the time of day
   *     is kept; text and「由下層推算」when it has lower items), 工時 with ▶ / ■, the live clock and the note asked for after ■.
   *   not compact (the task window's facts grid; its status, timer and time log are elsewhere in the window): 負責,
   *     開始 / 到期 with the time of day, 優先, 工時 / 預估.
   * kit: { saver (subtaskSaver), people, kids(cid), fetchedAt, drafts (Map, kept across repaints), prompt() / setPrompt(v),
   *        reload(force) (after the timer or a time entry), repaint() (a refused value dropped) }
   */
  function subFields(card, c, { compact = false, kit }) {
    const s = c.task, sv = kit.saver;
    let fails = new Map(sv.failed(c.id));
    const shown = f => sv.view(c, f);
    const people = !!kit.people;
    const dk = f => `${f}:${c.id}`;
    const draft = f => kit.drafts?.get(dk(f));
    const keep = (inp, f) => {                         // typed but not saved yet: survives a repaint
      if (draft(f) != null) inp.value = draft(f);
      inp.addEventListener('input', () => kit.drafts?.set(dk(f), inp.value));
    };
    /** Esc: what was typed is dropped and the saved value is back before the row closes, so leaving the box
     *  (or a typed date waiting to be applied) sends nothing */
    const revert = (inp, f, saved) => inp.addEventListener('keydown', e => {
      if (e.key !== 'Escape' || ime(e)) return;
      // the task window: the first Esc only puts a typed value back; the next one closes the window
      if (!compact && (inp.value !== saved() || inp.validity?.badInput)) { e.preventDefault(); e.stopPropagation(); }
      inp.value = saved();
      kit.drafts?.delete(dk(f));
    });
    const allText = !s.can_update && !s.can_edit && !(people && s.can_assign);
    const box = el('div', { class: 'kb-sf' + (compact ? ' is-compact' : ' is-facts') + (allText && compact ? ' is-ro' : '') });
    const grid = el('div', { class: 'kb-sf-grid' });
    const ro = (text, cls = '') => el('span', { class: 'kb-sf-ro' + (cls ? ' ' + cls : ''), text });
    const field = (label, ctl, key, more = null, cls = '') =>
      el('div', { class: 'kb-sf-f' + (key && fails.has(key) && fails.get(key).kind !== 'conflict' ? ' is-invalid' : '') + (cls ? ' ' + cls : ''), dataset: key ? { f: key } : null },
        el('span', { class: 'kb-sf-l' }, label), ctl, more);

    // 狀態 (the task window has it in its header, as a menu)
    const stKey = shown('status') || 'new', st = STATUS[stKey] || STATUS.new;
    let stField = null;
    if (compact) {
      let stCtl;
      if (s.can_update) {
        stCtl = el('select', { class: 'select input-sm kb-sf-in', 'aria-label': _t('子任務狀態'), dataset: { k: dk('status') } },
          SUB_STATUSES.map(x => el('option', { value: x.key, text: stName(x) })));
        stCtl.value = stKey;
        stCtl.addEventListener('change', () => {
          const v = stCtl.value;
          if (canceledAbove(kit.above(c), v) || !confirmClosing(v, c.task.title, openBelow(kit.kids, c.id, k => k.task.status))) { stCtl.value = stKey; return; }
          sv.put(c, { status: v });
        });
      } else stCtl = el('span', { class: 'kb-sf-ro kb-sf-st', style: { '--c': st.color } }, el('span', { class: 'kb-sf-dot', 'aria-hidden': 'true' }), el('span', { text: stName(st) }));
      stField = field(_t('狀態'), stCtl, 'status');
    }

    // 負責 (only where people can be looked up)
    let whoField = null;
    if (people) {
      const who = el('div', { class: 'kb-sf-who' });
      const paintWho = (picking = false) => {
        const cur = shown('assignee');
        if (picking) {
          const inp = TT.mentionInput(el('input', { class: 'input input-sm kb-sf-in', placeholder: _t('輸入姓名或帳號…'), 'aria-label': _t('指派負責人'), dataset: { k: dk('pick') } }), {
            onPick: p => { sv.put(c, { assignee: p.username }, { assignee: { username: p.username, name: TT.nameOf(p), department: p.department } }); paintWho(); who.querySelector('button')?.focus(); },
          });
          inp.addEventListener('keydown', e => { if (e.key === 'Escape' && !ime(e)) { e.preventDefault(); e.stopPropagation(); paintWho(); who.querySelector('button')?.focus(); } });
          inp.addEventListener('blur', () => setTimeout(() => { if (inp.isConnected && document.activeElement !== inp) paintWho(); }, 200));
          who.replaceChildren(inp);
          setTimeout(() => inp.focus(), 0);
          return;
        }
        const chip = cur ? el('span', { class: 'kb-sf-person' }, TT.avatar(cur, 18), el('span', { text: TT.nameOf(cur) })) : el('span', { class: 'kb-sf-ro is-muted', text: _t('未指派') });
        const x = s.can_assign && cur ? el('button', { class: 'kb-person-x', type: 'button', 'aria-label': _t('取消指派'), title: _t('取消指派'), html: svg('x'), dataset: { k: dk('unassign') } }) : null;
        x?.addEventListener('click', () => { sv.put(c, { assignee: '' }, { assignee: null }); paintWho(); who.querySelector('button')?.focus(); });
        const pick = s.can_assign ? el('button', { class: 'kb-link-btn kb-sf-pick', type: 'button', text: cur ? _t('改派') : _t('指派'), dataset: { k: dk('assign') } }) : null;
        pick?.addEventListener('click', () => paintWho(true));
        who.replaceChildren(...[chip, x, pick].filter(Boolean));
      };
      paintWho();
      whoField = field(_t('負責'), who, 'assignee');
    }

    // 優先 (the task window)
    let prField = null;
    if (!compact) {
      const pr = shown('priority') || 'normal';
      let prCtl;
      if (s.can_edit) {
        prCtl = el('select', { class: 'select input-sm kb-sf-in', 'aria-label': _t('優先'), dataset: { k: dk('priority') } }, PRIORITIES.map(([v, l]) => el('option', { value: v, text: l })));
        prCtl.value = pr;
        prCtl.addEventListener('change', () => sv.put(c, { priority: prCtl.value }));
      } else prCtl = ro((PRIORITIES.find(p => p[0] === pr) || PRIORITIES[1])[1], pr === 'high' ? 'is-high' : '');
      prField = field(_t('優先'), prCtl, 'priority');
    }

    // 預估（小時）
    const estMin = shown('estimate_minutes');
    const hours = m => (m ? String(+(m / 60).toFixed(2)) : '');
    let estCtl;
    if (s.can_edit) {
      estCtl = el('input', { class: 'input input-sm kb-sf-in kb-sf-num', type: 'number', min: '0', max: '1000', step: '0.5', placeholder: '—', inputmode: 'decimal',
        'aria-label': _t('預估（小時）'), dataset: { k: dk('est') }, value: hours(estMin) });
      keep(estCtl, 'est');
      revert(estCtl, 'est', () => hours(shown('estimate_minutes')));
      estCtl.addEventListener('change', () => {
        kit.drafts?.delete(dk('est'));
        const h = parseFloat(estCtl.value), v = Number.isFinite(h) && h > 0 ? Math.round(h * 60) : null;
        if (v !== (shown('estimate_minutes') || null)) sv.put(c, { estimate_minutes: v });
      });
    } else estCtl = ro(estMin ? fmtMin(estMin) : '—', 'is-mono');

    // 開始 / 到期: a subtask with lower items spans them (the server works the dates out); a milestone has no start.
    // The task window also sets the time of day (empty = by the end of that day).
    const derived = kit.kids(c.id).length > 0;
    const tm = timing({ status: stKey, due_at: shown('due_at') });
    const split = v => { const [d, t] = (v || '').split('T'); return [d || '', (t || '').slice(0, 5)]; };
    const dateField = (f, label) => {
      const v = shown(f);
      let ctl;
      if (derived) ctl = el('span', { class: 'kb-sf-ro is-mono' }, el('span', { text: v ? fmt(v) : '—' }), el('small', { class: 'kb-sf-hint', text: _t('由下層推算') }));
      else if (!compact && f === 'start_at' && shown('milestone')) ctl = el('span', { class: 'kb-sf-ro is-mono' }, el('span', { text: '—' }), el('small', { class: 'kb-sf-hint', text: _t('里程碑') }));
      else if (s.can_edit) {
        const date = el('input', { class: 'input input-sm kb-sf-in kb-sf-date', type: 'date', value: split(v)[0], 'aria-label': label, dataset: { k: dk(f) },
          title: compact && v?.includes('T') ? _t('時間 {0}（時間在任務視窗修改）', v.slice(11, 16)) : '' });
        keep(date, f);
        revert(date, f, () => split(shown(f))[0]);
        if (compact) {
          TT.onDateCommit(date, d => {
            kit.drafts?.delete(dk(f));
            const now = shown(f), val = d ? d + (now?.includes('T') ? now.slice(10) : '') : null;
            if (val !== (now || null)) sv.put(c, { [f]: val });
          });
          ctl = date;
        } else {
          const time = el('input', { class: 'input input-sm kb-sf-in kb-sf-clock-in', type: 'time', value: split(v)[1], dataset: { k: dk(f + '-t') },
            'aria-label': `${label} ${_t('時間')}`, title: _t('時間（選填；不填＝當天結束前）') });
          keep(time, f + '-t');
          revert(time, f + '-t', () => split(shown(f))[1]);
          const send = () => {
            kit.drafts?.delete(dk(f)); kit.drafts?.delete(dk(f + '-t'));
            const d = date.value, val = d ? d + (time.value ? `T${time.value}` : '') : null;
            if (val !== (shown(f) || null)) sv.put(c, { [f]: val });
          };
          TT.onDateCommit(date, send);
          let lastT = time.value;
          const commitT = () => { if (time.value === lastT) return; lastT = time.value; if (date.value) send(); else kit.drafts?.delete(dk(f + '-t')); };
          time.addEventListener('change', () => { if (document.activeElement !== time) commitT(); });
          time.addEventListener('blur', commitT);
          time.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); commitT(); } });
          ctl = el('div', { class: 'kb-sf-dt' }, date, time);
        }
      } else ctl = ro(v ? fmt(v, true) : '—', 'is-mono');
      return field(label, ctl, f, null, f === 'due_at' && tm.due === 'overdue' ? 'is-late' : '');
    };
    const startField = dateField('start_at', _t('開始')), dueField = dateField('due_at', _t('到期'));

    const spent = s.spent_minutes || 0, est = s.estimate_minutes || 0;
    const over = est && spent > est;
    if (!compact) {
      // 工時 / 預估: what was logged on this item / its estimate (the timer and the log are in the window's 工時 box)
      const te = el('div', { class: 'kb-sf-te' }, el('span', { class: 'kb-sf-ro is-mono' + (over ? ' is-over' : ''), text: `${fmtMin(spent)} /` }), estCtl,
        s.can_edit ? el('span', { class: 'kb-sf-ro is-mono', 'aria-hidden': 'true', text: 'h' }) : null);
      const list = [whoField, startField, dueField, prField, field(_t('工時 / 預估'), te, 'estimate_minutes')].filter(Boolean);
      grid.style.setProperty('--cols', String(list.length));
      grid.append(...list);
      box.append(grid);
    } else {
      grid.append(...[stField, whoField, field(s.can_edit ? _t('預估（小時）') : _t('預估'), estCtl, 'estimate_minutes'), startField, dueField].filter(Boolean));
      // 工時 with ▶ / ■ and the live clock
      const running = s.my_timer;
      const others = (s.entries || []).filter(e => e.running && !(running && e.id === running.id));
      const timerBtn = s.can_update && (running || !CLOSED.has(s.status))
        ? el('button', { class: 'btn btn-sm kb-sf-timer' + (running ? ' is-on' : ''), type: 'button', dataset: { k: dk('timer') }, text: running ? _t('■ 停止') : _t('▶ 計時'),
          title: running ? _t('停止計時並記下這段工時') : _t('開始計時（再按一次停止，工時自動記錄）') }) : null;
      timerBtn?.addEventListener('click', async () => {
        timerBtn.disabled = true;
        try {
          const r = await api(`/api/tasks/${card.id}/comments/${c.id}/timer`, { method: 'POST', body: { action: running ? 'stop' : 'start', work_date: isoDay(now()) } });
          if (running && r?.entry) kit.setPrompt({ cid: c.id, entry: r.entry });     // stopped: ask what the time was for
        } catch (e) { toast(e.message, true); }
        await kit.reload(true);
      });
      grid.append(field(_t('工時'), el('div', { class: 'kb-sf-time' },
        el('span', { class: 'kb-sf-ro is-mono' + (over ? ' is-over' : ''), text: fmtMin(spent) + (est ? ` / ${fmtMin(est)}` : '') }),
        running ? liveClock(running.elapsed, kit.fetchedAt) : null, timerBtn),
        null, others.length ? el('small', { class: 'kb-sf-hint', text: _t("{0} 計時中", others.map(e => TT.nameOf(e.user || {}) || _t('有人')).join(SEP)) }) : null));
      box.append(grid);
    }
    if (stKey === 'complete' && s.completed_at) box.append(el('p', { class: 'kb-sf-hint', text: _t("完成於 {0}", TT.utcLocalFull(s.completed_at)) }));

    // a refused save: the message, and what can be done about it (Esc puts the saved value back)
    const errRows = () => [...fails].map(([key, { err, kind }]) => {
      const drop = el('button', { class: 'kb-link-btn', type: 'button', text: _t('放棄這次修改') });
      drop.addEventListener('click', () => { sv.drop(c.id, key); kit.repaint(); });
      if (kind === 'conflict') {
        const f = err.detail?.field || key, cur = err.detail?.current || {};
        const mine = el('button', { class: 'btn btn-sm', type: 'button', text: _t('用我的') });
        const theirs = el('button', { class: 'btn btn-sm', type: 'button', text: _t('用對方的') });
        mine.addEventListener('click', () => sv.retry(c.id, key, true));
        theirs.addEventListener('click', () => { sv.drop(c.id, key); kit.reload(true); });
        const v = cur[f];
        const text = f === 'assignee' ? (v ? TT.nameOf(v) : _t('（空白）')) : f === 'status' ? stName(STATUS[v] || STATUS.new)
          : f === 'estimate_minutes' ? (v ? fmtMin(v) : _t('（空白）')) : /_at$/.test(f) ? (v ? fmt(v) : _t('（空白）'))
          : f === 'priority' ? (PRIORITIES.find(p => p[0] === v) || [, v])[1] : f === 'remind' ? (REMINDS.find(r => r[0] === String(v ?? '')) || [, v])[1]
          : f === 'milestone' ? (v ? _t('是') : _t('否')) : f === 'deps' ? _t('{0} 個前置任務', (v || []).length) : String(v ?? _t('（空白）'));
        return el('div', { class: 'kb-ed-conflict', role: 'alert' }, el('span', { text: _t('「{0}」剛被別人改成 {1}', SUB_NAMES[f] || f, text) }), el('span', { class: 'spacer' }), mine, theirs);
      }
      if (kind === 'net') {
        const again = el('button', { class: 'kb-link-btn', type: 'button', html: svg('refresh') + `<span>${TT.esc(_t('重試'))}</span>` });
        again.addEventListener('click', () => sv.retry(c.id, key));
        return el('div', { class: 'kb-ed-err', role: 'alert' }, el('span', { text: _t('⚠ 沒有存到（連不上伺服器），你的修改還在') }), again, drop);
      }
      return el('div', { class: 'kb-ed-err', role: 'alert' }, el('span', { text: _t('{0}：{1}', SUB_NAMES[key] || key, err.message) }), drop);
    });
    box.append(...errRows());
    // the task window keeps a pane as it is while a box in it has the focus (the start date refused while the
    // focus went on to its time box): the messages and red outlines come and go anyway, the boxes are not touched
    box.classList.add('kb-nav-live');
    const sigOf = m => JSON.stringify([...m].map(([k, f]) => [k, f.kind, f.err?.message]));
    box.live = () => {
      const now = new Map(sv.failed(c.id));
      if (sigOf(now) === sigOf(fails)) return;
      fails = now;
      box.querySelectorAll(':scope > .kb-ed-err, :scope > .kb-ed-conflict').forEach(n => n.remove());
      const form = box.querySelector(':scope > .kb-time-form');
      if (form) form.before(...errRows()); else box.append(...errRows());
      box.querySelectorAll('.kb-sf-f[data-f]').forEach(n => n.classList.toggle('is-invalid', fails.has(n.dataset.f) && fails.get(n.dataset.f).kind !== 'conflict'));
    };
    box.addEventListener('keydown', e => {
      if (e.key !== 'Escape' || ime(e) || e.defaultPrevented || !fails.size || TT.popupOpen(e.key)) return;
      e.preventDefault(); e.stopPropagation();
      [...fails.keys()].forEach(k => sv.drop(c.id, k));
      kit.repaint();
    });

    // the note asked for after ■ 停止
    const pr = kit.prompt?.();
    if (pr && pr.cid === c.id) {
      const form = timeForm(card.id, c, { entry: pr.entry, prompt: true,
        done: () => { kit.drafts?.delete(dk('note')); kit.setPrompt(null); return kit.reload(true); },
        cancel: () => { kit.drafts?.delete(dk('note')); kit.setPrompt(null); kit.repaint(); } });
      const note = form.querySelector('.kb-time-note-in');
      note.dataset.k = dk('note');                    // a repaint keeps what was typed and the focus
      keep(note, 'note');
      box.append(form);
    }
    return box;
  }

  // ----------------------------------------------------------------- editor
  /**
   * The card editor (編輯卡片): a header (title, status, priority, 在任務視窗開啟, ⋯), the tabs 內容 / 留言 / 附件 /
   * 活動紀錄 and a footer. Every field saves on its own as soon as it is changed (fieldSaver: only that field, with
   * if_match), so there is no 儲存 button. A new card (task = null) is filled in the same window, created with
   * 建立, and the window then goes on with autosave.
   */
  /** One card editor or task window at a time (a link to another card, a notice, a search hit while one is open):
   *  the open one saves what is open and asks about what would be lost (its requestClose), then next() runs.
   *  Declined: it stays and nothing else opens. False when none was open. */
  function closeOpenWork(next) {
    const open = document.querySelector('.modal.kb-ed-modal, .modal.kb-nav-modal');
    if (!open?.shut) return false;
    open.shut(next);
    return true;
  }

  /** The card editor and the task window keep the keyboard: Tab from their last control goes to their first one (and
   *  Shift+Tab back), never to the page behind them. The key handler, added on open and removed on close. */
  function tabInside(wrap, box) {
    return e => {
      if (e.key !== 'Tab' || e.defaultPrevented || e.ctrlKey || e.altKey || e.metaKey || TT.topModal() !== wrap || TT.popupOpen('Tab')) return;
      const all = [...box.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex], [contenteditable="true"]')]
        .filter(x => (x.tabIndex >= 0 || x.isContentEditable) && x.getAttribute('tabindex') !== '-1' && x.getClientRects().length && getComputedStyle(x).visibility !== 'hidden');
      if (!all.length) return;
      const a = document.activeElement;
      const pos = x => a.compareDocumentPosition(x);
      const ahead = box.contains(a) && all.some(x => x !== a && !x.contains(a) && pos(x) & (e.shiftKey ? Node.DOCUMENT_POSITION_PRECEDING : Node.DOCUMENT_POSITION_FOLLOWING));
      if (ahead) return;                                         // the browser moves it, inside
      e.preventDefault();
      (e.shiftKey ? all[all.length - 1] : all[0]).focus();
    };
  }
  /** Where the focus was when a dialog opened; the returned function gives it back once no dialog is open (a board
   *  card painted again meanwhile is found by its id). */
  function focusBack() {
    const a = document.activeElement;
    const id = a?.closest?.('.kb-card[data-id]')?.dataset.id;
    return () => {
      if (document.querySelector('.modal:not([hidden])')) return;
      const n = a?.isConnected ? a : id ? document.querySelector(`.kb-card[data-id="${CSS.escape(id)}"]`) : null;
      if (n && n !== document.body) n.focus({ preventScroll: true });
    };
  }

  function openEditor(task, defaults = {}) {
    const open = document.querySelector('.modal.kb-ed-modal');
    if (task && open?.cardId?.() === task.id) return;              // that card's editor is already open
    if (closeOpenWork(() => openEditor(task, defaults))) return;
    const giveBack = focusBack();
    let t = task ? { ...task } : { title: defaults.title || '', description: '', status: defaults.status || 'new', priority: 'normal',
      start_at: null, due_at: null, remind: 1440, repeat: defaults.repeat || null, repeat_every: 1,
      assignees: (defaults.assignees || []).map(p => ({ ...p })), kind: defaults.kind || 'ops', project_id: defaults.project_id || null,
      tags: [], milestone: false, deps: [], win: null, started_at: null, outline_style: null, images: [], files: [] };
    const opt = {};                     // field → { v, seq }: a value on its way to the server (shown meanwhile)
    let seq = 0;
    const V = k => (k in opt ? opt[k].v : t[k]);
    const isRO = () => !!task && t.can_edit === false;            // read-only managers: view + comment
    const isHist = () => !!task && !!t.history;                    // 歷史區: view only
    const canEdit = () => !isRO();
    const canAssign = () => !!meInfo.people && !isHist() && (task ? !!t.can_assign : meInfo.board?.edit !== 'own' || !!meInfo.board?.team_edit);
    const split = v => { const [d, tm] = (v || '').split('T'); return [d || '', tm || '']; };
    const pick = (o, keys) => Object.fromEntries(keys.map(k => [k, o[k] ?? null]));
    const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
    const NAMES = { title: _t('標題'), description: _t('說明'), status: _t('狀態'), priority: _t('優先'), assignees: _t('負責人'), start_at: _t('開始'),
      due_at: _t('到期'), tags: _t('標籤'), remind: _t('提醒'), repeat: _t('重複'), repeat_every: _t('重複'), kind: _t('類型'), project_id: _t('歸屬專案'),
      outline_style: _t('階層前綴'), milestone: _t('里程碑'), deps: _t('前置任務'), win: _t('共用時段'), started_at: _t('實際開始') };
    const STYLE_NAMES = { alpha: _t('英數階層'), num: _t('數字大綱'), zh: _t('中文公文'), pts: _t('階段／工作'), none: _t('不加前綴') };
    const ymd = v => (v ? v.slice(0, 10).replace(/-/g, '/') + (v.length > 10 ? ' ' + v.slice(11, 16) : '') : '');
    const md = v => (v ? `${+v.slice(5, 7)}/${+v.slice(8, 10)}` : '');
    const stText = s => (TT_LANG === 'en' ? s.label : `${s.label} ${s.zh}`);

    // ---- saving
    const saver = fieldSaver((body, match) => save(task.id, match ? { ...body, if_match: match } : body), () => paintStatus());
    const failOf = key => saver.get(key);
    /** Save fields; a new card keeps them for 建立. key: the fields saved together; match(): the values they were based on;
     *  view: what to show until the answer comes (defaults to body). */
    function commit(key, body, { match, view = body, onOk } = {}) {
      if (!task) { Object.assign(t, view); saver.drop(key); repaint(); return; }
      const my = ++seq;
      for (const [k, v] of Object.entries(view)) opt[k] = { v, seq: my };
      const clear = () => { for (const k of Object.keys(view)) if (opt[k]?.seq === my) delete opt[k]; };
      saver.put(key, { body, view, match: match || (() => pick(t, Object.keys(body))),
        onOk: fresh => { clear(); onOk?.(fresh); applyFresh(fresh); },
        onFail: () => { clear(); repaint(); },
        onDrop: () => { clear(); repaint(); } });
      repaint();
    }
    /** The card as the server has it now (after a save, or a change made elsewhere): repaint what is not being edited. */
    function applyFresh(fresh) {
      if (!fresh || !wrap.isConnected) return;
      task = fresh;
      t = { ...fresh };
      repaint();
    }

    // ---- painted parts: each repaints when what it shows changed (and not while it is being edited)
    const parts = [];
    const part = (sig, paint, editing = () => false) => { const p = { sig, paint, editing, last: null }; parts.push(p); return p; };
    function repaint(force = false) {
      for (const p of parts) {
        if (!force && p.editing()) continue;
        const s = JSON.stringify(p.sig());
        if (!force && s === p.last) continue;
        p.last = s;
        p.paint();
      }
      paintErrors();
    }
    /** Repaint one part now (it was opened / closed for editing). */
    const paintNow = p => { p.last = JSON.stringify(p.sig()); p.paint(); paintErrors(); };

    /** Clicks and focus outside node (not in its @ list, link box, menu or「!」bubble) call fn: an inline editor closes.
     *  Reacts on pointer-up, so the click that moved away still lands where it was aimed. */
    function watchOutside(node, fn) {
      let down = false;
      const away = x => !!x && x.isConnected !== false && !node.contains(x) && !x.closest?.('.mention-pop, .rt-linkpop, .kb-menu, .help-bubble') && TT.topModal() === wrap;
      const pd = () => { down = true; };
      const pu = e => { down = false; if (away(e.target)) fn(); };
      const fi = e => { if (!down && away(e.target)) fn(); };
      document.addEventListener('pointerdown', pd, true);
      document.addEventListener('pointerup', pu, true);
      document.addEventListener('focusin', fi, true);
      return () => {
        document.removeEventListener('pointerdown', pd, true);
        document.removeEventListener('pointerup', pu, true);
        document.removeEventListener('focusin', fi, true);
      };
    }

    // ---- errors: under the field, with the server's message; 409 asks whose value to keep
    const errSlots = [];                 // { el, keys, owner }
    /** target: the box outlined red while the field is refused (default: the .kb-ed-errable around the message) */
    const errSlot = (keys, owner, target = null) => { const s = { el: el('div', { class: 'kb-ed-err-slot' }), keys, owner, target }; errSlots.push(s); return s.el; };
    const showVal = (k, v) => {
      if (v == null || v === '' || (Array.isArray(v) && !v.length)) return _t('（空白）');
      if (k === 'start_at' || k === 'due_at' || k === 'started_at') return fmt(v);
      if (k === 'status') return stText(STATUS[v] || STATUS.new);
      if (k === 'priority') return (PRIORITIES.find(p => p[0] === v) || [, v])[1];
      if (k === 'assignees') return v.map(p => (typeof p === 'string' ? p : TT.nameOf(p))).join(SEP);
      if (k === 'tags') return v.map(x => '#' + x).join(' ');
      if (k === 'remind') return (REMINDS.find(r => r[0] === String(v)) || [, v])[1];
      if (k === 'repeat') return repeatText(v, t.repeat_every, t.due_at);
      if (k === 'kind') return v === 'project' ? _t('專案') : _t('一般（維運）');
      if (k === 'project_id') return tasks.find(x => x.id === v)?.title || `#${v}`;
      if (k === 'outline_style') return STYLE_NAMES[v] || v;
      if (k === 'milestone') return v ? _t('是') : _t('否');
      if (k === 'deps') return _t('{0} 個前置任務', v.length);
      if (k === 'description' || k === 'title') return String(v).replace(/\s+/g, ' ').slice(0, 40);
      return String(v).slice(0, 60);
    };
    /** 用對方的: the card as the server has it, and the field goes back to showing it. */
    async function takeTheirs(key) {
      saver.drop(key);
      try { const fresh = await api(`/api/tasks/${task.id}`); remember([fresh]); const i = tasks.findIndex(x => x.id === fresh.id); if (i >= 0) tasks[i] = fresh; applyFresh(fresh); }
      catch (e) { toast(e.message, true); }
      closeEditorsOf(key);
      load(true).catch(() => {});
    }
    /** Status, priority and schedule have no editor to press Esc in: the message offers to drop the change. */
    function dropFailure(key) {
      saver.drop(key);
      if (['milestone', 'deps', 'win', 'started_at'].includes(key)) paintNow(schedPart);
      repaint();
    }
    function paintErrors() {
      for (const s of errSlots) {
        const f = s.keys.map(k => [k, failOf(k)]).find(x => x[1]);
        (s.target || s.el.closest('.kb-ed-errable'))?.classList.toggle('is-invalid', !!f && f[1].kind !== 'conflict');
        if ((f && f[1]) === s.shown && s.el.isConnected === s.wasIn) continue;    // unchanged: keep it (and the focus in it)
        s.shown = f && f[1]; s.wasIn = s.el.isConnected;
        if (!f) { s.el.replaceChildren(); continue; }
        const [key, { err, kind }] = f;
        const drop = s.owner === 'head' || s.owner === 'sched' ? el('button', { class: 'kb-link-btn', type: 'button', text: _t('放棄這次修改') }) : null;
        drop?.addEventListener('click', () => dropFailure(key));
        if (kind === 'conflict') {
          const k = err.detail?.field, cur = err.detail?.current || {};
          const mine = el('button', { class: 'btn btn-sm', type: 'button', text: _t('用我的') });
          const theirs = el('button', { class: 'btn btn-sm', type: 'button', text: _t('用對方的') });
          mine.addEventListener('click', () => saver.retry(key, true));
          theirs.addEventListener('click', () => takeTheirs(key));
          s.el.replaceChildren(el('div', { class: 'kb-ed-conflict', role: 'alert' },
            el('span', { text: _t('「{0}」剛被別人改成 {1}', NAMES[k] || k || '', showVal(k, cur[k])) }), el('span', { class: 'spacer' }), mine, theirs));
        } else if (kind === 'net') {
          const again = el('button', { class: 'kb-link-btn', type: 'button', html: svg('refresh') + `<span>${TT.esc(_t('重試'))}</span>` });
          again.addEventListener('click', () => saver.retry(key));
          s.el.replaceChildren(el('div', { class: 'kb-ed-err', role: 'alert' }, el('span', { text: _t('⚠ 沒有存到（連不上伺服器），你的修改還在') }), again, drop));
        } else s.el.replaceChildren(el('div', { class: 'kb-ed-err', role: 'alert' }, el('span', { text: err.message }), drop));
      }
    }

    // ================================================================ header
    const headLabel = el('p', { class: 'kb-ed-label' });
    const titleBox = el('div', { class: 'kb-ed-titlebox kb-ed-errable' });
    const titleErr = errSlot(['title'], 'title', titleBox);
    const stBtn = el('button', { class: 'kb-ed-chip kb-ed-st', type: 'button' });
    const prBtn = el('button', { class: 'kb-ed-chip', type: 'button' });
    const navBtn = el('button', { class: 'kb-ed-hbtn is-strong', type: 'button', text: _t('在任務視窗開啟'), title: _t('任務視窗：子任務由左至右逐層展開') });
    const moreBtn = el('button', { class: 'kb-ed-hbtn kb-ed-icon kb-ed-more', type: 'button', 'aria-label': _t('更多'), title: _t('更多'), text: '⋯' });
    const xBtn = el('button', { class: 'kb-ed-hbtn kb-ed-icon kb-ed-x', type: 'button', 'aria-label': _t('關閉視窗'), title: _t('關閉視窗'), html: svg('x') });
    const headErr = errSlot(['status', 'priority'], 'head');
    const titleMsg = el('div', { class: 'kb-ed-err', role: 'alert', hidden: true });
    // ⋯ and × wrap as one, so × never ends up alone on a row of its own (long English chip labels)
    const head = el('div', { class: 'kb-ed-head' }, headLabel, titleBox, stBtn, prBtn, navBtn, el('span', { class: 'kb-ed-hact' }, moreBtn, xBtn), titleMsg, titleErr, headErr);

    // title: h1, click to edit; Enter / leaving saves, Esc puts it back
    let titleEditing = false, titleBase = null, titleIn = null, unwatchTitle = null;
    let titleForced = false;             // opened by a refused save (not by a click): closes when that is gone
    function flashTitle(msg) { titleMsg.textContent = msg; titleMsg.hidden = false; clearTimeout(flashTitle.t); flashTitle.t = setTimeout(() => { titleMsg.hidden = true; }, 4000); }
    function paintTitle() {
      const f = failOf('title');
      if (titleForced && !f) { titleForced = false; titleEditing = false; titleBase = null; unwatchTitle?.(); unwatchTitle = null; }
      if (!task || titleEditing || (f && f.kind !== 'conflict')) {
        if (task && !titleEditing) { titleEditing = true; titleForced = true; titleBase = V('title'); unwatchTitle = watchOutside(titleBox, () => commitTitle()); }
        titleIn = el('input', { class: 'input kb-ed-title-in', maxlength: '200', 'aria-label': _t('標題'), placeholder: _t('要做什麼？'),
          value: f?.job?.view?.title ?? (task ? V('title') : t.title) ?? '' });
        titleIn.addEventListener('keydown', e => {
          if (e.key === 'Enter' && !ime(e)) { e.preventDefault(); if (task) { commitTitle(); titleBox.querySelector('h1')?.focus(); } else create(); }
          else if (e.key === 'Escape' && task && !ime(e)) { e.preventDefault(); e.stopPropagation(); saver.drop('title'); endTitle(); }
        });
        if (!task) titleIn.addEventListener('input', () => { t.title = titleIn.value; });
        titleBox.replaceChildren(titleIn);
      } else {
        const h = el('h1', { class: 'kb-ed-title' + (canEdit() ? ' can-edit' : ''), text: V('title') || '' });
        if (canEdit()) {
          h.tabIndex = 0;
          h.setAttribute('role', 'button');
          h.title = _t('點一下編輯');
          const go = () => { titleEditing = true; titleBase = V('title'); unwatchTitle = watchOutside(titleBox, () => commitTitle()); paintNow(titlePart); setTimeout(() => { titleIn.focus(); titleIn.select(); }, 0); };
          h.addEventListener('click', go);
          h.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } });
        }
        titleBox.replaceChildren(h);
      }
    }
    function endTitle(focusBack = true) {
      titleEditing = false; titleForced = false; titleBase = null; unwatchTitle?.(); unwatchTitle = null;
      paintNow(titlePart);
      if (focusBack) titleBox.querySelector('h1')?.focus();
    }
    function commitTitle() {
      if (!titleEditing || !titleIn) return;
      const v = titleIn.value.trim(), base = titleBase;
      if (!v) { saver.drop('title'); flashTitle(_t('標題不能空白，已改回原本的標題')); endTitle(false); return; }
      if (v === (base || '').trim()) { saver.drop('title'); endTitle(false); return; }
      titleEditing = false; titleForced = false; titleBase = null; unwatchTitle?.(); unwatchTitle = null;
      commit('title', { title: v }, { match: () => ({ title: base }) });
      paintNow(titlePart);
    }
    const titlePart = part(() => [!!task, V('title'), canEdit(), !!failOf('title')], paintTitle, () => titleEditing && !(titleForced && !failOf('title')));

    // status / priority chips (menus); read-only: plain chips
    function paintChips() {
      const st = STATUS[V('status')] || STATUS.new;
      stBtn.style.setProperty('--c', st.color);
      stBtn.replaceChildren(el('span', { class: 'kb-ed-chip-dot', 'aria-hidden': 'true' }), el('span', { text: stText(st) }));
      stBtn.title = canEdit() ? _t('狀態（點一下修改）') : _t('狀態');
      const pr = V('priority') || 'normal';
      prBtn.classList.toggle('is-high', pr === 'high');
      prBtn.innerHTML = (pr === 'high' ? svg('flag') : '') + `<span>${TT.esc(_t('優先：{0}', (PRIORITIES.find(p => p[0] === pr) || PRIORITIES[1])[1]))}</span>`;
      for (const b of [stBtn, prBtn]) { b.disabled = !canEdit(); b.classList.toggle('is-static', !canEdit()); }
    }
    part(() => [V('status'), V('priority'), canEdit()], paintChips);
    menuButton(stBtn, () => [
      task && isSummary(t) && t.status !== 'canceled' ? { hint: SUMMARY_HINT } : null,
      ...STATUSES.map(s => ({ text: stText(s), c: s.color, on: V('status') === s.key, run: () => setStatus(s.key) }))], _t('狀態'));
    function setStatus(v) {
      if (v === V('status')) return;
      if (task && !confirmClosing(v, t.title, openSubs(t))) return;
      commit('status', { status: v });
    }
    menuButton(prBtn, () => PRIORITIES.map(([v, label]) => ({ html: (v === 'high' ? svg('flag') : '') + TT.esc(label), on: (V('priority') || 'normal') === v,
      run: () => v !== (V('priority') || 'normal') && commit('priority', { priority: v }) })), _t('優先順序'));

    navBtn.addEventListener('click', () => requestClose(() => openNavigator(find(task.id) || task)));
    xBtn.addEventListener('click', () => requestClose());
    async function copyLink() {
      const url = `${location.origin}/#/card/${task.id}`;
      try { await navigator.clipboard.writeText(url); toast(_t('已複製連結')); }
      catch { prompt(_t('複製這個連結：'), url); }
    }
    menuButton(moreBtn, () => [
      !CLOSED.has(t.status) && canEdit() && !t.blocked ? { text: _t('⛔ 標記卡住…'), run: () => paintBlock(true) } : null,
      !CLOSED.has(t.status) && canEdit() && t.blocked ? { text: _t('修改卡住原因…'), run: () => paintBlock(true) } : null,
      window.TTAI?.on ? { html: svg('sparkles') + TT.esc(_t('AI 建議')), run: () => TTAI.suggest({ card_id: task.id, title: t.title }, canEdit() ? text => openDesc(text) : null) } : null,
      window.TTAI?.on && window.TTAIPM && !isHist() ? { html: svg('sparkles') + TT.esc(_t('賈維斯')), run: () => TTAIPM.open(task.id, { target: { card: task.id, sub: null } }) } : null,
      { html: svg('link') + TT.esc(_t('複製連結')), run: copyLink },
    ], _t('更多'));
    part(() => [!!task, isRO(), isHist(), V('kind')], () => {
      const verb = !task ? _t('新增卡片') : isHist() ? _t('歷史案件') : isRO() ? _t('檢視卡片') : _t('編輯卡片');
      headLabel.textContent = `${verb} // ${(V('kind') || 'ops') === 'project' ? _t('專案') : _t('維運')}`;
      navBtn.hidden = moreBtn.hidden = !task;
    });

    // ---- bars under the header: 卡住, read-only / history
    const blockBox = el('div', { class: 'kb-ed-block' });
    let blockEditing = false;
    function paintBlock(editing = false) {
      blockEditing = editing;
      const b = t.blocked;
      const canFlag = !!task && canEdit() && !CLOSED.has(t.status);
      if (editing && canFlag) {
        const reason = el('input', { class: 'input input-sm', maxlength: 300, placeholder: _t('卡在哪裡、在等誰？例如：等總務回覆配電容量'), value: b?.reason || '', 'aria-label': _t('卡住的原因') });
        const ok = el('button', { class: 'btn btn-sm btn-danger', type: 'button', text: b ? _t('更新原因') : _t('標記卡住') });
        const no = el('button', { class: 'btn btn-sm btn-ghost', type: 'button', text: _t('取消') });
        const go = async () => {
          if (!reason.value.trim()) { toast(_t('請寫一下卡在哪裡'), true); reason.focus(); return; }
          ok.disabled = true;
          try { await setBlocked(true, reason.value.trim()); } catch (e) { toast(e.message, true); ok.disabled = false; }
        };
        ok.addEventListener('click', go);
        reason.addEventListener('keydown', e => {
          if (e.key === 'Enter' && !ime(e)) { e.preventDefault(); go(); }
          if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); paintBlock(); }
        });
        no.addEventListener('click', () => paintBlock());
        blockBox.replaceChildren(el('div', { class: 'kb-ed-bar is-block' }, el('span', { class: 'kb-ed-bar-lead', text: '⛔' }), reason, ok, no));
        blockBox.hidden = false;
        setTimeout(() => reason.focus(), 20);
        return;
      }
      if (b && !CLOSED.has(t.status)) {
        const edit = canFlag ? el('button', { class: 'btn btn-sm btn-ghost', type: 'button', text: _t('修改原因') }) : null;
        const clear = canFlag ? el('button', { class: 'btn btn-sm', type: 'button', text: _t('✅ 解除卡住') }) : null;
        edit?.addEventListener('click', () => paintBlock(true));
        clear?.addEventListener('click', async () => { clear.disabled = true; try { await setBlocked(false, ''); } catch (e) { toast(e.message, true); clear.disabled = false; } });
        blockBox.replaceChildren(el('div', { class: 'kb-ed-bar is-block', role: 'status' },
          el('span', { class: 'kb-ed-bar-text', text: blockedText(b.since, b.reason) + (b.by ? _t("（{0} 標記）", b.by) : '') }), edit, clear));
        blockBox.hidden = false;
      } else { blockBox.replaceChildren(); blockBox.hidden = true; }
    }
    async function setBlocked(on, reason) {
      await api(`/api/tasks/${task.id}/blocked`, { method: 'POST', body: { blocked: on, reason } });
      const fresh = (await load(true)).find(x => x.id === task.id);
      if (fresh) applyFresh(fresh);
      toast(on ? _t('已標記卡住，已通知負責人與上級') : _t('已解除卡住'));
      paintBlock();
      threads?.reload();
    }
    part(() => [t.blocked || null, t.status, canEdit(), !!task], () => paintBlock(), () => blockEditing);
    const roBox = el('div', { class: 'kb-ed-ro', hidden: true });
    part(() => [isRO(), isHist(), t.closed_at || null], () => {
      roBox.hidden = !isRO();
      if (isHist()) roBox.replaceChildren(el('span', { html: svg('archive') }), el('span', { text: _t("歷史案件：{0} 結案，超過 {1}，只能檢視，不能修改或留言。", TT.utcLocalDay(t.closed_at), historyText()) }));
      else roBox.replaceChildren(el('span', { html: svg('lock') }), el('span', { text: _t('唯讀：這張卡片你可以檢視與留言，不能修改。') }));
      roBox.classList.toggle('is-history', isHist());
    });

    // ================================================================ tabs
    const TABS = [['content', _t('內容')], ['comments', _t('留言')], ['files', _t('附件')], ['log', _t('活動紀錄')]];
    let tab = 'content';
    const tabBtns = {}, panes = {};
    const tabStrip = el('div', { class: 'kb-ed-tabs', role: 'tablist', 'aria-label': _t('卡片內容') }, TABS.map(([k, name]) => {
      const n = el('span', { class: 'kb-ed-tab-n' });
      const b = el('button', { class: 'kb-ed-tab', type: 'button', role: 'tab', id: `kb-ed-tab-${k}`, 'aria-controls': `kb-ed-pane-${k}` }, el('span', { text: name }), n);
      b.n = n;
      b.addEventListener('click', () => setTab(k));
      b.addEventListener('keydown', e => {
        if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
        e.preventDefault();
        const live = TABS.map(x => x[0]).filter(x => !tabBtns[x].disabled);
        const next = live[(live.indexOf(k) + (e.key === 'ArrowRight' ? 1 : -1) + live.length) % live.length];
        setTab(next); tabBtns[next].focus();
      });
      tabBtns[k] = b;
      return b;
    }));
    function setTab(k) {
      if (tabBtns[k].disabled) return;
      tab = k;
      for (const [x] of TABS) {
        tabBtns[x].setAttribute('aria-selected', String(x === k));
        tabBtns[x].tabIndex = x === k ? 0 : -1;
        panes[x].hidden = x !== k;
      }
      body.scrollTop = 0;
      if (wrap.scrollTop > tabStrip.offsetTop) wrap.scrollTop = tabStrip.offsetTop;   // phones: the window scrolls as a whole
      if (k === 'log' && task) loadLog();       // each time it opens: what changed since
    }
    function paintTabs() {
      const nC = threads?.count();
      tabBtns.comments.n.textContent = nC == null ? '' : String(nC);
      tabBtns.files.n.textContent = String(cardImages.length);
      for (const k of ['comments', 'log']) {
        tabBtns[k].disabled = !task;
        tabBtns[k].title = !task ? (k === 'comments' ? _t('建立卡片後可以留言') : _t('建立卡片後才有活動紀錄')) : '';
      }
    }

    // ================================================================ 內容: left column
    // 說明: text; a click turns it into the editor with its toolbar, 完成 and AI 建議
    const descSec = el('section', { class: 'kb-ed-sec kb-ed-errable' });
    const descErr = errSlot(['description'], 'desc');
    let descEditing = false, descBase = null, descTa = null, unwatchDesc = null, descForced = false;
    const people = () => [t.owner, ...(t.assignees || []), ...(t.mentions || [])].filter(Boolean);
    function paintDesc() {
      const f = failOf('description');
      const head = el('h2', { class: 'kb-ed-h', text: _t('說明') });
      if (descForced && !f) { descForced = false; descEditing = false; descBase = null; unwatchDesc?.(); unwatchDesc = null; descTa = null; }
      if (descEditing || (f && f.kind !== 'conflict' && canEdit())) {
        if (!descEditing) { descEditing = true; descForced = true; descBase = V('description') || ''; unwatchDesc = watchOutside(descSec, () => commitDesc()); }
        descTa = el('textarea', { class: 'textarea kb-ed-desc-in', rows: '5', 'aria-label': _t('說明'),
          placeholder: meInfo.people ? _t('細節、連結、注意事項（選填）。輸入 @ 可以找同事一起協作') : _t('細節、連結、注意事項（選填）') });
        descTa.value = f?.job?.view?.description ?? (V('description') || '');
        TT.richInput(descTa, { people: meInfo.people });
        descTa.addEventListener('keydown', e => {
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); e.stopPropagation(); commitDesc(); }
          else if (e.key === 'Escape' && !ime(e)) { e.preventDefault(); e.stopPropagation(); saver.drop('description'); endDesc(); }
        });
        const done = el('button', { class: 'btn btn-sm', type: 'button', text: _t('完成') });
        done.addEventListener('click', () => commitDesc());
        const ai = task ? aiSuggestBtn({ card_id: task.id, title: t.title }, descTa) : null;
        ai?.classList.add('btn-sm');
        descSec.replaceChildren(head, descTa, el('div', { class: 'kb-ed-desc-btns' }, ai, done), descErr);
      } else {
        const text = V('description') || '';
        const view = text.trim() ? TT.richText(text, people(), { cls: 'kb-ed-desc-text' }) : el('p', { class: 'kb-ed-desc-empty', text: canEdit() ? _t('點一下加上說明') : _t('沒有說明') });
        let box = view;
        if (canEdit()) {
          box = el('div', { class: 'kb-ed-desc-view', role: 'button', tabindex: '0', title: _t('點一下編輯') }, view);
          box.addEventListener('click', e => { if (!e.target.closest('a')) openDesc(); });
          box.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target === box) { e.preventDefault(); openDesc(); } });
        }
        descSec.replaceChildren(head, box, el('span', { class: 'kb-ed-hint', text: canEdit() ? _t('點一下文字編輯，工具列只在編輯時出現') : isHist() ? _t('歷史案件') : _t('唯讀') }), descErr);
      }
    }
    function openDesc(append) {
      if (!canEdit()) return;
      if (!descEditing) { descEditing = true; descBase = V('description') || ''; unwatchDesc = watchOutside(descSec, () => commitDesc()); paintNow(descPart); }
      if (append) { descTa.value = (descTa.value.trim() ? descTa.value.trimEnd() + '\n\n' : '') + append; descTa.dispatchEvent(new Event('input')); }
      setTimeout(() => descTa?.focus(), 0);
    }
    function endDesc() {
      descEditing = false; descForced = false; descBase = null; unwatchDesc?.(); unwatchDesc = null; descTa = null;
      paintNow(descPart);
    }
    function commitDesc() {
      if (!descEditing || !descTa) return;
      const v = descTa.value.trim(), base = descBase;
      if (v === (base || '').trim()) { saver.drop('description'); endDesc(); return; }
      descForced = false;
      commit('description', { description: v || null }, { match: () => ({ description: base }), view: { description: v } });
      endDesc();
    }
    const descPart = part(() => [V('description'), canEdit(), isHist(), !!failOf('description')], paintDesc, () => descEditing && !(descForced && !failOf('description')));

    // 屬性 rows: text; a click opens the row's editor in place (each change saves; Esc puts back the last saved value)
    const rows = [];
    function propRow({ label, tip, keys, fields, text, editor, can = canEdit, onClose }) {
      const row = el('div', { class: 'kb-ed-prop kb-ed-errable' });
      const err = errSlot(keys, 'row');
      const r = { row, keys, fields, open: false, base: null };
      let unwatch = null;
      const failing = () => keys.some(k => failOf(k) && failOf(k).kind !== 'conflict');
      r.draft = () => { const d = pick(t, fields); for (const k of keys) Object.assign(d, failOf(k)?.job?.view || {}); for (const f of fields) if (f in opt) d[f] = opt[f].v; return d; };
      r.cmp = () => (task ? r.base || pick(t, fields) : pick(t, fields));   // a new card: compare with what is filled in
      r.match = list => () => pick(r.cmp(), list);
      r.ok = fresh => { r.base = pick(fresh, fields); };
      const start = () => { r.open = true; r.base = Object.fromEntries(fields.map(f => [f, V(f) ?? null])); unwatch = watchOutside(row, () => r.close()); };
      r.stop = () => { unwatch?.(); unwatch = null; };
      r.openIt = (focus = true) => {
        if (!can()) return;
        if (!r.open) start();
        paintNow(r.part);
        if (focus) setTimeout(() => row.querySelector('.kb-ed-pe :is(input:not([type=checkbox]):not([disabled]), select:not([disabled]), button:not([disabled]))')?.focus(), 0);
      };
      /** revert (Esc, 用對方的): what was typed but not applied yet is dropped, not saved on the way out */
      r.close = (force = false, revert = false) => {
        if (!r.open) return;
        if (!revert) onClose?.(r);
        if (failing() && !force) return;          // a refused value stays open with its message
        r.open = false; unwatch?.(); unwatch = null;          // base stays: a save still waiting is based on it
        paintNow(r.part);
      };
      row.addEventListener('keydown', e => {
        if (e.key !== 'Escape' || ime(e) || !r.open || e.defaultPrevented) return;
        e.preventDefault(); e.stopPropagation();
        keys.forEach(k => saver.drop(k));
        r.close(true, true);
        row.querySelector('.kb-ed-pv')?.focus();
      });
      function paint() {
        if (!r.open && failing() && can()) start();
        if (r.open && !can()) { r.open = false; unwatch?.(); unwatch = null; }
        row.classList.toggle('is-open', r.open);
        const lab = el('span', { class: 'kb-ed-pl' }, el('span', { text: label }), tip ? TT.helpTip(TIPS[tip]) : null);
        if (r.open) {
          row.replaceChildren(lab, el('div', { class: 'kb-ed-pe' }, ...[].concat(editor(r)).filter(Boolean)), err);
        } else {
          const shown = [].concat(text()).filter(x => x != null && x !== false);
          const val = can() ? el('button', { class: 'kb-ed-pv', type: 'button', title: _t('點一下編輯') }, ...shown) : el('span', { class: 'kb-ed-pv' }, ...shown);
          if (can()) val.addEventListener('click', () => r.openIt());
          row.replaceChildren(lab, val, err);
        }
      }
      r.part = part(() => [fields.map(f => V(f) ?? null), can(), !!task, failing(), fields.includes('assignees') ? canAssign() : 0, label], paint, () => r.open);
      rows.push(r);
      return r;
    }
    /** close the inline editors that show these saver keys (用對方的 / Esc) */
    function closeEditorsOf(key) {
      rows.filter(r => r.keys.includes(key)).forEach(r => r.close(true, true));
      if (key === 'title' && titleEditing) endTitle(false);
      if (key === 'description' && descEditing) endDesc();
      if (['milestone', 'deps', 'win', 'started_at'].includes(key)) paintNow(schedPart);
    }
    const muted = text => el('span', { class: 'kb-ed-muted', text });

    // 負責人
    const ownerRow = meInfo.people ? propRow({ label: _t('負責人'), tip: 'owner', keys: ['assignees'], fields: ['assignees'], can: canAssign,
      text: () => {
        const list = V('assignees') || [];
        if (list.length) return el('span', { class: 'kb-ed-people' }, list.map(p => el('span', { class: 'kb-ed-person' }, TT.avatar(p, 20), el('span', { text: TT.nameOf(p) }))));
        return muted(canAssign() ? _t('未指派') : task ? _t('未指派（只有建立者、管理員或上級可以指派）') : _t('新卡片會指派給你自己'));
      },
      editor: r => {
        let list = (r.draft().assignees || []).map(p => ({ ...p }));
        const box = el('div', { class: 'kb-assignees' });
        const send = () => commit('assignees', { assignees: list.map(p => p.username) }, { view: { assignees: list.map(p => ({ ...p })) },
          match: () => ({ assignees: (r.base.assignees || []).map(p => p.username) }), onOk: r.ok });
        const input = TT.mentionInput(el('input', { class: 'input kb-assign-input', placeholder: _t('輸入姓名或帳號，指派負責人…'), 'aria-label': _t('指派負責人') }), {
          onPick: p => { if (!list.some(a => a.username === p.username)) { list.push({ username: p.username, name: TT.nameOf(p), department: p.department }); send(); } paintList(); setTimeout(() => input.focus(), 0) },
        });
        function paintList() {
          box.replaceChildren(...list.map(p => {
            const x = el('button', { type: 'button', class: 'kb-person-x', 'aria-label': _t('移除 {0}', TT.nameOf(p)), html: svg('x') });
            x.addEventListener('click', () => { list = list.filter(a => a.username !== p.username); send(); paintList(); input.focus(); });
            return el('span', { class: 'kb-person' }, TT.avatar(p, 22), el('span', { text: TT.nameOf(p) }), x);
          }), input);
        }
        paintList();
        return box;
      } }) : null;

    // 期間: start and due (date + optional time), quick chips, the hint line
    const dateRow = propRow({ label: _t('期間'), keys: ['dates'], fields: ['start_at', 'due_at', 'repeat'],
      text: () => {
        const s = V('start_at'), d = V('due_at');
        if (V('milestone')) return d ? el('span', { class: 'kb-ed-mono', text: `◆ ${ymd(d)}` }) : muted(_t('里程碑：還沒有到期日'));
        if (!s && !d) return muted(_t('未設定'));
        const tm = d ? timing({ status: V('status'), due_at: d }) : {};
        return [el('span', { class: 'kb-ed-mono', text: `${s ? ymd(s) : '—'} → ${d ? ymd(d) : '—'}` }),
          tm.due === 'overdue' || tm.due === 'today' ? el('span', { class: `kb-chip due-${tm.due}`, text: tm.dueText }) : null];
      },
      editor: r => {
        const d0 = r.draft(), ms = !!V('milestone');
        const [sd, stm] = split(d0.start_at), [dd, dtm] = split(d0.due_at);
        const startD = el('input', { class: 'input input-sm', type: 'date', value: sd, 'aria-label': _t('開始日') });
        const startT = el('input', { class: 'input input-sm kb-time', type: 'time', value: stm, title: _t('時間（選填）'), 'aria-label': _t('開始時間') });
        const dueD = el('input', { class: 'input input-sm', type: 'date', value: dd, 'aria-label': _t('到期日') });
        const dueT = el('input', { class: 'input input-sm kb-time', type: 'time', value: dtm, title: _t('時間（選填；不填＝當天結束前）'), 'aria-label': _t('到期時間') });
        const hint = el('p', { class: 'kb-ed-hint' });
        const val = (a, b) => (a.value ? a.value + (b.value ? 'T' + b.value : '') : null);
        const paintHint = () => {
          const due = val(dueD, dueT), s = ms ? null : val(startD, startT), rm = V('remind');
          const parts = [];
          if (s) parts.push(_t("開始：{0}", fmt(s, true)));
          if (due) {
            parts.push(_t("到期：{0}{1}", fmt(due, true), due.includes('T') ? '' : _t('（當天結束前）')));
            const m = remindMoment({ due_at: due, remind: rm });
            parts.push(m ? _t("提醒：{0}", fmtMoment(m)) : _t('不提醒'));
          } else parts.push(_t('沒有到期日就不會提醒'));
          hint.textContent = parts.join(' · ');
        };
        const go = () => {
          if (!r.open || !dueD.isConnected) return;        // Esc closed it while a typed date waited to be applied
          paintHint();
          const s = ms ? null : val(startD, startT), du = val(dueD, dueT);
          const body = ms ? { due_at: du } : { start_at: s, due_at: du };
          if (s && du && s.slice(0, 10) > du.slice(0, 10)) return saver.fail('dates', _t('開始日不能晚於到期日'), { view: body });
          if (ms && !du) return saver.fail('dates', _t('里程碑需要到期日'), { view: body });
          const base = r.cmp();
          if (!du && (base.repeat || V('repeat'))) {
            if (!confirm(_t('清除到期日也會取消重複（{0}）。確定嗎？', repeatText(V('repeat'), V('repeat_every'), base.due_at)))) {
              const [bd, bt] = split(base.due_at); dueD.value = bd; dueT.value = bt; paintHint(); return;
            }
            body.repeat = null;
          }
          if (Object.keys(body).every(k => same(body[k], base[k]))) { saver.drop('dates'); return; }
          commit('dates', body, { match: r.match(Object.keys(body)), onOk: f => { r.ok(f); if (f.due_at && f.remind != null) askPermission(true); } });
        };
        TT.onDateCommit(startD, go); TT.onDateCommit(dueD, go);
        [startT, dueT].forEach(x => x.addEventListener('change', go));
        const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
        const plus = n => { const d = now(); d.setDate(d.getDate() + n); return iso(d); };
        const nextMonday = () => { const d = now(); d.setDate(d.getDate() + ((8 - d.getDay()) % 7 || 7)); return iso(d); };
        const chip = (label, fn) => { const b = el('button', { class: 'chip kb-date-chip', type: 'button', text: label }); b.addEventListener('click', () => { fn(); go(); }); return b; };
        const line = (lab, dIn, tIn, chips) => el('div', { class: 'kb-ed-dt' }, el('span', { class: 'kb-ed-dt-l', text: lab }), el('div', { class: 'kb-dt' }, dIn, tIn), el('div', { class: 'kb-date-chips' }, ...chips));
        paintHint();
        return [
          ms ? null : line(_t('開始'), startD, startT, [chip(_t('今天'), () => { startD.value = plus(0); }), chip(_t('明天'), () => { startD.value = plus(1); }),
            chip(_t('清除'), () => { startD.value = ''; startT.value = ''; })]),
          line(ms ? _t('到期（里程碑）') : _t('到期'), dueD, dueT, [chip(_t('今天'), () => { dueD.value = plus(0); }), chip(_t('明天'), () => { dueD.value = plus(1); }),
            chip(_t('下週一'), () => { dueD.value = nextMonday(); }), chip(_t('一週後'), () => { dueD.value = plus(7); }), chip(_t('清除'), () => { dueD.value = ''; dueT.value = ''; })]),
          hint];
      } });

    // 類型: 一般（維運）/ 專案, 歸屬專案, 階層前綴
    const styleText = () => {
      const own = V('outline_style'), pid = (V('kind') || 'ops') === 'project' ? null : V('project_id');
      const proj = pid && tasks.find(x => x.id === pid);
      const k = own || (proj ? TT.wbs.styleOf(proj) : 'alpha');
      const ex = (TT.wbs.STYLES.find(s => s[0] === k) || [])[1];
      return (!own && proj ? _t('跟隨專案') + ' ' : '') + (ex ? _t('階層 {0}', ex) : STYLE_NAMES[k] || '');
    };
    const kindRow = propRow({ label: _t('類型'), tip: 'kind', keys: ['kind', 'project_id', 'outline_style'], fields: ['kind', 'project_id', 'outline_style'],
      text: () => {
        const proj = (V('kind') || 'ops') !== 'project' && V('project_id') ? tasks.find(x => x.id === V('project_id')) : null;
        return el('span', { text: [(V('kind') || 'ops') === 'project' ? _t('專案') : _t('一般（維運）'), proj ? _t('歸屬「{0}」', proj.title) : null, styleText()].filter(Boolean).join(DOT) });
      },
      editor: r => {
        const d = r.draft();
        const kind = d.kind || 'ops';
        const seg = el('div', { class: 'segmented', role: 'group', 'aria-label': _t('卡片類型') }, [['ops', _t('一般（維運）')], ['project', _t('專案')]].map(([v, l]) => {
          const b = el('button', { type: 'button', text: l, 'aria-pressed': String(v === kind) });
          b.addEventListener('click', () => {
            if (v === (V('kind') || 'ops')) return;
            if (task && (r.cmp().kind || 'ops') === 'project' && v === 'ops') {
              const n = tasks.filter(x => x.project_id === task.id).length;
              if (!confirm(_t('改成一般卡片後，這個專案就不再有專案頁') + (n ? '\n' + _t('歸屬這個專案的 {0} 張卡片會不再屬於任何專案。', n) : '') + '\n\n' + _t('確定要改嗎？'))) return;
            }
            commit('kind', v === 'project' ? { kind: 'project' } : { kind: 'ops' }, { view: v === 'project' ? { kind: v, project_id: null } : { kind: v },
              match: r.match(['kind']), onOk: r.ok });
            paintNow(r.part);
            r.row.querySelector('.segmented button[aria-pressed="true"]')?.focus();     // the repaint must not drop the keyboard focus
          });
          return b;
        }));
        const kindHint = kind === 'project' ? el('span', { class: 'kb-ed-hint', text: _t('專案有自己的專案頁（甘特圖、專案看板、清單），在待辦看板上以一張專案卡出現') }) : null;
        const projSel = kind === 'project' ? null : el('select', { class: 'select input-sm', 'aria-label': _t('歸屬專案') },
          el('option', { value: '', text: _t('不歸屬任何專案') }),
          ...tasks.filter(x => isProject(x) && x.id !== task?.id).map(x => el('option', { value: x.id, text: x.title, selected: x.id === d.project_id })));
        projSel?.addEventListener('change', () => {
          const v = Number(projSel.value) || null;
          commit('project_id', { project_id: v || 0 }, { view: { project_id: v }, match: r.match(['project_id']), onOk: r.ok });
          paintNow(r.part);
          r.row.querySelector('select[aria-label]')?.focus();
        });
        const proj = kind !== 'project' && d.project_id && tasks.find(x => x.id === d.project_id);
        const styleSel = el('select', { class: 'select input-sm', 'aria-label': _t('階層前綴') },
          ...(proj ? [el('option', { value: '', text: _t('跟隨專案（{0}）', _t('{0}：{1}', STYLE_NAMES[TT.wbs.styleOf(proj)], (TT.wbs.STYLES.find(s => s[0] === TT.wbs.styleOf(proj)) || [])[1] || '—')) })] : []),
          ...TT.wbs.STYLES.map(([k, ex]) => el('option', { value: k, text: ex ? _t('{0}：{1}', STYLE_NAMES[k], ex) : STYLE_NAMES[k] })));
        styleSel.value = proj ? (d.outline_style || '') : (d.outline_style || 'alpha');
        if (styleSel.selectedIndex < 0) styleSel.value = proj ? '' : 'alpha';
        styleSel.addEventListener('change', () => commit('outline_style', { outline_style: styleSel.value }, { match: r.match(['outline_style']), onOk: r.ok }));
        const sub = (lab, tip, ctl, hint) => el('label', { class: 'kb-ed-sub' }, el('span', { class: 'kb-ed-sub-l' }, el('span', { text: lab }), TT.helpTip(TIPS[tip])), ctl, hint ? el('span', { class: 'kb-ed-hint', text: hint }) : null);
        return [seg, kindHint,
          projSel ? sub(_t('歸屬專案'), 'project', projSel, _t('這張卡片也會出現在該專案的甘特圖與專案看板')) : null,
          sub(_t('階層前綴'), 'style', styleSel, kind === 'project' ? _t('選一次，整個專案（含歸屬的卡片）的每一層都套用這個前綴') : proj ? _t('預設跟隨專案；也可以只讓這張卡片用別的前綴') : _t('這張卡片底下每一層顯示的前綴'))];
      } });

    // 標籤: Enter / , / ， adds, Backspace in an empty box removes the last; each change saves the whole list
    let tagPending = null;               // the tag editor's text box (a word typed but not added yet is added on leaving)
    const tagRow = propRow({ label: _t('標籤'), keys: ['tags'], fields: ['tags'],
      onClose: () => { if (tagPending?.value.trim()) { tagPending.add(tagPending.value); tagPending.value = ''; } },
      text: () => (V('tags') || []).length ? el('span', { class: 'kb-ed-tags' }, (V('tags') || []).map(x => tagChip(x))) : muted(_t('沒有標籤')),
      editor: r => {
        let list = [...(r.draft().tags || [])];
        const input = el('input', { class: 'kb-tag-input', type: 'text', maxlength: '24', placeholder: _t('輸入標籤後按 Enter'), autocomplete: 'off', list: 'kb-tag-list', 'aria-label': _t('新增標籤') });
        const data = el('datalist', { id: 'kb-tag-list' });
        const box = el('div', { class: 'kb-tag-edit' });
        const sugs = el('div', { class: 'kb-tag-sugs' });
        const send = () => commit('tags', { tags: [...list] }, { match: r.match(['tags']), onOk: r.ok });
        input.add = raw => {
          const v = String(raw || '').trim().replace(/^[#＃]+/, '').replace(/\s+/g, ' ').trim();
          if (!v) return;
          if (v.length > 24) { toast(_t('標籤最多 24 個字'), true); return; }
          if (list.some(x => x.toLowerCase() === v.toLowerCase())) return;
          if (list.length >= 8) { toast(_t('一張卡片最多 8 個標籤'), true); return; }
          list.push(v); send(); paintTags();
        };
        tagPending = input;
        function paintTags() {
          const typing = document.activeElement === input;           // moving the box's input would drop the focus
          box.replaceChildren(...list.map(x => tagChip(x, { onRemove: n => { list = list.filter(y => y !== n); send(); paintTags(); input.focus(); } })), input);
          if (typing) input.focus();
          const used = new Set(list.map(x => x.toLowerCase()));
          const free = knownTags().filter(x => !used.has(x.toLowerCase()));
          data.replaceChildren(...free.map(x => el('option', { value: x })));
          sugs.replaceChildren(...(free.length ? [el('span', { class: 'hint', text: _t('常用：') }), ...free.slice(0, 8).map(x => {
            const b = tagChip(x, { onClick: () => { input.add(x); input.focus(); } });
            b.classList.add('kb-tag-sug');
            b.title = _t("加上 #{0}", x);
            return b;
          })] : []));
        }
        input.addEventListener('keydown', e => {
          if ((e.key === 'Enter' || e.key === ',' || e.key === '，') && !ime(e)) { e.preventDefault(); e.stopPropagation(); input.add(input.value); input.value = ''; }
          else if (e.key === 'Backspace' && !input.value && list.length) { list.pop(); send(); paintTags(); }
        });
        input.addEventListener('change', () => { if (knownTags().some(x => x === input.value)) { input.add(input.value); input.value = ''; } });
        box.addEventListener('click', e => { if (e.target === box) input.focus(); });
        paintTags();
        return [box, sugs, data];
      } });

    // 提醒 + 重複 (one row: "1 天前・每週一")
    const remindText = () => {
      const rm = V('remind'), due = V('due_at');
      const a = !due ? _t('不提醒') : (REMINDS.find(x => x[0] === (rm == null ? '' : String(rm))) || REMINDS[0])[1];
      const b = V('repeat') ? repeatText(V('repeat'), V('repeat_every') || 1, due) : _t('不重複');
      return a + DOT + b;
    };
    const remindRow = propRow({ label: _t('提醒'), tip: 'remind', keys: ['remind', 'repeat'], fields: ['remind', 'repeat', 'repeat_every'],
      text: () => el('span', { class: V('remind') == null && !V('repeat') ? 'kb-ed-muted' : '', text: remindText() }),
      editor: r => {
        const d = r.draft(), due = V('due_at');
        const remind = el('select', { class: 'select input-sm', disabled: !due, 'aria-label': _t('提醒') }, REMINDS.map(([v, l]) => el('option', { value: v, text: l })));
        remind.value = d.remind == null ? '' : String(d.remind);
        const rmHint = el('span', { class: 'kb-ed-hint' });
        const paintRm = () => {
          const m = due ? remindMoment({ due_at: due, remind: remind.value === '' ? null : Number(remind.value) }) : null;
          rmHint.textContent = !due ? _t('沒有到期日就不會提醒：先在「期間」設定到期日') : m ? _t("提醒：{0}", fmtMoment(m)) : _t('不提醒');
        };
        paintRm();
        remind.addEventListener('change', () => {
          paintRm();
          const v = remind.value === '' ? null : Number(remind.value);
          commit('remind', { remind: v }, { match: r.match(['remind']), onOk: f => { r.ok(f); if (f.due_at && f.remind != null) askPermission(true); } });
        });
        // 重複
        const kind0 = (d.repeat || '').split(':')[0];
        const sel = el('select', { class: 'select input-sm', disabled: !due && !kind0, 'aria-label': _t('重複') }, REPEATS.map(([v, l]) => el('option', { value: v, text: l })));
        sel.value = kind0;
        const every = el('input', { class: 'input input-sm kb-every', type: 'number', min: '1', max: '365', value: d.repeat_every || 1, 'aria-label': _t('每幾個單位重複一次') });
        const unit = el('span', { class: 'kb-every-unit' });
        const everyBox = el('label', { class: 'kb-every-box' }, el('span', { text: _t('每') }), every, unit);
        let days = kind0 === 'weekly' && d.repeat.includes(':') ? d.repeat.split(':')[1].split(',').map(Number) : [];
        const week = el('div', { class: 'kb-weekdays', role: 'group', 'aria-label': _t('星期') }, [1, 2, 3, 4, 5, 6, 7].map(n => {
          const b = el('button', { type: 'button', class: 'kb-wd', dataset: { d: n }, text: WEEK[n % 7] });
          b.addEventListener('click', () => { days = days.includes(n) ? days.filter(x => x !== n) : [...days, n].sort((a, c) => a - c); paintRep(); send(); });
          return b;
        }));
        const repHint = el('p', { class: 'kb-repeat-hint' });
        const rule = () => {
          const k = sel.value;
          if (!k) return null;
          if (k === 'weekly') { const dd = due ? new Date(due.slice(0, 10) + 'T00:00') : null; const l = days.length ? days : dd ? [dd.getDay() || 7] : []; return l.length ? `weekly:${l.join(',')}` : 'weekly'; }
          return k;
        };
        function paintRep() {
          const k = sel.value;
          everyBox.hidden = !k || k === 'weekdays';
          unit.textContent = UNIT[k] || '';
          week.hidden = k !== 'weekly';
          if (k === 'weekly' && !days.length && due) days = [new Date(due.slice(0, 10) + 'T00:00').getDay() || 7];
          week.querySelectorAll('.kb-wd').forEach(b => b.setAttribute('aria-pressed', String(days.includes(Number(b.dataset.d)))));
          const rl = rule(), n = Math.max(1, Number(every.value) || 1);
          if (!k) repHint.textContent = due ? '' : _t('⚠ 重複需要到期日：先在「期間」設定到期日');
          else if (!due) repHint.textContent = _t('⚠ 重複需要到期日：下一次依到期日推算');
          else {
            const r2 = rl === 'monthly' ? `monthly:${Number(due.slice(8, 10))}` : rl;
            repHint.textContent = _t("{0}。到期時會問你是否結案；結案後下一張（{1}）會自動排進「週期工作」。", repeatText(r2, n, due), fmt(nextDue(due, r2, n), true));
          }
        }
        const send = () => {
          const rl = rule(), n = Math.min(365, Math.max(1, Number(every.value) || 1));
          if (rl && !due) return saver.fail('repeat', _t('重複的卡片需要設定到期日'), { view: { repeat: rl, repeat_every: n } });
          commit('repeat', { repeat: rl, repeat_every: n }, { match: r.match(['repeat', 'repeat_every']), onOk: r.ok });
        };
        sel.addEventListener('change', () => { if (sel.value !== 'weekly') days = []; paintRep(); send(); });
        every.addEventListener('change', () => { paintRep(); send(); });
        paintRep();
        return [el('div', { class: 'kb-ed-sub' }, remind, rmHint),
          el('div', { class: 'kb-ed-sub' }, el('span', { class: 'kb-ed-sub-l' }, el('span', { text: _t('重複') }), TT.helpTip(TIPS.repeat)), el('div', { class: 'kb-repeat' }, sel, everyBox), week, repHint)];
      } });

    // 排程（甘特）: collapsible; closed it says what is set
    let schedOpen = TT.store.get('kb-sched-open', false) === true;
    let schedBase = null;
    const schedSec = el('section', { class: 'kb-ed-sched kb-ed-errable' });
    const schedErr = errSlot(['milestone', 'deps', 'win', 'started_at'], 'sched');
    schedSec.addEventListener('keydown', e => {
      const bad = ['milestone', 'deps', 'win', 'started_at'].filter(k => failOf(k) && failOf(k).kind !== 'conflict');
      if (e.key !== 'Escape' || !bad.length || e.defaultPrevented) return;
      e.preventDefault(); e.stopPropagation();
      bad.forEach(k => saver.drop(k)); paintNow(schedPart); repaint();
    });
    const SCHED = ['milestone', 'deps', 'win', 'started_at', 'base_start', 'base_due'];
    const depsOut = list => (list || []).map(x => ({ key: x.key, lag: x.lag || 0 }));
    function schedSummary() {
      const st = V('started_at'), deps = V('deps') || [];
      return [st ? _t('實際開始 {0}', md(st)) : _t('還沒開始'), deps.length ? _t('{0} 個前置任務', deps.length) : _t('無前置任務'), V('milestone') ? _t('里程碑') : _t('非里程碑')].join(DOT);
    }
    function slipText() {
      if (!t.base_due || !V('due_at')) return null;
      const slip = dayNum(V('due_at')) - dayNum(t.base_due);
      return slip > 0 ? [_t('基準線延誤 {0} 天', slip), 'is-late'] : slip < 0 ? [_t('基準線提前 {0} 天', -slip), ''] : [_t('基準線準時'), ''];
    }
    function commitSched(part) {
      const k = Object.keys(part)[0];
      if (k === 'milestone' && part.milestone && !V('due_at')) return saver.fail('milestone', _t('里程碑需要到期日：先在「期間」設定到期日'), { view: part });
      if (k === 'milestone' && !part.milestone && failOf('milestone')?.kind === 'local') { saver.drop('milestone'); return; }
      const field = k === 'deps' ? 'deps' : k;
      commit(k, k === 'win' ? { win: part.win || null } : part, { view: k === 'deps' ? { deps: part.deps.map(x => ({ ...x, title: (schedBase.deps || []).concat(t.deps || []).find(y => y.key === x.key)?.title })) } : part,
        match: () => ({ [field]: field === 'deps' ? depsOut(schedBase.deps) : schedBase[field] ?? null }),
        onOk: f => { schedBase = { ...schedBase, ...pick(f, SCHED) }; } });
    }
    function paintSched() {
      const toggle = el('button', { class: 'kb-ed-sched-toggle', type: 'button', 'aria-expanded': String(schedOpen) },
        el('span', { class: 'kb-ed-chev', 'aria-hidden': 'true', text: schedOpen ? '▾' : '▸' }), el('span', { class: 'kb-ed-sched-name', text: _t('排程（甘特）') }),
        TT.helpTip(TIPS.sched));
      const slip = slipText();
      if (slip) toggle.append(el('span', { class: 'kb-ed-slip ' + slip[1], text: slip[0] }));
      toggle.addEventListener('click', e => {
        if (e.target.closest('.help-tip')) return;
        schedOpen = !schedOpen; TT.store.set('kb-sched-open', schedOpen); paintNow(schedPart);
      });
      const kids = [toggle];
      if (schedOpen) {
        schedBase = pick(t, SCHED);
        const blk = scheduleBlock({ key: task ? `t:${task.id}` : null, item: { ...t, ...Object.fromEntries(SCHED.map(k => [k, V(k) ?? null])), deps: V('deps') || [] }, editable: canEdit(), card: task || null,
          onChange: commitSched, onBaseline: () => { const f = find(task.id); if (f) applyFresh(f); } });
        kids.push(el('div', { class: 'kb-ed-sched-body' }, blk.el));
      } else kids.push(el('div', { class: 'kb-ed-sched-sum', text: schedSummary() }));
      kids.push(schedErr);
      schedSec.replaceChildren(...kids);
    }
    const schedPart = part(() => [schedOpen, ...SCHED.map(k => V(k) ?? null), V('due_at'), canEdit(), !!task], paintSched,
      () => schedOpen && schedSec.contains(document.activeElement));

    // meta: "X 建立於 …・完成於 …・協作：…"
    const meta = el('p', { class: 'kb-ed-meta' });
    part(() => [!!task, t.owner, t.created_at, t.completed_at, t.mentions], () => {
      meta.hidden = !task;
      if (!task) return;
      meta.textContent = (t.owner ? _t("{0} 建立於 ", TT.nameOf(t.owner)) : _t('建立於 ')) + (t.created_at ? TT.utcLocalFull(t.created_at) : '')
        + (t.completed_at ? _t(" · 完成於 {0}", TT.utcLocalFull(t.completed_at)) : '')
        + (t.mentions?.length ? _t(" · 協作：{0}", t.mentions.map(TT.nameOf).join(SEP)) : '');
    });

    const left = el('div', { class: 'kb-ed-left' },
      descSec,
      el('section', { class: 'kb-ed-sec kb-ed-props' }, el('h2', { class: 'kb-ed-h', text: _t('屬性') }), ownerRow?.row, dateRow.row, kindRow.row, tagRow.row, remindRow.row),
      schedSec, meta);
    const right = el('div', { class: 'kb-ed-right' });

    // ================================================================ 附件
    let cardImages = [...(t.images || []), ...(t.files || [])].map(x => ({ ...x }));
    const filesPane = el('div', { class: 'kb-ed-files' });
    const syncCache = () => {
      const cached = task && tasks.find(x => x.id === task.id);
      const saved = cardImages.filter(x => x.id && !x.uploading).map(({ id, name, url, kind, size }) => ({ id, name, url, kind, size }));
      t.images = saved.filter(x => x.kind !== 'file'); t.files = saved.filter(x => x.kind === 'file');
      if (!cached) return;
      cached.images = t.images; cached.files = t.files;
      changed();
    };
    function paintFiles() {
      const add = canEdit() ? el('button', { class: 'btn btn-sm', type: 'button', html: svg('paperclip') + TT.esc(_t('選擇檔案')) }) : null;
      add?.addEventListener('click', () => pickFiles(addCardImages));
      const drop = canEdit() ? el('div', { class: 'kb-ed-drop' }, el('div', {}, el('span', { text: _t('把檔案拖到這裡，或 ') }), add),
        el('div', { class: 'kb-ed-hint', text: _t('圖片、PDF、Office、md／json／yaml／toml／txt／py／rs／mermaid；也可以 Ctrl+V 貼上') + (task ? _t('，加入後立即儲存') : _t('，按「建立」時一起上傳')) })) : null;
      const images = cardImages.filter(x => x.kind !== 'file' && !x.missing);
      const list = cardImages.map(f => {
        const isImg = f.kind !== 'file', ext = extOf(f.name || '');
        const badge = isImg && !f.missing && (f.url || f.preview)
          ? el('img', { class: 'kb-ed-file-pic', src: f.url || f.preview, alt: '', loading: 'lazy' })
          : el('span', { class: 'kb-file-ext', style: { '--ext': EXT_COLOR[ext] || 'var(--text-3)' }, text: (ext || 'file').slice(0, 4).toUpperCase() });
        const name = f.missing ? el('button', { class: 'kb-ed-file-name', type: 'button', text: f.name || _t('檔案'), title: _t('{0}：尚未下載', f.name || '') })
          : isImg ? el('button', { class: 'kb-ed-file-name', type: 'button', text: f.name || _t('圖片'), title: _t('檢視') })
          : f.url ? el('a', { class: 'kb-ed-file-name', href: f.url, target: '_blank', rel: 'noopener', text: f.name || _t('檔案'), title: _t("開啟 {0}", f.name || '') })
          : el('span', { class: 'kb-ed-file-name', text: f.name || _t('檔案') });
        if (f.missing) name.addEventListener('click', () => pendingFile(f, isImg ? () => viewImages([{ ...f, missing: false }], 0) : openFile(f)));
        else if (isImg) name.addEventListener('click', () => viewImages(images, images.indexOf(f)));
        const dl = f.url && !f.missing ? el('a', { class: 'kb-file-dl', href: f.url + '?download=1', download: f.name || '', title: _t('下載'), 'aria-label': _t('下載'), html: svg('download') }) : null;
        const x = canEdit() && !f.uploading ? el('button', { class: 'kb-ed-file-x', type: 'button', 'aria-label': _t('移除附件'), title: _t('移除'), html: svg('x') }) : null;
        x?.addEventListener('click', () => removeCardImage(f));
        return el('div', { class: 'kb-ed-file' + (f.uploading ? ' is-uploading' : '') }, el('span', { class: 'kb-ed-file-kind' }, badge),
          name, el('span', { class: 'kb-ed-file-size' + (f.missing ? ' is-missing' : ''), text: f.uploading ? _t('上傳中…') : f.missing ? _t('{0} · 尚未下載', sizeText(f.size)) : sizeText(f.size) }), dl, x);
      });
      filesPane.replaceChildren(...[drop, list.length ? el('div', { class: 'kb-ed-file-list' }, list) : el('p', { class: 'kb-ed-muted', text: _t('沒有附件') })].filter(Boolean));
      paintTabs();
    }
    async function addCardImages(files) {
      if (!canEdit()) return;
      for (const f of files) {
        const item = { ...localItem(f), uploading: !!task };
        cardImages.push(item);
        paintFiles();
        if (!task) continue;
        try { Object.assign(item, await uploadFile(task.id, f), { uploading: false, file: null }); syncCache(); }
        catch (e) { toast(e.message, true); cardImages = cardImages.filter(x => x !== item); }
        paintFiles();
      }
    }
    async function removeCardImage(im) {
      if (task && im.id) {
        if (!confirm(_t("移除「{0}」？", im.name || _t('這個附件')))) return;
        try { await api(`/api/tasks/${task.id}/images/${im.id}`, { method: 'DELETE' }); }
        catch (e) { toast(e.message, true); return; }
      }
      cardImages = cardImages.filter(x => x !== im);
      if (im.preview) URL.revokeObjectURL(im.preview);
      paintFiles();
      syncCache();
    }
    part(() => [!!task, canEdit(), (t.images || []).map(x => x.id), (t.files || []).map(x => x.id)], () => {
      if (task && !cardImages.some(x => x.uploading || x.file)) cardImages = [...(t.images || []), ...(t.files || [])].map(x => ({ ...x }));
      paintFiles();
    }, () => cardImages.some(x => x.uploading));

    // ================================================================ 活動紀錄: who changed what and when, newest first, by day
    const logPane = el('div', { class: 'kb-ed-log' });
    let log = { items: [], more: false, created: null, since: null, loaded: false, busy: false, err: null, seq: 0 };
    const LOG_NAMES = { ...NAMES, assignee: _t('負責人'), estimate_minutes: _t('預估時間'), baseline: _t('基準線'), blocked: _t('卡住') };
    const logDate = v => { const d = new Date(String(v || '').replace(' ', 'T').replace(/Z?$/, 'Z')); return isNaN(d) ? null : d; };
    /** a field's value as people read it (statuses, dates, choices); null / empty → （空白） */
    function logVal(f, v) {
      if (f === 'repeat' && !v) return _t('不重複');
      if (f === 'remind' && (v == null || v === '')) return _t('不提醒');
      if (v == null || v === '') return _t('（空白）');
      if (f === 'status') { const s = STATUS[v]; return s ? (TT_LANG === 'en' ? s.label : s.zh) : v; }
      if (f === 'priority') return (PRIORITIES.find(p => p[0] === v) || [, v])[1];
      if (f === 'start_at' || f === 'due_at' || f === 'started_at') return fmt(v) || v;
      if (f === 'remind') return (REMINDS.find(r => r[0] === String(v)) || [, v])[1];
      if (f === 'repeat') { const [rule, every] = String(v).split('|'); return repeatText(rule, Number(every) || 1); }
      if (f === 'kind') return v === 'project' ? _t('專案') : _t('一般（維運）');
      if (f === 'outline_style') return STYLE_NAMES[v] || v;
      if (f === 'estimate_minutes') return fmtMin(Number(v));
      if (f === 'win') return (settings.board_windows || []).find(w => w.id === v)?.title || _t('（已刪除的時段）');
      if (f === 'baseline') { const [a, b] = String(v).split('|'); return `${fmt(a) || '—'} → ${fmt(b) || '—'}`; }
      return String(v).replace(/\s+/g, ' ').slice(0, 80);
    }
    const listOf = v => { try { const x = JSON.parse(v || '[]'); return Array.isArray(x) ? x : []; } catch { return []; } };
    const LOG_REF = '\u0001';                 // where a 轉成卡片 entry's link to the other card goes
    /** one entry as a sentence: 王小明 把「到期」從 12/10 改成 12/20 */
    function logText(x) {
      const who = x.auto === 1 ? _t('系統 依子任務') : x.auto ? _t('系統') : x.actor ? TT.nameOf(x.actor) : meInfo.people ? _t('（已移除的帳號）') : _t('你');
      const code = x.sub?.id ? threads?.code?.(x.sub.id) : '';
      const sub = x.sub ? `${code ? code + ' ' : ''}${x.sub.title || ''}`.trim() : '';
      const f = x.field, name = LOG_NAMES[f] || f, o = x.old, n = x.new;
      const change = () => {                   // 把「到期」從 A 改成 B / 設為 B / 清除了（原本是 A）
        if (o == null || o === '') return sub ? _t('{0} 把子任務「{1}」的「{2}」設為 {3}', who, sub, name, logVal(f, n)) : _t('{0} 把「{1}」設為 {2}', who, name, logVal(f, n));
        if (n == null || n === '') return sub ? _t('{0} 清除了子任務「{1}」的「{2}」（原本是 {3}）', who, sub, name, logVal(f, o)) : _t('{0} 清除了「{1}」（原本是 {2}）', who, name, logVal(f, o));
        return sub ? _t('{0} 把子任務「{1}」的「{2}」從 {3} 改成 {4}', who, sub, name, logVal(f, o), logVal(f, n)) : _t('{0} 把「{1}」從 {2} 改成 {3}', who, name, logVal(f, o), logVal(f, n));
      };
      if (x.kind === 't' || x.kind === 's') {
        if (x.kind === 's') {
          if (f === '+') return o ? _t('{0} 在「{1}」下新增子任務「{2}」', who, o, sub) : _t('{0} 新增子任務「{1}」', who, sub);
          if (f === '-') return _t('{0} 刪除子任務「{1}」', who, sub);
          if (f === 'is_task') return Number(n) ? _t('{0} 把留言轉成子任務「{1}」', who, sub) : _t('{0} 把子任務「{1}」改回一般留言', who, sub);
          if (f === 'task_parent_id') return _t('{0} 把子任務「{1}」從 {2} 移到 {3}', who, sub, o || _t('最上層'), n || _t('最上層'));
          if (f === 'title') return _t('{0} 把子任務標題從「{1}」改成「{2}」', who, o || '', n || '');
          if (f === 'body') return _t('{0} 修改了子任務「{1}」的說明', who, sub);
          if (f === 'milestone') return Number(n) ? _t('{0} 把子任務「{1}」設為里程碑', who, sub) : _t('{0} 取消子任務「{1}」的里程碑', who, sub);
        } else {
          if (f === 'title') return _t('{0} 把標題從「{1}」改成「{2}」', who, o || '', n || '');
          if (f === 'description') return _t('{0} 修改了說明', who);
          if (f === 'milestone') return Number(n) ? _t('{0} 設為里程碑', who) : _t('{0} 取消里程碑', who);
          if (f === 'blocked') return n == null ? _t('{0} 解除卡住', who) : o == null ? _t('{0} 標記卡住：{1}', who, n) : _t('{0} 修改卡住原因：{1}', who, n);
          if (f === 'baseline') return n == null ? _t('{0} 清除基準線', who) : _t('{0} 設定基準線（{1}）', who, logVal(f, n));
          if (f === 'tags') {
            const a = listOf(o), b = listOf(n), add = b.filter(x => !a.includes(x)).map(x => '#' + x).join(' '), del = a.filter(x => !b.includes(x)).map(x => '#' + x).join(' ');
            return add && del ? _t('{0} 加上標籤 {1}，移除 {2}', who, add, del) : add ? _t('{0} 加上標籤 {1}', who, add) : _t('{0} 移除標籤 {1}', who, del);
          }
          if (f === 'project_id') return change();
        }
        if (f === 'deps') return sub ? _t('{0} 修改了子任務「{1}」的前置任務（{2} → {3} 個）', who, sub, listOf(o).length, listOf(n).length)
          : _t('{0} 修改了前置任務（{1} → {2} 個）', who, listOf(o).length, listOf(n).length);
        if (f in LOG_NAMES) return change();
        return _t('{0} 修改了「{1}」', who, name);
      }
      if (x.kind === 'c') {
        if (f === '-') return sub ? _t('{0} 刪除子任務「{1}」的一則留言', who, sub) : _t('{0} 刪除一則留言', who);
        if (f === 'reply') return _t('{0} 回覆留言', who);
        return sub ? _t('{0} 在子任務「{1}」留言', who, sub) : _t('{0} 留言', who);
      }
      if (x.kind === 'm') {
        if (f === 'done') return n ? _t('{0} 把 {1} 的部分標為完成', who, n) : _t('{0} 把 {1} 的部分改回未完成', who, o);
        return n ? _t('{0} 加入負責人 {1}', who, n) : _t('{0} 移除負責人 {1}', who, o);
      }
      if (x.kind === 'time') {
        const s2 = sub || _t('（已刪除的子任務）');
        if (f === '-') return _t('{0} 刪除子任務「{1}」的一筆工時（{2}）', who, s2, fmtMin(Number(o)));
        if (f === 'minutes') return _t('{0} 把子任務「{1}」的一筆工時從 {2} 改成 {3}', who, s2, fmtMin(Number(o)), fmtMin(Number(n)));
        return o === 'timer' ? _t('{0} 停止計時，在子任務「{1}」記錄工時 {2}', who, s2, fmtMin(Number(n))) : _t('{0} 在子任務「{1}」記錄工時 {2}', who, s2, fmtMin(Number(n)));
      }
      if (x.kind === 'file') {
        if (f === '-') return sub ? _t('{0} 移除子任務「{1}」的附件「{2}」', who, sub, o || '') : _t('{0} 移除附件「{1}」', who, o || '');
        return sub ? _t('{0} 在子任務「{1}」加入附件「{2}」', who, sub, n || '') : _t('{0} 加入附件「{1}」', who, n || '');
      }
      if (x.kind === 'conv') {                 // 轉成卡片: the other card as a link (LOG_REF marks where it goes)
        const was = x.sub?.path?.length ? TT.wbs.label(x.sub.style, x.sub.path) : '';   // its number on the card it left
        const item = `${was ? was + ' ' : ''}${x.sub?.title || ''}`.trim();
        if (f === 'out') return x.card ? _t('{0} 把子任務「{1}」轉成卡片 {2}', who, item, LOG_REF) : _t('{0} 把子任務「{1}」轉成卡片（那張卡片已刪除）', who, item);
        return x.card ? _t('由 {0} 的子任務「{1}」轉成', LOG_REF, item) : _t('由已刪除卡片的子任務「{0}」轉成', item);
      }
      return _t('{0} 修改了「{1}」', who, name || x.kind);
    }
    /** an entry's text; the other card of a 轉成卡片 entry as #id, a link that opens it when the viewer can see it */
    function logLine(x) {
      const text = logText(x);
      if (x.kind !== 'conv' || !x.card || !text.includes(LOG_REF)) return text.replaceAll(LOG_REF, '');
      const [a, b] = text.split(LOG_REF);
      const ref = x.card.title != null
        ? el('button', { class: 'kb-log-link', type: 'button', text: `#${x.card.id}`, title: _t('開啟卡片：{0}', x.card.title) })
        : el('span', { class: 'kb-log-ref', text: `#${x.card.id}`, title: _t('你看不到這張卡片') });
      if (x.card.title != null) ref.addEventListener('click', () => requestClose(() => openTask(x.card.id)));
      return [a, ref, b];
    }
    /** the newest page, or the next older one (more); a refresh keeps the older pages already shown */
    async function loadLog(older = false) {
      if (!task) return;
      if (log.busy) { if (!older) log.again = true; return; }   // one at a time: a refresh asked meanwhile runs after it
      const id = task.id, my = ++log.seq, last = older ? log.items[log.items.length - 1] : null;
      log.busy = true;
      paintLog();
      try {
        const r = await api(`/api/tasks/${id}/activity?limit=50${last ? `&before=${last.id}` : ''}`);
        if (my !== log.seq || task?.id !== id) return;
        const seen = new Set(log.items.map(x => x.id));
        if (older) { log.items.push(...r.items.filter(x => !seen.has(x.id))); log.more = r.more; }
        else if (log.loaded && r.more && r.items.some(x => seen.has(x.id))) {
          // the newest page again: it replaces the part it covers (in the server's order), older pages shown stay
          const got = new Set(r.items.map(x => x.id)), edge = r.items[r.items.length - 1].at;
          log.items = [...r.items, ...log.items.filter(x => !got.has(x.id) && x.at <= edge)];
        } else { log.items = r.items; log.more = r.more; }
        log.created = r.created; log.since = r.since; log.loaded = true; log.err = null;
      } catch (e) {
        if (my === log.seq) log.err = e.message;
      } finally {
        if (my === log.seq) {
          log.busy = false;
          paintLog();
          if (log.again) { log.again = false; loadLog(); }
        }
      }
    }
    function paintLog() {
      if (!task) { logPane.replaceChildren(el('p', { class: 'kb-ed-muted', text: _t('建立卡片後才有活動紀錄') })); return; }
      if (!log.loaded) {
        const retry = log.err ? el('button', { class: 'btn btn-sm', type: 'button', text: _t('重試') }) : null;
        retry?.addEventListener('click', () => loadLog());
        logPane.replaceChildren(el('p', { class: 'kb-ed-muted', text: log.err ? _t('活動紀錄載入失敗：{0}', log.err) : _t('載入中…') }), ...(retry ? [retry] : []));
        return;
      }
      const rows = log.items.map(x => ({ at: x.at, text: logLine(x), auto: !!x.auto }));
      if (!log.more && log.created?.at) {         // the start of the card (and, for an older card, where the log begins)
        const made = String(log.created.at).replace('T', ' ');
        if (log.since && made < String(log.since).replace('T', ' ')) rows.push({ note: _t('紀錄從 v26.5.0 開始') });
        rows.push({ at: made, text: log.created.actor ? _t('{0} 建立卡片', TT.nameOf(log.created.actor)) : _t('卡片建立'), made: true });
      }
      const list = el('div', { class: 'kb-log', role: 'list' });
      const today = now(), yest = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
      let day = null;
      for (const r of rows) {
        if (r.note) { list.append(el('p', { class: 'kb-log-note', role: 'listitem', text: r.note })); continue; }
        const d = logDate(r.at);
        const k = d ? isoDay(d) : '';
        if (k !== day) {
          day = k;
          list.append(el('h3', { class: 'kb-log-day', text: !d ? '' : k === isoDay(today) ? _t('今天') : k === isoDay(yest) ? _t('昨天') : fmt(k, true) }));
        }
        list.append(el('div', { class: 'kb-log-row' + (r.auto ? ' is-auto' : '') + (r.made ? ' is-made' : ''), role: 'listitem' },
          el('span', { class: 'kb-log-at', text: d ? hm(d) : '', title: d ? `${isoDay(d)} ${hm(d)}` : '' }),
          typeof r.text === 'string' ? el('span', { class: 'kb-log-text', text: r.text }) : el('span', { class: 'kb-log-text' }, ...r.text)));
      }
      const kids = [list];
      if (log.more) {
        const more = el('button', { class: 'btn btn-sm kb-log-more', type: 'button', 'aria-disabled': String(log.busy), text: log.busy ? _t('載入中…') : _t('載入更早的') });
        more.addEventListener('click', () => loadLog(true));
        kids.push(more);
      }
      if (log.err) kids.push(el('p', { class: 'kb-ed-muted', text: _t('活動紀錄載入失敗：{0}', log.err) }));
      const refocus = document.activeElement?.classList.contains('kb-log-more') && logPane.contains(document.activeElement);
      logPane.replaceChildren(...kids);
      if (refocus) (logPane.querySelector('.kb-log-more') || tabBtns.log).focus({ preventScroll: true });   // keyboard: stay on it
    }

    // ================================================================ frame
    const body = el('div', { class: 'kb-ed-body' });
    panes.content = el('div', { class: 'kb-ed-pane kb-ed-cols', role: 'tabpanel', id: 'kb-ed-pane-content', 'aria-labelledby': 'kb-ed-tab-content' }, left, right);
    panes.comments = el('div', { class: 'kb-ed-pane', role: 'tabpanel', id: 'kb-ed-pane-comments', 'aria-labelledby': 'kb-ed-tab-comments' });
    panes.files = el('div', { class: 'kb-ed-pane', role: 'tabpanel', id: 'kb-ed-pane-files', 'aria-labelledby': 'kb-ed-tab-files' }, filesPane);
    panes.log = el('div', { class: 'kb-ed-pane', role: 'tabpanel', id: 'kb-ed-pane-log', 'aria-labelledby': 'kb-ed-tab-log' }, logPane);
    body.append(panes.content, panes.comments, panes.files, panes.log);

    // footer: 刪除 · 匯出 Excel · 日報 … save status · 關閉   (new card: 取消 … 建立)
    const foot = el('div', { class: 'kb-ed-foot' });
    const statusEl = el('span', { class: 'kb-ed-status', role: 'status', 'aria-live': 'polite' });
    function paintFoot() {
      if (!task) {
        const cancel = el('button', { class: 'btn kb-ed-cancel', type: 'button', text: _t('取消') });
        const ok = el('button', { class: 'btn btn-primary kb-ed-create', type: 'button', html: svg('check') + TT.esc(_t('建立')) });
        cancel.addEventListener('click', () => requestClose());
        ok.addEventListener('click', () => create());
        foot.replaceChildren(cancel, el('span', { class: 'spacer' }), statusEl, ok);
      } else {
        const del = t.can_delete !== false && !isHist() ? el('button', { class: 'btn kb-ed-del', type: 'button', html: svg('trash') + TT.esc(_t('刪除')) }) : null;
        del?.addEventListener('click', async () => {
          if (await deleteCard(task, (titleEditing && titleIn?.value.trim()) || V('title'))) close();
          else if (!del.isConnected && !document.querySelector('.tt-danger')) foot.querySelector('.kb-ed-del')?.focus({ preventScroll: true });   // repainted meanwhile
        });
        const xls = el('button', { class: 'btn kb-ed-fbtn', type: 'button', title: _t('把這張卡片（含子任務、留言、工時）匯出成 Excel'), html: svg('download') + TT.esc(_t('匯出 Excel')) });
        xls.addEventListener('click', () => exportReport([task.id]));
        const daily = window.TTDaily && TTDaily.applies(task) ? el('button', { class: 'btn kb-ed-fbtn', type: 'button', title: _t('用公司日報範本產出 Excel（這張卡片或整個專案）'), html: svg('file') + TT.esc(_t('日報')) }) : null;
        daily?.addEventListener('click', () => {
          const pid = isProject(task) ? task.id : task.project_id;
          TTDaily.open({ scope: isProject(task) ? 'project' : 'card', ids: [task.id],
            scopes: [...(isProject(task) ? [] : [['card', _t('這張卡片')]]), ...(pid ? [['project', _t('整個專案（含歸屬的卡片）'), [pid]]] : [])] });
        });
        const shut = el('button', { class: 'btn kb-ed-close', type: 'button', text: _t('關閉視窗') });
        shut.addEventListener('click', () => requestClose());
        foot.replaceChildren(...[del, xls, daily, el('span', { class: 'spacer' }), statusEl, shut].filter(Boolean));
      }
      paintStatus();
    }
    part(() => [!!task, t.can_delete, isHist(), t.kind, t.project_id], paintFoot);
    function paintStatus() {
      const failed = [...saver.failed(), ...(threads?.failed() || [])];      // card fields and subtask fields
      const savedAt = [saver.savedAt(), threads?.savedAt()].filter(Boolean).sort((a, b) => b - a)[0];
      statusEl.classList.toggle('is-bad', failed.length > 0);
      if (!task) { statusEl.textContent = failed.length ? _t('⚠ {0} 個欄位要修正', failed.length) : _t('按「建立」後，每個欄位改了就存'); paintErrors(); return; }
      if (isHist()) statusEl.textContent = _t('歷史案件・只能檢視');
      else if (failed.length) {
        const net = failed.filter(([, f]) => f.kind === 'net');
        if (net.length === failed.length) {
          const again = el('button', { class: 'kb-link-btn kb-ed-retry', type: 'button', text: _t('重試') });
          again.addEventListener('click', () => { saver.retryNet(); threads?.retryNet(); });
          statusEl.replaceChildren(el('span', { text: _t('⚠ 儲存失敗・') }), again);
        } else statusEl.textContent = failed.length === 1 ? _t('⚠ 1 個欄位沒存：{0}', failed[0][1].err.message) : _t('⚠ {0} 個欄位沒存', failed.length);
      } else if (saver.pending() || threads?.pending()) statusEl.textContent = _t('儲存中…');
      else if (savedAt) statusEl.textContent = _t('所有修改都已自動儲存・{0}', hm(savedAt));
      else if (isRO()) statusEl.textContent = _t('唯讀');                      // a subtask of theirs still saves
      else statusEl.textContent = _t('每個欄位改了就存，不用按儲存');
      paintErrors();
    }

    const dropMask = el('div', { class: 'kb-ed-dropmask', hidden: true });
    const card = el('div', { class: 'modal-card kb-ed', role: 'dialog', 'aria-modal': 'true', 'aria-label': task ? _t('編輯卡片') : _t('新增卡片') },
      head, blockBox, roBox, tabStrip, body, foot, dropMask);
    const wrap = el('div', { class: 'modal kb-ed-modal' }, card);
    wrap.shut = after => requestClose(after);
    wrap.cardId = () => task?.id ?? null;

    // ================================================================ 子任務 + 留言 (existing cards)
    let threads = null;
    // the subtask column follows the card: its numbering (階層前綴, the project's) and what may be changed there
    part(() => [!!task, TT.wbs.styleOf(t), t.can_edit !== false, isHist()], () => threads?.repaint());
    function startThreads() {
      if (threads || !task) {
        if (!task) {
          right.replaceChildren(el('h2', { class: 'kb-ed-subh', text: _t('子任務') }), el('p', { class: 'kb-ed-muted', text: _t('建立卡片後可以新增子任務') }));
          panes.comments.replaceChildren(el('p', { class: 'kb-ed-muted kb-ed-pad', text: _t('建立卡片後可以留言') }));
        }
        return;
      }
      threads = cardThreads();
      right.replaceChildren(threads.subsBox);
      panes.comments.replaceChildren(threads.cmtBox);
    }

    /** The card's comment list, shown in two places: its subtasks (內容, right column: counts, four tiles, the status
     *  bar, filters and the tree; a row opens its fields, its comments and the add-below box in place) and its own
     *  comments (the 留言 tab). */
    function cardThreads() {
      const subsBox = el('div', { class: 'kb-ed-subs' });
      const cmtBox = el('div', { class: 'kb-ed-cmts' });
      const cmtList = el('div', { class: 'kb-comment-list' });
      const input = el('textarea', { class: 'textarea kb-comment-input', rows: '2', 'aria-label': _t('留言'),
        placeholder: meInfo.people ? _t('留言…（@ 提到同事，Ctrl+Enter 送出）') : _t('留言…（Ctrl+Enter 送出）') });
      TT.richInput(input, { people: meInfo.people });
      const send = el('button', { class: 'btn btn-sm btn-primary', type: 'button', html: svg('message') + TT.esc(_t('送出')) });
      const attach = el('button', { class: 'btn btn-sm kb-comment-attach', type: 'button', title: _t('附加圖片或檔案（也可以貼上或拖曳）'), 'aria-label': _t('附加檔案'), html: svg('paperclip') });
      const pendingBox = el('div', { class: 'kb-comment-pending' });
      let pending = [];
      const paintPending = () => {
        pendingBox.replaceChildren(...(pending.length ? [thumbs(pending, { size: 'sm', onRemove: dropPending })] : []));
        send.disabled = pending.some(x => x.uploading);
      };
      async function dropPending(im) {
        pending = pending.filter(x => x !== im);
        paintPending();
        if (im.id) api(`/api/tasks/${task.id}/images/${im.id}`, { method: 'DELETE' }).catch(() => {});
      }
      const addCommentImages = async files => {
        if (isHist()) return;
        for (const f of files) {
          const item = { ...localItem(f), file: null, uploading: true };
          pending.push(item);
          paintPending();
          try { Object.assign(item, await uploadFile(task.id, f, 'comment'), { uploading: false }); }
          catch (e) { toast(e.message, true); pending = pending.filter(x => x !== item); }
          paintPending();
        }
      };
      attach.addEventListener('click', () => pickFiles(addCommentImages));

      const ORDER_KEY = 'tt-comment-order';
      let newestFirst = TT.store.get(ORDER_KEY) === 'desc';
      const orderBtn = el('button', { class: 'btn btn-sm btn-ghost kb-comment-order', type: 'button' });
      const paintOrder = () => {
        orderBtn.innerHTML = svg('clock') + TT.esc(newestFirst ? _t('最新在上') : _t('最舊在上'));
        orderBtn.title = newestFirst ? _t('目前依留言時間遞減（新→舊），點一下改為遞增') : _t('目前依留言時間遞增（舊→新），點一下改為遞減');
      };
      paintOrder();
      orderBtn.addEventListener('click', () => { newestFirst = !newestFirst; TT.store.set(ORDER_KEY, newestFirst ? 'desc' : 'asc'); paintOrder(); paintCmts(); });

      let threadsList = [], allThreads = [], loaded = false;
      let fetchedAt = Date.now();
      let replyTo = null, replyEl = null;  // { root, mention } and its box
      let editing = null, editEl = null;   // comment id being edited inline, its box
      let lastSig = null;

      // ---- 子任務: what the tree shows
      let filter = 'all';                  // all | open | late | mine
      let foldClosed = TT.store.get('kb-fold-closed', true) !== false;   // 已完成的主項收合
      const opened = new Set();            // folded 主項 opened one by one
      let expanded = null;                 // subtasks whose lower level shows (first paint: the 主項)
      let openId = null;                   // the row whose fields are open
      let renaming = null;                 // the row whose title is being renamed
      let adding = false;                  // the「＋ 新增子任務」box shows
      let prompt = null;                   // { cid, entry }: the note asked for after ■ 停止
      const drafts = new Map();            // text typed in the tree, kept across repaints (comment, lower item, rename …)
      const sending = new Set();           // comments on their way (data-k): a line painted again meanwhile cannot send it twice
      let focusNext = null;                // data-k to focus after the next paint
      let pendingPaint = false;            // a repaint waits until the person leaves the box they type in

      const sigOf = c => (c ? JSON.stringify([c.comments, c.subtasks || null]) : null);
      const typing = () => { const a = document.activeElement; return !!a && subsBox.contains(a) && (a.isContentEditable || a.matches('textarea, input:not([type=checkbox]):not([type=radio])')); };
      /** something is being typed (a reply, an edit, a comment or field in the tree): a reload from elsewhere would lose it */
      const busyTyping = () => !!(replyEl?.isConnected || editEl?.isConnected || prompt || renaming != null || typing()
        || [...drafts.values()].some(v => String(v ?? '').trim()) || cmtList.contains(document.activeElement));
      /** Comments and the board together (the board's answer must not fetch the comments a second time). */
      const reloadAll = async () => { await Promise.all([loadComments(true), load(true).catch(() => {})]); lastSig = sigOf(find(task.id)); };
      const subPut = async (c, body) => {
        try { await api(`/api/tasks/${task.id}/comments/${c.id}/task`, { method: 'PUT', body }); }
        catch (e) { toast(e.message, true); }
        await reloadAll();
      };

      // after a subtask save: the rows (150 ms), the card for its status and dates, the board (1 s)
      let soonT = null, boardT = null;
      function boardSoon() {
        clearTimeout(boardT);
        boardT = setTimeout(() => load(true).then(() => { lastSig = sigOf(find(task.id)); }).catch(() => {}), 1000);
      }
      function soon() {
        clearTimeout(soonT);
        soonT = setTimeout(() => { loadComments(); refreshCard(); }, 150);
        boardSoon();
      }
      async function refreshCard() {
        try {
          const fresh = await api(`/api/tasks/${task.id}`);
          remember([fresh]);
          const i = tasks.findIndex(x => x.id === fresh.id);
          if (i >= 0) tasks[i] = fresh;
          lastSig = sigOf(fresh);
          applyFresh(fresh);
        } catch { /* the board's reload brings it */ }
      }
      /** after adding, ordering, deleting or the timer: the rows and the card now, the board in a moment */
      async function refreshNow(force = true) { await Promise.all([loadComments(force), refreshCard()]); boardSoon(); }
      const subSv = subtaskSaver(task.id, { after: (c, ok) => (ok ? soon() : paintSubs(true)), onState: () => paintStatus(), row: id => byId(id) });
      const kit = {
        saver: subSv, people: !!meInfo.people, drafts,
        kids: id => kidsOf(id),
        above: c => { const out = [task.status]; for (let x = byId(c.task_parent_id), n = 0; x && n < 50; x = byId(x.task_parent_id), n++) out.push(x.task?.status); return out; },
        get fetchedAt() { return fetchedAt; },
        prompt: () => prompt,
        setPrompt: v => { prompt = v; },
        reload: (force = true) => refreshNow(force),
        repaint: () => paintSubs(true),
      };

      const renderBody = text => TT.richText(text, [t.owner, ...(t.assignees || []), ...(t.mentions || [])], { cls: 'kb-comment-body' });
      /** 刪除: a subtask asks with what goes with it (the word typed when items below it go too), a comment asks too
       *  (askDeleteComment). Declined: the focus back on ⋯ / 🗑. Deleted: the next item at its level has the focus;
       *  a comment's box gets it (the subtask's own comment box, or the card's in 留言). */
      async function removeThread(c, isRoot = true) {
        const from = document.activeElement;
        const ok = c.task ? await askDeleteSub(c, { below: id => belowItems(id), titleOf: x => subSv.view(x, 'title') || x.task.title })
          : await askDeleteComment(isRoot ? c.replies?.length : 0);
        if (!ok) { refocus(from, subsBox.closest('.modal')); return; }
        const next = c.task ? afterDelete(c, kidsOf) : null;
        try {
          await api(`/api/tasks/${task.id}/comments/${c.id}`, { method: 'DELETE' });
          if (openId === c.id) openId = null;
          const ofSub = !c.task && !!byId(c.parent_id)?.task;
          if (c.task) focusNext = next != null ? `title:${next}` : 'addtop';
          else if (ofSub) focusNext = `cmt:${c.parent_id}`;
          await reloadAll();
          if (c.task) {
            if (!subsBox.contains(document.activeElement)) (subsBox.querySelector('.kb-ed-ttitle') || subsBox.querySelector('button'))?.focus({ preventScroll: true });
            if (subsBox.contains(document.activeElement)) document.activeElement.scrollIntoView({ block: 'nearest' });
          } else if (!ofSub && (!document.activeElement || document.activeElement === document.body)) input.focus();
        } catch (e) { toast(e.message, true); refocus(from, subsBox.closest('.modal')); }
      }
      const delBtn = (c, isRoot) => {
        if (!c.can_delete) return null;
        const x = el('button', { class: 'kb-comment-del', type: 'button', title: isRoot && c.replies?.length ? _t('刪除留言（連同回覆）') : _t('刪除留言'), 'aria-label': _t('刪除留言'), html: svg('trash') });
        x.addEventListener('click', () => removeThread(c, isRoot));
        return x;
      };
      const linkBtn = (label, icon, fn, title) => {
        const b = el('button', { class: 'kb-link-btn', type: 'button', title: title || label, html: svg(icon) + `<span>${TT.esc(label)}</span>` });
        b.addEventListener('click', fn);
        return b;
      };

      function editBox(c) {
        const box = el('textarea', { class: 'textarea kb-reply-input', rows: '3', 'aria-label': _t('修改留言') });
        box.value = c.body || '';
        box.orig = c.body || '';
        TT.richInput(box, { people: meInfo.people });
        editEl = box;
        const ok = el('button', { class: 'btn btn-sm btn-primary', type: 'button', text: _t('儲存') });
        const cancel = el('button', { class: 'btn btn-sm btn-ghost', type: 'button', text: _t('取消') });
        cancel.addEventListener('click', () => { editing = null; editEl = null; paint(); });
        ok.addEventListener('click', async () => {
          ok.disabled = true;
          try { await api(`/api/tasks/${task.id}/comments/${c.id}`, { method: 'PUT', body: { body: box.value, if_match: { body: c.body || '' } } }); editing = null; editEl = null; await reloadAll(); }
          catch (e) { toast(e.status === 409 ? _t('這則留言剛被別人修改，請重新開啟後再改') : e.message, true); ok.disabled = false; }
        });
        box.addEventListener('keydown', e => {
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); e.stopPropagation(); ok.click(); }
          if (e.key === 'Escape' && !ime(e)) { e.preventDefault(); e.stopPropagation(); cancel.click(); }
        });
        setTimeout(() => box.focus(), 0);
        return el('div', { class: 'kb-reply-new' }, box, el('div', { class: 'kb-comment-btns' }, ok, cancel));
      }

      function replyBox(root) {
        const box = el('textarea', { class: 'textarea kb-reply-input', rows: '2', 'aria-label': _t('回覆'), placeholder: _t("回覆 {0}…（Ctrl+Enter 送出，Esc 取消）", TT.nameOf(root.author)) });
        TT.richInput(box, { people: meInfo.people });
        if (replyTo.mention) box.value = `@${replyTo.mention} `;
        replyEl = box;
        const go = el('button', { class: 'btn btn-sm btn-primary', type: 'button', text: _t('回覆') });
        const cancel = el('button', { class: 'btn btn-sm btn-ghost', type: 'button', text: _t('取消') });
        cancel.addEventListener('click', () => { replyTo = null; replyEl = null; paint(); });
        go.addEventListener('click', async () => {
          if (!box.value.trim()) return;
          go.disabled = true;
          try { await api(`/api/tasks/${task.id}/comments`, { method: 'POST', body: { body: box.value, parent_id: root.id } }); replyTo = null; replyEl = null; await reloadAll(); }
          catch (e) { toast(e.message, true); go.disabled = false; }
        });
        box.addEventListener('keydown', e => {
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); e.stopPropagation(); go.click(); }
          if (e.key === 'Escape' && !ime(e)) { e.preventDefault(); e.stopPropagation(); cancel.click(); }
        });
        setTimeout(() => { box.focus(); box.setSelectionRange?.(box.value.length, box.value.length); }, 0);
        return el('div', { class: 'kb-reply-new' }, box, el('div', { class: 'kb-comment-btns' }, go, cancel));
      }

      /** A card comment (the 留言 tab) with its replies: 回覆, 編輯 (own), 設為子任務 (card editors), 刪除. */
      function commentNode(c, root) {
        const isRoot = !root;
        const actions = el('span', { class: 'kb-comment-actions' },
          !isHist() ? linkBtn(_t('回覆'), 'message', () => { replyTo = { root: (root || c).id, mention: isRoot ? null : c.author?.username }; paint(); }) : null,
          c.can_edit_body ? linkBtn(_t('編輯'), 'edit', () => { editing = c.id; paint(); }) : null,
          isRoot && c.can_make_task && !c.task_parent_id
            ? linkBtn(_t('設為子任務'), 'check', () => subPut(c, { is_task: true }).then(() => toast(_t('已設為子任務（在「內容」分頁）'))), _t('把這則留言變成這張卡片的子任務（可設定狀態、負責人、日期與工時）')) : null,
          delBtn(c, isRoot));
        return el('div', { class: 'kb-comment' + (isRoot ? '' : ' is-reply'), dataset: { cid: c.id } }, TT.avatar(c.author, isRoot ? 28 : 22),
          el('div', { class: 'kb-comment-main' },
            el('div', { class: 'kb-comment-head' }, el('strong', { text: TT.nameOf(c.author) }), el('small', { text: TT.utcLocalShort(c.created_at) }), actions),
            editing === c.id ? editBox(c) : c.body ? renderBody(c.body) : null,
            c.edited_at && editing !== c.id ? el('small', { class: 'kb-edited', text: _t('（已編輯）') }) : null,
            c.images?.length ? thumbs(c.images, { size: 'sm' }) : null,
            isRoot && c.replies.length ? el('div', { class: 'kb-replies' }, c.replies.map(r => commentNode(r, c))) : null,
            isRoot && replyTo?.root === c.id ? replyBox(c) : null));
      }

      // ================================================================ 子任務 (right column)
      const subs = () => allThreads.filter(c => c.task);
      const byId = id => allThreads.find(c => c.id === id);
      const byOrder = (a, b) => (a.task.sort_order ?? a.id) - (b.task.sort_order ?? b.id) || a.id - b.id;
      const kidsOf = pid => subs().filter(c => (c.task_parent_id || null) === pid).sort(byOrder);
      let paths = new Map();
      /** a subtask's outline number in this card (A1, A1-1, A1-1.1 …; nothing when the card shows no prefix) */
      const subCode = id => TT.wbs.label(TT.wbs.styleOf(t), paths.get(id)) || '';
      const nameOf = c => subCode(c.id) || c.task.title;
      const below = id => { let n = 0; const walk = p => kidsOf(p).forEach(k => { n++; walk(k.id); }); walk(id); return n; };
      const belowItems = id => kidsOf(id).flatMap(k => [k, ...belowItems(k.id)]);
      /** The subtasks from the top level down to id (the task window opens on that path). */
      const chainTo = id => { const chain = []; for (let x = byId(id), k = 0; x && k < 50; x = byId(x.task_parent_id), k++) chain.unshift(x.id); return chain; };
      const isLate = c => timing({ status: c.task.status, due_at: c.task.due_at }).due === 'overdue';
      /** the overdue items counted (an item late only because a lower one is late is not counted again) */
      const lateItems = () => {
        const late = subs().filter(isLate), ids = new Set(late.map(c => c.id));
        const lateBelow = id => kidsOf(id).some(k => ids.has(k.id) || lateBelow(k.id));
        return late.filter(c => !lateBelow(c.id));
      };
      const isMine = c => !!meInfo.people && !!c.task.assignee?.username && c.task.assignee.username.toLowerCase() === (meInfo.user?.username || '').toLowerCase();
      const FILTERS = () => [['all', _t('全部'), () => true], ['open', _t('未完成'), c => !CLOSED.has(c.task.status)], ['late', _t('逾期'), isLate],
        ...(meInfo.people ? [['mine', _t('我負責'), isMine]] : [])];
      const canAddTop = () => !isHist() && t.can_edit !== false;
      /** reorder the subtasks under pid: card editors at the top level; below, also whoever may edit the parent */
      const canOrder = pid => !isHist() && (t.can_edit !== false || (pid != null && !!byId(pid)?.task?.can_edit));
      const folds = (c, depth) => filter === 'all' && foldClosed && depth === 0 && CLOSED.has(c.task.status) && !opened.has(c.id);
      const withKids = () => subs().filter(c => kidsOf(c.id).length);
      const allOpen = () => withKids().every(c => expanded.has(c.id) && !folds(c, c.task_parent_id ? 1 : 0));
      const openInWindow = c => requestClose(() => openNavigator(find(task.id) || task, chainTo(c.id)));

      /** 轉成卡片: afterwards this card's tree follows and the new card opens in the editor */
      const converter = {
        cardId: task.id, titleOf: x => subSv.view(x, 'title') || x.task.title, flush: () => subSv.flush(),
        below: id => { const out = []; const walk = p => kidsOf(p).forEach(k => { out.push(k); walk(k.id); }); walk(id); return out; },
        async done(id, title) {
          openId = null;
          await reloadAll();
          toast(_t('已轉成卡片 #{0}：{1}', id, title));
          requestClose(() => openTask(id));
        },
      };
      /** 移到其他主項…: the picker's view of this card; after the move the row stays open where it went */
      const mover = {
        cardId: task.id, kids: pid => kidsOf(pid), codeOf: x => subCode(x.id), titleOf: x => subSv.view(x, 'title') || x.task.title,
        dates: x => [subSv.view(x, 'start_at'), subSv.view(x, 'due_at')], status: x => subSv.view(x, 'status'), canTo: pid => canOrder(pid),
        async done(res, pid) {
          for (const id of (res.path || []).slice(0, -1)) { expanded.add(id); opened.add(id); }
          openId = res.path?.at(-1) ?? openId;
          focusNext = `more:${openId}`;
          await refreshNow();
          subsBox.querySelector(`.kb-ed-trow[data-id="${openId}"]`)?.scrollIntoView({ block: 'nearest' });
          const c = byId(openId), code = c ? subCode(c.id) : '';
          const where = pid == null ? _t('最上層') : (byId(pid) ? subCode(pid) || byId(pid).task.title : '');
          toast(code ? _t('已移到 {0}，現在是 {1}', where, code) : _t('已移到 {0}', where));
        },
      };

      async function saveOrder(ids, parent, focusId) {
        try { await api(`/api/tasks/${task.id}/subtasks/order`, { method: 'POST', body: { ids, parent } }); }
        catch (e) { toast(e.message, true); }
        focusNext = `title:${focusId}`;
        await refreshNow();
      }
      /** Alt+↑ / Alt+↓: one place up or down among its siblings (every level) */
      function move(c, d) {
        const pid = c.task_parent_id || null;
        if (!canOrder(pid)) return;
        const ids = kidsOf(pid).map(x => x.id), i = ids.indexOf(c.id), j = i + d;
        if (i < 0 || j < 0 || j >= ids.length) return;
        [ids[i], ids[j]] = [ids[j], ids[i]];
        saveOrder(ids, pid, c.id);
      }
      async function addSub(title, parent = null) {
        const body = parent ? { title, parent } : { title };
        await api(`/api/tasks/${task.id}/subtasks`, { method: 'POST', body });
        if (parent) expanded.add(parent);
      }
      function toggleOpen(c) {
        openId = openId === c.id ? null : c.id;
        renaming = null;
        focusNext = `title:${c.id}`;
        paintSubs(true);
      }

      // the heading: "子任務  N 主項・M 項 … 全部展開 ＋ 新增子任務"
      function head() {
        const live = subs().filter(c => c.task.status !== 'canceled'), mains = kidsOf(null).filter(c => c.task.status !== 'canceled');
        const exp = subs().length && withKids().length ? el('button', { class: 'btn btn-sm kb-ed-sbtn', type: 'button', dataset: { k: 'expand' }, text: allOpen() ? _t('全部收合') : _t('全部展開') }) : null;
        exp?.addEventListener('click', () => {
          if (allOpen()) { expanded.clear(); opened.clear(); }
          else { withKids().forEach(c => expanded.add(c.id)); kidsOf(null).forEach(c => opened.add(c.id)); }
          paintSubs(true);
        });
        const add = canAddTop() ? el('button', { class: 'btn btn-sm btn-primary kb-ed-addsub', type: 'button', dataset: { k: 'addtop' }, 'aria-expanded': String(adding), text: _t('＋ 新增子任務') }) : null;
        add?.addEventListener('click', () => { adding = !adding; focusNext = adding ? 'newtop' : 'addtop'; paintSubs(true); });
        return el('div', { class: 'kb-ed-subhead' }, el('h2', { class: 'kb-ed-subh', text: _t('子任務') }),
          subs().length ? el('span', { class: 'kb-ed-subn', text: _t('{0} 主項・{1} 項', mains.length, live.length) }) : null,
          el('span', { class: 'spacer' }), exp, add);
      }
      function newTopBox() {
        if (!adding || !canAddTop()) return null;
        const k = 'newtop';
        const inp = el('input', { class: 'input input-sm kb-ed-newsub', maxlength: '200', placeholder: _t('新增子任務名稱，按 Enter（Esc 取消）'), 'aria-label': _t('新增子任務'), dataset: { k }, value: drafts.get(k) || '' });
        inp.addEventListener('input', () => drafts.set(k, inp.value));
        inp.addEventListener('keydown', async e => {
          if (e.key === 'Escape' && !ime(e)) { e.preventDefault(); e.stopPropagation(); drafts.delete(k); adding = false; focusNext = 'addtop'; paintSubs(true); return; }
          if (e.key !== 'Enter' || ime(e) || !inp.value.trim()) return;
          e.preventDefault(); e.stopPropagation(); inp.disabled = true;
          try { await addSub(inp.value.trim()); drafts.delete(k); focusNext = k; await refreshNow(); }
          catch (err) { toast(err.message, true); inp.disabled = false; inp.focus(); }
        });
        return inp;
      }

      // four tiles: 完成, 逾期 (a filter), 工時, 期間
      function tiles() {
        const all = subs(), live = all.filter(c => c.task.status !== 'canceled'), mains = kidsOf(null).filter(c => c.task.status !== 'canceled');
        const done = live.filter(c => c.task.status === 'complete').length;
        const pct = live.length ? Math.round(done / live.length * 100) : 0;
        const late = lateItems().sort((a, b) => (a.task.due_at < b.task.due_at ? -1 : 1));
        const est = all.reduce((a, c) => a + (c.task.estimate_minutes || 0), 0);
        const spent = all.reduce((a, c) => a + (c.task.spent_minutes || 0), 0);
        const starts = all.map(c => c.task.start_at).filter(Boolean).sort(), dues = all.map(c => c.task.due_at).filter(Boolean).sort();
        const lastDue = dues[dues.length - 1];
        const left = lastDue ? dayDiff(parse(lastDue).date, now()) : null;
        const tile = (label, value, sub, cls = '') => el('div', { class: 'kb-ed-tile' + (cls ? ' ' + cls : '') },
          el('div', { class: 'kb-ed-tile-l', text: label }), value, el('div', { class: 'kb-ed-tile-s', text: sub }));
        const lateBtn = el('button', { class: 'kb-ed-tile is-btn' + (late.length ? ' is-late' : ''), type: 'button', 'aria-pressed': String(filter === 'late'), dataset: { k: 'tile-late' },
          title: filter === 'late' ? _t('顯示全部子任務') : _t('只看逾期的子任務') },
          el('div', { class: 'kb-ed-tile-l', text: _t('逾期') }), el('div', { class: 'kb-ed-tile-v', text: _t('{0} 項', late.length) }),
          el('div', { class: 'kb-ed-tile-s', text: late.length ? _t('最久 {0} 天（{1}）', dayDiff(now(), parse(late[0].task.due_at).date), nameOf(late[0])) : _t('沒有逾期') }));
        lateBtn.addEventListener('click', () => { filter = filter === 'late' ? 'all' : 'late'; paintSubs(true); });
        return el('div', { class: 'kb-ed-tiles' },
          tile(_t('完成'), el('div', { class: 'kb-ed-tile-v' }, el('span', { text: String(done) }), el('small', { text: ` / ${live.length}${DOT}${pct}%` })),
            _t('主項 {0} / {1}', mains.filter(c => c.task.status === 'complete').length, mains.length)),
          lateBtn,
          tile(_t('工時'), el('div', { class: 'kb-ed-tile-v' }, el('span', { text: fmtMin(spent) }), est ? el('small', { text: ` / ${fmtMin(est)}` }) : null), _t('含所有下層')),
          tile(_t('期間'), el('div', { class: 'kb-ed-tile-v is-dates', text: starts.length || dues.length ? `${starts.length ? fmt(starts[0]) : '—'} → ${lastDue ? fmt(lastDue) : '—'}` : '—' }),
            left == null ? _t('未設定') : left > 0 ? _t('還有 {0} 天', left) : left === 0 ? _t('今天到期') : _t('已過 {0} 天', -left)));
      }
      // the status bar: one segment per status, the canceled ones counted next to it
      function statusBar() {
        const all = subs();
        const order = ['complete', 'ongoing', 'pending', 'onhold', 'new', 'canceled'];
        const segs = order.map(k => [STATUS[k], all.filter(c => (c.task.status || 'new') === k).length]).filter(([, n]) => n);
        const said = segs.map(([s, n]) => `${stName(s)} ${n}`).join(SEP);
        const canceled = all.filter(c => c.task.status === 'canceled').length;
        return el('div', { class: 'kb-ed-stbar' },
          el('div', { class: 'kb-ed-stbar-bar', role: 'img', 'aria-label': said, title: said },
            segs.map(([s, n]) => el('span', { class: 'kb-ed-stbar-seg' + (s.key === 'canceled' ? ' is-canceled' : ''), style: { flex: String(n), '--c': s.color }, title: `${stName(s)} ${n}` }))),
          canceled ? el('span', { class: 'kb-ed-stbar-n', text: _t('{0} 項取消', canceled) }) : null);
      }
      function filters() {
        if (filter === 'mine' && !meInfo.people) filter = 'all';
        const chips = FILTERS().map(([k, name, test]) => {
          const b = el('button', { class: 'kb-ed-fchip' + (k === 'late' ? ' is-late' : ''), type: 'button', 'aria-pressed': String(filter === k), dataset: { k: `f-${k}` } },
            el('span', { text: name }), el('span', { class: 'kb-ed-fchip-n', text: String(k === 'late' ? lateItems().length : subs().filter(test).length) }));
          b.addEventListener('click', () => { filter = k; paintSubs(true); });
          return b;
        });
        const fold = el('input', { type: 'checkbox', checked: foldClosed, dataset: { k: 'fold' } });
        fold.addEventListener('change', () => { foldClosed = fold.checked; opened.clear(); TT.store.set('kb-fold-closed', foldClosed); paintSubs(true); });
        return el('div', { class: 'kb-ed-filters', role: 'group', 'aria-label': _t('篩選子任務') }, ...chips, el('span', { class: 'spacer' }),
          el('label', { class: 'kb-ed-fold', title: _t('完成或取消的主項只顯示一行，下層收起來（點 ▸ 單獨展開）') }, fold, el('span', { text: _t('已完成的主項收合') })));
      }

      // one row: grip, ▸, number, status, title, overdue, who, due, done / total; ⋯ when open
      let drag = null;
      function treeRow(c, depth, { has, exp, folded }) {
        const s = c.task, stKey = subSv.view(c, 'status') || 'new', st = STATUS[stKey] || STATUS.new, open = openId === c.id;
        const due = subSv.view(c, 'due_at'), tm = timing({ status: stKey, due_at: due });
        const code = subCode(c.id), title = subSv.view(c, 'title') || s.title;
        const pid = c.task_parent_id || null;
        const live = kidsOf(c.id).filter(k => k.task.status !== 'canceled');
        const row = el('div', { class: `kb-ed-trow${open ? ' is-open' : ''}${CLOSED.has(stKey) ? ' is-closed' : ''}${depth ? '' : ' is-main'}`, style: { '--d': depth }, dataset: { id: c.id } });
        const canDrag = canOrder(pid) && filter === 'all';
        const chev = has ? el('button', { class: 'kb-ed-tchev', type: 'button', 'aria-expanded': String(exp), dataset: { k: `chev:${c.id}` },
          'aria-label': exp ? _t('收合 {0}', code || s.title) : _t('展開 {0}', code || s.title), text: exp ? '▾' : '▸' }) : el('span', { class: 'kb-ed-tchev', 'aria-hidden': 'true' });
        if (has) chev.addEventListener('click', () => {
          if (folded) { opened.add(c.id); expanded.add(c.id); }
          else if (filter === 'all') expanded.has(c.id) ? expanded.delete(c.id) : expanded.add(c.id);
          paintSubs(true);
        });
        let titleEl;
        if (renaming === c.id) titleEl = renameBox(c);
        else {
          const rename = open && s.can_edit && !isHist();
          titleEl = el('button', { class: 'kb-ed-ttitle', type: 'button', 'aria-expanded': String(open), dataset: { k: `title:${c.id}` },
            title: rename ? _t('點一下改名（Esc 收起）') : open ? _t('收起') : canDrag ? _t('點一下展開編輯；Alt+↑/↓ 調整順序') : _t('點一下展開編輯'), text: title });
          titleEl.addEventListener('click', () => { if (rename) { renaming = c.id; focusNext = `ren:${c.id}`; paintSubs(true); } else toggleOpen(c); });
        }
        const more = open ? menuButton(el('button', { class: 'kb-ed-tmore', type: 'button', 'aria-label': _t('更多：{0}', code || s.title), title: _t('更多'), text: '⋯', dataset: { k: `more:${c.id}` } }), () => [
          { text: _t('在任務視窗開啟 →'), run: () => openInWindow(c) },
          c.can_make_task && !isHist() ? { text: _t('轉成卡片'), run: () => toCard(c, converter) } : null,
          canMoveSub(c, mover) ? { text: _t('移到其他主項…'), run: () => movePicker(more, c, mover) } : null,
          !pid && c.can_make_task && !kidsOf(c.id).length && !isHist()
            ? { text: _t('改回一般留言'), run: () => { if (confirm(_t("把「{0}」改回一般留言？（工時記錄會保留）", s.title))) { openId = null; subPut(c, { is_task: false }).then(() => toast(_t('已改回一般留言（在「留言」分頁）'))); } } } : null,
          c.can_delete && !isHist() ? { text: _t('刪除'), danger: true, run: () => removeThread(c) } : null,
        ], _t('更多')) : null;
        const who = subSv.view(c, 'assignee');
        let av = null;
        if (meInfo.people) { av = who ? TT.avatar(who, 20) : el('span', { class: 'kb-ed-tnobody', 'aria-hidden': 'true' }); av.classList.add('kb-ed-rowmeta'); }
        row.append(...[
          canDrag ? el('span', { class: 'kb-ed-tgrip', 'aria-hidden': 'true', title: _t('拖曳調整順序（或 Alt+↑/↓）'), html: svg('grip') }) : null,
          chev,
          el('span', { class: 'kb-ed-tcode', text: code }),
          el('span', { class: 'kb-ed-tst', style: { '--c': st.color }, text: TT_LANG === 'en' ? st.label : st.zh }),
          titleEl,
          s.priority === 'high' ? el('span', { class: 'kb-ed-tflag', title: _t('高優先'), html: svg('flag') }) : null,
          due && s.remind != null && !CLOSED.has(stKey) ? el('span', { class: 'kb-ed-tbell kb-ed-rowmeta', title: _t("提醒：{0}", fmtMoment(remindMoment({ ...s, due_at: due }))), html: svg('bell') }) : null,
          folded && has ? el('span', { class: 'kb-ed-tplus', title: _t('已結案，下層收合'), text: `+${below(c.id)}` }) : null,
          tm.due === 'overdue' ? el('span', { class: 'kb-ed-tlate', text: tm.dueText }) : null,
          av,
          el('span', { class: `kb-ed-tdue kb-ed-rowmeta due-${tm.due || ''}`, text: due ? fmt(due) : '' }),
          el('span', { class: 'kb-ed-tprog kb-ed-rowmeta', text: has ? `${live.filter(k => k.task.status === 'complete').length}/${live.length}` : '' }),
          more].filter(Boolean));
        row.addEventListener('click', e => { if (!e.target.closest('button, input, a, textarea, select, .rt')) toggleOpen(c); });
        row.addEventListener('keydown', e => {
          if (!e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') || e.target.matches('input, textarea, select')) return;
          e.preventDefault(); e.stopPropagation();
          move(c, e.key === 'ArrowUp' ? -1 : 1);
        });
        if (canDrag) {
          row.draggable = true;
          row.dataset.drop = _t('放在這裡');
          row.addEventListener('dragstart', e => {
            if (e.target !== row) return;
            drag = { id: c.id, pid };
            e.dataTransfer.effectAllowed = 'move';
            TT.dragGhost(e, s.title, _t('拖到要放的位置'), st.color);
            e.dataTransfer.setData('application/x-tool-table-subtask', String(c.id));
            requestAnimationFrame(() => row.classList.add('dragging'));
          });
          row.addEventListener('dragend', () => { drag = null; row.classList.remove('dragging'); subsBox.querySelectorAll('.drop-before,.drop-after').forEach(x => x.classList.remove('drop-before', 'drop-after')); });
        }
        row.addEventListener('dragover', e => {
          if (!drag || drag.id === c.id || drag.pid !== pid) return;
          e.preventDefault(); e.stopPropagation();
          const r = row.getBoundingClientRect(), after = e.clientY > r.top + r.height / 2;
          subsBox.querySelectorAll('.drop-before,.drop-after').forEach(x => x.classList.remove('drop-before', 'drop-after'));
          row.classList.add(after ? 'drop-after' : 'drop-before');
        });
        row.addEventListener('drop', e => {
          if (!drag || drag.id === c.id || drag.pid !== pid) return;
          e.preventDefault(); e.stopPropagation();
          const after = row.classList.contains('drop-after'), id = drag.id;
          const ids = kidsOf(pid).map(x => x.id).filter(x => x !== id);
          ids.splice(ids.indexOf(c.id) + (after ? 1 : 0), 0, id);
          drag = null;
          saveOrder(ids, pid, id);
        });
        return row;
      }
      /** the open row's title as a box: Enter or leaving saves, Esc puts it back */
      function renameBox(c) {
        const k = `ren:${c.id}`, s = c.task;
        const inp = el('input', { class: 'input input-sm kb-ed-tren', maxlength: '200', 'aria-label': _t('子任務名稱'), dataset: { k }, value: drafts.get(k) ?? (subSv.view(c, 'title') || s.title) });
        let done = false;
        /** left (blur): saved at once (closing waits for it), painted a moment later, the focus stays where it went */
        const end = (save, left = false) => {
          if (done) return;
          done = true;
          const v = inp.value.trim();
          drafts.delete(k); renaming = null;
          if (save && !v) toast(_t('名稱不能空白，已改回原本的名稱'), true);
          else if (save && v !== (subSv.view(c, 'title') || s.title)) subSv.put(c, { title: v });
          if (left) { afterPress(() => paintSubs()); return; }
          focusNext = `title:${c.id}`;
          paintSubs(true);
        };
        inp.addEventListener('input', () => drafts.set(k, inp.value));
        inp.addEventListener('keydown', e => {
          if (e.key === 'Enter' && !ime(e)) { e.preventDefault(); e.stopPropagation(); end(true); }
          else if (e.key === 'Escape' && !ime(e)) { e.preventDefault(); e.stopPropagation(); end(false); }
        });
        inp.addEventListener('blur', () => end(true, true));
        return inp;
      }
      /** a subtask's own comments in its open row: who, text, time, 編輯 / 刪除 */
      function rowComment(r) {
        if (editing === r.id) return el('div', { class: 'kb-ed-tcmt is-edit' }, editBox(r));
        return el('div', { class: 'kb-ed-tcmt' },
          meInfo.people ? TT.avatar(r.author, 20) : null,
          el('div', { class: 'kb-ed-tcmt-main' },
            el('div', { class: 'kb-ed-tcmt-head' },
              meInfo.people ? el('strong', { text: TT.nameOf(r.author) }) : null,
              el('small', { text: TT.utcLocalShort(r.created_at) + (r.edited_at ? _t('（已編輯）') : '') }),
              el('span', { class: 'spacer' }),
              r.can_edit_body && !isHist() ? linkBtn(_t('編輯'), 'edit', () => { editing = r.id; paint(); }) : null,
              isHist() ? null : delBtn(r, false)),
            r.body ? renderBody(r.body) : null,
            r.images?.length ? thumbs(r.images, { size: 'sm' }) : null));
      }
      /** one line: Enter sends (not while the IME is composing), Shift+Enter starts a new line */
      function commentLine(c) {
        const k = `cmt:${c.id}`;
        const ta = el('textarea', { class: 'input kb-ed-tcin', rows: '1', 'aria-label': _t('留言給 {0}', nameOf(c)),
          placeholder: meInfo.people ? _t('留言，按 Enter 送出（@ 提到同事）') : _t('留言，按 Enter 送出') });
        ta.value = drafts.get(k) || '';
        TT.richInput(ta, { people: meInfo.people });
        ta.addEventListener('input', () => { if (ta.value.trim()) drafts.set(k, ta.value); else drafts.delete(k); });
        ta.addEventListener('keydown', async e => {
          // Esc (the editor keeps it from reaching the column): the row closes like from its other boxes, the text stays
          if (e.key === 'Escape' && !ime(e)) { e.preventDefault(); e.stopPropagation(); closeRow(); return; }
          if (e.key !== 'Enter' || e.shiftKey || ime(e)) return;
          e.preventDefault(); e.stopPropagation();
          const body = ta.value.trim();
          if (!body || sending.has(k)) return;
          sending.add(k);
          let sent = false;
          try {
            await api(`/api/tasks/${task.id}/comments`, { method: 'POST', body: { body, parent_id: c.id } });
            sent = true;
          } catch (err) { toast(err.message, true); }
          sending.delete(k);
          if (!sent) return;
          drafts.delete(k);
          ta.value = '';
          // the line on screen now: a repaint while the comment was on its way replaced this one
          const live = subsBox.querySelector(`[data-k="${CSS.escape(k)}"] textarea`);
          if (live) live.value = '';
          // the row closed or another box typed in meanwhile: the focus stays there
          if (live && (!typing() || live.parentNode.contains(document.activeElement))) focusNext = k;
          await refreshNow();
        });
        return el('div', { class: 'kb-ed-tcbox', dataset: { k } }, ta);
      }
      function addBelowBox(c) {
        const k = `add:${c.id}`;
        const inp = el('input', { class: 'input input-sm kb-ed-tadd', maxlength: '200', dataset: { k }, 'aria-label': _t('新增 {0} 的下層子任務', nameOf(c)),
          placeholder: _t('＋ 新增 {0} 的下層子任務，按 Enter', nameOf(c)), value: drafts.get(k) || '' });
        inp.addEventListener('input', () => drafts.set(k, inp.value));
        inp.addEventListener('keydown', async e => {
          if (e.key === 'Escape' && inp.value && !ime(e)) { e.preventDefault(); e.stopPropagation(); inp.value = ''; drafts.delete(k); return; }
          if (e.key !== 'Enter' || ime(e) || !inp.value.trim()) return;
          e.preventDefault(); e.stopPropagation(); inp.disabled = true;
          try { await addSub(inp.value.trim(), c.id); drafts.delete(k); focusNext = k; await refreshNow(); }
          catch (err) { toast(err.message, true); inp.disabled = false; inp.focus(); }
        });
        return inp;
      }
      /** the open row: its fields, its comments, the comment line, ＋ 新增 X 的下層子任務, and where the rest is */
      function rowEditor(c, depth) {
        const s = c.task;
        const go = el('button', { class: 'kb-link-btn kb-ed-tgo', type: 'button', dataset: { k: `go:${c.id}` }, text: _t('在任務視窗開啟 →') });
        go.addEventListener('click', () => openInWindow(c));
        const canAdd = !isHist() && (t.can_edit !== false || s.can_edit);
        return el('div', { class: 'kb-ed-tedit', style: { '--d': depth }, role: 'group', 'aria-label': _t('{0} 的內容', nameOf(c)) },
          subFields(t, c, { compact: true, kit }),
          c.replies?.length ? el('div', { class: 'kb-ed-tcmts' }, c.replies.map(rowComment)) : null,
          isHist() ? null : commentLine(c),
          canAdd ? addBelowBox(c) : null,
          el('div', { class: 'kb-ed-tfoot' }, el('span', { class: 'kb-ed-hint', text: _t('說明・附件・排程・提醒在任務視窗') }), el('span', { class: 'spacer' }), go));
      }

      function tree() {
        const rows = [];
        const test = FILTERS().find(f => f[0] === filter)?.[2];
        let show = null;
        if (filter !== 'all') {
          show = new Set();
          subs().filter(test).forEach(c => { for (let x = c, n = 0; x && n < 50; x = byId(x.task_parent_id), n++) show.add(x.id); });
        }
        const walk = (pid, depth) => kidsOf(pid).forEach(c => {
          if (show && !show.has(c.id)) return;
          const has = kidsOf(c.id).length > 0, folded = folds(c, depth);
          const exp = has && !folded && (show ? true : expanded.has(c.id));
          rows.push(treeRow(c, depth, { has, exp, folded }));
          if (openId === c.id) rows.push(rowEditor(c, depth));
          if (exp) walk(c.id, depth + 1);
        });
        walk(null, 0);
        if (!rows.length) {
          rows.push(el('p', { class: 'kb-ed-tempty', text: subs().length ? _t('沒有符合篩選的子任務')
            : canAddTop() ? _t('還沒有子任務：按「＋ 新增子任務」，或在「留言」分頁把留言設為子任務') : _t('沒有子任務') }));
        }
        return el('div', { class: 'kb-ed-tree' }, rows);
      }

      /** Paint the column again. While a box in it is being typed in, wait until it is left (force: now, e.g. after
       *  sending from it); the focus goes back to the element with the same data-k. */
      function paintSubs(force = false) {
        if (!loaded) return;
        if (!force && typing()) { pendingPaint = true; return; }
        pendingPaint = false;
        if (expanded == null) expanded = new Set(kidsOf(null).filter(c => kidsOf(c.id).length).map(c => c.id));
        const a = document.activeElement;
        const key = focusNext || (subsBox.contains(a) ? a.closest('[data-k]')?.dataset.k : null);
        focusNext = null;
        paths = TT.wbs.paths(subs().sort(byOrder), x => x.task_parent_id);
        const any = subs().length > 0;
        subsBox.replaceChildren(...[head(), newTopBox(),
          any ? tiles() : null, any ? statusBar() : null, any ? filters() : null,
          tree(),
          any ? el('p', { class: 'kb-ed-hint', text: _t('點一列展開編輯，點 ▸ 只展開下層。逾期那一格可以直接篩選。') + (canOrder(null) ? (TT_LANG === 'en' ? ' ' : '') + _t('拖曳或 Alt+↑/↓ 調整順序。') : '') }) : null].filter(Boolean));
        if (key) {
          const n = subsBox.querySelector(`[data-k="${CSS.escape(key)}"]`);
          const f = n && (n.matches('button, input, select, textarea') ? n : n.querySelector('textarea, input, select, button'));
          if (f) {
            if (f.tagName === 'TEXTAREA') setTimeout(() => f.isConnected && f.focus(), 0);    // a text box: its editor is put in place first
            else f.focus({ preventScroll: true });
          }
        }
      }
      subsBox.addEventListener('focusout', () => setTimeout(() => { if (pendingPaint && !typing()) paintSubs(); }, 0));
      // Esc in an open row (not taken by a box in it): the row closes first, then the dialog
      function closeRow() {
        const id = openId;
        openId = null; renaming = null; focusNext = `title:${id}`;
        paintSubs(true);
      }
      subsBox.addEventListener('keydown', e => {
        if (e.key !== 'Escape' || ime(e) || e.defaultPrevented || openId == null || TT.popupOpen(e.key)) return;
        if (!e.target.closest('.kb-ed-tedit, .kb-ed-trow.is-open')) return;
        e.preventDefault(); e.stopPropagation();
        closeRow();
      });

      function paintCmts() {
        const cmts = threadsList.filter(c => !c.task);
        if (newestFirst) cmts.reverse();
        cmtList.replaceChildren(...(cmts.length ? cmts.map(c => commentNode(c, null)) : [el('p', { class: 'kb-ed-muted', text: _t('還沒有留言') })]));
        const hist = isHist();
        composer.hidden = hist; pendingBox.hidden = hist;
      }
      function paint(force = true) {
        paintCmts();
        paintSubs(force);
        paintTabs();
      }

      let askedSeq = 0, shownSeq = 0;      // an answer older than the one already shown is dropped
      async function loadComments(force = false) {
        const my = ++askedSeq;
        try {
          const asked = Date.now();
          const list = await api(`/api/tasks/${task.id}/comments`);
          if (my < shownSeq) return;
          shownSeq = my;
          allThreads = list;
          threadsList = allThreads.filter(c => !c.task_parent_id);          // subtasks of subtasks: under their parent
          fetchedAt = Date.now();
          subSv.fresh(asked);
          loaded = true;
          if (openId != null && !byId(openId)?.task) openId = null;
          if (prompt && !byId(prompt.cid)?.task) prompt = null;
          paint(force);
        } catch (e) { if (!loaded) subsBox.replaceChildren(el('p', { class: 'kb-ed-muted', text: e.message })); }   // shown before: kept until the next answer
      }
      send.addEventListener('click', async () => {
        if (!input.value.trim() && !pending.length) return;
        send.disabled = true;
        try {
          await api(`/api/tasks/${task.id}/comments`, { method: 'POST', body: { body: input.value, images: pending.map(x => x.id) } });
          input.value = '';
          pending.forEach(x => x.preview && URL.revokeObjectURL(x.preview));
          pending = [];
          paintPending();
          await reloadAll();
          if (newestFirst) body.scrollTop = 0;
        }
        catch (e) { toast(e.message, true); }
        send.disabled = false;
      });
      input.addEventListener('keydown', e => {
        if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); e.stopPropagation(); send.click(); }
        // Esc: the editor keeps the key from the dialog, so close from here (a typed comment is asked about first)
        else if (e.key === 'Escape' && !ime(e) && TT.topModal() === wrap) { e.preventDefault(); e.stopPropagation(); requestClose(); }
      });
      const composer = el('div', { class: 'kb-comment-new' }, input, el('div', { class: 'kb-comment-btns' }, attach, send));

      cmtBox.append(
        el('div', { class: 'kb-ed-cmthead' }, el('h2', { class: 'kb-ed-h', text: _t('卡片留言') }), el('span', { class: 'spacer' }), orderBtn),
        cmtList, pendingBox, composer,
        el('p', { class: 'kb-ed-hint', text: _t('子任務的留言留在各子任務裡，這裡只放整張卡片的討論。') }));
      subsBox.append(el('p', { class: 'kb-ed-muted', text: _t('載入中…') }));
      loadComments().then(() => { lastSig = sigOf(find(task.id)); });

      return {
        subsBox, cmtBox, addFiles: addCommentImages,
        count: () => (loaded ? threadsList.filter(c => !c.task).length : null),
        reload: reloadAll,
        /** a change made elsewhere (another person, portable sync): fetch the comments again */
        sync(fresh) { const s = sigOf(fresh); if (s !== lastSig && !busyTyping()) { lastSig = s; loadComments(); } },
        hasDraft: () => !!(input.value.trim() || pending.length || (replyEl?.isConnected && replyEl.value.trim() && replyEl.value.trim() !== (replyTo?.mention ? `@${replyTo.mention}` : ''))
          || (editEl?.isConnected && editEl.value !== editEl.orig) || prompt
          || [...drafts.entries()].some(([k, v]) => /^(cmt|add|ren):|^newtop$/.test(k) && String(v ?? '').trim())),
        /** subtask saves for the footer's save status and the close check */
        failed: () => subSv.failed(),
        pending: () => subSv.pending(),
        savedAt: () => subSv.savedAt(),
        retryNet: () => subSv.retryNet(),
        /** commit what is being typed in the tree (a rename, a date or estimate not left yet), then wait for the saves */
        async flush() {
          const a = document.activeElement;
          if (a && subsBox.contains(a) && a.matches('input')) a.blur();
          await subSv.flush();
        },
        focusComposer: () => input.focus(),
        repaint: () => paintSubs(),
        /** a subtask's outline number (A1, A1-1 …), as the tree shows it */
        code: id => subCode(id),
        stop: () => { clearTimeout(soonT); clearTimeout(boardT); },
      };
    }

    // ================================================================ keys, paste / drop, closing
    let closing = false;
    /** Commit what is open (title, description, a field being typed), wait for the saves, then ask if anything
     *  failed or a draft (comment, reply, time form…) would be lost. after(): runs once closed. */
    async function requestClose(after) {
      if (closing || !wrap.isConnected) return;
      closing = true;
      try {
        if (!task) {
          if ((t.title || '').trim() && !(await askBox(_t('這張新卡片還沒建立，關閉後剛才填的內容不會保留。仍要關閉？'), _t('不建立，關閉')))) return;
          close(); after?.(); return;
        }
        if (wrap.contains(document.activeElement) && document.activeElement !== document.body) document.activeElement.blur?.();   // date inputs, tag box: commit on leaving
        if (titleEditing) commitTitle();
        if (descEditing) commitDesc();
        rows.filter(r => r.open).forEach(r => r.close());
        await Promise.all([saver.flush(), threads?.flush()]);
        if (!wrap.isConnected) return;
        if ((saver.failed().length || threads?.failed().length || threads?.hasDraft()) && !(await askBox(_t('有尚未儲存或送出的內容，仍要關閉？'), _t('仍要關閉')))) return;
        close(); after?.();
      } finally { closing = false; }
    }
    function close() {
      threads?.stop();
      wrap.remove();
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('keydown', onTab);
      document.removeEventListener('tt:tasks', onTasks);
      document.querySelectorAll('.kb-menu').forEach(m => m.close?.(false));
      unwatchTitle?.(); unwatchDesc?.(); rows.forEach(r => r.stop());
      clearTimeout(refreshTimer);
      if (!document.querySelector('.modal:not([hidden])')) document.body.classList.remove('modal-open');
      giveBack();
    }
    // Esc closes (an open editor, menu, @ list or dialog on top takes it first). Ctrl+Enter no longer saves the card:
    // it sends the comment / reply box it was typed in and finishes the description.
    const onKey = e => {
      if (TT.popupOpen(e.key) || TT.topModal() !== wrap) return;
      if (e.key === 'Escape' && !e.defaultPrevented && !ime(e)) { e.preventDefault(); requestClose(); }   // an Esc that cancels an IME candidate list is the IME's
    };
    wrap.addEventListener('mousedown', e => { if (e.target === wrap) requestClose(); });
    const onTab = tabInside(wrap, card);

    // paste / drop files: on the 留言 tab → the comment being written; anywhere else → the card's attachments
    const target = () => (tab === 'comments' ? (task && !isHist() ? threads?.addFiles : null) : canEdit() ? addCardImages : null);
    wrap.addEventListener('paste', e => {
      const files = [...(e.clipboardData?.items || [])].filter(i => i.kind === 'file');
      if (!files.length) return;
      const to = target();
      if (!to) return;
      const ok = attachFiles(files);
      e.preventDefault();
      if (ok.length) { to(ok); if (tab === 'content') toast(_t('已加入 {0} 個附件（在「附件」分頁）', ok.length)); }
    });
    const hasFiles = e => [...(e.dataTransfer?.types || [])].includes('Files');
    const unhot = () => { dropMask.hidden = true; card.querySelectorAll('.kb-drop-hot').forEach(x => x.classList.remove('kb-drop-hot')); };
    wrap.addEventListener('dragenter', e => { if (hasFiles(e)) e.stopPropagation(); });   // not the portal's "add a program" overlay
    wrap.addEventListener('dragover', e => {
      if (!hasFiles(e)) return;
      e.stopPropagation();
      e.preventDefault();
      const to = target();
      e.dataTransfer.dropEffect = to ? 'copy' : 'none';
      if (!to) return unhot();
      dropMask.textContent = tab === 'comments' ? _t('放開：附加到留言') : _t('放開：加入卡片附件');
      dropMask.hidden = false;
      if (tab === 'files') filesPane.querySelector('.kb-ed-drop')?.classList.add('kb-drop-hot');
    });
    wrap.addEventListener('dragleave', e => { if (e.target === wrap || !wrap.contains(e.relatedTarget)) unhot(); });
    wrap.addEventListener('drop', e => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      e.stopPropagation();
      unhot();
      const to = target();
      const ok = attachFiles(e.dataTransfer.files);
      if (to && ok.length) { to(ok); if (tab === 'content') toast(_t('已加入 {0} 個附件（在「附件」分頁）', ok.length)); }
    });

    // a change made elsewhere (other people, portable sync, the board): show it in the fields not being edited
    let refreshTimer = null;
    const onTasks = () => {
      if (!task) return;
      clearTimeout(refreshTimer);
      refreshTimer = setTimeout(() => {
        const fresh = find(task.id);
        if (!fresh || !wrap.isConnected) return;
        if (fresh !== task) applyFresh(fresh);
        threads?.sync(fresh);
        if (tab === 'log') loadLog();             // 活動紀錄 open: the new entries show up
      }, 120);
    };
    document.addEventListener('tt:tasks', onTasks);

    // ================================================================ new card: 建立
    async function create() {
      const title = (titleIn?.value ?? t.title).trim();
      if (!title) { flashTitle(_t('請輸入標題')); titleIn?.focus(); return; }
      rows.filter(r => r.open).forEach(r => r.close());
      if (descEditing) commitDesc();
      const bad = saver.failed();
      if (bad.length) { toast(bad[0][1].err.message, true); return; }
      const body = {
        title, description: (t.description || '').trim() || null, status: t.status, priority: t.priority || 'normal',
        start_at: t.milestone ? null : t.start_at, due_at: t.due_at, remind: t.remind ?? null, repeat: t.repeat || null,
        repeat_every: Math.min(365, Math.max(1, Number(t.repeat_every) || 1)), tags: t.tags || [], kind: t.kind || 'ops',
      };
      if ((t.kind || 'ops') !== 'project' && t.project_id) body.project_id = t.project_id;
      if (t.outline_style) body.outline_style = t.outline_style;
      if (t.milestone) body.milestone = true;
      if (t.deps?.length) body.deps = depsOut(t.deps);
      if (t.win) body.win = t.win;
      if (t.started_at) body.started_at = t.started_at;
      if (canAssign()) body.assignees = (t.assignees || []).map(p => p.username);
      if (body.milestone && !body.due_at) { toast(_t('里程碑需要到期日'), true); dateRow.openIt(); return; }
      if (body.start_at && body.due_at && body.start_at.slice(0, 10) > body.due_at.slice(0, 10)) { toast(_t('開始日不能晚於到期日'), true); dateRow.openIt(); return; }
      if (body.repeat && !body.due_at) { toast(_t('重複的卡片需要設定到期日'), true); dateRow.openIt(); return; }
      const btn = foot.querySelector('.kb-ed-create');
      if (btn) btn.disabled = true;
      let saved;
      try { saved = await save(null, body); }
      catch (err) { toast(err.message, true); if (btn) btn.disabled = false; return; }
      const queued = cardImages.filter(x => x.file);
      let failedUp = 0;
      for (const im of queued) { try { await uploadFile(saved.id, im.file, 'card'); } catch (e) { failedUp++; toast(e.message, true); } }
      queued.forEach(x => x.preview && URL.revokeObjectURL(x.preview));
      if (queued.length) await load(true).catch(() => {});
      toast(_t("已新增「{0}」", body.title) + (queued.length ? _t("（{0} 個附件）", queued.length - failedUp) : ''));
      if (body.due_at && body.remind !== null) askPermission(true);
      // the same window goes on, now saving each change
      task = find(saved.id) || saved;
      t = { ...task };
      cardImages = [...(t.images || []), ...(t.files || [])].map(x => ({ ...x }));
      card.setAttribute('aria-label', _t('編輯卡片'));
      startThreads();
      log = { ...log, items: [], more: false, loaded: false, busy: false, again: false, err: null, seq: log.seq + 1 };
      paintLog();
      repaint(true);
      paintTabs();
    }

    // ================================================================ open
    startThreads();
    paintLog();
    repaint(true);
    setTab('content');
    paintTabs();
    document.addEventListener('keydown', onKey);
    document.addEventListener('keydown', onTab);
    document.body.append(wrap);
    document.body.classList.add('modal-open');
    setTimeout(() => {
      if (!task) titleIn?.focus();
      else if (isRO()) tabBtns.content.focus();
      else titleBox.querySelector('h1')?.focus();
    }, 30);
  }

  /** Ask once for desktop notifications (must come from a click) */
  function askPermission(quiet = false) {
    if (settings.board_notify === false || !('Notification' in window) || Notification.permission !== 'default') return;
    if (quiet && store.get('board-asked')) return;
    store.set('board-asked', true);
    Notification.requestPermission().then(p => {
      bells.forEach(f => f(alerts()));
      if (p === 'granted') toast(_t('已開啟桌面通知：到期與提醒時間到會通知你'));
    }).catch(() => {});
  }

  // ------------------------------------------------------------------- bell
  function mountBell(btn) {
    btn.hidden = false;
    btn.innerHTML = svg('bell');
    const badge = el('span', { class: 'bell-badge', dataset: { boardBadge: '' }, hidden: true });
    btn.append(badge);
    let pop = null;
    const close = () => { pop?.remove(); pop = null; document.removeEventListener('mousedown', outside); document.removeEventListener('keydown', esc); };
    const outside = e => { if (pop && !pop.contains(e.target) && !btn.contains(e.target)) close(); };
    const esc = e => { if (e.key === 'Escape') close(); };

    const paint = list => {
      const unread = notes.filter(n => !n.read);
      btn.title = [list.length && _t("{0} 個待辦需要注意", list.length), unread.length && _t("{0} 則新通知", unread.length)].filter(Boolean).join(SEP) || _t('待辦提醒');
      btn.classList.toggle('has-alerts', list.length + unread.length > 0);
      if (!pop) return;
      const noteRows = notes.slice(0, 12).map(n => {
        const row = el('button', { class: 'bell-item bell-note' + (n.read ? ' is-read' : ''), type: 'button' },
          el('span', { class: 'bell-kind kind-note', html: svg(['aipm', 'aipm_my', 'aipm_close'].includes(n.kind) ? 'sparkles' : n.kind === 'comment' ? 'message' : n.kind === 'assigned' ? 'user' : n.kind === 'subtask' ? 'check' : ['project', 'card'].includes(n.kind) ? 'flag' : 'users') }),
          el('span', { class: 'bell-text' }, el('strong', { text: n.text }), el('small', { text: TT.utcLocalShort(n.created_at) })));
        row.addEventListener('click', async () => {
          close();
          if (!n.read) { n.read = 1; api('/api/notifications/read', { method: 'POST', body: { ids: [n.id] } }).catch(() => {}); refreshAlerts(); }
          if (n.kind === 'aipm' && n.task_id && window.TTAIPM) { TTAIPM.open(n.task_id); return; }
          if (n.kind === 'aipm_my') { location.hash = '#/aipm'; return; }
          if (n.kind === 'aipm_close') { location.hash = '#/aipm/closures'; return; }
          if (n.kind === 'project') { if (n.task_id) location.hash = `#/project/${n.task_id}`; else { TT.store.set('projects-tab', 'load'); location.hash = '#/projects'; } return; }
          openTask(n.task_id);
        });
        return row;
      });
      const readAll = unread.length ? el('button', { class: 'section-link', type: 'button', text: _t('全部已讀') }) : null;
      readAll?.addEventListener('click', async () => {
        notes.forEach(n => { n.read = 1; });
        api('/api/notifications/read', { method: 'POST', body: {} }).catch(() => {});
        refreshAlerts();
      });
      const perm = 'Notification' in window && settings.board_notify !== false ? Notification.permission : 'n/a';
      const items = list.length ? list.map(a => {
        const row = el('button', { class: `bell-item kind-${a.kind}`, type: 'button' },
          el('span', { class: 'bell-kind', text: KIND[a.kind] }),
          el('span', { class: 'bell-text' }, el('strong', { text: a.t.title }), el('small', { text: a.text })));
        row.addEventListener('click', () => { close(); openEditor(a.card || a.t); });
        return row;
      }) : [el('div', { class: 'bell-empty', text: _t('目前沒有需要注意的待辦 🎉') })];
      const enable = perm === 'default' ? el('button', { class: 'btn btn-sm', type: 'button', html: svg('bell') + _t('開啟桌面通知') }) : null;
      enable?.addEventListener('click', () => askPermission());
      const permHint = perm === 'denied' ? el('p', { class: 'hint', text: _t('瀏覽器已封鎖通知：點網址列左側的圖示可以重新允許。') })
        : perm === 'n/a' && 'Notification' in window ? null
        : !('Notification' in window) || !window.isSecureContext ? el('p', { class: 'hint', text: _t('這個連線無法使用桌面通知（需要 HTTPS 或本機），提醒會顯示在頁面上。') }) : null;
      const go = el('a', { class: 'btn btn-sm btn-ghost', href: '/#/board', html: svg('kanban') + _t('開啟看板') });
      go.addEventListener('click', close);
      pop.replaceChildren(...[      // DOM replaceChildren() would print a null as the text "null"
        noteRows.length ? el('div', { class: 'bell-head' }, el('strong', { text: _t('通知') }), readAll || el('span', { class: 'badge', text: '0' })) : null,
        noteRows.length ? el('div', { class: 'bell-list bell-notes' }, noteRows) : null,
        el('div', { class: 'bell-head' }, el('strong', { text: _t('待辦提醒') }), el('span', { class: 'badge', text: list.length })),
        el('div', { class: 'bell-list' }, items),
        permHint,
        el('div', { class: 'bell-foot' }, enable, el('span', { class: 'spacer' }), go)].filter(Boolean));
    };
    btn.addEventListener('click', () => {
      if (pop) return close();
      pop = el('div', { class: 'bell-pop glass', role: 'dialog', 'aria-label': _t('待辦提醒') });
      document.body.append(pop);
      const r = btn.getBoundingClientRect();
      pop.style.top = `${r.bottom + 8}px`;
      pop.style.right = `${Math.max(8, Math.min(window.innerWidth - r.right - 8, window.innerWidth - pop.offsetWidth - 8))}px`;   // under the bell, never past the left edge (phones)
      paint(alerts());
      setTimeout(() => { document.addEventListener('mousedown', outside); document.addEventListener('keydown', esc); }, 0);
    });
    bells.add(paint);
    paint(alerts());
  }

  /** Short summary for page headers: "3 進行中 · 1 逾期" */
  function summary() {
    const open = tasks.filter(t => !CLOSED.has(t.status)).length;
    const overdue = tasks.filter(t => timing(t).due === 'overdue').length;
    return [_t("{0} 張進行中的卡片", open), overdue && _t("{0} 張逾期", overdue)].filter(Boolean).join(' · ');
  }

  /** Cards matching q (title, description, comments, people) that this user may see. */
  function searchCards(q, limit = 30) {
    return api(`/api/tasks/search?q=${encodeURIComponent(q)}&limit=${limit}`);
  }
  /** Where a search hit matched (the server names the field in Chinese). */
  const MATCH_FIELD = { 標籤: _t('標籤'), 說明: _t('說明'), 留言: _t('留言'), 人員: _t('人員') };
  /** One search result row: status dot, title, where it matched, due date. */
  function cardHit(r, { compact = false } = {}) {
    const st = STATUS[r.status] || STATUSES[2];
    const sub = [stName(st), r.due_at ? _t("到期 {0}", fmt(r.due_at, true)) : null,
      r.match !== '標題' ? _t('{0}：{1}', MATCH_FIELD[r.match] || r.match, r.snippet) : null].filter(Boolean).join('  ·  ');
    return el('div', { class: 'kb-hit' + (compact ? ' compact' : '') },
      el('span', { class: 'kb-hit-tile', style: { '--st': st.color }, html: svg('kanban') }),
      el('div', { class: 'palette-item-text' },
        el('div', { class: 'palette-item-title', text: r.title }),
        el('div', { class: 'palette-item-sub', text: sub })));
  }

  /** Someone changed something (live update): reload quietly unless the person is mid-drag. */
  function refresh() {
    if (!started) return;
    if (document.querySelector('.kb-card.dragging, .kb-dragging')) { setTimeout(refresh, 1500); return; }
    load(true).catch(() => {});
    loadNotes();
  }


  // ------------------------------------------------------------ task window (navigator)
  // 任務視窗: a header (位置 as buttons, 搜尋, the save status, 完整編輯, ×), then three panes, each painted on its own:
  // col1 = the items of the level above the parent (with the card, or that item, on top), col2 = the parent's items
  // (with an add box), and the detail of the one item chosen (`cur`): its header, facts, lower items, description,
  // comments, and on the side 工時, 排程 and 提醒與附件. Without an item the detail is the card's overview (its
  // subtasks, description and comments). Every field saves on its own; a repaint keeps each pane's scroll position
  // and focus. Keys, when no box has the focus: ↑ ↓ same level, ← up, → first item below, / search.

  /** The task window on card cardId at subtask subId (the card's overview without one); fetches a card not on the board. */
  async function openTaskWindow(cardId, subId = null) {
    let t = find(cardId);
    if (!t) { await load(true).catch(() => {}); t = find(cardId); }
    if (!t) t = await api(`/api/tasks/${cardId}`).then(x => { remember([x]); return x; }).catch(() => null);   // a history case
    if (t) openNavigator(t, subId ? [subId] : []); else toast(_t('這張卡片已被刪除，或你已經看不到它了'), true);
  }

  function openNavigator(card, startPath = []) {
    if (closeOpenWork(() => openNavigator(card, startPath))) return;
    const giveBack = focusBack();
    const people = !!meInfo.people;
    const base = `/api/tasks/${card.id}/comments`;
    let threads = [], loaded = false, fetchedAt = Date.now();
    let cur = startPath.length ? Number(startPath[startPath.length - 1]) || null : null;   // the item in the detail pane (null: the card)
    const asked = cur;
    let q = '', hit = 0;                 // search text, the result Enter picks
    let titleEditing = null;             // the item whose title is a box
    let descEditing = null;              // the item whose description is being edited
    let editCmt = null, replyOpen = null;            // a comment being edited, a card comment being answered
    let timeOpen = null, editEntry = null, prompt = null;   // + 記錄 (item id), an entry being fixed { cid, entry }, the note asked after ■
    let schedOpen = TT.store.get('kb-nav-sched-open', true) !== false;
    let remindOpen = TT.store.get('kb-nav-remind-open', false) === true;
    let focusNext = null;                // data-k to focus after the next paint
    let lastChain = [];                  // the item shown and the ones above it (ids, top first)
    const drafts = new Map();            // typed, not saved or sent yet (data-k → text): kept across repaints
    const sending = new Set();           // comments on their way (data-k): a box painted again meanwhile cannot send it twice
    const uploads = new Map();           // item id → files on their way
    const descSent = new Map(), descBase = new Map();   // a description on its way / saved last { v, at }

    const cardNow = () => find(card.id) || card;
    const hist = () => !!cardNow().history;
    const stText = s => (TT_LANG === 'en' ? s.label : `${s.label} ${s.zh}`);
    const short = v => (v ? fmt(v.slice(0, 10)) : '');

    // ---- the card's items
    const subs = () => threads.filter(c => c.task);
    const byId = id => (id == null ? null : threads.find(c => c.id === id && c.task) || null);
    const byOrder = (a, b) => (a.task.sort_order ?? a.id) - (b.task.sort_order ?? b.id) || a.id - b.id;
    const kids = pid => subs().filter(c => (c.task_parent_id || null) === pid).sort(byOrder);
    let paths = new Map();
    const codeOf = c => (c ? TT.wbs.label(TT.wbs.styleOf(cardNow()), paths.get(c.id)) || '' : '');
    const parentOf = c => (c?.task_parent_id ? byId(c.task_parent_id) : null);
    const chain = id => { const out = []; for (let x = byId(id), n = 0; x && n < 50; x = parentOf(x), n++) out.unshift(x); return out; };
    const below = pid => { const out = []; const walk = p => kids(p).forEach(k => { out.push(k); walk(k.id); }); walk(pid); return out; };
    const V = (c, f) => sv.view(c, f);
    const titleOf = c => V(c, 'title') || c.task.title || '';
    const nameOf = c => codeOf(c) || titleOf(c);
    const lateOf = c => timing({ status: V(c, 'status') || 'new', due_at: V(c, 'due_at') }).due === 'overdue';
    const roll = pid => { const d = below(pid).filter(x => V(x, 'status') !== 'canceled'); return { done: d.filter(x => V(x, 'status') === 'complete').length, total: d.length, late: d.filter(lateOf).length }; };
    const treeMinutes = id => below(id).reduce((n, k) => n + (k.task.spent_minutes || 0), byId(id)?.task.spent_minutes || 0);
    const canAdd = pid => !hist() && (cardNow().can_edit !== false || (pid != null && !!byId(pid)?.task.can_edit));
    const isField = x => !!x && x !== document.body && (x.isContentEditable || !!x.matches?.('input, textarea, select'));

    // ---- saving: one field at a time (subtaskSaver); descriptions through their own queue
    const sv = subtaskSaver(card.id, { after: (c, ok) => (ok ? soon() : paintAll()), onState: () => paintStatus(), row: id => byId(id) });
    const bodySv = fieldSaver(({ cid, body }, match) => api(`${base}/${cid}`, { method: 'PUT', body: match ? { body, if_match: match } : { body } }), () => paintStatus());
    const savedMsg = (c, body) => _t('已儲存：{0}', `${nameOf(c)} ${[...new Set(Object.keys(body).map(f => SUB_NAMES[f] || f))].join(SEP)}`);
    /** save one field of item c (view: what to show until the answer comes); the rows show it at once */
    function put(c, body, view = body) {
      sv.put(c, body, view, () => flash(savedMsg(c, body)));
      // a reminder that can now fire (set with a due date, or a due date set under a reminder): ask once for desktop notices
      if (('remind' in body || body.due_at) && V(c, 'remind') != null && V(c, 'due_at')) askPermission(true);
      // a box saved as it is left (Tab from the date to its time, from the estimate on): a repaint while the focus is
      // on its way would lose it, so it waits until the focus has landed. Landed in another box (not by a mouse button
      // still down, e.g. a select opening), nothing is typed there yet: the panes catch up now and the focus stays.
      const was = document.activeElement;
      setTimeout(() => {
        const a = document.activeElement;
        paintAll(!pressed && a !== was && wrap.contains(a) && !!a.matches?.('input, select'));
      }, 0);
    }
    const kit = {
      saver: { ...sv, put: (c, body, view = body) => put(c, body, view) }, people, drafts,
      kids: id => kids(id),
      above: c => [cardNow().status, ...chain(c.task_parent_id).map(x => V(x, 'status'))],
      get fetchedAt() { return fetchedAt; },
      prompt: () => null,                // asked in the 工時 box, not in the facts
      setPrompt: v => { prompt = v; },
      reload: (force = true) => refreshNow(force),
      repaint: () => paintAll(true),
    };

    // ---- the frame
    const crumbs = el('nav', { class: 'kb-nav-crumbs', 'aria-label': _t('位置') });
    const qIn = el('input', { class: 'kb-nav-q-in', type: 'text', autocomplete: 'off', placeholder: _t('編號或名稱，例如 A1'), 'aria-label': _t('搜尋子任務'),
      role: 'combobox', 'aria-expanded': 'false', 'aria-controls': 'kb-nav-hits', 'aria-autocomplete': 'list' });
    const hits = el('div', { class: 'kb-nav-hits', id: 'kb-nav-hits', role: 'listbox', 'aria-label': _t('搜尋結果'), hidden: true });
    const search = el('div', { class: 'kb-nav-search' }, el('label', { class: 'kb-nav-q' }, el('span', { class: 'kb-nav-q-l', text: _t('搜尋') }), qIn, el('kbd', { text: '/' })), hits);
    const statusEl = el('span', { class: 'kb-nav-saved', role: 'status', 'aria-live': 'polite' });
    const full = el('button', { class: 'kb-nav-hbtn is-strong', type: 'button', text: _t('完整編輯'), title: _t('開啟卡片編輯視窗') });
    const xBtn = el('button', { class: 'kb-nav-hbtn kb-nav-x', type: 'button', 'aria-label': _t('關閉視窗'), title: _t('關閉視窗'), html: svg('x') });
    const head = el('div', { class: 'kb-nav-top' }, el('span', { class: 'kb-nav-label', text: _t('任務視窗') }), crumbs, search, statusEl,
      el('span', { class: 'kb-nav-hact' }, full, xBtn));
    const roBar = el('div', { class: 'kb-nav-ro', role: 'note', hidden: true });
    const col1 = el('div', { class: 'kb-nav-pane kb-nav-col1' });
    const col2 = el('div', { class: 'kb-nav-pane kb-nav-col2' });
    const detail = el('div', { class: 'kb-nav-detail', role: 'region', 'aria-label': _t('內容') });
    const panes = el('div', { class: 'kb-nav-panes' }, col1, col2, detail);
    const foot = el('div', { class: 'kb-nav-foot' },
      el('span', { class: 'kb-nav-keys', html: _t('鍵盤：{0} 同層切換，{1} 上一層，{2} 下一層，{3} 搜尋，{4} 先關選單', '<kbd>↑</kbd> <kbd>↓</kbd>', '<kbd>←</kbd>', '<kbd>→</kbd>', '<kbd>/</kbd>', '<kbd>Esc</kbd>') }),
      el('span', { class: 'spacer' }), el('span', { text: _t('每個欄位改了就存；換任務不會重畫整個視窗，捲動位置保留') }));
    const toastEl = el('div', { class: 'kb-nav-toast', role: 'status', hidden: true });
    const dropMask = el('div', { class: 'kb-nav-dropmask', hidden: true });
    const box = el('div', { class: 'modal-card kb-nav', role: 'dialog', 'aria-modal': 'true', 'aria-label': _t('任務視窗') }, toastEl, head, roBar, panes, foot, dropMask);
    const wrap = el('div', { class: 'modal kb-nav-modal' }, box);
    wrap.shut = after => requestClose(after);
    let flashT = null;
    function flash(msg) {
      toastEl.textContent = msg; toastEl.hidden = false;
      clearTimeout(flashT); flashT = setTimeout(() => { toastEl.hidden = true; }, 1800);
    }

    // ---- painting: each pane on its own; it keeps its scroll position and the focus (by data-k). While a box in it
    //      is typed in, a repaint from elsewhere waits until the box is left (force: now, e.g. after going elsewhere).
    function paintPane(pane, build, force = false) {
      const a = document.activeElement;
      const inside = pane.contains(a);
      // typing in a box here, or a button held down (its click would be lost): later
      if (!force && ((inside && isField(a)) || (pressed && pane.contains(pressed)))) {
        pane.dataset.later = '1';
        pane.querySelectorAll('.kb-nav-live').forEach(n => n.live?.());   // texts that follow other fields (the reminder hint) stay right meanwhile
        return false;
      }
      delete pane.dataset.later;
      // the focus in a rich box: the key is its textarea's, right before it
      const key = inside ? (a.closest('.rt, .mention-editor')?.previousElementSibling || a.closest('[data-k]'))?.dataset.k : null;
      const top = pane.scrollTop;
      pane.replaceChildren(...build().filter(Boolean));
      pane.scrollTop = top;
      const want = focusNext || key || landing;
      if (want) {
        const n = pane.querySelector(`[data-k="${CSS.escape(want)}"]`);
        const f = n && (n.matches('button, input, select, textarea, [tabindex]') ? n : n.querySelector('textarea, input, select, button'));
        if (f) {
          if (focusNext === want) focusNext = null;
          if (f.tagName === 'TEXTAREA') { landing = want; setTimeout(() => f.isConnected && f.focus(), 0); }      // a rich box is put in place first
          else f.focus({ preventScroll: true });
        }
      }
      return true;
    }
    // data-k of a text box about to get the focus (its editor takes it a frame later): painted again before that, it
    // still does; over once the focus has landed or the person clicks somewhere
    let landing = null;
    wrap.addEventListener('focusin', () => { landing = null; });
    let pressed = null;                  // the element a mouse button / finger is down on
    const later = p => setTimeout(() => {
      if (p.dataset.later && !(p.contains(document.activeElement) && isField(document.activeElement)) && !pressed) paintAll();
    }, 0);
    for (const p of [col1, col2, detail]) p.addEventListener('focusout', () => later(p));
    const onDown = e => { pressed = e.target; landing = null; };
    const onUp = () => { if (!pressed) return; pressed = null; [col1, col2, detail].forEach(later); };
    wrap.addEventListener('pointerdown', onDown);
    document.addEventListener('pointerup', onUp, true);
    document.addEventListener('pointercancel', onUp, true);
    function paintAll(force = false) {
      if (!loaded || !wrap.isConnected) return;
      if (cur != null && byId(cur)) lastChain = chain(cur).map(x => x.id);   // a deleted item falls back to the nearest one above
      paintHead();
      panes.classList.toggle('is-root', cur == null);
      paintPane(col1, col1Items, force);
      paintPane(col2, col2Items, force);
      paintPane(detail, () => (cur == null ? overviewItems() : detailItems(byId(cur))), force);
    }

    // ---- header: 位置, the save status, the read-only note
    function paintHead() {
      const items = [{ id: null, code: '', title: cardNow().title }, ...(cur != null ? chain(cur) : []).map(c => ({ id: c.id, code: codeOf(c), title: titleOf(c) }))];
      const a = document.activeElement, key = crumbs.contains(a) ? a.dataset.k : null;
      crumbs.replaceChildren(...items.map((x, i) => {
        const last = i === items.length - 1;
        const b = el('button', { class: 'kb-nav-crumb' + (last ? ' is-last' : ''), type: 'button', 'aria-current': last ? 'location' : null, title: x.title,
          dataset: { k: `crumb:${x.id ?? 'card'}` } }, x.code ? el('span', { class: 'kb-nav-code', text: x.code }) : null, el('span', { class: 'kb-nav-crumb-t', text: x.title }));
        b.addEventListener('click', () => go(x.id));
        return el('span', { class: 'kb-nav-crumbi' }, i ? el('span', { class: 'kb-nav-sep', 'aria-hidden': 'true', text: '›' }) : null, b);
      }));
      crumbs.classList.toggle('is-long', items.length > 2);
      if (key) crumbs.querySelector(`[data-k="${CSS.escape(key)}"]`)?.focus({ preventScroll: true });
      const c = byId(cur);
      const ro = hist() ? _t('歷史案件：只能瀏覽與搜尋，欄位以文字顯示。')
        : cardNow().can_edit === false && (!c || !(c.task.can_edit || c.task.can_update || c.task.can_assign || c.can_edit_body)) ? _t('唯讀：你可以瀏覽、搜尋和留言；欄位以文字顯示。') : '';
      roBar.textContent = ro; roBar.hidden = !ro;
      full.textContent = hist() || cardNow().can_edit === false ? _t('檢視卡片') : _t('完整編輯');
      paintStatus();
    }
    function paintStatus() {
      const failed = [...sv.failed(), ...bodySv.failed()];
      const savedAt = [sv.savedAt(), bodySv.savedAt()].filter(Boolean).sort((a, b) => b - a)[0];
      statusEl.classList.toggle('is-bad', failed.length > 0);
      if (hist()) statusEl.textContent = _t('歷史案件・只能檢視');
      else if (failed.length) {
        if (failed.every(([, f]) => f.kind === 'net')) {
          const again = el('button', { class: 'kb-link-btn', type: 'button', text: _t('重試') });
          again.addEventListener('click', () => { sv.retryNet(); bodySv.retryNet(); });
          statusEl.replaceChildren(el('span', { text: _t('⚠ 儲存失敗・') }), again);
        } else statusEl.textContent = failed.length === 1 ? _t('⚠ 1 個欄位沒存：{0}', failed[0][1].err.message) : _t('⚠ {0} 個欄位沒存', failed.length);
      } else if (sv.pending() || bodySv.pending()) statusEl.textContent = _t('儲存中…');
      else if (savedAt) statusEl.textContent = _t('已儲存 {0}', hm(savedAt));
      else if (!roBar.hidden) statusEl.textContent = _t('唯讀');
      else statusEl.textContent = _t('自動儲存');
    }

    // ---- going somewhere: what is open for the item left is committed or put away
    function go(id, { key = false } = {}) {
      if (titleEditing != null) commitTitle(false);
      if (descEditing != null) commitDesc(false);
      const moved = id !== cur;
      cur = id;
      editCmt = replyOpen = timeOpen = editEntry = null;
      clearSearch();
      paintAll(true);
      if (moved) detail.scrollTop = 0;
      if (moved && wrap.scrollTop) wrap.scrollTop = 0;          // phones: the window scrolls as a whole (in .modal)
      const a = document.activeElement;
      if (key || !a || a === document.body || !wrap.contains(a)) focusCur(key);
    }
    /** the row of the item chosen (col2, else col1), else the detail's title */
    function focusCur(scroll = true) {
      const k = `row:${cur}`;
      const row = [col2, col1].map(p => p.querySelector(`[data-k="${CSS.escape(k)}"]`)).find(n => n && n.offsetParent);
      const n = row || detail.querySelector('.kb-nav-title');
      n?.focus({ preventScroll: true });
      if (row && scroll) row.scrollIntoView({ block: 'nearest' });
    }

    // ---- loading
    let askedSeq = 0, shownSeq = 0, lastSig = null;
    const sigOf = t => (t ? JSON.stringify([t.comments, t.subtasks || null, t.updated_at || null]) : null);
    async function loadComments(force = false) {
      const my = ++askedSeq;
      try {
        const at = Date.now();
        const list = await api(base);
        if (my < shownSeq || !wrap.isConnected) return;
        shownSeq = my;
        threads = list; fetchedAt = Date.now();
        sv.fresh(at);
        for (const [k, b] of descBase) if (b.at < at) descBase.delete(k);
        paths = TT.wbs.paths(subs().sort(byOrder), x => x.task_parent_id);
        const first = !loaded;
        loaded = true;
        if (cur != null && !byId(cur)) {                         // gone (deleted, made a comment again): the nearest item above
          if (first && asked != null) toast(_t('找不到這個子任務，已改為顯示整張卡片'), true);
          cur = [...lastChain].reverse().find(id => byId(id)) ?? null;
          force = true;
        }
        if (prompt && !byId(prompt.cid)) prompt = null;
        paintAll(force);
        if (first && !wrap.contains(document.activeElement)) { if (cur != null) focusCur(); else detail.querySelector('.kb-nav-title')?.focus({ preventScroll: true }); }
      } catch (e) {
        if (!loaded) detail.replaceChildren(el('p', { class: 'kb-nav-empty', text: e.message })); else toast(e.message, true);
      }
    }
    async function refreshCard() {
      try {
        const fresh = await api(`/api/tasks/${card.id}`);
        remember([fresh]);
        const i = tasks.findIndex(x => x.id === fresh.id);
        if (i >= 0) tasks[i] = fresh;
        card = fresh;
        lastSig = sigOf(fresh);
        paintAll();
      } catch { /* the board's reload brings it */ }
    }
    let soonT = null, boardT = null;
    function boardSoon() {
      clearTimeout(boardT);
      boardT = setTimeout(() => load(true).then(() => { lastSig = sigOf(find(card.id)); }).catch(() => {}), 1000);
    }
    /** after a field was saved: the items (150 ms), the card, the board (1 s) */
    function soon() { clearTimeout(soonT); soonT = setTimeout(() => { loadComments(); refreshCard(); }, 150); boardSoon(); }
    /** after adding, deleting, a comment or the timer: now */
    async function refreshNow(force = true) { clearTimeout(soonT); await Promise.all([loadComments(force), refreshCard()]); boardSoon(); }

    // ================================================================ col1 / col2
    /** one item in a list: status, number, name, who (people), done/total of everything below (or the due date), › */
    function navRow(c, on) {
      const stKey = V(c, 'status') || 'new', st = STATUS[stKey] || STATUS.new, has = kids(c.id).length > 0, r = has ? roll(c.id) : null;
      const due = V(c, 'due_at'), late = lateOf(c) || (r && r.late > 0), code = codeOf(c), title = titleOf(c), who = people ? V(c, 'assignee') : null;
      const b = el('button', { class: 'kb-nav-row' + (on ? ' is-on' : '') + (CLOSED.has(stKey) ? ' is-closed' : ''), type: 'button', style: { '--c': st.color },
        dataset: { k: `row:${c.id}` }, 'aria-current': on ? 'true' : null, title: _t('{0}（{1}）', (code ? code + ' ' : '') + title, stName(st)) },
        el('span', { class: 'kb-nav-dot', 'aria-hidden': 'true' }),
        code ? el('span', { class: 'kb-nav-code', text: code }) : null,
        el('span', { class: 'kb-nav-rtitle', text: title }),
        who ? TT.avatar(who, 18) : null,
        el('span', { class: 'kb-nav-meta' + (late ? ' is-late' : ''), text: has ? `${r.done}/${r.total}` : short(due) }),
        el('span', { class: 'kb-nav-more', 'aria-hidden': 'true', text: has ? '›' : '' }));
      b.addEventListener('click', () => go(c.id));
      return b;
    }
    /** the card on top of col1: status, kind, name, a bar per status, done/total, overdue, dates */
    function cardHead(on) {
      const t = cardNow(), st = STATUS[t.status] || STATUS.new, all = subs().filter(c => V(c, 'status') !== 'canceled'), r = roll(null);
      const order = ['complete', 'ongoing', 'pending', 'onhold', 'new'];
      const starts = subs().map(c => V(c, 'start_at')).filter(Boolean).sort(), dues = subs().map(c => V(c, 'due_at')).filter(Boolean).sort();
      const from = starts[0] || t.start_at, to = dues[dues.length - 1] || t.due_at;
      const b = el('button', { class: 'kb-nav-chead' + (on ? ' is-on' : ''), type: 'button', dataset: { k: 'card' }, title: _t('整張卡片') },
        el('span', { class: 'kb-nav-chead-top' }, el('span', { class: 'kb-nav-stchip', style: { '--c': st.color }, text: TT_LANG === 'en' ? st.label : st.zh }),
          el('span', { class: 'kb-nav-kind', text: isProject(t) ? _t('主卡・專案') : _t('主卡・維運') })),
        el('span', { class: 'kb-nav-chead-t', text: t.title }),
        all.length ? el('span', { class: 'kb-nav-stbar', 'aria-hidden': 'true' }, order.map(k => [k, all.filter(c => (V(c, 'status') || 'new') === k).length]).filter(([, n]) => n)
          .map(([k, n]) => el('span', { style: { flex: String(n), '--c': STATUS[k].color } }))) : null,
        el('span', { class: 'kb-nav-stat' }, el('span', { text: `${r.done}/${r.total}` }), r.late ? el('span', { class: 'is-late', text: _t('逾期 {0}', r.late) }) : null,
          from || to ? el('span', { text: `${short(from) || '—'} → ${short(to) || '—'}` }) : null));
      b.addEventListener('click', () => go(null));
      return b;
    }
    /** an item on top of a list (col1: the grandparent, col2: the parent): number, name, done/total, overdue, due */
    function nodeHead(c, on) {
      const r = roll(c.id), due = V(c, 'due_at');
      const b = el('button', { class: 'kb-nav-nhead' + (on ? ' is-on' : ''), type: 'button', dataset: { k: `head:${c.id}` } },
        el('span', { class: 'kb-nav-nhead-t' }, codeOf(c) ? el('span', { class: 'kb-nav-code', text: codeOf(c) }) : null, el('b', { text: titleOf(c) })),
        el('span', { class: 'kb-nav-stat' }, el('span', { text: `${r.done}/${r.total}` }), r.late ? el('span', { class: 'is-late', text: _t('逾期 {0}', r.late) }) : null,
          due ? el('span', { text: _t('到期 {0}', short(due)) }) : null));
      b.addEventListener('click', () => go(c.id));
      return b;
    }
    /** the card on top of col2 (the overview): its name and counts */
    function cardNode(on) {
      const t = cardNow(), r = roll(null);
      const b = el('button', { class: 'kb-nav-nhead' + (on ? ' is-on' : ''), type: 'button', dataset: { k: 'head:card' } },
        el('span', { class: 'kb-nav-nhead-t' }, el('b', { text: t.title })),
        el('span', { class: 'kb-nav-stat' }, el('span', { text: `${r.done}/${r.total}` }), r.late ? el('span', { class: 'is-late', text: _t('逾期 {0}', r.late) }) : null,
          t.due_at ? el('span', { text: _t('到期 {0}', short(t.due_at)) }) : null));
      b.addEventListener('click', () => go(null));
      return b;
    }
    function col1Items() {
      const c = byId(cur);
      if (!c) return [];                                      // the overview: col2 has the card's items
      const p = parentOf(c), g = p ? parentOf(p) : null, sel = p ? p.id : c.id;
      return [g ? nodeHead(g, false) : cardHead(false),
        el('div', { class: 'kb-nav-list', role: 'list', 'aria-label': g ? nameOf(g) : _t('主項') }, kids(g ? g.id : null).map(x => navRow(x, x.id === sel)))];
    }
    function col2Items() {
      const c = byId(cur), p = parentOf(c);
      const pid = c ? (p ? p.id : c.id) : null;
      const list = kids(pid);
      return [c ? nodeHead(p || c, !p) : cardNode(true),
        el('div', { class: 'kb-nav-list', role: 'list' }, list.map(x => navRow(x, !!p && x.id === c.id))),
        list.length ? null : el('p', { class: 'kb-nav-empty', text: _t('還沒有子任務') }),
        addBox(pid, 'col')];
    }
    /** ＋ 新增: Enter adds below pid (null: the card) */
    function addBox(pid, where) {
      if (!canAdd(pid)) return null;
      const k = `add:${where}:${pid ?? 'card'}`, p = byId(pid);
      const label = where === 'col' ? (p ? _t('＋ 新增 {0} 的子任務，按 Enter', nameOf(p)) : _t('＋ 新增子任務，按 Enter'))
        : (p ? _t('新增 {0} 的下層子任務，按 Enter', nameOf(p)) : _t('新增子任務，按 Enter'));
      const inp = el('input', { class: 'kb-nav-addin', maxlength: '200', placeholder: label, 'aria-label': label, dataset: { k }, value: drafts.get(k) || '' });
      inp.addEventListener('input', () => setDraft(k, inp.value));
      inp.addEventListener('keydown', async e => {
        if (ime(e)) return;
        if (e.key === 'Escape' && inp.value) { e.preventDefault(); e.stopPropagation(); inp.value = ''; drafts.delete(k); return; }
        if (e.key !== 'Enter' || !inp.value.trim()) return;
        e.preventDefault(); e.stopPropagation();
        const title = inp.value.trim();
        inp.disabled = true;
        try {
          await api(`/api/tasks/${card.id}/subtasks`, { method: 'POST', body: pid == null ? { title } : { title, parent: pid } });
          drafts.delete(k); focusNext = k;
          flash(_t('已新增：{0}', title));
          await refreshNow(true);
        } catch (err) { toast(err.message, true); inp.disabled = false; inp.focus(); }
      });
      return where === 'col' ? inp : el('label', { class: 'kb-nav-addrow' }, el('span', { 'aria-hidden': 'true', text: '+' }), inp);
    }
    const setDraft = (k, v) => { if (String(v ?? '').trim()) drafts.set(k, v); else drafts.delete(k); };

    // ================================================================ detail: shared pieces
    const sec = (cls, ...kids_) => el('section', { class: 'kb-nav-sec ' + cls }, ...kids_);
    const h2 = (text, n) => el('div', { class: 'kb-nav-h2row' }, el('h2', { class: 'kb-nav-h2', text }), n != null ? el('span', { class: 'kb-nav-n', text: String(n) }) : null);
    /** one lower item: number, status, name, who, due, › */
    function kidRow(k) {
      const stKey = V(k, 'status') || 'new', st = STATUS[stKey] || STATUS.new, due = V(k, 'due_at');
      const who = people ? V(k, 'assignee') : null;
      const b = el('button', { class: 'kb-nav-kid' + (CLOSED.has(stKey) ? ' is-closed' : ''), type: 'button', style: { '--c': st.color }, dataset: { k: `kid:${k.id}` } },
        el('span', { class: 'kb-nav-code', text: codeOf(k) }),
        el('span', { class: 'kb-nav-kst', text: TT_LANG === 'en' ? st.label : st.zh }),
        el('span', { class: 'kb-nav-rtitle', text: titleOf(k) }),
        people ? (who ? TT.avatar(who, 18) : el('span', { class: 'kb-nav-nobody', 'aria-hidden': 'true' })) : null,
        el('span', { class: 'kb-nav-kdue' + (lateOf(k) ? ' is-late' : ''), text: short(due) }),
        el('span', { class: 'kb-nav-more', 'aria-hidden': 'true', text: '›' }));
      b.addEventListener('click', () => go(k.id));
      return b;
    }
    function kidsSection(pid, title) {
      const list = kids(pid), r = roll(pid);
      return sec('kb-nav-kids',
        h2(title, list.length ? `${r.done}/${r.total}` : '0'),
        list.length ? el('div', { class: 'kb-nav-kidlist' }, list.map(kidRow)) : null,
        addBox(pid, 'detail'));
    }
    /** a comment: who, when, text, images; 編輯 / 刪除 for whoever may; 回覆 on card comments */
    function cmtNode(r, onReply) {
      if (editCmt === r.id) return editBox(r);
      const ed = r.can_edit_body && !hist() ? el('button', { class: 'kb-link-btn', type: 'button', dataset: { k: `ed:${r.id}` }, html: svg('edit') + `<span>${TT.esc(_t('編輯'))}</span>` }) : null;
      const del = r.can_delete && !hist() ? el('button', { class: 'kb-link-btn is-danger', type: 'button', dataset: { k: `del:${r.id}` }, 'aria-label': _t('刪除留言'), html: svg('trash') + `<span>${TT.esc(_t('刪除'))}</span>` }) : null;
      const rp = onReply && !hist() ? el('button', { class: 'kb-link-btn', type: 'button', dataset: { k: `rp:${r.id}` }, html: svg('message') + `<span>${TT.esc(_t('回覆'))}</span>` }) : null;
      ed?.addEventListener('click', () => { editCmt = r.id; focusNext = `edit:${r.id}`; paintAll(true); });
      del?.addEventListener('click', async () => {
        const from = document.activeElement;
        if (!(await askDeleteComment(r.replies?.length))) { refocus(from, wrap); return; }
        try { await api(`${base}/${r.id}`, { method: 'DELETE' }); flash(_t('已刪除留言')); await refreshNow(true); }
        catch (e) { toast(e.message, true); return; }
        // deleted: the focus goes to the comment box of the same place (the item's, or the card's)
        const a = document.activeElement;
        if (!a || a === document.body || !wrap.contains(a)) detail.querySelector(`[data-k="${byId(r.parent_id) ? `cmt:${r.parent_id}` : 'cmt:card'}"]`)?.focus();
      });
      rp?.addEventListener('click', onReply);
      return el('div', { class: 'kb-nav-cmt', dataset: { cid: r.id } },
        people ? TT.avatar(r.author, 22) : null,
        el('div', { class: 'kb-nav-cmt-main' },
          el('div', { class: 'kb-nav-cmt-head' }, people ? el('strong', { text: TT.nameOf(r.author) }) : null,
            el('small', { text: TT.utcLocalShort(r.created_at) + (r.edited_at ? _t('（已編輯）') : '') }), el('span', { class: 'spacer' }), rp, ed, del),
          r.body ? TT.richText(r.body, [cardNow().owner, ...(cardNow().assignees || []), ...(cardNow().mentions || [])], { cls: 'kb-nav-cmt-body' }) : null,
          r.images?.length ? thumbs(r.images, { size: 'sm' }) : null));
    }
    function editBox(r) {
      const k = `edit:${r.id}`;
      const ta = el('textarea', { class: 'textarea kb-nav-cin', rows: '3', 'aria-label': _t('修改留言'), dataset: { k } });
      ta.value = drafts.get(k) ?? (r.body || '');
      TT.richInput(ta, { people });
      ta.addEventListener('input', () => { if (ta.value !== (r.body || '')) drafts.set(k, ta.value); else drafts.delete(k); });
      const ok = el('button', { class: 'btn btn-sm btn-primary', type: 'button', text: _t('儲存') });
      const no = el('button', { class: 'btn btn-sm btn-ghost', type: 'button', text: _t('取消') });
      no.addEventListener('click', () => { drafts.delete(k); editCmt = null; focusNext = `ed:${r.id}`; paintAll(true); });
      ok.addEventListener('click', async () => {
        ok.disabled = true;
        try {
          await api(`${base}/${r.id}`, { method: 'PUT', body: { body: ta.value, if_match: { body: r.body || '' } } });
          drafts.delete(k); editCmt = null; focusNext = `ed:${r.id}`;
          flash(_t('已儲存：{0}', _t('留言')));
          await refreshNow(true);
        } catch (e) { toast(e.status === 409 ? _t('這則留言剛被別人修改，請重新開啟後再改') : e.message, true); ok.disabled = false; }
      });
      ta.addEventListener('keydown', e => {
        if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); e.stopPropagation(); ok.click(); }
        else if (e.key === 'Escape' && !ime(e)) { e.preventDefault(); e.stopPropagation(); no.click(); }
      });
      return el('div', { class: 'kb-nav-cmt is-edit kb-nav-editing' }, el('div', { class: 'kb-nav-cmt-main' }, ta, el('div', { class: 'kb-nav-btns' }, no, ok)));
    }
    /** the comment box: Ctrl+Enter or 送出 (history: none) */
    function composer(parentId, k, placeholder) {
      if (hist()) return null;
      const ta = el('textarea', { class: 'textarea kb-nav-cin', rows: '2', 'aria-label': _t('留言'), dataset: { k },
        placeholder: placeholder + (people ? _t('（@ 提到同事，Ctrl+Enter 送出）') : _t('（Ctrl+Enter 送出）')) });
      ta.value = drafts.get(k) || '';
      TT.richInput(ta, { people });
      ta.addEventListener('input', () => setDraft(k, ta.value));
      const send = el('button', { class: 'btn kb-nav-send', type: 'button', text: _t('送出'), disabled: sending.has(k), dataset: { k: `${k}:send` } });
      // the box and button on screen now: a repaint while the comment was on its way replaced these
      const shown = key => detail.querySelector(`[data-k="${CSS.escape(key)}"]`);
      const go_ = async () => {
        const body = ta.value;
        if (!body.trim() || sending.has(k)) return;
        sending.add(k); send.disabled = true;
        let sent = false;
        try {
          await api(base, { method: 'POST', body: parentId ? { body, parent_id: parentId } : { body } });
          sent = true;
        } catch (e) { toast(e.message, true); }
        sending.delete(k);
        const live = shown(k), btn = shown(`${k}:send`), a = document.activeElement;
        if (btn) btn.disabled = false;
        if (!sent) return;
        drafts.delete(k); ta.value = '';
        if (live) live.value = '';
        // gone to another item or typing in another box meanwhile: the focus stays there
        if (live && (!isField(a) || live.parentNode.contains(a))) focusNext = k;
        if (replyOpen === parentId) replyOpen = null;
        flash(_t('已送出留言'));
        await refreshNow(true);
      };
      send.addEventListener('click', go_);
      ta.addEventListener('keydown', e => {
        if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); e.stopPropagation(); go_(); }
        // Esc: the text editor keeps the key from the window, so close from here (a typed comment is asked about first)
        else if (e.key === 'Escape' && !ime(e) && TT.topModal() === wrap && !TT.popupOpen(e.key)) { e.preventDefault(); e.stopPropagation(); requestClose(); }
      });
      return el('div', { class: 'kb-nav-composer' }, ta, send);
    }
    /** a facts grid of text (the card overview) */
    function factsText(list) {
      const grid = el('div', { class: 'kb-sf-grid', style: { '--cols': String(list.length) } },
        list.map(([label, value]) => el('div', { class: 'kb-sf-f' }, el('span', { class: 'kb-sf-l', text: label }), value)));
      return el('div', { class: 'kb-sf is-facts' }, grid);
    }
    const roText = (text, cls = '') => el('span', { class: 'kb-sf-ro' + (cls ? ' ' + cls : ''), text });
    /** a collapsible box on the side: 排程, 提醒與附件 */
    function sideBox(cls, open, onToggle, title, state, stateCls, body, tip) {
      const t = el('button', { class: 'kb-nav-stoggle', type: 'button', 'aria-expanded': String(open), dataset: { k: `toggle:${cls}` } },
        el('span', { class: 'kb-nav-chev', 'aria-hidden': 'true', text: open ? '▾' : '▸' }), el('span', { class: 'kb-nav-sname', text: title }),
        state ? el('span', { class: 'kb-nav-sstate' + (stateCls ? ' ' + stateCls : ''), text: state }) : null);
      t.addEventListener('click', onToggle);
      return el('section', { class: 'kb-nav-sbox ' + cls }, el('div', { class: 'kb-nav-shead' }, t, tip ? TT.helpTip(tip) : null), open ? el('div', { class: 'kb-nav-sbody' }, body()) : null);
    }

    // ================================================================ detail: the card overview
    function overviewItems() {
      const t = cardNow(), st = STATUS[t.status] || STATUS.new, tm = timing(t), sub = t.subtasks || {};
      const more = menuButton(el('button', { class: 'kb-nav-hbtn', type: 'button', dataset: { k: 'more' }, text: _t('更多 ⋯') }), () => [
        { html: svg('link') + TT.esc(_t('複製連結')), run: () => copyLink(`${location.origin}/#/card/${card.id}`) },
        window.TTAI?.on && window.TTAIPM && !hist() ? { html: svg('sparkles') + TT.esc(_t('賈維斯')), run: () => TTAIPM.open(card.id, { target: { card: card.id, sub: null } }) } : null,
      ], _t('更多'));
      const facts = [
        people ? [_t('負責人'), (t.assignees || []).length ? el('span', { class: 'kb-sf-ro' }, t.assignees.map(p => el('span', { class: 'kb-sf-person' }, TT.avatar(p, 18), el('span', { text: TT.nameOf(p) })))) : roText(_t('未指派'), 'is-muted')] : null,
        [_t('開始'), roText(t.start_at ? fmt(t.start_at, true) : '—', 'is-mono')],
        [_t('到期'), roText(t.due_at ? fmt(t.due_at, true) : '—', 'is-mono' + (tm.due === 'overdue' ? ' is-over' : ''))],
        [_t('優先'), roText((PRIORITIES.find(p => p[0] === (t.priority || 'normal')) || PRIORITIES[1])[1])],
        [_t('工時 / 預估'), roText(`${fmtMin(sub.spent || 0)} / ${sub.estimate ? fmtMin(sub.estimate) : '—'}`, 'is-mono')],
      ].filter(Boolean);
      const desc = (t.description || '').trim();
      const cmts = threads.filter(c => !c.task);
      const spent = sub.spent || 0, est = sub.estimate || 0;
      const fullBtn = el('button', { class: 'kb-link-btn', type: 'button', dataset: { k: 'full2' }, text: hist() || t.can_edit === false ? _t('檢視卡片 →') : _t('完整編輯 →') });
      fullBtn.addEventListener('click', () => full.click());
      return [
        el('div', { class: 'kb-nav-dhead' },
          el('div', { class: 'kb-nav-dtop' },
            el('span', { class: 'kb-nav-kicker', text: isProject(t) ? _t('主卡・專案') : _t('主卡・維運') }),
            el('span', { class: 'kb-nav-st is-static', style: { '--c': st.color } }, el('span', { class: 'kb-nav-st-dot', 'aria-hidden': 'true' }), el('span', { text: stText(st) })),
            tm.due === 'overdue' ? el('span', { class: 'kb-nav-late', text: tm.dueText }) : null,
            el('span', { class: 'spacer' }), more),
          el('h1', { class: 'kb-nav-title', tabindex: '-1', dataset: { k: 'h1' }, text: t.title }),
          factsText(facts),
          el('p', { class: 'kb-nav-hint', text: _t('卡片的欄位在「完整編輯」修改；這裡可以新增子任務和留言。') })),
        el('div', { class: 'kb-nav-dbody' },
          el('div', { class: 'kb-nav-dmain' },
            kidsSection(null, _t('子任務')),
            sec('kb-nav-desc', h2(_t('說明')),
              desc ? TT.richText(desc, [t.owner, ...(t.assignees || []), ...(t.mentions || [])], { cls: 'kb-nav-desc-text' }) : el('p', { class: 'kb-nav-muted', text: _t('沒有說明') }),
              el('div', { class: 'kb-nav-btns is-start' }, fullBtn)),
            sec('kb-nav-cmts', h2(_t('卡片留言'), cmts.length),
              ...cmts.flatMap(c => [cmtNode(c, () => { replyOpen = replyOpen === c.id ? null : c.id; focusNext = replyOpen ? `reply:${c.id}` : `rp:${c.id}`; paintAll(true); }),
                c.replies?.length || replyOpen === c.id ? el('div', { class: 'kb-nav-replies' }, (c.replies || []).map(r => cmtNode(r)),
                  replyOpen === c.id ? composer(c.id, `reply:${c.id}`, _t('回覆 {0}…', TT.nameOf(c.author))) : null) : null]),
              cmts.length ? null : el('p', { class: 'kb-nav-muted', text: _t('還沒有留言') }),
              composer(null, 'cmt:card', _t('在卡片留言…')),
              el('p', { class: 'kb-nav-hint', text: _t('子任務的留言留在各子任務裡，這裡只放整張卡片的討論。') }))),
          el('div', { class: 'kb-nav-dside' },
            el('section', { class: 'kb-nav-sbox kb-nav-time' },
              el('div', { class: 'kb-nav-time-head' }, el('h2', { class: 'kb-nav-h2', text: _t('工時') }), el('span', { class: 'kb-nav-mono' + (est && spent > est ? ' is-over' : ''), text: `${fmtMin(spent)} / ${est ? fmtMin(est) : '—'}` })),
              timeBar(spent, est),
              el('p', { class: 'kb-nav-hint', text: _t('含所有下層；計時與明細在各子任務') })),
            sideBox('kb-nav-sched', schedOpen, () => { schedOpen = !schedOpen; TT.store.set('kb-nav-sched-open', schedOpen); paintAll(true); },
              _t('排程（甘特）'), baselineText(t) || '', '', () => scheduleText({ ...t, deps: t.deps || [] }, { onDep: goDep }).el, TIPS.sched),
            (t.images || []).length || (t.files || []).length ? el('section', { class: 'kb-nav-sbox' }, el('div', { class: 'kb-nav-time-head' }, el('h2', { class: 'kb-nav-h2', text: _t('附件') }),
              el('span', { class: 'kb-nav-n', text: String((t.images || []).length + (t.files || []).length) })), thumbs([...(t.images || []), ...(t.files || [])], { size: 'sm' })) : null)),
      ];
    }
    function timeBar(spent, est) {
      const pct = est ? Math.min(100, Math.round(spent / est * 100)) : 0;
      return el('div', { class: 'kb-nav-bar', role: 'img', 'aria-label': est ? _t('已用 {0}%', Math.round(spent / est * 100)) : _t('沒有預估') },
        el('i', { class: est && spent > est ? 'is-over' : '', style: { width: `${pct}%` } }));
    }

    // ================================================================ detail: one item
    function detailItems(c) {
      if (!c) return [];
      const s = c.task, code = codeOf(c), stKey = V(c, 'status') || 'new', st = STATUS[stKey] || STATUS.new;
      const tm = timing({ status: stKey, due_at: V(c, 'due_at') });
      const up = el('button', { class: 'kb-nav-hbtn kb-nav-up', type: 'button', dataset: { k: 'up' }, text: _t('‹ 上一層') });
      up.addEventListener('click', () => go(c.task_parent_id || null));
      let stCtl;
      if (s.can_update && !hist()) {
        stCtl = menuButton(el('button', { class: 'kb-nav-st', type: 'button', style: { '--c': st.color }, dataset: { k: 'st' }, title: _t('狀態（點一下修改）') },
          el('span', { class: 'kb-nav-st-dot', 'aria-hidden': 'true' }), el('span', { text: stText(st) }), el('span', { class: 'kb-nav-caret', 'aria-hidden': 'true', text: '▾' })),
        () => [kids(c.id).length ? { hint: TIPS.derived } : null,
          ...SUB_STATUSES.map(x => ({ text: stText(x), c: x.color, on: x.key === (V(c, 'status') || 'new'), run: () => setStatus(c, x.key) }))], _t('狀態'));
      } else stCtl = el('span', { class: 'kb-nav-st is-static', style: { '--c': st.color } }, el('span', { class: 'kb-nav-st-dot', 'aria-hidden': 'true' }), el('span', { text: stText(st) }));
      const more = menuButton(el('button', { class: 'kb-nav-hbtn', type: 'button', dataset: { k: 'more' }, text: _t('更多 ⋯') }), () => moreItems(c), _t('更多'));
      return [
        el('div', { class: 'kb-nav-dhead' },
          el('div', { class: 'kb-nav-dtop' }, up, code ? el('span', { class: 'kb-nav-dcode', text: code }) : null, stCtl,
            tm.due === 'overdue' ? el('span', { class: 'kb-nav-late', text: tm.dueText }) : null, el('span', { class: 'spacer' }), more),
          titleNode(c),
          subFields(cardNow(), c, { compact: false, kit })),
        el('div', { class: 'kb-nav-dbody' },
          el('div', { class: 'kb-nav-dmain' },
            kidsSection(c.id, _t('下層子任務')),
            descSection(c),
            sec('kb-nav-cmts', h2(_t('留言'), (c.replies || []).length),
              ...(c.replies || []).map(r => cmtNode(r)),
              composer(c.id, `cmt:${c.id}`, _t('留言…')))),
          el('div', { class: 'kb-nav-dside' }, timeSection(c), schedSection(c), remindSection(c))),
      ];
    }
    function setStatus(c, v) {
      if (v === (V(c, 'status') || 'new')) return;
      if (canceledAbove(kit.above(c), v) || !confirmClosing(v, c.task.title, openBelow(kids, c.id, k => V(k, 'status')))) return;
      put(c, { status: v });
    }
    function moreItems(c) {
      const s = c.task, ai = !!window.TTAI?.on;
      return [
        { html: svg('link') + TT.esc(_t('複製連結')), run: () => copyLink(`${location.origin}/#/card/${card.id}/s/${c.id}`) },
        !hist() && c.can_make_task ? { text: _t('轉成卡片'), run: () => toCard(c, converter) } : null,
        !hist() && canMoveSub(c, mover) ? { text: _t('移到其他主項…'), run: () => movePicker(detail.querySelector('[data-k="more"]') || wrap, c, mover) } : null,
        ai ? { html: svg('sparkles') + TT.esc(_t('AI 建議')), run: () => TTAI.suggest({ card_id: card.id, comment_id: c.id, title: s.title }, c.can_edit_body && !hist() ? text => openDesc(c, text) : null) } : null,
        ai && window.TTAIPM && !hist() ? { html: svg('sparkles') + TT.esc(_t('賈維斯')), run: () => TTAIPM.open(card.id, { target: { card: card.id, sub: c.id } }) } : null,
        !c.task_parent_id && c.can_make_task && !kids(c.id).length && !hist() ? { text: _t('改回一般留言'), run: () => backToComment(c) } : null,
        c.can_delete && !hist() ? { sep: true } : null,
        c.can_delete && !hist() ? { html: svg('trash') + TT.esc(_t('刪除')), danger: true, run: () => removeItem(c) } : null,
      ];
    }
    /** 轉成卡片: this card's items follow, then the window shows the new card (its overview, the same items below) */
    const converter = {
      cardId: card.id, below: id => below(id), titleOf: x => titleOf(x), flush: () => Promise.all([sv.flush(), bodySv.flush()]),
      async done(id, title) {
        const c = byId(cur);
        if (c) go(c.task_parent_id || null);
        await refreshNow(true);
        toast(_t('已轉成卡片 #{0}：{1}', id, title));
        requestClose(() => openTaskWindow(id));
      },
    };
    /** 移到其他主項…: the picker's view of this card; the window stays on the item, now under its new parent */
    const mover = {
      cardId: card.id, kids: pid => kids(pid), codeOf: x => codeOf(x), titleOf: x => titleOf(x),
      dates: x => [V(x, 'start_at'), V(x, 'due_at')], status: x => V(x, 'status'), canTo: pid => canAdd(pid),
      async done(res, pid) {
        const id = res.path?.at(-1) ?? cur;
        await refreshNow(true);
        if (id !== cur) go(id);                 // the same item: its open forms (+ 記錄, a comment being edited) stay open
        else if (!wrap.contains(document.activeElement)) focusCur(false);
        const c = byId(id), code = codeOf(c), p = byId(pid);
        const where = pid == null ? _t('最上層') : p ? nameOf(p) : '';
        flash(code ? _t('已移到 {0}，現在是 {1}', where, code) : _t('已移到 {0}', where));
      },
    };
    async function copyLink(url) {
      try { await navigator.clipboard.writeText(url); flash(_t('已複製連結')); }
      catch { prompt_(_t('複製這個連結：'), url); }
    }
    const prompt_ = (msg, v) => window.prompt(msg, v);
    async function backToComment(c) {
      if (!confirm(_t('把「{0}」改回一般留言？（工時記錄會保留）', titleOf(c)))) return;
      try {
        await api(`${base}/${c.id}/task`, { method: 'PUT', body: { is_task: false } });
        go(null);
        flash(_t('已改回一般留言（在卡片留言）'));
        await refreshNow(true);
      } catch (e) { toast(e.message, true); }
    }
    /** 刪除 (asks first; the word typed when items below go too). Declined: back on ⋯. Deleted: the window shows the
     *  next item at its level, else the one before, else the one above (the card's overview at the top). */
    async function removeItem(c) {
      const from = document.activeElement;
      if (!(await askDeleteSub(c, { below: id => below(id), titleOf: x => titleOf(x) }))) { refocus(from, detail); return; }
      const next = afterDelete(c, kids), title = titleOf(c);
      try {
        await api(`${base}/${c.id}`, { method: 'DELETE' });
        flash(_t('已刪除：{0}', title));
        await refreshNow(true);
        if (!wrap.isConnected) return;
        go(byId(next) ? next : byId(c.task_parent_id) ? c.task_parent_id : null, { key: true });
      } catch (e) { toast(e.message, true); refocus(from, detail); }
    }

    // ---- the title: click to edit; Enter or leaving saves, Esc puts it back
    function titleNode(c) {
      const s = c.task, can = !!s.can_edit && !hist(), text = titleOf(c);
      if (titleEditing === c.id && can) {
        const k = `title:${c.id}`;
        const inp = el('input', { class: 'input kb-nav-title-in', maxlength: '200', 'aria-label': _t('子任務名稱'), dataset: { k }, value: drafts.get(k) ?? text });
        inp.addEventListener('input', () => drafts.set(k, inp.value));
        inp.addEventListener('keydown', e => {
          if (ime(e)) return;
          if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); commitTitle(); }
          else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); drafts.delete(k); titleEditing = null; focusNext = 'h1'; paintAll(true); }
        });
        inp.addEventListener('blur', () => afterPress(() => {
          if (titleEditing === c.id && document.hasFocus() && !inp.contains(document.activeElement) && wrap.isConnected) commitTitle(false);
        }));
        return inp;
      }
      const h = el('h1', { class: 'kb-nav-title' + (can ? ' can-edit' : ''), tabindex: can ? '0' : '-1', dataset: { k: 'h1' }, text });
      if (can) {
        h.setAttribute('role', 'button');
        h.title = _t('點一下編輯');
        const start = () => { titleEditing = c.id; focusNext = `title:${c.id}`; paintAll(true); detail.querySelector('.kb-nav-title-in')?.select(); };
        h.addEventListener('click', start);
        h.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); start(); } });
      }
      return h;
    }
    function commitTitle(back = true) {
      const c = byId(titleEditing);
      const k = `title:${titleEditing}`, v = (drafts.get(k) ?? '').trim();
      titleEditing = null;
      if (c && drafts.has(k)) {
        if (!v) toast(_t('名稱不能空白，已改回原本的名稱'), true);
        else if (v !== titleOf(c)) put(c, { title: v });
      }
      drafts.delete(k);
      if (back) focusNext = 'h1';
      paintAll(true);
    }

    // ---- 說明: text; a click opens the editor (toolbar while editing, 完成, AI 建議); 完成 / Ctrl+Enter / leaving saves
    const storedDesc = c => (c.body && c.body.trim() !== (c.task.title || '').trim() ? c.body : '');
    const descOf = c => bodySv.get(`desc:${c.id}`)?.job?.view?.body ?? descSent.get(c.id) ?? storedDesc(c);
    let unwatchDesc = null;
    function openDesc(c, append) {
      if (!c.can_edit_body || hist()) return;
      const k = `desc:${c.id}`;
      if (descEditing !== c.id) { if (descEditing != null) commitDesc(false); descEditing = c.id; watchDesc(); }
      if (append) drafts.set(k, ((drafts.get(k) ?? descOf(c)).trim() ? (drafts.get(k) ?? descOf(c)).trimEnd() + '\n\n' : '') + append);
      focusNext = k;
      paintAll(true);
    }
    /** a click or the focus outside the description (not in its @ list, link box, a menu or a「!」bubble) saves it */
    function watchDesc() {
      unwatchDesc?.();
      let down = false;
      const sel = '.kb-nav-descsec';
      const away = x => !!x && x.isConnected !== false && !x.closest?.(`${sel}, .mention-pop, .rt-linkpop, .kb-menu, .help-bubble`) && TT.topModal() === wrap;
      const pd = () => { down = true; };
      const pu = e => { down = false; if (away(e.target)) commitDesc(false); };
      const fi = e => { if (!down && away(e.target)) commitDesc(false); };
      document.addEventListener('pointerdown', pd, true);
      document.addEventListener('pointerup', pu, true);
      document.addEventListener('focusin', fi, true);
      unwatchDesc = () => { document.removeEventListener('pointerdown', pd, true); document.removeEventListener('pointerup', pu, true); document.removeEventListener('focusin', fi, true); unwatchDesc = null; };
    }
    function commitDesc(back = true) {
      const c = byId(descEditing), k = `desc:${descEditing}`;
      descEditing = null; unwatchDesc?.();
      if (c && drafts.has(k)) {
        const v = drafts.get(k).trim(), was = descOf(c);
        if (v !== was.trim()) saveDesc(c, v);
      }
      drafts.delete(k);
      if (back) focusNext = `descview:${c?.id}`;
      setTimeout(() => paintAll(true), 0);              // after the click that left it has landed
    }
    function saveDesc(c, v) {
      const key = `desc:${c.id}`;
      descSent.set(c.id, v);
      bodySv.put(key, { body: { cid: c.id, body: v }, view: { body: v },
        // the stored text as it is (a comment made into a subtask keeps body = its title, shown as no description)
        match: () => ({ body: descBase.has(c.id) ? descBase.get(c.id).v : (byId(c.id) || c).body || '' }),
        onOk: () => { descSent.delete(c.id); descBase.set(c.id, { v, at: Date.now() }); flash(_t('已儲存：{0}', `${nameOf(c)} ${_t('說明')}`)); soon(); },
        onFail: () => { descSent.delete(c.id); paintAll(); },
        onDrop: () => { descSent.delete(c.id); paintAll(); } });
      paintAll();
    }
    function descSection(c) {
      const can = !!c.can_edit_body && !hist(), k = `desc:${c.id}`, text = descOf(c), f = bodySv.get(k);
      if (descEditing === c.id && can) {
        const ta = el('textarea', { class: 'textarea kb-nav-desc-in', rows: '5', 'aria-label': _t('說明'), dataset: { k },
          placeholder: people ? _t('細節、步驟、注意事項…（@ 提到同事）') : _t('細節、步驟、注意事項…') });
        ta.value = drafts.get(k) ?? text;
        if (!drafts.has(k)) drafts.set(k, ta.value);
        TT.richInput(ta, { people });
        ta.addEventListener('input', () => drafts.set(k, ta.value));
        ta.addEventListener('keydown', e => {
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); e.stopPropagation(); commitDesc(); }
          else if (e.key === 'Escape' && !ime(e)) { e.preventDefault(); e.stopPropagation(); drafts.delete(k); descEditing = null; unwatchDesc?.(); focusNext = `descview:${c.id}`; paintAll(true); }
        });
        const done = el('button', { class: 'btn btn-sm', type: 'button', text: _t('完成'), dataset: { k: `descdone:${c.id}` } });
        done.addEventListener('click', () => commitDesc());
        const ai = aiSuggestBtn({ card_id: card.id, comment_id: c.id, title: c.task.title }, ta);
        ai?.classList.add('btn-sm');
        return sec('kb-nav-descsec kb-nav-editing', h2(_t('說明')), ta, el('div', { class: 'kb-nav-btns' }, ai, done));
      }
      let view;
      if (text.trim()) {
        const rich = TT.richText(text, [cardNow().owner, ...(cardNow().assignees || []), ...(cardNow().mentions || [])], { cls: 'kb-nav-desc-text' });
        if (can) {
          view = el('div', { class: 'kb-nav-descview', role: 'button', tabindex: '0', title: _t('點一下編輯'), dataset: { k: `descview:${c.id}` } }, rich);
          view.addEventListener('click', e => { if (!e.target.closest('a, button')) openDesc(c); });
          view.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target === view) { e.preventDefault(); openDesc(c); } });
        } else view = rich;
      } else if (can) {
        view = el('button', { class: 'kb-nav-adddesc', type: 'button', dataset: { k: `descview:${c.id}` }, text: _t('＋ 加說明') });
        view.addEventListener('click', () => openDesc(c));
      } else view = el('p', { class: 'kb-nav-muted', text: _t('沒有說明') });
      return sec('kb-nav-descsec', h2(_t('說明')), view, f ? descError(c, k, f) : null);
    }
    function descError(c, k, { err, kind }) {
      const drop = el('button', { class: 'kb-link-btn', type: 'button', text: _t('放棄這次修改') });
      drop.addEventListener('click', () => bodySv.drop(k));
      if (kind === 'conflict') {
        const mine = el('button', { class: 'btn btn-sm', type: 'button', text: _t('用我的') });
        const theirs = el('button', { class: 'btn btn-sm', type: 'button', text: _t('用對方的') });
        mine.addEventListener('click', () => bodySv.retry(k, true));
        theirs.addEventListener('click', () => { bodySv.drop(k); refreshNow(true); });
        const v = String(err.detail?.current?.body ?? '').replace(/\s+/g, ' ').slice(0, 40) || _t('（空白）');
        return el('div', { class: 'kb-ed-conflict', role: 'alert' }, el('span', { text: _t('「{0}」剛被別人改成 {1}', _t('說明'), v) }), el('span', { class: 'spacer' }), mine, theirs);
      }
      if (kind === 'net') {
        const again = el('button', { class: 'kb-link-btn', type: 'button', html: svg('refresh') + `<span>${TT.esc(_t('重試'))}</span>` });
        again.addEventListener('click', () => bodySv.retry(k));
        return el('div', { class: 'kb-ed-err', role: 'alert' }, el('span', { text: _t('⚠ 沒有存到（連不上伺服器），你的修改還在') }), again, drop);
      }
      return el('div', { class: 'kb-ed-err', role: 'alert' }, el('span', { text: _t('{0}：{1}', _t('說明'), err.message) }), drop);
    }

    // ---- side: 工時 (bar, own + below, the clock, ▶ / ■ and the note asked after it, + 記錄, the log)
    function timeSection(c) {
      const s = c.task, spent = s.spent_minutes || 0, est = V(c, 'estimate_minutes') || 0, running = s.my_timer;
      const all = treeMinutes(c.id), code = nameOf(c);
      const others = (s.entries || []).filter(e => e.running && !(running && e.id === running.id));
      const can = s.can_update && !hist() && (running || !CLOSED.has(V(c, 'status') || 'new'));
      const btns = can ? (() => {
        const tb = el('button', { class: 'btn btn-sm kb-nav-timer' + (running ? ' is-on' : ''), type: 'button', dataset: { k: `timer:${c.id}` },
          text: running ? _t('■ 停止計時') : _t('▶ 計時'), title: running ? _t('停止計時並記下這段工時') : _t('開始計時（再按一次停止，工時自動記錄）') });
        tb.addEventListener('click', async () => {
          tb.disabled = true;
          try {
            const r = await api(`${base}/${c.id}/timer`, { method: 'POST', body: { action: running ? 'stop' : 'start', work_date: isoDay(now()) } });
            if (running && r?.entry) { prompt = { cid: c.id, entry: r.entry }; focusNext = `tn:${c.id}`; } else focusNext = `timer:${c.id}`;
            flash(running ? _t('已停止計時：{0}', code) : _t('開始計時：{0}', code));
          } catch (e) { toast(e.message, true); }
          await refreshNow(true);
        });
        const add = el('button', { class: 'btn btn-sm btn-ghost kb-nav-addtime', type: 'button', dataset: { k: `addtime:${c.id}` }, 'aria-expanded': String(timeOpen === c.id), text: _t('＋ 記錄') });
        add.addEventListener('click', () => { timeOpen = timeOpen === c.id ? null : c.id; editEntry = null; focusNext = timeOpen ? `th:${c.id}` : `addtime:${c.id}`; paintAll(true); });
        return el('div', { class: 'kb-nav-btns is-split' }, tb, add);
      })() : null;
      const form = (() => {
        const close_ = () => { ['th', 'tm', 'td', 'tn'].forEach(p => drafts.delete(`${p}:${c.id}`)); };
        let f = null;
        if (prompt?.cid === c.id) f = timeForm(card.id, c, { entry: prompt.entry, prompt: true, done: () => { close_(); prompt = null; flash(_t('已記錄工時：{0}', code)); return refreshNow(true); }, cancel: () => { close_(); prompt = null; focusNext = `timer:${c.id}`; paintAll(true); } });
        else if (editEntry?.cid === c.id) f = timeForm(card.id, c, { entry: editEntry.entry, done: () => { close_(); editEntry = null; flash(_t('已儲存：{0}', `${code} ${_t('工時')}`)); return refreshNow(true); }, cancel: () => { close_(); editEntry = null; paintAll(true); } });
        else if (timeOpen === c.id) f = timeForm(card.id, c, { done: () => { close_(); timeOpen = null; focusNext = `addtime:${c.id}`; flash(_t('已記錄工時：{0}', code)); return refreshNow(true); }, cancel: () => { close_(); timeOpen = null; focusNext = `addtime:${c.id}`; paintAll(true); } });
        if (!f) return null;
        f.classList.add('kb-nav-editing');
        const ins = f.querySelectorAll('input');           // hours, minutes, date, note: kept across repaints
        ['th', 'tm', 'td', 'tn'].forEach((p, i) => {
          const inp = ins[i], k = `${p}:${c.id}`;
          if (!inp) return;
          inp.dataset.k = k;
          if (drafts.has(k)) inp.value = drafts.get(k);
          inp.addEventListener('input', () => drafts.set(k, inp.value));
        });
        return f;
      })();
      const log = (s.entries || []).map(e => {
        const ed = e.can_delete && !e.running && !hist() ? el('button', { class: 'kb-comment-del', type: 'button', title: _t('修改'), 'aria-label': _t('修改'), dataset: { k: `te:${e.id}` }, html: svg('edit') }) : null;
        const del = e.can_delete && !e.running && !hist() ? el('button', { class: 'kb-comment-del', type: 'button', title: _t('刪除'), 'aria-label': _t('刪除'), dataset: { k: `tx:${e.id}` }, html: svg('trash') }) : null;
        ed?.addEventListener('click', () => { editEntry = { cid: c.id, entry: e }; timeOpen = null; focusNext = `tn:${c.id}`; paintAll(true); });
        del?.addEventListener('click', async () => {
          if (!confirm(_t('刪除這筆工時？'))) return;
          try { await api(`${base}/${c.id}/time/${e.id}`, { method: 'DELETE' }); flash(_t('已刪除工時')); await refreshNow(true); } catch (err) { toast(err.message, true); }
        });
        return el('div', { class: 'kb-nav-log' },
          el('span', { class: 'kb-nav-mono', text: e.work_date ? short(e.work_date) : '' }),
          el('b', { class: 'kb-nav-mono', text: e.running ? _t('計時中…') : fmtMin(e.minutes) }),
          el('span', { class: 'kb-nav-lognote' + (e.note ? '' : ' is-empty'), text: e.note || (e.running ? '' : _t('（沒有說明）')) }),
          people && e.user ? el('span', { class: 'kb-nav-logwho', text: TT.nameOf(e.user) }) : null, ed, del);
      });
      return el('section', { class: 'kb-nav-sbox kb-nav-time' },
        el('div', { class: 'kb-nav-time-head' }, el('h2', { class: 'kb-nav-h2', text: _t('工時') }), TT.helpTip(TIPS.timelog),
          el('span', { class: 'kb-nav-mono' + (est && spent > est ? ' is-over' : ''), text: `${fmtMin(spent)} / ${est ? fmtMin(est) : '—'}` })),
        timeBar(spent, est),
        all > spent ? el('p', { class: 'kb-nav-hint', text: _t('含下層 {0}', fmtMin(all)) }) : null,
        running ? el('div', { class: 'kb-nav-running' }, el('span', { text: _t('計時中') }), liveClock(running.elapsed, fetchedAt)) : null,
        others.length ? el('p', { class: 'kb-nav-hint', text: _t('{0} 計時中', others.map(e => TT.nameOf(e.user || {}) || _t('有人')).join(SEP)) }) : null,
        btns, form,
        log.length ? el('div', { class: 'kb-nav-logs' }, log) : el('p', { class: 'kb-nav-hint', text: _t('還沒有工時紀錄') }));
    }

    // ---- side: 排程 (milestone, predecessors with their lag, 共用時段, 實際開始, baseline); a predecessor is a link
    function schedState(c) {
      const st = V(c, 'status') || 'new', due = V(c, 'due_at'), tm = timing({ status: st, due_at: due });
      if (st === 'complete') return [_t('已完成'), 'is-ok'];
      if (st === 'canceled' || !due) return ['', ''];
      if (tm.due === 'overdue') return [_t('延誤 {0} 天', Math.max(1, dayDiff(now(), parse(due).date))), 'is-late'];
      const slip = c.task.base_due ? dayNum(due) - dayNum(c.task.base_due) : 0;
      return slip > 0 ? [_t('延誤 {0} 天', slip), 'is-late'] : [_t('準時'), 'is-ok'];
    }
    function schedSection(c) {
      const s = c.task, [state, cls] = schedState(c);
      return sideBox('kb-nav-sched', schedOpen, () => { schedOpen = !schedOpen; TT.store.set('kb-nav-sched-open', schedOpen); focusNext = 'toggle:kb-nav-sched'; paintAll(true); },
        _t('排程（甘特）'), state, cls, () => scheduleBlock({ key: `s:${c.id}`, editable: !!s.can_edit && !hist(), onDep: goDep, sub: !!s.can_edit && !hist() && cardNow().can_edit !== false,
          item: { ...s, milestone: !!V(c, 'milestone'), deps: V(c, 'deps') || [], win: V(c, 'win') ?? null, started_at: V(c, 'started_at') ?? null, due_at: V(c, 'due_at'),
            start_at: V(c, 'start_at') ?? null, base_start: V(c, 'base_start') ?? null, base_due: V(c, 'base_due') ?? null },
          onChange: (part, all) => {
            if (part.milestone && !V(c, 'due_at')) { toast(_t('里程碑需要到期日'), true); paintAll(true); return; }
            put(c, part, part.deps ? { deps: all.deps } : part);       // the predecessors keep their names on screen
          } }).el, TIPS.sched);
    }
    /** a predecessor: in this card, go there; a subtask of another card: its task window; a card: its editor */
    async function goDep(d) {
      const m = /^([ts]):(\d+)$/.exec(d.key || '');
      if (!m) return;
      const id = Number(m[2]);
      if (m[1] === 't') { if (id === card.id) go(null); else requestClose(() => openTask(id)); return; }
      if (byId(id)) { go(id); return; }
      let cardId = d.card;
      if (!cardId) cardId = (await ganttRows().catch(() => [])).find(r => r.id === id)?.card;
      if (cardId) requestClose(() => openTaskWindow(cardId, id)); else toast(_t('找不到這個前置任務'), true);
    }

    // ---- side: 提醒與附件
    function remindSection(c) {
      const s = c.task, rv = V(c, 'remind'), due = V(c, 'due_at');
      const files = [...(c.images || []), ...(uploads.get(c.id) || []).filter(x => !(c.images || []).some(y => y.id && y.id === x.id))];
      const rText = rv == null ? _t('不提醒') : (REMINDS.find(r => r[0] === String(rv)) || [, String(rv)])[1];
      const canFiles = !!c.can_edit_body && !hist();
      const body = () => {
        let ctl;
        if (s.can_edit && !hist()) {
          ctl = el('select', { class: 'select input-sm', 'aria-label': _t('提醒'), dataset: { k: `remind:${c.id}` }, disabled: !due },
            REMINDS.map(([v, l]) => el('option', { value: v, text: l })));
          ctl.value = rv == null ? '' : String(rv);
          ctl.addEventListener('change', () => put(c, { remind: ctl.value === '' ? null : Number(ctl.value) }));
        } else ctl = roText(rText);
        const hintOf = (d, r) => {
          const rm = d ? remindMoment({ due_at: d, remind: r ?? null }) : null;
          return d ? _t('到期：{0}{1} · {2}', fmt(d, true), d.includes('T') ? '' : _t('（當天結束前）'), rm ? _t('提醒：') + fmtMoment(rm) : _t('不提醒')) : _t('沒有到期日就不會提醒');
        };
        const hint = el('p', { class: 'kb-nav-hint kb-nav-live', text: hintOf(due, rv) });
        // the due date was changed while a box keeps the pane from repainting: the hint and the select follow it
        hint.live = () => { const d = V(c, 'due_at'); hint.textContent = hintOf(d, V(c, 'remind')); if (ctl.tagName === 'SELECT') ctl.disabled = !d; };
        const add = canFiles ? el('button', { class: 'btn btn-sm', type: 'button', dataset: { k: `addfile:${c.id}` }, html: svg('paperclip') + TT.esc(_t('＋ 附加檔案')) }) : null;
        add?.addEventListener('click', () => pickFiles(list => addFiles(c, list)));
        return el('div', { class: 'kb-nav-remind' },
          el('label', { class: 'kb-nav-field' }, el('span', { class: 'kb-sf-l' }, _t('提醒'), TT.helpTip(TIPS.remind)), ctl),
          hint,
          el('div', { class: 'kb-nav-field' }, el('span', { class: 'kb-sf-l', text: _t('附件') }),
            files.length ? thumbs(files, { size: 'sm', onRemove: canFiles ? im => removeFile(c, im) : null }) : el('span', { class: 'kb-nav-hint', text: _t('沒有附件') })),
          add ? el('div', { class: 'kb-nav-btns is-start' }, add, el('span', { class: 'kb-nav-hint', text: _t('也可以貼上（Ctrl+V）或拖進來；加入後立即儲存') })) : null);
      };
      return sideBox('kb-nav-remindbox', remindOpen, () => { remindOpen = !remindOpen; TT.store.set('kb-nav-remind-open', remindOpen); focusNext = 'toggle:kb-nav-remindbox'; paintAll(true); },
        _t('提醒與附件'), `${rText}${DOT}${_t('附件 {0}', files.length)}`, '', body);
    }
    async function addFiles(c, list) {
      if (!uploads.has(c.id)) uploads.set(c.id, []);
      const arr = uploads.get(c.id);
      remindOpen = true;
      for (const f of list) {
        const item = { ...localItem(f), file: null, uploading: true };
        arr.push(item);
        paintAll();
        try {
          const form = new FormData();
          form.append('file', f, f.name || 'image.png'); form.append('target', 'comment'); form.append('comment_id', String(c.id));
          Object.assign(item, await api(`/api/tasks/${card.id}/images`, { method: 'POST', form }), { uploading: false });
          flash(_t('已附加：{0}', f.name || _t('圖片')));
        } catch (e) { toast(e.message, true); arr.splice(arr.indexOf(item), 1); }
      }
      await refreshNow();
      uploads.set(c.id, arr.filter(x => x.uploading));
      paintAll();
    }
    async function removeFile(c, im) {
      if (!confirm(_t('移除「{0}」？', im.name || _t('這個附件')))) return;
      try {
        await api(`/api/tasks/${card.id}/images/${im.id}`, { method: 'DELETE' });
        // gone from the item now: a repaint before the items come back (the card's refetch) does not ask for it again
        for (const x of [c, byId(c.id)]) if (x?.images) x.images = x.images.filter(y => y.id !== im.id);
        flash(_t('已移除：{0}', im.name || _t('這個附件')));
        await refreshNow(true);
      }
      catch (e) { toast(e.message, true); }
    }

    // ================================================================ search: by number or name; Enter picks
    const found = text => {
      const v = text.trim().toLowerCase();
      if (!v) return [];
      const list = subs().map(c => ({ c, code: codeOf(c).toLowerCase(), title: titleOf(c).toLowerCase() }));
      const exact = list.filter(x => x.code && x.code === v);
      const rest = list.filter(x => !exact.includes(x) && ((x.code && x.code.startsWith(v)) || x.title.includes(v)));
      return [...exact, ...rest].slice(0, 8).map(x => x.c);
    };
    function paintHits() {
      const on = !!q.trim() && document.activeElement === qIn;
      hits.hidden = !on;
      qIn.setAttribute('aria-expanded', String(on));
      search.classList.toggle('is-open', on);
      if (!on) { qIn.removeAttribute('aria-activedescendant'); return; }
      const list = found(q);
      hit = Math.max(0, Math.min(hit, list.length - 1));
      hits.replaceChildren(...(list.length ? list.map((c, i) => {
        const st = STATUS[V(c, 'status')] || STATUS.new;
        const b = el('div', { class: 'kb-nav-hit' + (i === hit ? ' is-on' : ''), role: 'option', id: `kb-nav-hit-${i}`, 'aria-selected': String(i === hit), style: { '--c': st.color } },
          el('span', { class: 'kb-nav-dot', 'aria-hidden': 'true' }), el('span', { class: 'kb-nav-code', text: codeOf(c) }), el('span', { class: 'kb-nav-rtitle', text: titleOf(c) }));
        b.addEventListener('mousedown', e => { e.preventDefault(); pick(c); });
        return b;
      }) : [el('div', { class: 'kb-nav-nohit', text: _t('找不到「{0}」', q.trim()) })]));
      if (list.length) qIn.setAttribute('aria-activedescendant', `kb-nav-hit-${hit}`); else qIn.removeAttribute('aria-activedescendant');
    }
    function clearSearch() { q = ''; qIn.value = ''; hit = 0; paintHits(); }
    function pick(c) { clearSearch(); qIn.blur(); go(c.id, { key: true }); }
    qIn.addEventListener('input', () => { q = qIn.value; hit = 0; paintHits(); });
    qIn.addEventListener('focus', paintHits);
    qIn.addEventListener('blur', () => setTimeout(paintHits, 0));
    qIn.addEventListener('keydown', e => {
      if (ime(e)) return;
      if (e.key === 'Escape') { if (q) { e.preventDefault(); e.stopPropagation(); clearSearch(); } return; }
      if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && !hits.hidden) {
        e.preventDefault(); e.stopPropagation();
        const n = found(q).length;
        if (n) { hit = (hit + (e.key === 'ArrowDown' ? 1 : -1) + n) % n; paintHits(); }
        return;
      }
      if (e.key === 'Enter') {
        e.preventDefault(); e.stopPropagation();
        const list = found(q), c = list[hit] || list[0];
        if (c) pick(c);
      }
    });

    // ================================================================ keys, paste / drop, closing
    /** ↑ ↓ ← → and / when no box has the focus (and nothing is on top of the window): the window's, not the page's
     *  (the command palette does not open; the image viewer, on top, keeps its arrows) */
    const onKeyCap = e => {
      // ("/" needs Shift on some keyboards: still the window's search, not the page's command palette)
      if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', '/'].includes(e.key) || e.altKey || e.ctrlKey || e.metaKey || (e.shiftKey && e.key !== '/') || ime(e) || e.defaultPrevented) return;
      if (TT.topModal() !== wrap || TT.popupOpen(e.key) || document.querySelector('.kb-menu, .help-bubble')) return;   // a menu has its own arrows
      const a = document.activeElement;
      if (isField(a) || a?.closest?.('.rt, .kb-nav-editing')) return;
      if (e.key === '/') { e.preventDefault(); e.stopPropagation(); qIn.focus(); qIn.select(); return; }
      if (!loaded) return;
      const c = byId(cur);
      let to;                                                // undefined: stay
      if (e.key === 'ArrowRight') to = kids(c ? c.id : null)[0]?.id;
      else if (e.key === 'ArrowLeft') to = c ? c.task_parent_id || null : undefined;
      else if (c) {
        const sib = kids(c.task_parent_id || null), i = sib.findIndex(x => x.id === c.id);
        to = sib[i + (e.key === 'ArrowDown' ? 1 : -1)]?.id;
      }
      if (to === undefined) return;
      e.preventDefault(); e.stopPropagation();
      go(to, { key: true });
    };
    /** Esc that nothing in the window took (a menu, the search, an edit box take it first): close */
    const onKeyEsc = e => {
      if (e.key !== 'Escape' || e.defaultPrevented || ime(e) || TT.topModal() !== wrap || TT.popupOpen(e.key)) return;
      e.preventDefault();
      requestClose();
    };
    const onTab = tabInside(wrap, box);
    document.addEventListener('keydown', onKeyCap, true);
    document.addEventListener('keydown', onKeyEsc);
    document.addEventListener('keydown', onTab);
    wrap.addEventListener('mousedown', e => { if (e.target === wrap) requestClose(); });
    xBtn.addEventListener('click', () => requestClose());
    full.addEventListener('click', () => requestClose(() => openEditor(cardNow())));

    // paste / drop files: the item shown gets them (提醒與附件)
    const fileTarget = () => { const c = byId(cur); return c && c.can_edit_body && !hist() ? c : null; };
    wrap.addEventListener('paste', e => {
      const items = [...(e.clipboardData?.items || [])].filter(i => i.kind === 'file');
      const c = fileTarget();
      if (!items.length || !c) return;
      e.preventDefault();
      const ok = attachFiles(items);
      if (ok.length) addFiles(c, ok);
    });
    const hasFiles = e => [...(e.dataTransfer?.types || [])].includes('Files');
    wrap.addEventListener('dragenter', e => { if (hasFiles(e)) e.stopPropagation(); });     // not the page's "add a link" overlay
    wrap.addEventListener('dragover', e => {
      if (!hasFiles(e)) return;
      e.preventDefault(); e.stopPropagation();
      const c = fileTarget();
      e.dataTransfer.dropEffect = c ? 'copy' : 'none';
      dropMask.hidden = !c;
      if (c) dropMask.textContent = _t('放開：附加到 {0}', nameOf(c));
    });
    wrap.addEventListener('dragleave', e => { if (e.target === wrap || !wrap.contains(e.relatedTarget)) dropMask.hidden = true; });
    wrap.addEventListener('drop', e => {
      if (!hasFiles(e)) return;
      e.preventDefault(); e.stopPropagation();
      dropMask.hidden = true;
      const c = fileTarget(), ok = c ? attachFiles(e.dataTransfer.files) : [];
      if (c && ok.length) addFiles(c, ok);
    });

    /** something typed and not saved or sent (a comment, an add box, a time form …) */
    const hasDraft = () => [...drafts.values()].some(v => String(v ?? '').trim());
    let closing = false;
    /** Save what is open, wait for the saves, then ask when something failed or was typed and not sent. */
    async function requestClose(after) {
      if (closing || !wrap.isConnected) return;
      closing = true;
      try {
        const a = document.activeElement;
        if (wrap.contains(a) && a.matches?.('input')) a.blur();          // a date, the estimate, a title: saved on leaving
        if (titleEditing != null) commitTitle(false);
        if (descEditing != null) commitDesc(false);
        await Promise.all([sv.flush(), bodySv.flush()]);
        if (!wrap.isConnected) return;
        if ((sv.failed().length || bodySv.failed().length || hasDraft()) && !(await askBox(_t('有尚未儲存或送出的內容，仍要關閉？'), _t('仍要關閉')))) return;
        close(); after?.();
      } finally { closing = false; }
    }
    function close() {
      wrap.remove();
      document.removeEventListener('keydown', onKeyCap, true);
      document.removeEventListener('keydown', onKeyEsc);
      document.removeEventListener('keydown', onTab);
      document.removeEventListener('tt:tasks', onTasks);
      document.removeEventListener('pointerup', onUp, true);
      document.removeEventListener('pointercancel', onUp, true);
      document.querySelectorAll('.kb-menu').forEach(m => m.close?.(false));
      unwatchDesc?.();
      clearTimeout(soonT); clearTimeout(boardT); clearTimeout(refreshT); clearTimeout(flashT);
      if (!document.querySelector('.modal:not([hidden])')) document.body.classList.remove('modal-open');
      giveBack();
    }

    // a change made elsewhere (other people, the portable copy's sync, the board): fetch the items again
    let refreshT = null;
    const onTasks = () => {
      clearTimeout(refreshT);
      refreshT = setTimeout(() => {
        if (!wrap.isConnected) return;
        const fresh = find(card.id);
        if (!fresh) return;
        card = fresh;
        const s = sigOf(fresh);
        if (s !== lastSig) { lastSig = s; loadComments(); } else paintAll();
      }, 120);
    };
    document.addEventListener('tt:tasks', onTasks);
    document.body.append(wrap);
    document.body.classList.add('modal-open');
    detail.append(el('p', { class: 'kb-nav-empty', text: _t('載入中…') }));
    paintHead();
    loadComments(true).then(() => { lastSig = sigOf(find(card.id)); });
  }

  return { confirmClosing, openSubs, canceledAbove, rangeTools, rangeOf, setRange, rangeText, get range() { return range; }, TIPS, deleteCard, init, load, refresh, openNavigator, openTaskWindow, exportByPeople, exportReport, ganttRows, baselineText, save, projectAnalysis, isProject, PROBLEM_ZH, get meInfo() { return meInfo; }, mount, mountBell, openEditor, openTask, exportXlsx, importXlsx, setSelecting, get selecting() { return selecting; }, searchCards, cardHit, alerts, summary, timing, nextDue, repeatText, STATUSES, get tasks() { return tasks; }, find, all, remember, historyHours, historyText };
})();
