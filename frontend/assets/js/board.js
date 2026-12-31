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
import { afterPress, boards, canceledAbove, CLOSED, commentsOf, confirmClosing, expanded, alongBelow, choosing, alongSubs, ime, involvement, isBlocked, isSummary, leadOf, loading, meInfo, openBelow, openSubs, progressOf,
  now, pad, putMeInfo, putSettings, putStarted, SEP, setTagFilter, SUMMARY_HINT, started, STATUS, STATUSES, stName, tagChip, tagColor, tagFilter, tagPass, tasks, wipLevel, TAKES } from './board-core.js';
import { blockedText, fmt, fmtMin, fmtMoment, nextDue, remindMoment, repeatText, timing } from './board-dates.js';
import { all, byStatus, deleteCard, find, historyHours, historyText, isProject, load, loadNotes, moveTo, noCard, openTask, askMember, projectAnalysis, projectPerson, projHealth, remember, save,
  setCollabDone, sweep } from './board-data.js';
import { baselineText, ganttRows, PROBLEM_ZH, projectBlock, TIPS } from './board-schedule.js';
import { alerts, mountBell, pressBell, refreshAlerts, watchBell } from './board-alerts.js';
import { range, rangeChip, rangeKit, rangeOf, rangeText, rangeTools, rangeWhy, setRange } from './board-period.js';
import { exportByPeople, exportReport, exportXlsx, importXlsx, intoProject, putMine, paintColCheck, selecting, selection, setSelecting, toggleSelect } from './board-export.js';
import { askBox, menuButton } from './board-controls.js';
import { openEditor } from './board-editor.js';
import { openNavigator, openTaskWindow } from './board-window.js';

const { api, el, svg, toast } = TT;

async function init(s) {
  putSettings(s || {});
  if (started) return;
  putStarted(true);
  putMeInfo(await TT.me());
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
  /** Where the card is dropped in a list: [the card after the placeholder or null, the cards shown there without it] */
  const placeIn = (list, id) => {
    const cards = [...(list?.children || [])].filter(k => (k.classList.contains('kb-card') && Number(k.dataset.id) !== id) || k === placeholder), at = cards.indexOf(placeholder);
    return [at < 0 || at === cards.length - 1 ? null : Number(cards[at + 1].dataset.id), cards.filter(k => k !== placeholder).map(k => Number(k.dataset.id))];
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
  /** The columns grow and open under the pointer: without this, a card that is let go just then is not dropped. */
  const enter = (e, may) => { if (drag && may) { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; } };
  root.addEventListener('dragenter', e => enter(e, !lanes && colAt(e.clientX)));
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
    const id = drag.id, place = placeIn(c.querySelector('.kb-list'), id);
    drag = null;
    placeholder.remove();
    setOver(null);
    moveTo(id, c.dataset.status, ...place);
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
    const at = document.activeElement, chosen = at?.matches('.kb-card') && root.contains(at) ? at.dataset.id : null;      // the card the keyboard is on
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
    if (chosen) root.querySelector(`.kb-card[data-id="${chosen}"]`)?.focus({ preventScroll: true });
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
    list.addEventListener('dragenter', e => enter(e, drag?.lane === list.parentElement.dataset.person));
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
      const id = drag.id, place = placeIn(list, id);
      drag = null;
      placeholder.remove();
      list.classList.remove('drop-over');
      moveTo(id, s.key, ...place);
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
    const said = commentsOf(t);
    if (!people.length && !said && !t.mentions?.length) return null;
    return el('div', { class: 'kb-people' },
      said ? el('span', { class: 'kb-meta', title: _t("{0} 則留言", said), html: svg('message') + said }) : null,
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
function hitText(r) {
  const st = STATUS[r.status] || STATUSES[2];
  return { color: st.color, sub: [stName(st), r.due_at ? _t("到期 {0}", fmt(r.due_at, true)) : null,
    r.match !== '標題' ? _t('{0}：{1}', MATCH_FIELD[r.match] || r.match, r.snippet) : null].filter(Boolean).join('  ·  ') };
}
function cardHit(r, { compact = false } = {}) {
  const { color, sub } = hitText(r);
  return el('div', { class: 'kb-hit' + (compact ? ' compact' : '') },
    el('span', { class: 'kb-hit-tile', style: { '--st': color }, html: svg('kanban') }),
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

/** For the board page made with Vue (ui/src/pages/Board.vue): the same pieces mount() uses. What changes is read when it is used:
 *  a value taken once would stay as it was. */
const kit = { STATUS, STATUSES, CLOSED, SEP, boards, selection, ime, stName, wipLevel, involvement, isBlocked, isSummary, leadOf, progressOf, tagPass, tagColor, setTagFilter,
  blockedText, fmt, fmtMin, fmtMoment, remindMoment, repeatText, timing, byStatus, isProject, moveTo, projHealth, PROBLEM_ZH, rangeOf, rangeWhy, toggleSelect, intoProject,
  menuButton, commentsOf, confirmClosing, canceledAbove, choosing, alongBelow, alongSubs, TAKES, openBelow, SUMMARY_HINT, openNavigator, deleteCard, now, pad,
  period: rangeKit, get tagFilter() { return tagFilter; } };

window.TTBoard = { kit, afterPress, confirmClosing, choosing, alongSubs, openSubs, canceledAbove, rangeTools, rangeOf, setRange, rangeText, get range() { return range; }, TIPS, deleteCard, init, load, refresh, openNavigator, openTaskWindow, noCard, exportByPeople, exportReport, ganttRows, baselineText, save, askBox, askMember, projectPerson, putMine, projectAnalysis, isProject, PROBLEM_ZH, get meInfo() { return meInfo; }, mount, mountBell, pressBell, watchBell, openEditor, openTask, exportXlsx, importXlsx, setSelecting, get selecting() { return selecting; }, searchCards, cardHit, hitText, alerts, summary, timing, nextDue, repeatText, STATUSES, get tasks() { return tasks; }, find, all, remember, historyHours, historyText };
