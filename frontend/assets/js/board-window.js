/* IPMS — task board: the task window (任務視窗): one card's subtasks level by level; its parts are in board-window-*.js. */
import { ime, meInfo, SEP, STATUS } from './board-core.js';
import { fmt, hm, timing } from './board-dates.js';
import { find, load, noCard, remember, reread } from './board-data.js';
import { attachFiles } from './board-files.js';
import { askBox, closeOpenWork, fieldSaver, focusBack, tabInside } from './board-controls.js';
import { SUB_NAMES, subtaskSaver } from './board-subtask.js';
import { askPermission } from './board-alerts.js';
import { openEditor } from './board-editor.js';
import { editorKit } from './board-editor-kit.js';
import { windowComments, windowLists } from './board-window-lists.js';
import { windowDetail } from './board-window-detail.js';
import { windowSides } from './board-window-sides.js';

const { api, el, svg, toast } = TT;

// ------------------------------------------------------------ task window (navigator)
// 任務視窗: a header (位置 as buttons, 搜尋, the save status, 完整編輯, ×), then three panes, each painted on its own:
// col1 = the items of the level above the parent (with the card, or that item, on top), col2 = the parent's items
// (with an add box), and the detail of the one item chosen (`cur`): its header, facts, lower items, description,
// comments, and on the side 工時, 排程 and 提醒與附件. Without an item the detail is the card's overview (its
// subtasks, description and comments). Every field saves on its own; a repaint keeps each pane's scroll position
// and focus. Keys, when no box has the focus: ↑ ↓ same level, ← up, → first item below, / search.

/** The task window on card cardId at subtask subId (the card's overview without one); fetches a card not on the board. */
export async function openTaskWindow(cardId, subId = null) {
  let t = find(cardId);
  if (!t) { await load(true).catch(() => {}); t = find(cardId); }
  if (!t) t = await api(`/api/tasks/${cardId}`).then(x => { remember([x]); return x; }).catch(() => null);   // a history case
  if (t) openNavigator(t, subId ? [subId] : []); else noCard();
}

