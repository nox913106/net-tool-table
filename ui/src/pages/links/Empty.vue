<script setup>
defineProps({ icon: String, title: String, text: String });
</script>

<!-- Nothing here: why, and what can be done. -->
<template>
  <div class="empty"><div class="empty-icon">{{ icon }}</div><h3>{{ title }}</h3><p v-if="text">{{ text }}</p><slot /></div>
</template>
