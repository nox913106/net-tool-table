/* IPMS — task board: what the card editor and the task window share: menus, questions, saving a field by itself,
   and moving, converting and deleting a subtask. */

import { SEP } from './board-core.js';
import { fmtMin } from './board-dates.js';

const { api, el, svg, toast } = TT;

/** 「AI 建議」: suggested content, execution flow and screenshots for this card / subtask (app/ai_assist.py);
 *  「加到說明」 appends the text to descBox and fires its input event, so the box's own saving picks it up
 *  (the card editor's autosave, the task window's description draft). Shown only when AI is on. */
export function aiSuggestBtn(target, descBox) {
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
export function fieldSaver(send, onState = () => {}) {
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
export function refocus(from, root) {
  if (!from || from === document.body) return;
  const k = from.dataset?.k;
  const n = from.isConnected ? from : k && root ? root.querySelector(`[data-k="${CSS.escape(k)}"]`) : null;
  n?.focus({ preventScroll: true });
}
/** A button that opens kbMenu(items()) and closes it again on a second click. */
export function menuButton(btn, items, label) {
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
export function askBox(msg, yes, { primary = false } = {}) {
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
export function canMoveSub(c, t) {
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
export function movePicker(anchor, c, t) {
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
export const askDeleteComment = (n = 0) => TT.confirmDanger({ title: n ? _t('刪除這則留言與 {0} 則回覆？', n) : _t('刪除這則留言？'), lines: [_t('刪除後無法復原。')] });
/** Ask first (TT.confirmDanger): what goes with item c; with items below it (any level) the word must be typed. */
export function askDeleteSub(c, t) {
  const { items, mins, files, notes } = goesWith(c, t);
  const parts = [mins ? _t('記錄的工時 {0}', fmtMin(mins)) : '', notes ? _t('留言 {0} 則', notes) : '', files ? _t('附件 {0} 個', files) : ''].filter(Boolean);
  return TT.confirmDanger({ title: _t('刪除「{0}」？', t.titleOf(c)), type: items.length ? _t('刪除') : '',
    lines: [items.length ? _t('底下 {0} 個子任務也會一起刪除。', items.length) : '',
      parts.length ? _t('一起刪除：{0}。', parts.join(SEP)) : '', _t('刪除後無法復原。')] });
}
/** Where to go once item c is deleted: the next item at its level, else the one before, else the one above (null: the card). */
export function afterDelete(c, kids) {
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
export async function toCard(c, t) {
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

/** One card editor or task window at a time (a link to another card, a notice, a search hit while one is open):
 *  the open one saves what is open and asks about what would be lost (its requestClose), then next() runs.
 *  Declined: it stays and nothing else opens. False when none was open. */
export function closeOpenWork(next) {
  const open = document.querySelector('.modal.kb-ed-modal, .modal.kb-nav-modal');
  if (!open?.shut) return false;
  open.shut(next);
  return true;
}

/** An inline editor closes when it is left: a click or the focus outside node (not in its @ list, link box, menu or「!」
 *  bubble) calls fn, while onTop() says that its dialog is not covered by another. Reacts on pointer-up, so the click
 *  that moved away still lands where it was aimed; a press that began inside (a name picked from the @ list, text being
 *  selected) is not leaving, wherever it ends. Returns the function that stops it. */
export function leaving(node, onTop, fn) {
  let down = false, began = true;
  const away = x => !!x && x.isConnected !== false && !node.contains(x) && !x.closest?.('.mention-pop, .rt-linkpop, .kb-menu, .help-bubble') && onTop();
  const pd = e => { down = true; began = away(e.target); };
  const pu = e => { down = false; if (began && away(e.target)) fn(); };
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

/** The card editor and the task window keep the keyboard: Tab from their last control goes to their first one (and
 *  Shift+Tab back), never to the page behind them. The key handler, added on open and removed on close. */
export function tabInside(wrap, box) {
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
export function focusBack() {
  const a = document.activeElement;
  const id = a?.closest?.('.kb-card[data-id]')?.dataset.id;
  return () => {
    if (document.querySelector('.modal:not([hidden])')) return;
    const n = a?.isConnected ? a : id ? document.querySelector(`.kb-card[data-id="${CSS.escape(id)}"]`) : null;
    if (n && n !== document.body) n.focus({ preventScroll: true });
  };
}
