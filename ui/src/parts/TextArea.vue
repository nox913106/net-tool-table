<script setup>
const text = defineModel({ type: String, default: '' });
</script>

<!-- A text of several lines. -->
<template>
  <textarea class="textarea" :value="text" @input="text = $event.target.value" />
</template>
