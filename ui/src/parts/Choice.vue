<script setup>
const props = defineProps({ options: Array });    // [[value, text], …]
const chosen = defineModel();
// A stored value that is not on the list: the first one, as a list shows it that knows no better. Without this it would show nothing and still send the old value.
if (!props.options.some(([v]) => v === chosen.value)) chosen.value = props.options[0][0];
</script>

<!-- One of a few values. -->
<template>
  <select v-model="chosen" class="select"><option v-for="[v, text] in options" :key="v" :value="v">{{ text }}</option></select>
</template>
