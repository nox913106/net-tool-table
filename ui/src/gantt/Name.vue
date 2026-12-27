<script setup>
/* 名稱: stored with Enter or when it is left; Esc puts it back. */
import { ref } from 'vue';
import { _t } from '../tt.js';

const props = defineProps({ name: String, save: Function });
const typed = ref(null);                               // what is typed and not stored yet
async function changed() {
  const sent = typed.value;
  if (sent === null) return;
  if (sent.trim() && sent.trim() !== props.name) await props.save(sent.trim());
  if (typed.value === sent) typed.value = null;        // what is stored now, or after a refusal what was
}
function key(e) {
  if (e.isComposing || e.keyCode === 229) return;      // the input method's own keys
  if (e.key === 'Enter') { e.preventDefault(); e.target.blur(); } else if (e.key === 'Escape') { typed.value = null; e.target.value = props.name; e.target.blur(); }
}
</script>

<template>
  <input class="input gs-title-in" maxlength="200" :aria-label="_t('名稱')" :value="typed ?? name" @input="typed = $event.target.value" @blur="changed" @keydown="key">
</template>
