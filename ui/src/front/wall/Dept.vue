<script setup>
/* One department: how many of each status every person has. wide: the only one on the page. */
import { computed, inject } from 'vue';
import { _t, Avatar } from '../../tt.js';
import IconBtn from '../../parts/IconBtn.vue';
import Go from './Go.vue';
import Name from './Name.vue';
import { LABEL } from './words.js';

const props = defineProps({ of: Object, wide: Boolean });
const { view, data, kind, lockDept, setStatus } = inject('wall');
const n = p => (view.status ? p.counts[view.status] : p.total);
const people = computed(() => (view.status ? props.of.people.filter(n) : props.of.people));
const max = computed(() => Math.max(1, ...people.value.map(n)));
const has = c => data.value.statuses.filter(s => c[s]);
const shown = p => has(p.counts).filter(s => !view.status || s === view.status);
</script>

<template>
  <article class="dash-dept glass" :class="{ 'is-wide': wide }">
    <header>
      <h2 v-if="wide">{{ of.label }}</h2><h2 v-else><button type="button" class="dash-linkish" :title="_t('只看「{0}」', of.label)" @click="lockDept(of.department)">{{ of.label }}</button></h2>
      <span class="badge">{{ data.unit === 'item' ? _t('{0} 人 · {1} 項', of.people.length, of.total) : _t('{0} 人 · {1} 張', of.people.length, of.total) }}</span>
      <Go :to="`/#/board?dept=${encodeURIComponent(of.department)}${view.status ? '&status=' + view.status : ''}${kind}`" :title="_t('在看板開啟「{0}」的卡片', of.label)" />
      <IconBtn v-if="!wide && !view.tv" class="dash-lock" icon="lock" :title="_t('只看「{0}」', of.label)" @click="lockDept(of.department)" />
    </header>
    <div class="dash-legend">
      <button v-if="view.status" type="button" class="dash-chip" :style="{ '--st': LABEL[view.status][1] }" @click="setStatus(view.status)">{{ _t('只看「{0}」 ✕', LABEL[view.status][0]) }}</button>
      <template v-else><span v-for="s in has(of.totals)" :key="s" :style="{ '--st': LABEL[s][1] }"><i></i>{{ LABEL[s][0] }} {{ of.totals[s] }}</span></template>
    </div>
    <div class="dash-people">
      <div v-for="(p, i) in people" :key="p.id ?? 'x' + i" class="dash-person" :class="{ 'is-off': !p.active }">
        <span class="dash-who"><Avatar :of="{ name: p.name, username: p.name }" :size="wide ? 30 : 26" /><Name :id="p.id" :name="p.name" /></span>
        <span class="dash-bar" :style="{ '--w': n(p) / max * 100 + '%' }" :title="has(p.counts).map(s => `${LABEL[s][0]} ${p.counts[s]}`).join('\n')">
          <i v-for="s in shown(p)" :key="s" :style="{ flex: p.counts[s], background: LABEL[s][1] }" :title="`${LABEL[s][0]} ${p.counts[s]}`" @click="setStatus(s)"><b v-if="wide && p.counts[s] / max > 0.08">{{ p.counts[s] }}</b></i>
        </span>
        <span class="dash-person-n">{{ n(p) }}</span>
        <span v-if="p.due.overdue" class="dash-chip bad" :title="_t('逾期的卡片與子任務')">{{ _t('逾期 {0}', p.due.overdue) }}</span><span v-else></span>
      </div>
      <div v-if="!people.length" class="dash-empty">{{ view.status ? _t('沒有「{0}」的項目', LABEL[view.status][0]) : _t('目前沒有卡片') }}</div>
    </div>
  </article>
</template>
