/* IPMS — task board: selecting cards, exporting them (Excel, Gantt, MS Project) and importing a report. */

import { CLOSED, alongSubs, isSummary, openSubs, STATUSES, TAKES, SEP, stName, tasks, boards, meInfo, vue } from './board-core.js';
import { load, deleteSelected, find, save, assignProjects, isProject, myCards, otherPms, putStatuses } from './board-data.js';
import { range, putRangeSelMode, rangeSelMode, rangeLive, rangeText, periodBody, rangeItems } from './board-period.js';

const { el, svg, toast } = TT;

// -------------------------------------------------- multi-select + Excel export
export const selection = new Set();            // card ids
export let selecting = false;
let selBar = null, endBar = null;             // the bar, or what takes away the one made with Vue
let tabbing = false;   // focus is moving because of a Tab press (set for that one key, see below)
export function setSelecting(on) {
  selecting = on;
  if (!on) selection.clear();
  document.body.classList.toggle('kb-selecting', on);
  paintSelBar();
  boards.forEach(f => f());
}
export function toggleSelect(id, on = !selection.has(id)) {
  if (on) selection.add(id); else selection.delete(id);
  document.querySelectorAll(`.kb-card[data-id="${id}"]`).forEach(c => {
    c.classList.toggle('is-selected', on);
    const box = c.querySelector('.kb-select input'); if (box) box.checked = on;
  });
  document.querySelectorAll('.kb-col').forEach(paintColCheck);
  paintSelBar();
}
const shownIds = (scope = document) => [...new Set([...scope.querySelectorAll('.kb .kb-card[data-id]')].map(c => Number(c.dataset.id)))];
export function paintColCheck(col) {
  const box = col.querySelector('.kb-col-select input');
  if (!box) return;
  const ids = shownIds(col);
  const n = ids.filter(i => selection.has(i)).length;
  box.checked = !!ids.length && n === ids.length;
  box.indeterminate = n > 0 && n < ids.length;
}
const selectShown = () => shownIds().forEach(i => toggleSelect(i, true));
const selectNone = () => [...selection].forEach(i => toggleSelect(i, false));
function dailyOfSelected() {
  if (!selection.size) { toast(_t('先勾選卡片'), true); return; }
  const ok = [...selection].filter(id => TTDaily.applies(find(id)));
  if (!ok.length) { toast(_t('日報範本只用於標籤 {0} 的卡片或專案；選取的卡片都沒有這個標籤', TTDaily.tagText()), true); return; }
  if (ok.length < selection.size) toast(_t('只有 {0} 張有標籤 {1}，其他略過', ok.length, TTDaily.tagText()));
  TTDaily.open({ scope: 'cards', ids: ok });
}
/** 歸到專案…: these cards into a project, all at once (ui/src/report/IntoProject.vue). tag: they were found by it. */
export function intoProject(ids, tag = null) {
  const cards = ids.map(find).filter(Boolean);
  if (!cards.length) { toast(_t('先勾選卡片'), true); return; }
  vue('intoProject', { cards: cards.map(t => ({ ...t })), tag, ...into(), done: () => { if (selecting) setSelecting(false); } });
}
/** 改狀態…: the selected cards get one status (ui/src/report/PutStatus.vue), in the order of the board. */
function putStatus() {
  const at = t => STATUSES.findIndex(s => s.key === t.status);
  const cards = [...selection].map(find).filter(Boolean).sort((a, b) => at(a) - at(b) || a.sort_order - b.sort_order || a.id - b.id);
  if (!cards.length) { toast(_t('先勾選卡片'), true); return; }
  vue('putStatus', { cards: cards.map(t => ({ ...t })), kit: { CLOSED, TAKES, alongSubs, isSummary, openSubs, STATUSES, stName }, put: putStatuses, done: () => { if (selecting) setSelecting(false); } });
}
const into = () => ({ projects: () => tasks.filter(t => isProject(t) && !t.history).map(t => ({ ...t })), pms: otherPms, save, assign: assignProjects });
/** 放入我的卡片…: which of my cards go into that project: from its page, or asked to by its PM (a notification). */
export async function putMine(pid) {
  if (!find(pid)) await load(true).catch(() => {});             // asked a moment ago: the board does not have it yet
  if (!find(pid)) { toast(_t('找不到這個專案，或你已經不是它的成員'), true); return; }
  const cards = myCards(pid);
  if (!cards.length) { toast(_t('你目前沒有可以放進這個專案的卡片')); return; }
  if (!vue('intoProject', { cards: cards.map(t => ({ ...t })), only: pid, ...into(), done: () => {} })) location.hash = `#/project/${pid}`;
}
/** What the bar made with Vue works with. */
const barKit = { get daily() { return !!window.TTDaily; }, selection, setSelecting, selectShown, selectNone, deleteSelected, intoProject: () => intoProject([...selection]), putStatus, dailyOfSelected, exportByPeople: () => exportByPeople(), importXlsx: () => importXlsx(),
  report: () => exportReport([...selection], { sel: true }), periodHere: () => periodHere(), get mode() { return rangeSelMode; }, set mode(v) { putRangeSelMode(v); noteSelection(); } };
