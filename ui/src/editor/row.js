/* A row of 屬性: text; pressed, its fields open in place. Every change saves; Esc puts the last saved value back, leaving the row closes it.
   What is typed is in the form (a component made anew each time the row opens), so that nothing from outside changes it meanwhile. */
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue';
import { pick, useEditor } from './card.js';

/** keys: what is saved together (saver); fields: what the row shows; can(): may be changed */
export default function useRow({ keys, fields, can }) {
  const ed = useEditor(), { t, task, sent, saver } = ed;
  const open = ref(false), box = ref(null);
  const allowed = computed(can), failing = computed(() => ed.invalid(keys));
  let base = null, unwatch = null;

  function start() {
    open.value = true;
    base = Object.fromEntries(fields.map(f => [f, ed.shown(f) ?? null]));
    unwatch = ed.leaving(box.value, () => row.close());
  }
  function shut() { open.value = false; unwatch?.(); unwatch = null; }        // base stays: a save still waiting is based on it

  const row = {
    keys, open, box, allowed,
    onClose: null,                                   // set by a form: what was typed and not added yet
    /** what the form starts with: saved, refused or on its way */
    draft() {
      const d = pick(t.value, fields);
      for (const k of keys) Object.assign(d, ed.failOf(k)?.job?.view || {});
      for (const f of fields) if (f in sent) d[f] = sent[f].v;
      return d;
    },
    /** what a change is compared with, and based on; on a new card, what is filled in */
    base: () => (task.value && base) || pick(t.value, fields),
    match: list => () => pick(row.base(), list),
    ok(fresh) { base = pick(fresh, fields); },
    async openIt() {
      if (!allowed.value) return;
      if (!open.value) start();
      await nextTick();
      box.value?.querySelector('.kb-ed-pe :is(input:not([type=checkbox]):not([disabled]), select:not([disabled]), button:not([disabled]))')?.focus();
    },
    /** revert: what was typed but not applied yet is dropped, not saved on the way out */
    close(force = false, revert = false) {
      if (!open.value) return;
      if (!revert) row.onClose?.();
      if (failing.value && !force) return;           // a refused value stays open with its message
      shut();
    },
    async escape() {
      keys.forEach(k => saver.drop(k));
      row.close(true, true);
      await nextTick();
      box.value?.querySelector('.kb-ed-pv')?.focus();
    },
  };
  watch(failing, bad => { if (bad && !open.value && allowed.value) start(); });
  watch(allowed, ok => { if (!ok && open.value) shut(); });
  ed.rows.push(row);
  ed.reverts.push([keys, () => row.close(true, true)]);
  onBeforeUnmount(() => unwatch?.());
  return row;
}
