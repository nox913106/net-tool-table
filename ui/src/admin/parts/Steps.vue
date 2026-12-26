<script setup>
import { Icon } from '../../tt.js';

defineProps({ steps: Array });                    // [{ status: ok | fail | info, text, icon }]; nothing yet: null
const ICONS = { ok: 'check', fail: 'x' };
</script>

<!-- What a test or a change on the server said, step by step. -->
<template>
  <div class="sys-result" :hidden="!steps">
    <div v-for="(s, i) in steps" :key="i" class="sys-step" :class="'is-' + s.status"><Icon :name="s.icon || ICONS[s.status] || 'sparkles'" /><span>{{ s.text }}</span></div>
    <slot />
  </div>
</template>
