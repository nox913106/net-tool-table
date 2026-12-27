<script setup>
/* A date that is used once it is finished, not at every key (as TT.onDateCommit): on leaving the box or Enter; while it is still typed in, 1.5 s
   after the last change. Typing 11, 30 passes 3 on the way, which is a date too. v-model follows the typing; @done gives the finished one. */
import { onBeforeUnmount, ref, watch } from 'vue';

const value = defineModel({ type: String, default: '' });
const emit = defineEmits(['done']);
const box = ref(null);
let used = value.value, typed = value.value, timer = null;

function done() {
  clearTimeout(timer);
  if (!box.value) return;                                        // taken away with the focus in it (Esc)
  const v = box.value.value;
  if (v === used || (v && !/^\d{4}-\d{2}-\d{2}$/.test(v))) return;
  used = v;
  emit('done', v);
}
function change() {
  clearTimeout(timer);
  if (document.activeElement !== box.value) done();              // picked from the calendar, already left
  else if (box.value.value) timer = setTimeout(done, 1500);
}
function type(e) { typed = e.target.value; value.value = typed; }
watch(value, v => { if (v !== typed) { typed = used = v; clearTimeout(timer); } }, { flush: 'sync' });     // set by the program: 今天, 用對方的
onBeforeUnmount(() => clearTimeout(timer));
/** back to v, also when only half a date was typed (the box itself says nothing about that) */
defineExpose({ reset(v) { clearTimeout(timer); typed = used = v; box.value.value = v; value.value = v; } });
</script>

<template>
  <input ref="box" type="date" :value="value" @input="type" @change="change" @blur="done" @keydown.enter.prevent="done">
</template>
