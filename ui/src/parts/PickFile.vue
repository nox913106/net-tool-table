<script setup>
import { ref } from 'vue';

const emit = defineEmits(['files']);
const input = ref(null);
defineExpose({ pick: () => input.value.click() });
function chosen() {
  const files = [...input.value.files];
  input.value.value = '';                         // the same file can be chosen again, corrected meanwhile
  if (files.length) emit('files', files);
}
</script>

<!-- The browser's file dialog without its button: <PickFile ref="f" accept=".zip" multiple @files="send" /> and f.pick() on a click. -->
<template><input ref="input" type="file" hidden @change="chosen"></template>
