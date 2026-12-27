<script setup>
/* The title of the open row as a box: Enter or leaving it saves, Esc puts it back. */
import { _t, toast } from '../tt.js';
import { useEditor } from './card.js';

const props = defineProps({ c: Object });
const ed = useEditor(), { kit } = ed, th = ed.threads.value;
const k = `ren:${props.c.id}`, first = th.drafts.get(k) ?? th.titleOf(props.c);
let done = false;

/** left: saved at once (closing waits for it), drawn a moment later, and the focus stays where it went */
function end(e, save, left = false) {
  if (done) return;
  done = true;
  const v = e.target.value.trim(), shut = () => { if (th.renaming.value === props.c.id) th.renaming.value = null; };
  th.drafts.delete(k);
  if (save && !v) toast(_t('名稱不能空白，已改回原本的名稱'), true);
  else if (save && v !== th.titleOf(props.c)) th.saver.put(props.c, { title: v });
  if (left) { kit.afterPress(shut); return; }
  shut();
  th.focusOn(`title:${props.c.id}`);
}
function key(e) {
  if ((e.key !== 'Enter' && e.key !== 'Escape') || kit.ime(e)) return;
  e.preventDefault(); e.stopPropagation();
  end(e, e.key === 'Enter');
}
</script>

<template>
  <input class="input input-sm kb-ed-tren" maxlength="200" :aria-label="_t('子任務名稱')" :data-k="k" :value="th.drafts.get(k) ?? first" @input="th.drafts.set(k, $event.target.value)" @keydown="key" @blur="end($event, true, true)">
</template>