const periodHere = () => !!range && !!document.querySelector('.kb-rg-tool');          // only where the 時段 tool is (the board page)
/** A card that was selected is gone (deleted by somebody else): it does not count any more. */
document.addEventListener('tt:tasks', () => {
  if (!selection.size) return;
  const there = new Set(tasks.map(t => t.id)), gone = [...selection].filter(id => !there.has(id));
  if (gone.length) { gone.forEach(id => selection.delete(id)); paintSelBar(); }
});
export function paintSelBar() {
  noteSelection();
  if (!selecting) { selBar?.remove(); selBar = null; endBar?.(); endBar = null; return; }
  if (endBar || (!selBar && vue('selBar', { bar: barKit, hold(end) { endBar = end; } }))) return;       // follows tt:selection and tt:range itself
  if (!selBar) {
    const count = el('strong', { class: 'kb-selbar-count' });
    const all = el('button', { class: 'btn btn-sm btn-ghost', type: 'button', html: svg('check') + _t('全選目前顯示的') });
    const none = el('button', { class: 'btn btn-sm btn-ghost', type: 'button', text: _t('清除選取') });
    const xls = el('button', { class: 'btn btn-sm btn-primary', type: 'button', title: _t('工作進度報告：一個分頁，主任務 > 子任務／協作（可在 Excel 左側 +／− 折疊），可直接列印'), html: svg('download') + _t('匯出報告') });
    const imp = el('button', { class: 'btn btn-sm btn-ghost', type: 'button', title: _t('把匯出的報告（可在 Excel 修改、新增列）匯回看板，先預覽再套用'), html: svg('upload') + _t('匯入報告…') });
    const byPeople = el('button', { class: 'btn btn-sm', type: 'button', title: _t('選人員或部門，匯出他們參與的所有卡片'), html: svg('users') + _t('依人員匯出…') });
    byPeople.addEventListener('click', () => exportByPeople());
    const done = el('button', { class: 'icon-btn', type: 'button', title: _t('結束選取（Esc）'), 'aria-label': _t('結束選取'), html: svg('x') });
    all.addEventListener('click', selectShown);
    none.addEventListener('click', selectNone);
    xls.addEventListener('click', () => exportReport([...selection], { sel: true }));
    imp.addEventListener('click', () => importXlsx());
    const delSel = el('button', { class: 'btn btn-sm btn-danger', type: 'button', title: _t('刪除選取的卡片（有刪除權限的）'), html: svg('trash') + _t('刪除') });
    const dailySel = window.TTDaily ? el('button', { class: 'btn btn-sm', type: 'button', title: _t('用公司日報範本，把選取的卡片產出一份日報（Excel）'), html: svg('file') + _t('日報') }) : null;
    dailySel?.addEventListener('click', dailyOfSelected);
    delSel.addEventListener('click', () => deleteSelected());
    done.addEventListener('click', () => setSelecting(false));
    // a 時段 is on: what the ticked cards mean for the 時段工作報告 (only them, or every card shown but them)
    const mode = el('select', { class: 'input input-sm', 'aria-label': _t('時段工作報告：勾選的卡片') },
      el('option', { value: 'only', text: _t('只匯出勾選的') }), el('option', { value: 'exclude', text: _t('排除勾選的') }));
    mode.addEventListener('change', () => { putRangeSelMode(mode.value === 'exclude' ? 'exclude' : 'only'); noteSelection(); });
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
  selBar.rg.hidden = !periodHere();
  selBar.rg.mode.value = rangeSelMode;
}
document.addEventListener('tt:range', () => { if (selBar) paintSelBar(); });
// the 時段 tool's 匯出報表 follows the selection (「已選 N 張」); a microtask, so a 全選 of many cards announces once
let selNote = false;
const noteSelection = () => { if (selNote) return; selNote = true; queueMicrotask(() => { selNote = false; document.dispatchEvent(new CustomEvent('tt:selection')); }); };
document.addEventListener('keydown', e => { if (selecting && e.key === 'Escape' && !document.querySelector('.modal:not([hidden])')) setSelecting(false); });
// the focus move is the Tab's default action, run before this timer
document.addEventListener('keydown', e => { if (e.key === 'Tab' && selecting) { tabbing = true; setTimeout(() => { tabbing = false; }); } }, true);

/** Download the cards as a one-sheet progress report (.xlsx): 主任務 > 子任務／協作. → whether it came */
export async function exportXlsx(ids, extra = null) {
  try {
    const res = await TT.ask('/api/tasks/export', { method: 'POST', headers: { 'X-Tool-Table': '1', 'X-Lang': TT_LANG, 'Content-Type': 'application/json' }, body: JSON.stringify({ ids, ...TT.zoneBody(), ...(extra || {}) }) });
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
    return true;
  } catch (e) { toast(_t('匯出失敗：') + e.message, true); return false; }
}

const FORMATS = [['xlsx', _t('工作進度報告（Excel）'), _t('樹狀表，可在 Excel 修改後匯回')],
  ['gantt', _t('報告＋甘特圖（Excel）'), _t('多一個「甘特圖」分頁：狀態色長條、里程碑、今天、基準線，A3 橫向列印')],
  ['mspdi', _t('MS Project（XML）'), _t('Microsoft Project、ProjectLibre 可直接開啟：階層、前置任務、里程碑、基準線、負責人')]];
const SCALES = [['auto', _t('自動（依期間長短）')], ['day', _t('每欄一天')], ['week', _t('每欄一週')], ['month', _t('每欄一個月')]];
/** Export format: the report (Excel), the report + a 甘特圖 sheet (Excel), or Microsoft Project XML. Remembers the last choice. */
function formatField() {
  let fmt = TT.store.get('export-format', 'xlsx');
  if (!FORMATS.some(f => f[0] === fmt)) fmt = 'xlsx';
  const scale = el('select', { class: 'select input-sm', 'aria-label': _t('甘特圖刻度') },
    ...SCALES.map(([v, l]) => el('option', { value: v, text: l, selected: v === TT.store.get('export-scale', 'auto') })));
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
export function exportReport(ids, opts = {}) {
  if (!ids.length) { toast(_t('先勾選要匯出的卡片'), true); return; }
  // a 時段 is on: the period report of these cards (時段摘要 first, then the report of the matching items only).
  // Only where the range is shown (the board page and what opens from it): a project page's export is the full report
  const on = !!range && !!document.querySelector('.kb-rg-tool.is-on');
  // the board's 時段 tool: its list's left-out rows, and 排除勾選的 of the multi-select bar (this path only)
  const plan = on && opts.sel && selecting && rangeLive?.alive() ? rangeLive.plan() : null;
  const n = plan ? plan.n : on ? rangeItems(ids) : 0;
  const left = plan && (plan.exSel ? plan.other : plan.outN);
  /** What the dialog says about the period; none without one. exSel: the selected cards are the ones left out. */
  const period = on ? { n, exSel: !!plan?.exSel, title: _t('只含時段 {0}（時段工作報告）', rangeText()),
    mode: plan?.exSel ? _t('依多選列的「排除勾選的」：匯出看板目前顯示的卡片，不含已選的 {0} 張', ids.length) : null,
    text: n ? _t('第一頁「時段摘要」：數量、人員、本期完成、逾期、進行中、下期預定；「工作報告」只列這段時間符合的 {0} 項和它們的上層', n)
      : plan?.outN ? _t('符合的工作都已排除：勾回要匯出的項目，或按「全部包含」')
      : plan?.exSel ? _t('這段時間沒有符合的工作，沒有可以匯出的內容') : _t('已選的卡片在這段時間沒有符合的工作'),
    left: n && left ? _t('「時段內的工作」取消勾選的 {0} 項不匯出', left) : null,
    // the old report (box unticked) is always the ticked cards: 排除勾選的 is for the 時段工作報告 only
    without: plan?.exSel ? _t('沒勾「只含時段」時是一般報告：匯出已選的 {0} 張卡片（「排除勾選的」只用於時段工作報告）', ids.length) : null } : null;
  const heading = only => (only && period?.exSel ? _t('匯出看板顯示的卡片（不含已選的 {0} 張）', ids.length) : _t("匯出 {0} 張卡片", ids.length));
  const send = (only, format) => (only && range && plan ? exportXlsx(plan.ids, { ...periodBody(plan.text, format), ...(plan.exclude ? { exclude: plan.exclude } : {}) })
    : exportXlsx(ids, only && range ? periodBody(_t('已選 {0} 張卡片', ids.length), format) : format));
  if (vue('exportReport', { period, heading, send, FORMATS, SCALES })) return;

  const f = formatField();
  const go = el('button', { class: 'btn btn-primary', type: 'button', html: svg('download') + _t('匯出') });
  const cancel = el('button', { class: 'btn btn-ghost', type: 'button', text: _t('取消') });
  let only = null, onlyRow = null, modeNote = null;
  const head = el('h3', { html: svg('download') + TT.esc(heading(false)) });
  if (period) {
    only = el('input', { type: 'checkbox', checked: n > 0, disabled: !n });
    onlyRow = el('label', { class: 'kb-exp-range' + (n ? '' : ' is-off') }, only,
      el('span', {}, el('strong', { text: period.title }),
        period.mode ? el('small', { class: 'kb-exp-mode', text: period.mode }) : null,
        el('small', { text: period.text }),
        period.left ? el('small', { text: period.left }) : null));
    modeNote = period.without ? el('p', { class: 'hint kb-exp-modenote', text: period.without }) : null;
    const sync = () => {
      f.period(only.checked);
      if (modeNote) modeNote.hidden = only.checked;
      head.innerHTML = svg('download') + TT.esc(heading(only.checked));
    };
    only.addEventListener('change', sync);
    sync();
  }
  const wrap = el('div', { class: 'modal' },
    el('div', { class: 'modal-card kb-exp', role: 'dialog', 'aria-modal': 'true', 'aria-label': _t('匯出') },
      el('div', { class: 'modal-head' }, head),
      el('div', { class: 'modal-body' }, onlyRow, modeNote, f.el),
      el('div', { class: 'modal-foot' }, cancel, go)));
  const close = closable(wrap);
  cancel.addEventListener('click', close);
  go.addEventListener('click', async () => {
    go.disabled = true;
    try { if (await send(!!only?.checked, f.value())) close(); } finally { go.disabled = false; }      // it failed: what was chosen is still there
  });
  document.body.append(wrap);
  go.focus();
}
/** Esc closes the dialog: the one on top, and not the Esc of an input method. → close() */
function closable(wrap) {
  const close = () => { wrap.remove(); document.removeEventListener('keydown', onKey, true); };
  const onKey = e => { if (e.key === 'Escape' && !e.isComposing && e.keyCode !== 229 && TT.topModal() === wrap) { e.stopPropagation(); close(); } };
  document.addEventListener('keydown', onKey, true);
  return close;
}

/** 依人員匯出: pick people (or whole departments), statuses and the kind of work → one report of what they take part in. */
export function exportByPeople(preset = []) {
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
  const send = body => exportXlsx([], body);
  if (vue('exportByPeople', { groups: depts.map(d => [d, byDept.get(d)]), preset: [...chosen], send, STATUSES, FORMATS, SCALES })) return;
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
  const close = closable(wrap);
  cancel.addEventListener('click', close);
  go.addEventListener('click', async () => {
    go.disabled = true;
    try {
      if (await send({ people: [...chosen], statuses: [...pickedStatus], kind, only_people: only.querySelector('input').checked, ...fmtField.value() })) close();
    } finally { paintGo(); }
  });
  paintList();
  document.body.append(wrap);
  search.focus();
}

/** Import a report (same layout as the export): pick a file → preview what changes → apply. */
export function importXlsx() {
  if (selecting) setSelecting(false);          // the selection bar would sit on top of the dialog
  /** The answer of the server: what each row of the file would do, or (apply) has done. */
  async function send(file, doApply) {
    const fd = new FormData();
    fd.append('file', file);
    fd.append('apply', doApply ? 'true' : 'false');
    const res = await TT.ask('/api/tasks/import.xlsx', { method: 'POST', headers: { 'X-Tool-Table': '1', 'X-Lang': TT_LANG }, body: fd });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.detail || `HTTP ${res.status}`);
    return data;
  }
  if (vue('importReport', { send, load: () => load(true), SEP })) return;
  const KIND = { card: _t('主任務'), sub: _t('子任務'), collab: _t('協作') };
  const ACT = { create: [_t('新增'), 'create'], update: [_t('更新'), 'update'], unchanged: [_t('不變'), 'same'], error: [_t('錯誤'), 'error'], skip: [_t('略過'), 'skip'] };
  const input = el('input', { type: 'file', accept: '.xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', hidden: true });
  const pickBtn = el('button', { class: 'btn', type: 'button', html: svg('upload') + _t('選擇 Excel 檔…') });
  const fileName = el('span', { class: 'hint', text: _t('用「匯出報告」產生的檔案；可在 Excel 修改狀態、日期、負責人，或新增列（系統ID 留空＝新增）') });
  const body = el('div', { class: 'kb-imp-body' });
  const apply = el('button', { class: 'btn btn-primary', type: 'button', disabled: true, html: svg('check') + _t('套用') });
  const cancel = el('button', { class: 'btn btn-ghost', type: 'button', text: _t('關閉視窗') });
  let file = null;                             // the one that is shown
  let asked = 0;                               // an answer about a file chosen before is not shown any more
  const wrap = el('div', { class: 'modal' },
    el('div', { class: 'modal-card kb-imp', role: 'dialog', 'aria-modal': 'true', 'aria-label': _t('匯入報告') },
      el('div', { class: 'modal-head' }, el('h3', { html: svg('upload') + _t('匯入工作進度報告') })),
      el('div', { class: 'modal-body' }, el('div', { class: 'kb-imp-pick' }, pickBtn, fileName, input), body),
      el('div', { class: 'modal-foot' }, cancel, apply)));
  const close = closable(wrap);
  cancel.addEventListener('click', close);
  pickBtn.addEventListener('click', () => input.click());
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
    const f = input.files[0], turn = ++asked;
    input.value = '';
    if (!f) return;
    file = f;
    fileName.textContent = file.name;
    body.replaceChildren(el('p', { class: 'hint', text: _t('讀取中…') }));
    apply.disabled = true;
    try { const r = await send(f, false); if (turn === asked) paint(r); }
    catch (e) { if (turn === asked) body.replaceChildren(el('p', { class: 'kb-imp-error', text: e.message })); }
  });
  apply.addEventListener('click', async () => {
    apply.disabled = pickBtn.disabled = true;
    try {
      const r = await send(file, true);
      paint(r);
      await load(true).catch(() => {});          // the rows are in, whatever the board says
      const n = r.rows.filter(o => o.done).length;
      toast(_t("已匯入 {0} 筆", n) + (r.counts.error ? _t("，{0} 筆有錯誤", r.counts.error) : ''), !!r.counts.error);
    } catch (e) { toast(_t('匯入失敗：') + e.message, true); apply.disabled = false; }
    finally { pickBtn.disabled = false; }
  });
  document.body.append(wrap);
}
