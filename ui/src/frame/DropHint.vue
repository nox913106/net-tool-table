<script setup>
import { Icon } from '../tt.js';

defineProps({ title: String, sub: String });
</script>

<!-- While a link is dragged over the page (body.link-dragging, set by portal.js): where it would go -->
<template>
  <div class="drop-overlay" aria-hidden="true"><div class="drop-card"><span class="drop-icon"><Icon name="plus" /></span><strong class="drop-title">{{ title }}</strong><span class="drop-sub">{{ sub }}</span></div></div>
</template>
