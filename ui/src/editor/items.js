/* The comments of one card, its subtasks among them: read, put in order, the fields of a subtask saved one by one. What the card editor (threads.js) and
   the task window (window/nav.js) have in common; the rest is up to them. */
import { computed, ref, shallowRef } from 'vue';
import { api, wbs } from '../tt.js';

const byOrder = (a, b) => (a.task.sort_order ?? a.id) - (b.task.sort_order ?? b.id) || a.id - b.id;

/** turn: a ref, up by one whenever something changed that Vue does not see (the savers of the kit)
    style(): how the card numbers its subtasks; signature(card): differs when its comments have changed
    show(list, since): they were read (asked for at `since`), to be put in place with take(); onCard(card): the card was read; failed(e) */
export function makeItems({ kit, id, turn, style, signature, show, onCard, failed }) {
  const all = shallowRef([]), fetchedAt = ref(Date.now());
  let asked = 0, shownNo = 0, sig = null, soonT = null, boardT = null, stopped = false;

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
  const code = x => wbs.label(style(), tree.value.paths.get(x)) || '';

  // ---- saving a subtask's fields
  const saver = kit.subtaskSaver(id, { after: (c, ok) => { if (ok) soon(); }, onState: () => { turn.value++; }, row: byId });
  const view = (c, f) => (turn.value, saver.view(c, f));
  const titleOf = c => view(c, 'title') || c.task.title || '';

  // ---- reading
  function take(list, since) {
    fetchedAt.value = Date.now();
    all.value = list;
    saver.fresh(since);
    turn.value++;
  }
  async function load() {
    const my = ++asked, since = Date.now(), says = signature(kit.find(id));
    try {
      const list = await api(`/api/tasks/${id}/comments`);
      if (stopped || my < shownNo) return;                           // older than what is shown
      shownNo = my;
      sig = says;                                                    // as the card was before they were asked for: what came after it is not in them for certain
      show(list, since);
    } catch (e) { if (!stopped) failed(e); }
  }
  async function refreshCard() {
    try {
      const x = await kit.reread(id);
      if (!stopped) onCard(x);
    } catch { /* the board brings it */ }
  }
  /** the card first, so that nothing somebody else adds between the two is taken for shown */
  async function both() { await refreshCard(); await load(); }
  function boardSoon() {
    clearTimeout(boardT);
    boardT = setTimeout(() => kit.load(true).catch(() => {}), 1000);      // sync() then sees what somebody else changed meanwhile
  }
  /** after a field was saved: the items and the card in a moment, then the board */
  function soon() {
    clearTimeout(soonT);
    soonT = setTimeout(both, 150);
    boardSoon();
  }
  async function refreshNow() { clearTimeout(soonT); await both(); boardSoon(); }
  async function reloadAll() { await Promise.all([both(), kit.load(true).catch(() => {})]); }

  return {
    all, fetchedAt, tree, byId, kidsOf, below, upward, code, saver, view, titleOf, take, load, soon, refreshNow, reloadAll,
    /** the card was changed elsewhere: read its comments if it says that they changed */
    sync(x) { const s = signature(x); if (s !== sig) { sig = s; load(); } },
    start() { load(); },
    stop() { stopped = true; clearTimeout(soonT); clearTimeout(boardT); },
  };
}
