/* IPMS — task board: the fixed lists (statuses, priorities …), the shared state (cards, settings, who is signed in)
   and small helpers. Imports no other board file, so every one of them can use it while loading. */

const { el, svg, toast } = TT;

/** a key that belongs to the IME (the Enter / Esc that picks or ends a composition): never a save, send or close.
 *  Some browsers send it with isComposing already false, but always as keyCode 229. */
export const ime = e => e.isComposing || e.keyCode === 229;
/** A box that saves when it loses the focus repaints only once the mouse / finger press that moved the focus is
 *  over: the click that left it (a row's ⋯, the window's More …) still lands on what it was aimed at. */
let pressing = null;                                    // what the mouse / finger is down on
document.addEventListener('pointerdown', e => { pressing = e.target; }, true);
for (const t of ['pointerup', 'pointercancel']) document.addEventListener(t, () => { pressing = null; }, true);
// a value chosen in a select: its press is over, though some systems never send the pointer-up of an opened list
document.addEventListener('change', e => { if (e.target === pressing) pressing = null; }, true);
/** is something in this box held down? Painting it now would take the button away before its click */
export const pressedIn = box => !!pressing && box.contains(pressing);
export const afterPress = fn => {
  if (!pressing) { setTimeout(fn, 0); return; }
  let done = false;
  const go = e => {
    if (done) return;
    done = true;
    if (!e) pressing = null;
    document.removeEventListener('pointerup', go, true); document.removeEventListener('pointercancel', go, true);
    setTimeout(fn, 0);                                  // after the click that follows the pointer-up
  };
  document.addEventListener('pointerup', go, true); document.addEventListener('pointercancel', go, true);
  setTimeout(() => go(), 1500);                                 // a press that never ends (left the window): repaint anyway
};

export const STATUSES = [
  { key: 'recurring', label: 'Recurring', zh: _tc('status', '週期工作'), color: '#14b8a6' },
  { key: 'overdue', label: 'Overdue', zh: _tc('status', '過期未結案'), color: '#e11d48' },
  { key: 'planning', label: 'Planning', zh: _tc('status', '規劃中'), color: '#4f46e5' },
  { key: 'new', label: 'New', zh: _tc('status', '新建'), color: '#64748b' },
  { key: 'ongoing', label: 'On going', zh: _tc('status', '進行中'), color: '#3b82f6' },
  { key: 'pending', label: 'Pending', zh: _tc('status', '待確認'), color: '#f59e0b' },
  { key: 'onhold', label: 'On hold', zh: _tc('status', '暫緩'), color: '#a855f7' },
  { key: 'complete', label: 'Complete', zh: _tc('status', '完成'), color: '#10b981' },
  { key: 'canceled', label: 'Canceled', zh: _tc('status', '取消'), color: '#ef4444' },
];
/** "On going（進行中）" in Chinese; just "On going" in English */
export const stName = s => TT_LANG === 'en' ? s.label : `${s.label}（${s.zh}）`;
export const STATUS = Object.fromEntries(STATUSES.map(s => [s.key, s]));
export const CLOSED = new Set(['complete', 'canceled']);
export const SEP = _t('、');                   // between the items of a list: 、 in Chinese, ", " in English
export const DOT = _t('・');                   // between the parts of a summary line: ・ in Chinese, " · " in English
export const PRIORITIES = [['low', _t('低')], ['normal', _t('一般')], ['high', _t('高')]];
export const REMINDS = [['', _t('不提醒')], ['0', _t('到期時')], ['15', _t('15 分鐘前')], ['60', _t('1 小時前')], ['1440', _t('1 天前')], ['2880', _t('2 天前')], ['10080', _t('1 週前')]];
export const ALL_DAY_REMIND_HOUR = 9;          // all-day cards are reminded at 09:00
export const WEEK = [_t('日'), _t('一'), _t('二'), _t('三'), _t('四'), _t('五'), _t('六')];
export const CLOSE_PROMPT_HOUR = 18;           // all-day recurring cards ask "close it?" at 18:00 on the due day
export const REPEATS = [['', _t('不重複')], ['daily', _t('每天')], ['weekdays', _t('每個工作日（一～五）')], ['weekly', _t('每週')], ['monthly', _t('每月')], ['yearly', _t('每年')]];
export const UNIT = { daily: _t('天'), weekly: _t('週'), monthly: _t('個月'), yearly: _t('年') };

