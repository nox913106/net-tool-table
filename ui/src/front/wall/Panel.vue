<script setup>
import { Icon } from '../../tt.js';

defineProps({ icon: String, title: String });
</script>

<!-- One of the boxes below the totals. extra: what stands at the right of its title. -->
<template>
  <section class="dash-panel glass"><header><h2><Icon :name="icon" />{{ title }}</h2><slot name="extra" /></header><slot /></section>
</template>
