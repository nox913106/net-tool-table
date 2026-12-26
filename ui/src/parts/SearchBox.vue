<script setup>
defineProps({ label: String, placeholder: String });
const text = defineModel({ type: String });
</script>

<!-- Not v-model on the input: that waits until an input method has finished the word, and a phone keyboard may never say so. -->
<template>
  <input class="input" type="search" :placeholder="placeholder" :aria-label="label" :value="text" @input="text = $event.target.value">
</template>
