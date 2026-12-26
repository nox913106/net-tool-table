/* The focus stays on the same item when a list is drawn again: an item that goes to another place is a new element there.
   box: the ref of what holds the items; each of them has a data-key. */
import { onBeforeUpdate, onUpdated } from 'vue';

export default function keepFocus(box) {
  let held = null;
  onBeforeUpdate(() => { const x = document.activeElement; held = box.value?.contains(x) ? x : null; });
  onUpdated(() => {
    if (!held?.dataset.key || document.activeElement === held) return;
    box.value?.querySelector(`[data-key="${held.dataset.key}"]`)?.focus({ preventScroll: true });
  });
}
