<script setup>
/* The four reports, for my work, a project, or everything one may see. */
import { onMounted, ref, shallowRef } from 'vue';
import { _t, api, Icon } from '../tt.js';
import Btn from '../parts/Btn.vue';
import Report from './Report.vue';

const props = defineProps({ projects: Array, project: Number, run: String });
const KINDS = [['summary', 'grid', _t('進度摘要')], ['blocked', 'zap', _t('卡住或逾期項目的處理建議')], ['week', 'calendar', _t('週進度（完成／未完成）')], ['next_week', 'flag', _t('下週排程工作建議')]];
const SCOPES = [['mine', _t('我的工作')], ['project', _t('專案')], ['all', _t('我看得到的全部')]];
const scope = ref(props.project ? 'project' : 'mine'), project = ref(props.projects.some(p => p.id === props.project) ? props.project : props.projects[0]?.id ?? null);
const wait = ref(''), error = ref(''), got = shallowRef(null);       // got: { n, r, req }, the answer and what was asked for

async function ask(kind) {
  const req = { kind, scope: scope.value, project_id: scope.value === 'project' ? project.value : null };
  wait.value = KINDS.find(k => k[0] === kind)?.[2] || kind;
  error.value = '';
  try { got.value = { n: (got.value?.n || 0) + 1, r: await api('/api/ai/report', { method: 'POST', body: req }), req }; } catch (e) { error.value = e.message; }
  wait.value = '';
}
onMounted(() => { if (props.project && props.run) ask(props.run); });
</script>

<template>
  <section class="ai-card">
    <h2><Icon name="grid" />{{ _t('進度與排程') }}</h2>
    <div class="ai-row">
      <span class="ai-label">{{ _t('範圍') }}</span>
      <div class="segmented" role="group"><button v-for="[v, text] in SCOPES" :key="v" type="button" :aria-pressed="scope === v" :disabled="v === 'project' && !projects.length" @click="scope = v">{{ text }}</button></div>
      <select v-model="project" class="select" :hidden="scope !== 'project'"><option v-for="p in projects" :key="p.id" :value="p.id">{{ p.title }}</option></select>
    </div>
    <div class="ai-row ai-btns"><Btn v-for="[k, icon, text] in KINDS" :key="k" :icon="icon" :disabled="!!wait" @click="ask(k)">{{ text }}</Btn></div>
    <div class="ai-out">
      <div v-if="wait" class="ai-wait"><Icon name="sparkles" />{{ _t('AI 正在整理「{0}」…', wait) }}</div>
      <p v-else-if="error" class="ai-err">{{ error }}</p>
      <Report v-else-if="got" :key="got.n" :r="got.r" :req="got.req" />
    </div>
  </section>
</template>
