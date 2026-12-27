<script setup>
import { computed } from 'vue';
import NodeCard from './NodeCard.vue';
import { theSite } from './site.js';

const props = defineProps({ nodes: Array, grid: Boolean, compact: Boolean, path: Boolean });      // grid: always tiles, whatever was chosen
const { site, turn } = theSite();
const list = computed(() => { void turn.value; return !props.grid && site.viewMode() === 'list'; });
</script>

<template>
  <div class="cards" :class="[list ? 'cards-list' : 'cards-grid', { 'cards-compact': compact }]"><NodeCard v-for="(n, i) in nodes" :key="n.id" :n="n" :list="list" :path="path" :style="{ '--i': Math.min(i, 24) }" /></div>
</template>
