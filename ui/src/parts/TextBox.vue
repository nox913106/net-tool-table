<script setup>
const text = defineModel({ type: [String, Number], default: '' });
</script>

<!-- A text, number or date (type="…"). Not v-model on the input: that waits until an input method has finished the word. -->
<template>
  <input class="input" :value="text" @input="text = $event.target.value">
</template>
