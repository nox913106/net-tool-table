<script setup>
/* A title typed at the foot of a column: Enter adds the card and waits for the next one. What is typed is kept here, so it stays when the board is read again. */
import { nextTick, onBeforeUnmount, onMounted, ref } from 'vue';
import { _t, toast } from '../../tt.js';
import TextBox from '../../parts/TextBox.vue';

const props = defineProps({ ime: Function, add: Function });     // add(title): stores the card
const emit = defineEmits(['close', 'more']);
const title = ref(''), saving = ref(false), box = ref(null);
const input = () => box.value?.querySelector('input');
let timer = 0;
onMounted(() => input().focus());
onBeforeUnmount(() => clearTimeout(timer));

async function key(e) {
  if (e.key === 'Escape') { emit('close'); return; }
  const text = title.value.trim();
  if (e.key !== 'Enter' || props.ime(e) || !text) return;
  saving.value = true;
  try { await props.add(text); title.value = ''; } catch (err) { toast(err.message, true); }
  saving.value = false;
  await nextTick();
  if (document.activeElement === document.body) input()?.focus();       // unless somebody has gone on somewhere else
}
/** Left with nothing in it: it closes. A moment later, so that a click on something that would move away still lands. */
function left() {
  clearTimeout(timer);
  timer = setTimeout(() => { if (!saving.value && !title.value.trim() && document.activeElement !== input()) emit('close'); }, 150);
}
</script>

<template>
  <div ref="box" class="kb-quick-box">
    <TextBox v-model="title" class="kb-quick" maxlength="200" :placeholder="_t('輸入標題，Enter 新增（Esc 取消）')" :disabled="saving" @keydown="key" @blur="left" />
    <button type="button" class="btn btn-ghost btn-sm" @mousedown.prevent @click="$emit('more', title.trim())">{{ _t('更多設定…') }}</button>
  </div>
</template>
