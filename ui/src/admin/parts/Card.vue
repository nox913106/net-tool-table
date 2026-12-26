<script setup>
import { Icon } from '../../tt.js';

defineProps({ title: String, icon: String });
</script>

<!-- A box with a title. -->
<template>
  <section class="panel settings-card">
    <h3 class="settings-card-title"><Icon v-if="icon" :name="icon" />{{ title }}</h3>
    <slot />
  </section>
</template>
