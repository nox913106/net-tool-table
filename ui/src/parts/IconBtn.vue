<script setup>
import { Icon } from '../tt.js';

defineProps({ icon: String, href: String });
</script>

<!-- A button that is only an icon (give it a title), or a link that looks like one when it has an href. -->
<template>
  <a v-if="href" class="icon-btn" :href="href"><Icon :name="icon" /></a>
  <button v-else type="button" class="icon-btn"><Icon :name="icon" /></button>
</template>
