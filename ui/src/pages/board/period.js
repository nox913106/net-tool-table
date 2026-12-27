/* What the button 時段 and the list of what falls in it share. The rules are in frontend/assets/js/board-period.js. */
import { computed, onBeforeUnmount, ref, shallowRef } from 'vue';

/** kit: the functions of that script; kanban() → the board, whose filters the list follows */
export default function usePeriod(kit, kanban) {
  let here = true;
  const range = shallowRef(kit.range), turn = ref(0), button = ref(null);         // button: the one that opens the choices, for the focus
  const work = kit.rangeWork(kanban, () => here);
  const again = () => { turn.value++; };                                          // the board shows something else, or other cards are selected
  const changed = () => { range.value = kit.range; again(); };
  /** the rows of the list, and what of them goes into the report */
  const plan = computed(() => { void range.value; void turn.value; return work.plan(); });
  document.addEventListener('tt:range', changed);
  document.addEventListener('tt:selection', again);
  onBeforeUnmount(() => { here = false; document.removeEventListener('tt:range', changed); document.removeEventListener('tt:selection', again); });
  function clear() {
    kit.setRange(null);
    requestAnimationFrame(() => button.value?.focus());
  }
  return { ...work, kit, range, plan, again, button, clear };
}
