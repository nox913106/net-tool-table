/* IPMS — task board: loading, saving, moving, closing and deleting cards; project analysis; finding a card. */

import { CLOSED, putTasks, tasks, settings, loading, putLoading, boards, now, openSubs, confirmClosing, choosing, alongSubs, meInfo,
  putNotes, readHere } from './board-core.js';
import { localNow, fmt, isoDate } from './board-dates.js';
import { ganttCache, ganttRows } from './board-schedule.js';
import { refreshAlerts, canNotify } from './board-alerts.js';
import { range, putRangeMemo } from './board-period.js';
import { selection, paintSelBar } from './board-export.js';
import { openEditor } from './board-editor.js';

const { api, toast, store } = TT;

export async function setCollabDone(t, p, done) {
  try { await api(`/api/tasks/${t.id}/collab/${p.id}/done`, { method: 'POST', body: { done } }); await load(true); }
  catch (e) { toast(e.message, true); }
}

// ------------------------------------------------------------------ data
// An answer may be from before something that was saved here while it was on its way: shown, the card would have its
// former values for a moment, and who edits it just then would be told that somebody else changed it. It is asked again.
let asked = 0, shown = 0, wrote = 0;                          // reads so far; the list that is shown; reads up to here may not know what was saved here last
const drops = new Set();                                      // cards dropped into a column, not kept yet
const saved = () => { wrote = asked; };
const old = (my, more) => my <= wrote && more > 0;
export function load(force = false) {
  if (!loading || force) putLoading(readAll());
  return loading;
}
async function readAll(more = 3) {
  const my = ++asked, list = await api('/api/tasks');
  if (my <= shown) return tasks;                              // a later one was faster
  if (drops.size) await Promise.allSettled(drops);
  if (old(my, more)) return readAll(more - 1);
  shown = my;
  putTasks(list); changed();
  return tasks;
}
/** One card as the server has it now, on the board as well. */
export async function reread(id, more = 3) {
  const my = ++asked, t = await api(`/api/tasks/${id}`);
  if (old(my, more)) return reread(id, more - 1);
  remember([t]);
  const i = tasks.findIndex(x => x.id === t.id);
  if (i >= 0) tasks[i] = t;
  return t;
}
let anaCache = { at: 0, data: null, wait: null };
export async function projectAnalysis(force = false) {
  if (force) anaCache.wait = null;
  else if (anaCache.data && Date.now() - anaCache.at < 15000) return anaCache.data;
  if (!anaCache.wait) {
    const late = () => anaCache.wait !== wait;             // as in ganttRows()
    const wait = anaCache.wait = api('/api/tasks/projects/analysis').then(d => {
      if (late()) return projectAnalysis();
      const first = !anaCache.data;
      anaCache = { at: Date.now(), data: d, wait: null };
      if (first) boards.forEach(f => f());                 // project cards show their health once it is known
      document.dispatchEvent(new Event('tt:analysis'));
      return d;
    }, e => {
      if (late()) return projectAnalysis();
      anaCache.wait = null;
      throw e;
    });
  }
  return anaCache.wait;
}
export const projHealth = id => anaCache.data?.projects.find(p => p.id === id) || null;
export const isProject = t => (t.kind || 'ops') === 'project';
export function changed() {
  anaCache.at = ganttCache.at = 0;
  anaCache.wait = ganttCache.wait = null;                     // what is on its way may be from before the change
  putRangeMemo(null);                                         // 時段搜尋: a card saved in place keeps the same list
  setTimeout(() => projectAnalysis().catch(() => {}), 300);
  boards.forEach(f => f());
  // 時段搜尋 looks at every subtask: fetch them again, then the boards follow
  if (range) ganttRows(true).then(() => boards.forEach(f => f())).catch(() => {});
  refreshAlerts();
  document.dispatchEvent(new Event('tt:tasks'));            // e.g. the home page radar
}
export const byStatus = s => tasks.filter(t => t.status === s).sort((a, b) => a.sort_order - b.sort_order || a.id - b.id);

export async function save(id, body) {
  const before = id && tasks.find(x => x.id === id);
  const t = id ? await api(`/api/tasks/${id}`, { method: 'PUT', body }) : await api('/api/tasks', { method: 'POST', body });
  saved();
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
  saved();
  putTasks(tasks.filter(t => t.id !== id));
  changed();
}
/** Ask, then delete a card / project (editor, project page). True when it was deleted.
 *  title: the one shown where 刪除 was pressed (the editor's, renamed a moment ago, before the board has it). */
