<script setup>
import { Icon } from '../tt.js';

defineProps({ options: Array });                  // [[value, text, icon], …]
const chosen = defineModel();
</script>

<!-- One of two or three, all of them in sight. -->
<template>
  <div class="segmented" role="group">
    <button v-for="[v, text, icon] in options" :key="v" type="button" :aria-pressed="chosen === v" @click="chosen = v"><Icon v-if="icon" :name="icon" /><span>{{ text }}</span></button>
  </div>
</template>
