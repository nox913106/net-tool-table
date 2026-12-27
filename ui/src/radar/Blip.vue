<script setup>
/* One item in the picture: a dot (subtask), a diamond (card, milestone) or a hexagon (project). */
import { computed } from 'vue';
import { PERIOD, phase } from './radar.js';

const props = defineProps({ of: Object });
const SIZE = 6.4, DIAMOND = `0,-${SIZE} ${SIZE},0 0,${SIZE} -${SIZE},0`;
const HEXAGON = [0, 1, 2, 3, 4, 5].map(k => { const a = Math.PI / 6 + k * Math.PI / 3; return `${(Math.cos(a) * 9).toFixed(2)},${(Math.sin(a) * 9).toFixed(2)}`; }).join(' ');
const lit = { animationDelay: `${(props.of.a / 360 * PERIOD - phase()).toFixed(2)}s` };              // it lights up when the beam comes by: from now on, so it is not worked out again
const dot = computed(() => props.of.shape === 'dot');
</script>

<template>
  <g class="radar-blip" :class="[dot ? 'radar-kid' : of.shape === 'hex' ? 'radar-proj' : 'radar-card', 'is-' + of.cls]" :transform="`translate(${of.x.toFixed(1)} ${of.y.toFixed(1)})`" tabindex="0">
    <line v-if="of.tether" x1="0" y1="0" :x2="of.tether[0].toFixed(1)" :y2="of.tether[1].toFixed(1)" class="radar-tether" />
    <circle :r="dot ? 6.5 : 12" class="radar-hit" />
    <circle v-if="of.pulse" :r="dot ? 3 : 7" class="radar-pulse" />
    <circle v-if="dot" r="3.2" class="radar-dot" :style="lit" />
    <polygon v-else :points="of.shape === 'hex' ? HEXAGON : DIAMOND" class="radar-dot" :style="lit" />
    <text v-if="of.n" class="radar-n" text-anchor="middle" y="2.6">{{ of.n }}</text>
  </g>
</template>