export function openNavigator(card, startPath = []) {
  if (closeOpenWork(() => openNavigator(card, startPath))) return;
  const giveBack = focusBack(), start = Number(startPath[startPath.length - 1]) || null;
  // made with Vue (ui/src/window), unless that is switched off or could not be drawn: then the one below, as before
  if (window.TTProfile?.vuePages && window.TTVue?.open?.('window', { kit: editorKit(), card, start, giveBack })) return;
  const nav = { card };   // what the parts of this window share (nav.x is always the present value)
  const people = !!meInfo.people;
  const base = `/api/tasks/${nav.card.id}/comments`;
  nav.threads = []; let loaded = false; nav.fetchedAt = Date.now();
  nav.cur = start;                     // the item in the detail pane (null: the card)
  const asked = nav.cur;
  let q = '', hit = 0;                 // search text, the result Enter picks
  nav.titleEditing = null;             // the item whose title is a box
  nav.descEditing = null;              // the item whose description is being edited
  nav.editCmt = null; nav.replyOpen = null;            // a comment being edited, a card comment being answered
  nav.timeOpen = null; nav.editEntry = null; nav.prompt = null;   // + 記錄 (item id), an entry being fixed { cid, entry }, the note asked after ■
  nav.schedOpen = TT.store.get('kb-nav-sched-open', true) !== false;
  nav.remindOpen = TT.store.get('kb-nav-remind-open', false) === true;
  nav.focusNext = null;                // data-k to focus after the next paint
  let lastChain = [];                  // the item shown and the ones above it (ids, top first)
  const drafts = new Map();            // typed, not saved or sent yet (data-k → text): kept across repaints
  const sending = new Set();           // comments on their way (data-k): a box painted again meanwhile cannot send it twice
  const uploads = new Map();           // item id → files on their way
  const descSent = new Map(), descBase = new Map();   // a description on its way / saved last { v, at }

  const cardNow = () => find(nav.card.id) || nav.card;
  const here = { shut: () => requestClose() };          // the address of the page is this item's while the window is open
  const showAt = () => TT.cardAt.show(here, nav.card.id + (nav.cur == null ? '' : '/s/' + nav.cur));
  const hist = () => !!cardNow().history;
  const stText = s => (TT_LANG === 'en' ? s.label : `${s.label} ${s.zh}`);
  const short = v => (v ? fmt(v.slice(0, 10)) : '');

  // ---- the card's items
  const subs = () => nav.threads.filter(c => c.task);
  const byId = id => (id == null ? null : nav.threads.find(c => c.id === id && c.task) || null);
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
  const sv = subtaskSaver(nav.card.id, { after: (c, ok) => (ok ? soon() : paintAll()), onState: () => paintStatus(), row: id => byId(id) });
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
    get fetchedAt() { return nav.fetchedAt; },
    prompt: () => null,                // asked in the 工時 box, not in the facts
    setPrompt: v => { nav.prompt = v; },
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
    // typing in a box here: later. A button held down (its click would be lost): later too, even when forced
    const held = pressed && pane.contains(pressed);
    if (held || (!force && inside && isField(a))) {
      pane.dataset.later = force || pane.dataset.later === 'force' ? 'force' : '1';
      if (held && force) { const was = pressed; setTimeout(() => { if (pressed === was) onUp(); }, 1500); }   // a press that never ends
      pane.querySelectorAll('.kb-nav-live').forEach(n => n.live?.());   // texts that follow other fields (the reminder hint) stay right meanwhile
      return false;
    }
    delete pane.dataset.later;
    // the focus in a rich box: the key is its textarea's, right before it
    const key = inside ? (a.closest('.rt, .mention-editor')?.previousElementSibling || a.closest('[data-k]'))?.dataset.k : null;
    const top = pane.scrollTop;
    pane.replaceChildren(...build().filter(Boolean));
    pane.scrollTop = top;
    for (const want of [nav.focusNext, key, landing]) {     // the next one when it is not here, or off: the timer's button is until the items have been read, and gets the focus with the painting after that
      const n = want && pane.querySelector(`[data-k="${CSS.escape(want)}"]`);
      const f = n && (n.matches('button, input, select, textarea, [tabindex]') ? n : n.querySelector('textarea, input, select, button'));
      if (!f || f.disabled) continue;
      if (nav.focusNext === want) nav.focusNext = null;
      if (f.tagName === 'TEXTAREA') { landing = want; setTimeout(() => f.isConnected && f.focus(), 0); }      // a rich box is put in place first
      else f.focus({ preventScroll: true });
      break;
    }
    return true;
  }
  // data-k of a text box about to get the focus (its editor takes it a frame later): painted again before that, it
  // still does; over once the focus has landed or the person clicks somewhere
  let landing = null;
  wrap.addEventListener('focusin', () => { landing = null; });
  let pressed = null;                  // the element a mouse button / finger is down on
  const later = p => setTimeout(() => {
    if (!p.dataset.later || pressed) return;
    if (p.dataset.later === 'force') paintAll(true);
    else if (!(p.contains(document.activeElement) && isField(document.activeElement))) paintAll();
  }, 0);
  for (const p of [col1, col2, detail]) p.addEventListener('focusout', () => later(p));
  const onDown = e => { pressed = e.target; landing = nav.focusNext = null; };       // the person goes elsewhere
  const onUp = () => { if (!pressed) return; pressed = null; [col1, col2, detail].forEach(later); };
  wrap.addEventListener('pointerdown', onDown);
  document.addEventListener('pointerup', onUp, true);
  document.addEventListener('pointercancel', onUp, true);
  function paintAll(force = false) {
    if (!loaded || !wrap.isConnected) return;
    if (nav.cur != null && byId(nav.cur)) lastChain = chain(nav.cur).map(x => x.id);   // a deleted item falls back to the nearest one above
    paintHead();
    panes.classList.toggle('is-root', nav.cur == null);
    paintPane(col1, col1Items, force);
    paintPane(col2, col2Items, force);
    paintPane(detail, () => (nav.cur == null ? overviewItems() : detailItems(byId(nav.cur))), force);
  }

  // ---- header: 位置, the save status, the read-only note
  function paintHead() {
    const items = [{ id: null, code: '', title: cardNow().title }, ...(nav.cur != null ? chain(nav.cur) : []).map(c => ({ id: c.id, code: codeOf(c), title: titleOf(c) }))];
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
    const c = byId(nav.cur);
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
    if (nav.titleEditing != null) commitTitle(false);
    if (nav.descEditing != null) commitDesc(false);
    const moved = id !== nav.cur;
    nav.cur = id;
    showAt();
    nav.editCmt = nav.replyOpen = nav.timeOpen = nav.editEntry = null;
    clearSearch();
    paintAll(true);
    if (moved) detail.scrollTop = 0;
    if (moved && wrap.scrollTop) wrap.scrollTop = 0;          // phones: the window scrolls as a whole (in .modal)
    const a = document.activeElement;
    if (key || !a || a === document.body || !wrap.contains(a)) focusCur(key);
  }
  /** the row of the item chosen (col2, else col1), else the detail's title */
  function focusCur(scroll = true) {
    const k = `row:${nav.cur}`;
    const row = [col2, col1].map(p => p.querySelector(`[data-k="${CSS.escape(k)}"]`)).find(n => n && n.offsetParent);
    const n = row || detail.querySelector('.kb-nav-title');
    n?.focus({ preventScroll: true });
    if (row && scroll) row.scrollIntoView({ block: 'nearest' });
  }

  // ---- loading
  let askedSeq = 0, shownSeq = 0, lastSig = null;
  const sigOf = t => (t ? JSON.stringify([t.comments, t.subtasks || null, t.updated_at || null]) : null);
  async function loadComments(force = false) {
    const my = ++askedSeq, says = sigOf(find(nav.card.id));
    try {
      const at = Date.now();
      const list = await api(base);
      if (!wrap.isConnected) return;
      if (my < shownSeq) { if (force) paintAll(true); return; }        // newer ones are here, but not painted while a box was typed in
      shownSeq = my;
      lastSig = says;                                                  // as the card was before they were asked for: what came after it is not in them for certain
      nav.threads = list; nav.fetchedAt = Date.now();
      sv.fresh(at);
      for (const [k, b] of descBase) if (b.at < at) descBase.delete(k);
      paths = TT.wbs.paths(subs().sort(byOrder), x => x.task_parent_id);
      const first = !loaded;
      loaded = true;
      if (nav.cur != null && !byId(nav.cur)) {                         // gone (deleted, made a comment again): the nearest item above
        if (first && asked != null) toast(_t('找不到這個子任務，已改為顯示整張卡片'), true);
        nav.cur = [...lastChain].reverse().find(id => byId(id)) ?? null;
        showAt();
        force = true;
      }
      if (nav.prompt && !byId(nav.prompt.cid)) nav.prompt = null;
      paintAll(force);
      if (first && !wrap.contains(document.activeElement)) { if (nav.cur != null) focusCur(); else detail.querySelector('.kb-nav-title')?.focus({ preventScroll: true }); }
    } catch (e) {
      if (!loaded) detail.replaceChildren(el('p', { class: 'kb-nav-empty', text: e.message })); else toast(e.message, true);
    }
  }
  async function refreshCard() {
    try {
      const fresh = await reread(nav.card.id);
      nav.card = fresh;
      paintAll();
    } catch { /* the board's reload brings it */ }
  }
  /** the card first, so that nothing somebody else adds between the two is taken for shown */
  async function both(force) { await refreshCard(); await loadComments(force); }
  let soonT = null, boardT = null;
  function boardSoon() {
    clearTimeout(boardT);
    boardT = setTimeout(() => load(true).catch(() => {}), 1000);          // onTasks then sees what somebody else changed meanwhile
  }
  /** after a field was saved: the items (150 ms), the card, the board (1 s) */
  function soon() { clearTimeout(soonT); soonT = setTimeout(both, 150); boardSoon(); }
  /** after adding, deleting, a comment or the timer: now */
  async function refreshNow(force = true) { clearTimeout(soonT); await both(force); boardSoon(); }
  Object.assign(nav, { people, base, drafts, sending, uploads, descSent, descBase, cardNow, hist, stText, short, subs, byId, kids, codeOf, parentOf, below, V,
    titleOf, nameOf, lateOf, roll, treeMinutes, canAdd, isField, sv, bodySv, put, kit, full, detail, wrap, flash, paintAll, go, focusCur, soon, refreshNow });
  windowLists(nav);
  const { col1Items, col2Items } = nav;
  windowComments(nav);
  windowDetail(nav);
  const { overviewItems, detailItems, commitTitle, commitDesc } = nav;
  windowSides(nav);
  const { addFiles } = nav;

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
    const c = byId(nav.cur);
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
  const fileTarget = () => { const c = byId(nav.cur); return c && c.can_edit_body && !hist() ? c : null; };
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
      if (nav.titleEditing != null) commitTitle(false);
      if (nav.descEditing != null) commitDesc(false);
      await Promise.all([sv.flush(), bodySv.flush()]);
      if (!wrap.isConnected) return;
      if ((sv.failed().length || bodySv.failed().length || hasDraft()) && !(await askBox(_t('有尚未儲存或送出的內容，仍要關閉？'), _t('仍要關閉')))) return;
      close(); after?.();
    } finally { closing = false; }
  }
  function close() {
    wrap.remove();
    TT.cardAt.gone(here);
    document.removeEventListener('keydown', onKeyCap, true);
    document.removeEventListener('keydown', onKeyEsc);
    document.removeEventListener('keydown', onTab);
    document.removeEventListener('tt:tasks', onTasks);
    document.removeEventListener('pointerup', onUp, true);
    document.removeEventListener('pointercancel', onUp, true);
    document.querySelectorAll('.kb-menu').forEach(m => m.close?.(false));
    nav.unwatchDesc?.();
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
      const fresh = find(nav.card.id);
      if (!fresh) return;
      nav.card = fresh;
      const s = sigOf(fresh);
      if (s !== lastSig) { lastSig = s; loadComments(); } else paintAll();
    }, 120);
  };
  document.addEventListener('tt:tasks', onTasks);
  document.body.append(wrap);
  showAt();
  document.body.classList.add('modal-open');
  detail.append(el('p', { class: 'kb-nav-empty', text: _t('載入中…') }));
  Object.assign(nav, { requestClose });
  paintHead();
  loadComments(true);
}
