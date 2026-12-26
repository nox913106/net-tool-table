<script setup>
import { Icon } from '../../tt.js';

defineProps({ icon: String, title: String, text: String, state: String });
</script>

<!-- What can be done, explained, with its buttons (in the slot). state: how it is now. -->
<template>
  <section class="panel backup-card">
    <span class="backup-icon"><Icon :name="icon" /></span>
    <div class="backup-text"><h3>{{ title }}</h3><p>{{ text }}</p><p v-if="state !== undefined" class="hint">{{ state }}</p></div>
    <div class="backup-actions"><slot /></div>
  </section>
</template>
