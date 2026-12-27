<script setup>
/* The seven totals: how many, how it went in the last weeks, and a press shows only that status. */
import { computed, inject } from 'vue';
import { _t } from '../../tt.js';
import Go from './Go.vue';
import { LABEL } from './words.js';

const props = defineProps({ of: Object });        // the department (none: all of them)
const { view, data, kind, setStatus } = inject('wall');
const totals = computed(() => (props.of || data.value).totals);
const trend = computed(() => (props.of ? props.of.trend : data.value.trend?.all) || null);
const filled = v => v !== null && v !== undefined;

const W = 120, H = 34;
/** The line of the last weeks: its points, or null when there are fewer than two. */
function line(values) {
  const pts = values.map((v, i) => [i, v]).filter(p => filled(p[1]));
  if (pts.length < 2) return null;
  const max = Math.max(1, ...pts.map(p => p[1])), n = values.length - 1;
  const xy = pts.map(([i, v]) => `${(i / n * W).toFixed(1)},${(H - 3 - v / max * (H - 6)).toFixed(1)}`), last = xy.at(-1).split(',');
  return { line: xy.join(' '), area: `${xy[0].split(',')[0]},${H} ${xy.join(' ')} ${last[0]},${H}`, last };
}
// what "better" means for each count: fewer overdue is good, more complete is good
const GOOD_DOWN = ['overdue', 'pending', 'onhold'];
function delta(values, status) {
  const pts = values.filter(filled);
  if (pts.length < 2) return null;
  const d = pts.at(-1) - pts.at(-2);
  if (!d) return ['flat', _t('與上週持平')];
  const good = GOOD_DOWN.includes(status) ? d < 0 : status === 'complete' ? d > 0 : null;
  return [good === null ? 'flat' : good ? 'good' : 'bad', (d > 0 ? '▲ ' : '▼ ') + _t('比上週 {0}', (d > 0 ? '+' : '') + d)];
}
const list = computed(() => data.value.statuses.map(s => {
  const t = trend.value?.[s];
  return { s, name: LABEL[s][0], color: LABEL[s][1], n: totals.value[s], on: view.status === s, line: t && line(t), delta: t && delta(t, s),
    none: t || data.value.trend ? _t('趨勢累積中') : _t('趨勢只在「全部工作」顯示'),
    to: `/#/board?status=${s}${props.of ? '&dept=' + encodeURIComponent(props.of.department) : ''}${kind.value}` };
}));
</script>

<template>
  <section class="dash-totals" :class="{ 'has-pick': view.status }">
    <div v-for="x in list" :key="x.s" class="dash-total" :class="{ 'is-pick': x.on }" :style="{ '--st': x.color }" role="button" tabindex="0" :title="x.on ? _t('再點一次取消') : _t('只看「{0}」', x.name)"
         @click="$event.target.closest('a') || setStatus(x.s)" @keydown.enter.prevent="setStatus(x.s)" @keydown.space.prevent="setStatus(x.s)">
      <div class="dash-total-top"><span class="dash-total-n">{{ x.n }}</span><span class="dash-total-l">{{ x.name }}</span><Go :to="x.to" :title="_t('在看板開啟「{0}」', x.name)" /></div>
      <span v-if="x.line" class="dash-spark-wrap"><svg :viewBox="`0 0 ${W} ${H}`" class="dash-spark" preserveAspectRatio="none" aria-hidden="true">
        <polyline :points="x.line.area" :fill="x.color" fill-opacity=".12" stroke="none" />
        <polyline :points="x.line.line" fill="none" :stroke="x.color" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke" />
        <circle :cx="x.line.last[0]" :cy="x.line.last[1]" r="2.6" :fill="x.color" />
      </svg></span>
      <span v-else class="dash-spark-none">{{ x.none }}</span>
      <span v-if="x.delta" class="dash-delta" :class="x.delta[0]">{{ x.delta[1] }}</span>
    </div>
  </section>
</template>