export let tasks = [];
export let settings = {};
export let loading = null;
export const boards = new Set();               // re-render functions of mounted boards
export const bells = new Set();

// ------------------------------------------------------------ custom tags
// Free-text labels on a card; each name always gets the same colour, so a tag is recognised at a glance.
// Clicking one filters every board to that tag (store 'kb-tag'); click again or ✕ to clear.
const tagHue = TT.tagHue;
export let tagFilter = TT.store.get('kb-tag', null);
export const tagPass = t => !tagFilter || (t.tags || []).some(x => x.toLowerCase() === tagFilter.toLowerCase());
export function setTagFilter(name) {
  tagFilter = name && (!tagFilter || tagFilter.toLowerCase() !== name.toLowerCase()) ? name : null;
  TT.store.set('kb-tag', tagFilter);
  boards.forEach(fn => fn());
}
/** an administrator's colour for this tag (後台 → 設定 → 待辦看板), else none: automatic */
export const tagColor = name => ((settings && settings.board_tag_colors) || {})[name.toLowerCase()] || null;
export function tagChip(name, { onClick, onRemove } = {}) {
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
export const knownTags = () => {
  const n = new Map();
  tasks.forEach(t => (t.tags || []).forEach(x => { const k = x.toLowerCase(); const v = n.get(k) || [x, 0]; v[1]++; n.set(k, v); }));
  return [...n.values()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(v => v[0]);
};

/** Opens the dialog (or the part of the page) made with Vue instead of the one here: false when it cannot. */
export const vue = (name, props) => !!window.TTProfile?.vuePages && !!window.TTVue?.has?.(name) && TTVue.open(name, props) !== false;
export const pad = n => String(n).padStart(2, '0');
export const now = () => (window.TTClock && TTClock.now ? TTClock.now() : new Date());

// ------------------------------------------------ people on a card (focus mode)
/** 主責: the creator when they are also an assignee, else the first assignee, else the creator. */
export const leadOf = t => (t.owner && (t.assignees || []).find(a => a.id === t.owner.id)) || t.assignees?.[0] || t.owner || null;
/** Everyone involved in a card and in what role, each with the status that counts for them:
 *  main (主責, the card's status), sub (a subtask assigned to them, the subtask's status),
 *  collab (@mentioned / other assignee / creator without a subtask of their own, the card's status). */
export function involvement(t) {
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
export const isSummary = t => (t.subtasks?.items || []).some(s => s.status !== 'canceled');
export const SUMMARY_HINT = _t('有子任務：子任務或協作人有變動時，狀態會自動更新；也可以自己改');
/** still open under a card, at every level */
/** How many comments a card has. t.comments also counts its subtasks: they are kept in the same place. */
export const commentsOf = t => Math.max(0, (t.comments || 0) - (t.subtasks?.items || []).length - (t.subtasks?.below || []).length);
export const openSubs = t => [...(t.subtasks?.items || []), ...(t.subtasks?.below || [])].filter(s => !CLOSED.has(s.status)).length;
/** Closing (complete / canceled) also closes everything still open below: say so first. n: how many are open. */
export function confirmClosing(status, title, n) {
  if (!CLOSED.has(status) || !n) return true;
  return confirm(status === 'complete' ? _t('「{0}」底下還有 {1} 個子任務沒結案，會一起改成 Complete（完成）。要繼續嗎？', title, n)
    : _t('「{0}」底下還有 {1} 個子任務沒結案，會一起改成 Canceled（取消）。要繼續嗎？', title, n));
}
/** still open under an item, at every level (kids: id → the items right below; st: an item's status) */
export const openBelow = (kids, id, st) => kids(id).reduce((n, k) => n + !CLOSED.has(st(k) || 'new') + openBelow(kids, k.id, st), 0);
/** The statuses that can take what is below along, when one says so (closing always does) */
export const TAKES = new Set(['onhold', 'planning']);
/** What such a status can take along: still open below and not at it yet; under a card, or under an item (kids, st as for openBelow) */
export const alongSubs = (t, status) => (TAKES.has(status) ? [...(t.subtasks?.items || []), ...(t.subtasks?.below || [])].filter(s => !CLOSED.has(s.status) && s.status !== status).length : 0);
export const alongBelow = (kids, id, st, status) => (TAKES.has(status) ? openBelow(kids, id, k => (st(k) === status ? 'complete' : st(k))) : 0);
/** A status was chosen. One of TAKES with n of those below: asks whether they go along (ui/src/report/AskAlong.vue). go(more): change it, `more` is sent
 *  with it; no(): it stays as it is. was: the status now; the same chosen once more is about those below only. item: a subtask, not a card. */
export function choosing(status, was, title, n, go, { item = false, no = () => {} } = {}) {
  const answer = a => (a == null ? no() : go(a ? { below: true } : {}));
  if (TAKES.has(status) && n && vue('askAlong', { status, title, n, item, same: was === status, answer })) return undefined;
  return status === was ? undefined : go({});
}
/** An item under something canceled cannot be open: what is above it has to change first. above: the statuses of
 *  its card and of the items above it. */
export function canceledAbove(above, status) {
  if (CLOSED.has(status) || !above.includes('canceled')) return false;
  toast(_t('上層已取消，這一項不能重新打開；請先改上層的狀態'), true);
  return true;
}
/** 卡住: how long a card has been stuck ("今天" / "3 天"). since is a UTC SQLite timestamp. */
export const isBlocked = t => !!t.blocked && !CLOSED.has(t.status);
/** Column load: 高負荷 from board_wip_high cards, 超量 from board_wip_over (admin setting; default ≤5 normal). */
export function wipLevel(n) {
  const high = Number(settings.board_wip_high) || 6, over = Math.max(Number(settings.board_wip_over) || 9, high + 1);
  return n >= over ? { cls: 'over', text: _t('超量'), tip: _t("{0} 張：超量（≥ {1}）", n, over) }
    : n >= high ? { cls: 'high', text: _t('高負荷'), tip: _t("{0} 張：高負荷（{1}～{2}）", n, high, over - 1) } : null;
}
export const expanded = new Set();             // cards whose task tree is open
/** Main card %: finished subtasks + collaborators who marked their part done, over all of them
 *  (canceled subtasks and a creator who only handed the card out do not count). */
export function progressOf(t) {
  const subs = (t.subtasks?.items || []).filter(s => s.status !== 'canceled');
  const collab = involvement(t).filter(x => x.kind === 'collab' && x.counts);
  const total = subs.length + collab.length;
  if (!total) return null;
  // a finished card is 100 %, whoever did not tick their own part
  const done = t.status === 'complete' ? total : subs.filter(s => s.status === 'complete').length + collab.filter(x => x.done).length;
  return { done, total, pct: Math.round(done / total * 100), subs: subs.length, collab: collab.length };
}

// ------------------------------------------------------------------ init
export let started = false;
export let meInfo = { auth: false, people: false, is_admin: true, user: {}, board: { view: 'all', edit: 'all', depts: [] } };
export let notes = [];

// set from other files (an imported name can only be read)
export const putTasks = v => { tasks = v; };
export const putSettings = v => { settings = v; };
export const putLoading = v => { loading = v; };
export const putStarted = v => { started = v; };
export const putMeInfo = v => { meInfo = v; };
export const putNotes = v => { notes = v; };
/** The notes read here: a list that was asked for before does not know yet. */
export const readHere = new Set();
