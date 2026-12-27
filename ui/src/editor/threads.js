/* The card's list of comments, shown in two places: its subtasks (the right column of 內容) and its own comments (the tab 留言).
   Both read `all`; new data only replaces that, so what is being typed stays: its text is in drafts, replies and edits. */
import { computed, nextTick, reactive, ref, shallowRef } from 'vue';
import { _t, api, store, toast, wbs } from '../tt.js';

const byOrder = (a, b) => (a.task.sort_order ?? a.id) - (b.task.sort_order ?? b.id) || a.id - b.id;
const signature = c => (c ? JSON.stringify([c.comments, c.subtasks || null]) : null);

export function makeThreads(ed) {
  const { kit, task, t, turn } = ed, id = task.value.id;
  const { CLOSED } = kit;
  const all = shallowRef([]), loaded = ref(false), error = ref(''), fetchedAt = ref(Date.now());
  // what the tree shows
  const filter = ref('all');                                         // all | open | late | mine
  const foldClosed = ref(store.get('kb-fold-closed', true) !== false);   // 已完成的主項收合
  const opened = reactive(new Set()), expanded = reactive(new Set());     // folded ones opened one by one; those whose lower level shows
  const openId = ref(null), renaming = ref(null), adding = ref(false);    // the row whose fields are open; whose name is a box; the box on top
  // what is typed: data-k → text; the comment answered → { mention, text }; the comment changed → { orig, text }
  const drafts = reactive(new Map()), replies = reactive(new Map()), edits = reactive(new Map());
  const prompt = ref(null);                                          // after ■ 停止: { cid, entry, h, m, day, note }
  const timing = ref(null);                                          // the subtask whose timer is being started or stopped
  let asked = 0, shownNo = 0, sig = null, soonT = null, boardT = null, stopped = false, held = null, posts = Promise.resolve();

  // ---- the tree
  const tree = computed(() => {
    const items = all.value.filter(c => c.task).sort(byOrder), kids = new Map();
    for (const c of items) { const p = c.task_parent_id || null; if (!kids.has(p)) kids.set(p, []); kids.get(p).push(c); }
    return { items, kids, byId: new Map(all.value.map(c => [c.id, c])), paths: wbs.paths(items, c => c.task_parent_id) };
  });
  const byId = x => tree.value.byId.get(x);
  const kidsOf = pid => tree.value.kids.get(pid) || [];
  const below = x => kidsOf(x).flatMap(k => [k, ...below(k.id)]);
  /** an item and those above it */
  const upward = c => { const out = []; for (let x = c, n = 0; x && n < 50; x = byId(x.task_parent_id), n++) out.push(x); return out; };
  /** its number on this card (A1, A1-1 …); nothing when the card shows no prefix */
  const code = x => { ed.tasks(); return wbs.label(wbs.styleOf(t.value), tree.value.paths.get(x)) || ''; };
  const nameOf = c => code(c.id) || c.task.title;
  const canAddTop = () => !ed.isHist() && t.value.can_edit !== false;
  /** may change the order below pid: who may edit the card; further down, also who may edit that item */
  const canOrder = pid => !ed.isHist() && (t.value.can_edit !== false || (pid != null && !!byId(pid)?.task?.can_edit));

  // ---- saving a subtask's fields
  const saver = kit.subtaskSaver(id, { after: (c, ok) => { if (ok) soon(); }, onState: () => { turn.value++; }, row: byId });
  const view = (c, f) => (turn.value, saver.view(c, f));
  const titleOf = c => view(c, 'title') || c.task.title;

  // ---- reading
  function show(list, since) {
    fetchedAt.value = Date.now();
    all.value = list;
    saver.fresh(since);
    turn.value++;
    if (!loaded.value) { loaded.value = true; kidsOf(null).forEach(c => kidsOf(c.id).length && expanded.add(c.id)); }
    if (openId.value != null && !byId(openId.value)?.task) openId.value = null;
    if (prompt.value && !byId(prompt.value.cid)?.task) prompt.value = null;
    for (const m of [edits, replies]) for (const x of [...m.keys()]) if (!list.some(c => c.id === x || c.replies?.some(r => r.id === x))) m.delete(x);
  }
  async function load() {
    const my = ++asked, since = Date.now();
    try {
      const list = await api(`/api/tasks/${id}/comments`);
      if (stopped || my < shownNo) return;                           // older than what is shown
      shownNo = my;
      if (held) held.show = () => show(list, since); else show(list, since);
    } catch (e) { if (!loaded.value) error.value = e.message; }          // shown before: kept until the next answer
  }
  async function refreshCard() {
    try {
      const x = await api(`/api/tasks/${id}`), i = kit.tasks.findIndex(y => y.id === id);
      kit.remember([x]);
      if (i >= 0) kit.tasks[i] = x;
      sig = signature(x);
      if (!stopped) ed.fresh(x);
    } catch { /* the board brings it */ }
  }
  function boardSoon() {
    clearTimeout(boardT);
    boardT = setTimeout(() => kit.load(true).catch(() => {}), 1000);      // sync() then sees what somebody else changed meanwhile
  }
  /** after a field was saved: the items and the card in a moment, then the board */
  function soon() {
    clearTimeout(soonT);
    soonT = setTimeout(() => { load(); refreshCard(); }, 150);
    boardSoon();
  }
  async function refreshNow() { await Promise.all([load(), refreshCard()]); boardSoon(); }
  async function reloadAll() { await Promise.all([load(), kit.load(true).catch(() => {})]); sig = signature(kit.find(id)); }

  /** one after the other, in the order they were asked for; closing waits for them */
  function post(url, body) { const p = posts.then(() => api(`/api/tasks/${id}/${url}`, { method: 'POST', body })); posts = p.catch(() => {}); return p; }

  async function focusOn(k) {
    await nextTick();
    const n = th.column?.querySelector(`[data-k="${CSS.escape(k)}"]`);
    const f = n && (n.matches('button, input, select, textarea') ? n : n.querySelector('textarea, input, select, button'));
    if (f?.tagName === 'TEXTAREA') setTimeout(() => f.focus(), 0); else f?.focus({ preventScroll: true });     // a text box: its editor is put in place first
    return !!f;
  }

  async function put(c, body) {
    try { await api(`/api/tasks/${id}/comments/${c.id}/task`, { method: 'PUT', body }); } catch (e) { toast(e.message, true); return false; }
    finally { await reloadAll(); }
    return true;
  }
  /** a new subtask, below parent or on top */
  async function add(title, parent = null) {
    try { await post('subtasks', parent ? { title, parent } : { title }); } catch (e) { toast(e.message, true); return false; }
    if (parent) expanded.add(parent);
    await refreshNow();
    return true;
  }
  /** ids: the items below pid in their new order, shown at once */
  async function order(ids, pid, moved) {
    const at = new Map(ids.map((x, i) => [x, i + 1]));
    all.value = all.value.map(c => (at.has(c.id) ? { ...c, task: { ...c.task, sort_order: at.get(c.id) } } : c));
    focusOn(`title:${moved}`);
    try { await post('subtasks/order', { ids, parent: pid }); } catch (e) { toast(e.message, true); }
    await refreshNow();
  }
  function closeRow() {
    const x = openId.value;
    openId.value = null; renaming.value = null;
    focusOn(`title:${x}`);
  }
  /** 刪除 a subtask (asks with what goes with it) or a comment. Afterwards the focus is on the next item, or in the box for a comment. */
  async function remove(c, isRoot = true) {
    const from = document.activeElement;
    const back = () => kit.refocus(from, ed.wrap());
    const ok = c.task ? await kit.askDeleteSub(c, { below, titleOf }) : await kit.askDeleteComment(isRoot ? c.replies?.length : 0);
    if (!ok) { back(); return; }
    const next = c.task ? kit.afterDelete(c, kidsOf) : null, ofSub = !c.task && !!byId(c.parent_id)?.task;
    try { await api(`/api/tasks/${id}/comments/${c.id}`, { method: 'DELETE' }); } catch (e) { toast(e.message, true); back(); return; }
    if (openId.value === c.id) openId.value = null;
    await reloadAll();
    if (c.task) {
      if (!(next != null && await focusOn(`title:${next}`)) && !(await focusOn('addtop'))) (th.column?.querySelector('.kb-ed-ttitle') || th.column?.querySelector('button'))?.focus({ preventScroll: true });
      if (th.column?.contains(document.activeElement)) document.activeElement.scrollIntoView({ block: 'nearest' });
    } else if (ofSub) focusOn(`cmt:${c.parent_id}`);
    else if (!document.activeElement || document.activeElement === document.body) th.composer?.focus();
  }

  const inWindow = c => ed.requestClose(() => kit.openNavigator(kit.find(id) || task.value, upward(c).map(x => x.id).reverse()));
  /** 轉成卡片: this card's tree follows, then the new card opens in the editor */
  const converter = { cardId: id, titleOf, below, flush: () => saver.flush(),
    async done(newId, title) {
      openId.value = null;
      await reloadAll();
      toast(_t('已轉成卡片 #{0}：{1}', newId, title));
      ed.requestClose(() => kit.openTask(newId));
    } };
  /** 移到其他主項…: afterwards the row stays open where it went */
  const mover = { cardId: id, kids: kidsOf, codeOf: c => code(c.id), titleOf, dates: c => [view(c, 'start_at'), view(c, 'due_at')], status: c => view(c, 'status'), canTo: canOrder,
    async done(res, pid) {
      const path = res.path || [];
      for (const x of path.slice(0, -1)) { expanded.add(x); opened.add(x); }
      openId.value = path.at(-1) ?? openId.value;
      await refreshNow();
      await focusOn(`more:${openId.value}`);
      th.column?.querySelector(`.kb-ed-trow[data-id="${openId.value}"]`)?.scrollIntoView({ block: 'nearest' });
      const now = byId(openId.value) ? code(openId.value) : '', to = pid == null ? null : byId(pid);
      const where = pid == null ? _t('最上層') : to ? code(pid) || to.task.title : '';
      toast(now ? _t('已移到 {0}，現在是 {1}', where, now) : _t('已移到 {0}', where));
    } };

  const th = {
    all, loaded, error, fetchedAt, tree, filter, foldClosed, opened, expanded, openId, renaming, adding, drafts, replies, edits, prompt, timing,
    byId, kidsOf, below, upward, code, nameOf, titleOf, canAddTop, canOrder, view, saver, mover, converter,
    column: null, composer: null,                                    // the element, and what the box of a new comment can do; set by them
    refreshNow, reloadAll, post, put, add, order, closeRow, remove, inWindow, focusOn,
    cards: computed(() => all.value.filter(c => !c.task && !c.task_parent_id)),
    CLOSED,
    /** while an item is dragged, new data waits: the browser forgets a dragged element that is drawn again */
    hold() { held = {}; },
    release() { const h = held; held = null; h?.show?.(); },
    /** the card was changed elsewhere */
    sync(x) { const s = signature(x); if (s !== sig) { sig = s; load(); } },
    failed: () => saver.failed(),
    pending: () => saver.pending(),
    savedAt: () => saver.savedAt(),
    retryNet: () => saver.retryNet(),
    /** typed and not sent */
    dirty: () => !!(th.composer?.dirty() || prompt.value || [...edits.values()].some(e => e.text !== e.orig)
      || [...replies.values()].some(r => r.text.trim() && r.text.trim() !== (r.mention ? `@${r.mention}` : ''))
      || [...drafts].some(([k, v]) => /^(cmt|add|ren):|^newtop$/.test(k) && v.trim())),
    async flush() {
      const a = document.activeElement;
      if (a?.matches('input') && th.column?.contains(a)) a.blur();
      await Promise.all([saver.flush(), posts]);
    },
    start() { load().then(() => { sig = signature(kit.find(id)); }); },
    stop() { stopped = true; clearTimeout(soonT); clearTimeout(boardT); },
  };
  return th;
}

/** What is left in a box once `sent` of it was sent: typed on while it was on its way. */
export function rest(text, sent) {
  if (text.trim() === sent) return '';
  return text.trimStart().startsWith(sent) ? text.trimStart().slice(sent.length).trimStart() : text;
}
