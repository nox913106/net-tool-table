<script setup>
defineProps({ label: String, hint: String });
</script>

<!-- A control with its name above it and an explanation below. -->
<template>
  <label class="field"><span class="field-label">{{ label }}</span><slot /><span v-if="hint" class="hint">{{ hint }}</span></label>
</template>
