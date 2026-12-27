<script setup>
import { Icon } from '../tt.js';

defineProps({ icon: String, title: String, desc: String, meta: String });
</script>

<!-- The title of a page. Buttons on the right: in the slot; a row of them under it: in the slot "tools". -->
<template>
  <div class="page-head">
    <div class="page-title-row">
      <span class="page-icon"><Icon :name="icon" /></span>
      <div class="page-title-text">
        <h1 class="page-title">{{ title }}</h1>
        <p class="page-desc">{{ desc }}</p>
        <div v-if="meta" class="page-meta">{{ meta }}</div>
      </div>
      <slot />
    </div>
    <div v-if="$slots.tools" class="board-tools"><slot name="tools" /></div>
  </div>
</template>
