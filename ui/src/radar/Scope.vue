<script setup>
/* The round picture: the rings, the quadrants (or the phases of a project), the beam and the items. */
import { computed, ref } from 'vue';
import { _t } from '../tt.js';
import Blip from './Blip.vue';
import { PERIOD, phase, polar, QUADS, R, RINGS } from './radar.js';

const props = defineProps({ nodes: Array, normal: Number, all: Boolean, sectors: Array, step: Number });          // sectors, step: of a project, and how many degrees each has; normal: how many items are not drawn
const emit = defineEmits(['go', 'all']);

const beam = { animationDelay: `-${phase() % PERIOD}s` };
const quads = QUADS.map((q, i) => {
  const [ax, ay] = polar(q.from, R), [bx, by] = polar(q.from + 90, R), [x, y] = polar(q.from + 45, R * 1.02);
  return { i, label: q.label, d: `M0 0 L${ax} ${ay} A${R} ${R} 0 0 1 ${bx} ${by} Z`, x: x.toFixed(1), y: (y + (i < 2 ? -2 : 7)).toFixed(1), anchor: i === 0 || i === 3 ? 'start' : 'end' };
});
const ticks = [...Array(36)].map((_, i) => { const a = i * 10, [x1, y1] = polar(a, R), [x2, y2] = polar(a, R + (a % 90 === 0 ? 8 : a % 30 === 0 ? 5 : 2.5)); return { x1, y1, x2, y2 }; });
const rays = computed(() => (props.sectors || []).map((sc, i) => {
  const [x2, y2] = polar(i * props.step, R), [x, y] = polar(i * props.step + props.step / 2, R * 1.07), [nx, ny] = polar(i * props.step + props.step / 2, R * .93);
  return { id: sc.id, mark: sc.mark, bad: sc.bad, x2, y2, x: x.toFixed(1), y: (y + 2.5).toFixed(1), nx: nx.toFixed(1), ny: (ny + 2).toFixed(1) };
}));

// ------------------------------------------------------------------ the words of the item under the mouse, or with the focus: they go with it when it is no longer drawn
const at = ref(null), NORMAL = 'normal';
const words = computed(() => (at.value === NORMAL ? (rest.value ? (props.all ? _t('回到只顯示有問題的項目') : _t("{0} 項沒有問題（點一下全部顯示）", props.normal)) : '') : props.nodes.find(n => n.key === at.value)?.label || ''));
const rest = computed(() => props.normal > 0 || props.all);
const off = key => { if (at.value === key) at.value = null; };
const go = n => { if (n.go) emit('go', n.go); };
</script>

<template>
  <div class="radar-scope">
    <div class="radar-sweep" :style="beam" />
    <svg viewBox="-112 -112 224 224" class="radar-svg" role="img" :aria-label="_t('任務雷達：越靠近中心越緊急；只畫出有問題的項目')">
      <g class="radar-grid">
        <template v-if="!sectors">
          <template v-for="q in quads" :key="q.i"><path class="radar-quad" :class="'q' + (q.i + 1)" :d="q.d" /><text :x="q.x" :y="q.y" class="radar-qlabel" :text-anchor="q.anchor">{{ q.label }}</text></template>
          <line :x1="-R" y1="0" :x2="R" y2="0" class="radar-axis" /><line x1="0" :y1="-R" x2="0" :y2="R" class="radar-axis" />
        </template>
        <template v-for="s in rays" :key="s.id"><line x1="0" y1="0" :x2="s.x2" :y2="s.y2" class="radar-axis" /><text :x="s.x" :y="s.y" class="radar-qlabel" text-anchor="middle">{{ s.mark }}</text></template>
        <template v-for="([label, r], i) in RINGS" :key="label"><circle :r="r * R" class="radar-ring" :class="{ outer: i === RINGS.length - 1, dash: i < RINGS.length - 1 && i % 2 }" /><text v-if="i < RINGS.length - 1" x="3" :y="-r * R + 8" class="radar-label">{{ label }}</text></template>
        <line v-for="(t, i) in ticks" :key="i" v-bind="t" class="radar-tick" />
        <template v-for="s in rays" :key="s.id"><text v-if="s.bad" :x="s.nx" :y="s.ny" class="radar-phase-n" text-anchor="middle">{{ s.bad }}</text></template>
      </g>
      <g class="radar-blips">
        <Blip v-for="n in nodes" :key="n.key" :of="n" @mouseenter="at = n.key" @mouseleave="off(n.key)" @focus="at = n.key" @blur="off(n.key)" @click="go(n)" @keydown.enter="go(n)" />
        <g v-if="rest" class="radar-normal" :transform="`translate(${-R + 4} ${R - 4})`" tabindex="0" @mouseenter="at = NORMAL" @mouseleave="off(NORMAL)" @focus="at = NORMAL" @blur="off(NORMAL)" @click="emit('all')" @keydown.enter="emit('all')">
          <rect x="-4" y="-6" :width="all ? 34 : 12 + String(normal).length * 4 + 16" height="12" rx="6" /><text text-anchor="start" y="3">{{ all ? _t('只看問題') : _t("{0} 正常", normal) }}</text>
        </g>
      </g>
      <circle r="2.6" class="radar-home" />
    </svg>
    <div class="radar-tip" :hidden="!words">{{ words }}</div>
  </div>
</template>
