<script setup>
/* 到期: what is late or due soon; the rows are departments, or the people of one. */
import { computed, inject } from 'vue';
import { _t } from '../../tt.js';
import DueBig from './DueBig.vue';
import Panel from './Panel.vue';
import { DUE } from './words.js';

const props = defineProps({ of: Object });
const { data, lockDept, openPerson } = inject('wall');
const sum = d => DUE.reduce((a, [k]) => a + d[k], 0);
const rows = computed(() => (props.of ? props.of.people.map((p, i) => ({ key: p.id ?? 'x' + i, name: p.name, due: p.due, go: p.id === null ? null : () => openPerson(p.id) }))
  : data.value.departments.map(d => ({ key: d.department, name: d.label, due: d.due, go: () => lockDept(d.department) }))).filter(r => sum(r.due)));
const max = computed(() => Math.max(1, ...rows.value.map(r => sum(r.due))));
</script>

<template>
  <Panel class="dash-due" icon="calendar" :title="_t('到期')">
    <template #extra><span class="muted">{{ _t('未完成的卡片與子任務') }}</span></template>
    <DueBig :due="(of || data).due" />
    <div v-if="rows.length" class="dash-due-rows">
      <div v-for="r in rows" :key="r.key" class="dash-due-row">
        <button v-if="r.go" type="button" class="dash-due-name dash-linkish" :title="r.name" @click="r.go()">{{ r.name }}</button><span v-else class="dash-due-name">{{ r.name }}</span>
        <span class="dash-bar" :style="{ '--w': sum(r.due) / max * 100 + '%' }"><template v-for="[k, text, color] in DUE" :key="k"><i v-if="r.due[k]" :style="{ flex: r.due[k], background: color }" :title="`${text} ${r.due[k]}`"></i></template></span>
        <span class="dash-due-sum">{{ sum(r.due) }}</span>
      </div>
    </div>
    <div v-else class="dash-empty">{{ _t('7 天內沒有到期的工作') }}</div>
  </Panel>
</template>
