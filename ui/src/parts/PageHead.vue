<script setup>
import { Icon } from '../tt.js';

defineProps({ icon: String, title: String, desc: String });
</script>

<!-- The title of a page. Buttons on the right: in the slot. -->
<template>
  <div class="page-head">
    <div class="page-title-row">
      <span class="page-icon"><Icon :name="icon" /></span>
      <div class="page-title-text">
        <h1 class="page-title">{{ title }}</h1>
        <p class="page-desc">{{ desc }}</p>
      </div>
      <slot />
    </div>
  </div>
</template>
