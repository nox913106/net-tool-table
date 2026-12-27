<script setup>
import { DUE } from './words.js';

defineProps({ due: Object });
</script>

<template>
  <div class="dash-due-big"><div v-for="[k, text, color] in DUE" :key="k" class="dash-due-n" :class="{ zero: !due[k] }" :style="{ '--st': color }"><strong>{{ due[k] }}</strong><span>{{ text }}</span></div></div>
</template>
