<script setup>
import { ref } from 'vue';

const props = defineProps({ value: [String, Number], save: Function, large: Boolean });      // save(text): stores it; may be refused
const draft = ref(null);                          // what is typed and not stored yet
async function changed() {
  const sent = draft.value;
  if (sent === null) return;
  if (sent.trim() !== String(props.value)) await props.save(sent);
  if (draft.value === sent) draft.value = null;   // from here on what is stored: the new text, or after a refusal the old one
}
</script>

<!-- A text box that saves on its own when it is left, or with Enter. -->
<template>
  <input class="input" :class="{ 'input-sm': !large }" :value="draft ?? value" @input="draft = $event.target.value" @change="changed" @keydown.enter="$event.isComposing || $event.target.blur()">
</template>