export async function deleteCard(task, title = null) {
  task = find(task.id) || task;                                  // the board's copy: the editor's may be older (subtasks added since)
  const heavy = !!task.subtasks?.total || isProject(task);      // more than the card goes: the word must be typed
  if (!await TT.confirmDanger({ title: _t("刪除「{0}」？", title || task.title), type: heavy ? _t('刪除') : '',
    lines: [task.subtasks?.total ? _t('底下所有子任務（含各層下層）、工時、留言與附件會一併刪除。') : '',
      isProject(task) ? _t('歸屬這個專案的一般卡片會保留，只是不再屬於任何專案') : '', _t('刪除後無法復原。')] })) return false;
  try {
    await remove(task.id); toast(_t('已刪除'));
    if (TT.cardAt.page() === `#/project/${task.id}`) location.hash = '#/projects';     // its page is gone
    return true;
  } catch (err) { toast(err.message, true); return false; }
}
/** 選取模式 →「刪除」: the selected cards one may delete. */
export async function deleteSelected() {
  const picked = [...selection].map(id => tasks.find(t => t.id === id)).filter(Boolean);
  const ok = picked.filter(t => t.can_delete !== false && !t.history);
  if (!ok.length) { toast(_t('選取的卡片你都沒有刪除權限'), true); return; }
  const skip = picked.length - ok.length;
  const projects = ok.filter(isProject).length;
  if (!await TT.confirmDanger({ title: _t('刪除選取的 {0} 張卡片？', ok.length) + (projects ? _t('（含 {0} 個專案）', projects) : ''), type: _t('刪除'),
    lines: [skip ? _t('另外 {0} 張沒有刪除權限，會略過。', skip) : '', _t('底下所有子任務、工時、留言與附件會一併刪除，刪除後無法復原。')] })) return;
  let done = 0;
  for (const t of ok) {
    try { await api(`/api/tasks/${t.id}`, { method: 'DELETE' }); saved(); putTasks(tasks.filter(x => x.id !== t.id)); selection.delete(t.id); done++; }
    catch (e) { toast(_t('{0}：{1}', t.title, e.message), true); }
  }
  changed(); paintSelBar();
  toast(_t('已刪除 {0} 張卡片', done));
}
/** Many cards into a project (project_id null: into none) at once: [{ id, project_id, was? }]; was: only those still in that project.
 *  → { moved: [{ id, was }], skipped: [{ id, why }] } */
export async function assignProjects(cards) {
  const r = await api('/api/tasks/projects/assign', { method: 'POST', body: { cards } });
  saved();
  const to = new Map(cards.map(c => [c.id, c.project_id || null]));
  r.moved.forEach(m => { const t = tasks.find(x => x.id === m.id); if (t) t.project_id = to.get(m.id); });
  if (r.moved.some(m => m.final)) await load(true).catch(() => {});       // a PM took somebody else's card out: it may be out of sight now
  else changed();
  return r;
}
/** 改狀態…: the same status for many cards (POST /api/tasks/status) → { changed, skipped: [{ id, why }], subtasks, created } */
export async function putStatuses(ids, status, below) {
  const r = await api('/api/tasks/status', { method: 'POST', body: { ids, status, below } });
  saved();
  await load(true).catch(() => {});
  sweep();
  return r;
}
/** The PMs and members of a project (app/routes/project_people.py): put = { username, role, from_on, until_on }, out = { id, role }. → the project's card, null: not mine to see any more */
export async function projectPerson(pid, { put, out }) {
  const at = `/api/tasks/projects/${pid}/people`;
  const card = put ? await api(at, { method: 'POST', body: put }) : (await api(`${at}/${out.id}?role=${out.role}`, { method: 'DELETE' })).card;
  saved();
  await load(true);                                              // whose cards I see changes with it
  return card;
}
/** … a member is asked once more to choose the cards for it */
export const askMember = (pid, id) => api(`/api/tasks/projects/${pid}/invite`, { method: 'POST', body: { user_id: id } });
/** Whoever runs that project today, but not me: they see what is put into it */
export const otherPms = pid => (find(pid)?.pms || []).filter(p => p.active && p.id !== meInfo.user?.id);
/** The cards one can put into a project when asked to: mine and those of the people below me */
export const myCards = pid => tasks.filter(t => !isProject(t) && !t.history && t.can_edit !== false && (t.mine !== false || t.team) && t.project_id !== pid && !['complete', 'canceled'].includes(t.status));
const moves = {};                                       // column → how many cards were dropped there: only the answer to the last one counts
/** A card was dropped: into this column, before the card `before`, or after the last of `shown` (null). shown: the cards the
 *  page shows there, without the one that was dropped. A filter may leave some of the column out: those keep their places. */
