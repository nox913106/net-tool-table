<script setup>
/* A line in which the next item is typed: Enter adds it and the line waits for the one after it. */
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue';
import { _t, toast } from '../../../tt.js';

const props = defineProps({ k: String, hint: String, drafts: Object, ime: Function, add: Function, asked: Boolean });     // k: under which its text is kept in drafts; add(title): stores it; asked: by ＋ or the menu, so it takes the focus and closes when it is left empty
const emit = defineEmits(['close']);
const box = ref(null), text = computed(() => props.drafts.get(props.k) || '');
const put = v => { if (v) props.drafts.set(props.k, v); else props.drafts.delete(props.k); };
let timer = 0;

// Taken out of the box at once: pressing Enter again on a slow network does not add it twice, and the next one can be typed already.
const waiting = ref([]);
let last = Promise.resolve();
function send(title) {
  put('');
  waiting.value.push(title);
  last = last.then(() => props.add(title)).catch(e => {
    if (text.value) toast(_t('「{0}」沒有新增：{1}', title, e.message), true);
    else { put(title); toast(e.message, true); }                  // it can be sent again
  }).then(async () => {
    waiting.value.shift();
    await nextTick();
    if (document.activeElement === box.value) box.value.scrollIntoView({ block: 'nearest' });
  });
}
function key(e) {
  if (props.ime(e)) return;
  if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if (text.value) put(''); else if (props.asked) emit('close', true); else box.value.blur(); return; }
  const title = text.value.trim();
  if (e.key !== 'Enter' || !title) return;
  e.preventDefault();
  send(title);
}
/** Left with nothing in it: it closes. A moment later, so that a click on something that would move away still lands. */
function left() {
  clearTimeout(timer);
  if (props.asked) timer = setTimeout(() => { if (!text.value.trim() && !waiting.value.length && document.activeElement !== box.value) emit('close', false); }, 150);
}
onMounted(() => { if (props.asked) { box.value.focus({ preventScroll: true }); box.value.scrollIntoView({ block: 'nearest' }); } });
onBeforeUnmount(() => clearTimeout(timer));
defineExpose({ focus: () => box.value?.focus() });
</script>

<template>
  <div class="tg-add">
    <input ref="box" type="text" maxlength="200" autocomplete="off" :value="text" :placeholder="hint" :aria-label="hint" :data-key="'add:' + k" @input="put($event.target.value)" @keydown="key" @blur="left">
    <span v-if="waiting.length" class="hint" role="status">{{ _t('新增中…') }}</span>
  </div>
</template>
