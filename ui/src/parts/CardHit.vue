<script setup>
/* A card of the board that was found: its status, its title, and where it matched. */
import { computed } from 'vue';
import { Icon } from '../tt.js';

const props = defineProps({ r: Object, board: Object });       // board: window.TTBoard
const x = computed(() => props.board.hitText(props.r));
</script>

<template>
  <div class="kb-hit">
    <span class="kb-hit-tile" :style="{ '--st': x.color }"><Icon name="kanban" /></span>
    <div class="palette-item-text"><div class="palette-item-title">{{ r.title }}</div><div class="palette-item-sub">{{ x.sub }}</div></div>
    <slot />
  </div>
</template>