export async function moveTo(id, status, before, shown, moved = () => {}) {
  document.body.classList.remove('kb-is-dragging');
  const t = tasks.find(x => x.id === id);
  if (!t) return;
  if (t.status === status) await place(id, status, before, shown, {}, moved);
  else await choosing(status, t.status, t.title, alongSubs(t, status), more => place(id, status, before, shown, more, moved), { no: changed });
}
async function place(id, status, before, shown, more, moved) {
  const t = tasks.find(x => x.id === id);               // as it is now: a question may have come before this
  if (!t) return;
  const below = t.status !== status && CLOSED.has(status) ? openSubs(t) : 0;
  if (!confirmClosing(status, t.title, below)) { changed(); return; }
  const was = byStatus(status), col = was.filter(x => x.id !== id), last = shown[shown.length - 1];
  if (t.status === status && (was.slice(was.indexOf(t) + 1).find(x => shown.includes(x.id))?.id ?? null) === before) { changed(); return; }     // where it was
  const at = before != null ? col.findIndex(x => x.id === before) : last != null ? col.findIndex(x => x.id === last) + 1 : col.length;
  col.splice(at < 0 ? col.length : at, 0, t);
  const wasClosed = CLOSED.has(t.status);
  t.status = status;
  col.forEach((x, i) => { x.sort_order = i; });
  changed();                                            // optimistic
  moved();
  const move = moves[status] = (moves[status] || 0) + 1;
  try {
    const sent = api('/api/tasks/reorder', { method: 'POST', body: { status, ids: col.map(x => x.id), moved: id, ...more } }).finally(() => { drops.delete(sent); saved(); });
    drops.add(sent);
    const r = await sent;
    if (move === moves[status] && r.order) {                    // the numbers as they are kept: it knows of cards this page does not
      const n = new Map(r.order), order = () => byStatus(status).map(x => x.id).join(), before = order();
      tasks.forEach(x => { if (n.has(x.id) && x.status === status) x.sort_order = n.get(x.id); });
      if (order() !== before) changed();
    }
    if (r.created && r.created.length) { await load(true); announceNext(t); }
    else if (below) { await load(true); toast(status === 'complete' ? _t("「{0}」完成 🎉", t.title) : _t('「{0}」已取消', t.title)); }
    else if (more.below) await load(true);
    else if (status === 'complete' && !wasClosed) toast(_t("「{0}」完成 🎉", t.title));
  } catch (err) { toast(err.message, true); load(true); }
}
/** Ask the server to move past-due one-off cards to 過期未結案 (and back when postponed) */
let sweeping = null;
export function sweep() {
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
export async function complete(t, asked = false) {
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
export async function loadNotes() {
  if (!meInfo.people) return;
  try {
    const list = await api('/api/notifications');
    list.forEach(n => { if (readHere.has(n.id)) n.read = 1; });
    const seen = store.get('board-notes-seen', 0);
    const fresh = list.filter(n => !n.read && n.id > seen);
    putNotes(list);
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
export async function openTask(id) {
  let t = find(id);
  if (!t) { await load(true); t = find(id); }
  if (!t) t = await api(`/api/tasks/${id}`).then(x => { remember([x]); return x; }).catch(() => null);   // a history case
  if (t) openEditor(t); else noCard();
}
/** A link, a notification or a search result that leads nowhere. e: what the server said, unless it is only that it is not there for me */
export function noCard(e) {
  if (e && e.status !== 404) toast(e.message, true);
  else toast(_t('打不開這張卡片：它已被刪除，或你沒有權限查看。需要看的話，請負責人指派給你，或在卡片裡 @ 你。'), true, 9000);
}

// 歷史區: cards closed longer ago than board_history_hours are not in `tasks` (the board); the ones a page has
// fetched are kept here, so the editor, the task window and a history project's page find them.
const extra = new Map();
export function remember(list) { (list || []).forEach(t => extra.set(t.id, t)); }
export function find(id) { return tasks.find(x => x.id === id) || extra.get(id); }
/** How long after closing a main card goes to the 歷史區 (setting board_history_hours), as text. */
export function historyHours() { return Math.max(1, Number(settings.board_history_hours ?? 72) || 72); }
export function historyText() { const h = historyHours(); return h % 24 === 0 && h >= 48 ? _tc('span', '{0} 天', h / 24) : _t("{0} 小時", h); }
export function all() { return [...tasks, ...[...extra.values()].filter(t => !tasks.some(x => x.id === t.id))]; }
