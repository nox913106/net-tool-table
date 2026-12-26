/* Dragging departments and people in 組織架構. What may be dropped where, and the marks while it is over something. */
import { onBeforeUnmount, onMounted, shallowRef } from 'vue';

export function useDrag(chart) {
  let held = null;                                // { kind: 'unit' | 'person', id, as, from }: as 兼任 it comes from a department
  const mark = shallowRef({});                    // { at: a department, 'root' or 'loose', how: before | after | inside | head }
  const show = (at, how) => { if (mark.value.at !== at || mark.value.how !== how) mark.value = { at, how }; };
  const leave = at => e => { if (mark.value.at === at() && !e.currentTarget.contains(e.relatedTarget)) mark.value = {}; };

  function start(e, what) {
    held = what;
    e.dataTransfer.effectAllowed = 'copyMove';
    e.dataTransfer.setData('text/plain', `${what.kind}:${what.id}`);
    // a moment later: a page that changes right now makes the browser give the drag up
    requestAnimationFrame(() => { if (held) document.body.classList.add('org-dragging', held.kind === 'unit' ? 'org-drag-unit' : 'org-drag-person'); });
  }
  function end() {
    held = null;
    mark.value = {};
    document.body.classList.remove('org-dragging', 'org-drag-unit', 'org-drag-person');
  }
  onMounted(() => document.addEventListener('dragend', end));
  onBeforeUnmount(() => { document.removeEventListener('dragend', end); end(); });
  /** Something was dropped here: what it was, and that is the end of the drag. */
  const take = e => { const what = held; e.preventDefault(); end(); return what; };

  // ---- a department: upper part = before it, middle = into it, lower part = after it; a person goes into it, or becomes its 主管
  const part = e => { const r = e.currentTarget.getBoundingClientRect(), y = (e.clientY - r.top) / r.height; return y < .28 ? 'before' : y > .72 ? 'after' : 'inside'; };
  const onHead = e => !!e.target.closest('.org-head-slot'), copy = e => e.ctrlKey || e.metaKey;
  const onUnit = unit => ({
    dragover(e) {
      const u = unit();
      if (!held || held.kind === 'unit' && (held.id === u.id || chart.below(u.id, held.id))) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = held.kind === 'person' && copy(e) ? 'copy' : 'move';
      show(u.id, held.kind === 'unit' ? part(e) : onHead(e) ? 'head' : 'inside');
    },
    dragleave: leave(() => unit().id),
    drop(e) {
      if (!held) return;
      const u = unit(), where = part(e), head = onHead(e), what = take(e);
      if (what.kind === 'unit') dropUnit(what, u, where); else dropPerson(what, u, head, copy(e));
    },
  });
  function dropUnit({ id }, u, where) {
    if (where === 'inside') { chart.open(u.id); chart.moveUnit(id, u.id, null); return; }
    const at = chart.kids(u.parent_id ?? null).filter(x => x.id !== id).findIndex(x => x.id === u.id);
    chart.moveUnit(id, u.parent_id ?? null, where === 'before' ? at : at + 1);
  }
  async function dropPerson({ id, as, from }, u, head, also) {
    if (head) { chart.setHead(u.id, id); return; }
    if (also) { chart.addMember(u.id, id, 'concurrent'); return; }
    if (as === 'concurrent') {                    // 兼任 goes to another department
      if (from !== u.id && await chart.dropMember(from, id, 'concurrent')) chart.addMember(u.id, id, 'concurrent');
      return;
    }
    if (chart.person(id)?.unit_id === u.id) return;
    chart.open(u.id);
    chart.place(id, u.id);
  }

  // ---- the strip below the tree (to the top), and the people without a department
  const zone = (at, kind, drop) => ({
    dragover(e) { if (held?.kind === kind) { e.preventDefault(); show(at); } },
    dragleave: leave(() => at),
    drop(e) { if (held?.kind === kind) drop(take(e)); },
  });
  const onRoot = zone('root', 'unit', ({ id }) => chart.moveUnit(id, null, null));
  const onLoose = zone('loose', 'person', ({ id, as, from }) => (as === 'concurrent' ? chart.dropMember(from, id, as) : chart.place(id, null)));

  return { mark, start, onUnit, onRoot, onLoose };
}
