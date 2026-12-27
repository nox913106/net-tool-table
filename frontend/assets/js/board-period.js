/* IPMS — task board: 時段搜尋: what falls in a date range, its list, and what its report contains.
   The server has the same rules in app/period.py. */

import { STATUS, CLOSED, SEP, DOT, tasks, boards, now, leadOf, meInfo } from './board-core.js';
import { isoDate, dayOnly } from './board-dates.js';
import { isProject } from './board-data.js';
import { ganttCache, ganttRows } from './board-schedule.js';
import { selection, selecting, exportXlsx } from './board-export.js';
import { openEditor } from './board-editor.js';
import { openTaskWindow } from './board-window.js';

const { el, svg, toast } = TT;

// ------------------------------------------------------------------ 時段搜尋 (work in a date range)
// One range for the board page, kept while the app is open: across the layouts (看板, 依人員, 甘特圖, 看板＋甘特)
// and when coming back to the board. Not in the URL and not in the profile (the board keeps neither for filters).
// An item — a card or a subtask at any depth — matches when one of its dates falls in the range (start, due,
// milestone, actual start, completion) or its planned period runs across the whole range. A summary item (a
// subtask with dated items below it, a project card with dated subtasks) has its planned dates worked out from
// below (rollup_dates): those would only repeat the items below, so only its own actual start / completion count.
// The data is what the board and the Gantt already load: the cards (GET /api/tasks) and every subtask of them
// (GET /api/tasks/gantt), so the server's visibility rules apply and both editions behave the same.
export let range = null;                          // { from, to: 'YYYY-MM-DD' local (either may be null), open: only unfinished, preset }
let rangeOpenPref = false;                 // 只看未完成, remembered while no range is on
// 時段工作報告: the work left out of it — only the export (the board, the Gantt and the list's matching stay as they
// are). The list's unticked rows by id: kept while the range is on (another range or layout keeps them; an id that
// no longer has a row does nothing), cleared with the range or a reload.
const rangeOut = { cards: new Set(), items: new Set() };
export let rangeSelMode = 'only';                 // multi-select's ticked cards in the period report: only (只匯出勾選的) | exclude (排除勾選的)
export let rangeLive = null;                      // the board page's 時段 tool (rangeTools): { alive(), plan() }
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
export const rangeOf = id => (range ? rangeIndex().get(id) || null : null);
/** Turn the range on (r: { from, to, open, preset }) or off (null); boards, the Gantt and the list follow. */
export async function setRange(r) {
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
export function rangeText(r = range) {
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
/** "12/17 到期" groups: the reasons of one item, those on the same day together: [{ label, ks: ['due', …] }] */
function rangeDays(m) {
  const groups = [];
  m.why.forEach(w => {
    const label = w.k === 'period' ? _t('{0}～{1}', rangeDay(w.d), rangeDay(w.d2)) : rangeDay(w.d);
    const g = groups.find(x => x.label === label);
    if (g) g.ks.push(w.k); else groups.push({ label, ks: [w.k] });
  });
  return groups;
}
/** The chip on a card face: why the card itself matches, and how many of its items do. */
export function rangeWhy(e) {
  const parts = [e.self ? e.self.why.map(w => RANGE_WHY[w.k]).join(DOT) : null, e.subs.length ? _t('{0} 項符合', e.subs.length) : null].filter(Boolean);
  const tip = [_t('時段 {0}', rangeText()), e.self ? _t('卡片：{0}', e.self.why.map(w => `${RANGE_WHY[w.k]} ${w.k === 'period' ? _t('{0}～{1}', rangeDay(w.d), rangeDay(w.d2)) : rangeDay(w.d)}`).join(SEP)) : null,
    ...e.subs.slice(0, 8).map(s => `· ${s.row.title}（${s.m.why.map(w => RANGE_WHY[w.k]).join(SEP)}）`), e.subs.length > 8 ? _t('…還有 {0} 項', e.subs.length - 8) : null].filter(Boolean).join('\n');
  return { title: tip, text: parts.join(DOT) };
}
export function rangeChip(e) {
  const { title, text } = rangeWhy(e);
  return el('span', { class: 'kb-chip kb-chip-range', title, html: svg('calendar') + `<span>${TT.esc(text)}</span>` });
}

/** The export request's 時段 part: the range and what the board was showing. */
export function periodBody(scopeText, extra = {}) {
  return { format: 'xlsx', ...extra, range: { from: range.from, to: range.to, open: range.open }, scope_text: scopeText || null };
}
/** How many items of these cards match the range (the list's count for them). */
export const rangeItems = ids => ids.reduce((a, id) => { const e = rangeOf(id); return a + (e ? (e.self ? 1 : 0) + e.subs.length : 0); }, 0);

/**
 * What the 時段 tool of the board page works with, drawn by rangeTools below or by the page made with Vue: the rows of its list,
 * what is left out of the report, and the report itself.
 * boardOf() → the mounted board (filters, focus, hidden closed: the list follows what the board shows); alive() → the tool is on the page.
 */
export function rangeWork(boardOf, alive) {
  /** The rows of the list 時段內的工作: { t: the card, m: why it matches, and for a subtask s, its code, what it is under (path), and their ids (ups) } */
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
  rangeLive = { alive, plan };
  const nothingLeft = p => (p.outN ? _t('符合的工作都已排除：勾回要匯出的項目，或按「全部包含」')
    : p.sel && !p.exSel ? _t('已選的卡片在這段時間沒有符合的工作') : _t('這段時間沒有符合的工作，沒有可以匯出的內容'));
  /** One 匯出報表 button (the list's header and the choices each have one): { off, label, title }. typed: dates in the boxes that are not applied yet. */
  function exportButton(p = plan(), typed = false) {
    const off = !typed && (!range || !p.n);
    const label = p.exSel ? (p.other ? _t('匯出報表（排除已選 {0} 張、另 {1} 項）', p.sel, p.other) : _t('匯出報表（排除已選 {0} 張）', p.sel))
      : p.sel ? (p.outN ? _t('匯出報表（已選 {0} 張，排除 {1} 項）', p.sel, p.outN) : _t('匯出報表（已選 {0} 張）', p.sel))
      : p.outN ? _t('匯出報表（排除 {0} 項）', p.outN) : _t('匯出報表');
    const title = typed ? _t('先套用輸入的日期，再匯出這段時間的工作報表')
      : !range ? _t('先選擇時段，才能匯出這段時間的工作報表')
      : !p.n ? nothingLeft(p)
      : (p.exSel ? _t('把看板目前顯示、時段 {0} 內的 {1} 項工作（不含已選的 {2} 張卡片）匯出成 Excel（時段摘要＋工作報告）', rangeText(), p.n, p.sel)
        : p.sel ? _t('把已選 {0} 張卡片中，時段 {1} 內的 {2} 項工作匯出成 Excel（時段摘要＋工作報告）', p.sel, rangeText(), p.n)
        : _t('把看板目前顯示、時段 {0} 內的 {1} 項工作匯出成 Excel（時段摘要＋工作報告）', rangeText(), p.n))
        + (p.exSel ? (p.other ? _t('；另排除 {0} 項', p.other) : '') : p.outN ? _t('；已排除 {0} 項', p.outN) : '');
    return { off, label, title };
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
  function openHit(h) {
    if (!h.s) {
      if (isProject(h.t)) location.hash = `#/project/${h.t.id}`;
      else openEditor(h.t);
    } else openTaskWindow(h.t.id, h.s.id);
  }
  /** The box of a row: in the report, or not. */
  function include(h, on) {
    const set = h.s ? rangeOut.items : rangeOut.cards, id = h.s ? h.s.id : h.t.id;
    if (on) set.delete(id); else set.add(id);
  }
  const includeAll = () => { rangeOut.cards.clear(); rangeOut.items.clear(); };
  return { hits, plan, keyOf, exportButton, exportPeriod, openHit, include, includeAll };
}
const OUT_NOTE = { self: _t('不匯出'), card: _t('整張卡片已排除'), up: _t('上層已排除'), sel: _t('已在多選中排除') };

/**
 * The board page's「時段」tool: a button in the toolbar (a chip「時段 12/16～12/31 ✕」while a range is on) that
 * opens the choices, and the list「時段內的工作」(the matching items of the cards the board shows).
 * boardOf() → the mounted board (filters, focus, hidden closed: the list follows what the board shows).
 */
export function rangeTools(boardOf) {
  const tool = el('span', { class: 'kb-rg-tool' });
  const listId = `kb-rg-list-${Math.random().toString(36).slice(2, 8)}`;
  const panel = el('section', { class: 'kb-rg-panel', hidden: true, 'aria-label': _t('時段內的工作') });
  let pop = null, shown = 150, openBtn = null, popExp = null;
  let listOpen = TT.store.get('kb-range-list', true) !== false;
  const { hits, plan, keyOf, exportButton, exportPeriod, openHit, include, includeAll } = rangeWork(boardOf, () => tool.isConnected);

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

  function paintExp(b, p = plan()) {
    if (!b) return;
    const { off, label, title } = exportButton(p, b.typed ? b.typed() : false);
    b.innerHTML = svg('download') + `<span>${TT.esc(label)}</span>`;
    b.classList.toggle('btn-primary', !off);
    b.setAttribute('aria-disabled', String(off));
    b.title = title;
  }
  const onSelection = () => { paintOut(); paintExp(popExp); };
  document.addEventListener('tt:selection', onSelection);
  function row(h) {
    const st = STATUS[h.s ? h.s.status : h.t.status] || STATUS.new;
    const who = h.s ? h.s.assignee : leadOf(h.t);
    const b = el('button', { class: 'kb-rg-row', type: 'button', title: h.s ? _t('開啟任務視窗') : isProject(h.t) ? _t('開啟專案頁') : _t('開啟卡片') },
      el('span', { class: 'kb-rg-when' }, ...rangeDays(h.m).map(g => el('span', { class: 'kb-rg-date' }, el('b', { text: g.label }),
        ...g.ks.map(k => el('span', { class: `kb-rg-why why-${k}`, text: RANGE_WHY[k] }))))),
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
      include(h, box.checked);
      paintOut();
    });
    const li = el('li', { class: 'kb-rg-li', dataset: { k: keyOf(h) } },
      el('label', { class: 'kb-rg-inc', title: _t('匯出報表時包含這一項（取消勾選＝不匯出它和它下面的項目）') }, box), b);
    return li;
  }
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
      all.addEventListener('click', () => { includeAll(); paintOut(); });
      const none = el('button', { class: 'btn btn-sm btn-ghost', type: 'button', dataset: { act: 'none' }, text: _t('全部排除'), title: _t('取消勾選全部項目，再勾回要匯出的') });
      none.addEventListener('click', () => { p.list.forEach(h => include(h, false)); paintOut(); });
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

// set from other files (an imported name can only be read)
export const putRangeSelMode = v => { rangeSelMode = v; };
export const putRangeMemo = v => { rangeMemo = v; };

/** For the page made with Vue. */
export const rangeKit = { RANGE_PRESETS, RANGE_WHY, OUT_NOTE, presetRange, rangeDay, rangeDays, rangeText, setRange, rangeWork, get range() { return range; }, get openPref() { return rangeOpenPref; }, set openPref(v) { rangeOpenPref = v; } };
