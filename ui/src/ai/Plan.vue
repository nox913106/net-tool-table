<script setup>
/* The plan of one service: what is ticked off is not made. */
import { inject, ref } from 'vue';
import { _t, api, toast } from '../tt.js';
import Btn from '../parts/Btn.vue';
import Field from '../parts/Field.vue';
import TextBox from '../parts/TextBox.vue';
import PlanNode from './PlanNode.vue';
import { isoDay } from './words.js';

const props = defineProps({ d: Object, start: String });          // d: changed here, so that it is as it was when one comes back to it from the plan of another service
const plan = props.d, left = inject('left'), busy = ref(false);
const count = tasks => tasks.reduce((n, t) => n + 1 + count(t.children), 0);
const kept = tasks => tasks.filter(t => t.keep).map(t => ({ ...t, children: kept(t.children) }));
/** "1/4": so many days after the first */
function day(n) {
  const d = new Date((props.start || isoDay(new Date())) + 'T00:00');
  d.setDate(d.getDate() + n);
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

async function create() {
  const body = { plan: { ...plan.plan, title: plan.title.trim() || plan.plan.title, tasks: kept(plan.plan.tasks) }, start: props.start || null };
  if (!body.plan.tasks.length) { toast(_t('至少保留一項工作'), true); return; }
  busy.value = true;
  try {
    const r = await api('/api/ai/project/create', { method: 'POST', body });
    toast(_t('已建立專案「{0}」：{1} 個項目', body.plan.title, r.items));
    await window.TTBoard?.load(true).catch(() => {});
    if (!left()) location.hash = `#/project/${r.id}`;
  } catch (e) { toast(e.message, true); busy.value = false; }
}
</script>

<template>
  <div class="ai-plan">
    <div class="ai-meta"><span class="hint">{{ `${d.model || ''} · ${(d.latency_ms / 1000).toFixed(1)}s · ${_t('{0} 項工作', count(plan.plan.tasks))}` }}</span><span class="spacer" /><Btn kind="primary" icon="check" :disabled="busy" @click="create">{{ _t('建立專案') }}</Btn></div>
    <Field :label="_t('專案名稱')"><TextBox v-model="plan.title" class="ai-plan-title" maxlength="200" /></Field>
    <p v-if="plan.plan.description" class="ai-plan-desc">{{ plan.plan.description }}</p>
    <p class="hint">{{ _t('點項目展開建議內容、執行流程與截圖；取消勾選的項目（連同底下）不會建立。日期依開始日推算，之後可以在專案頁調整。') }}</p>
    <div class="ai-plan-tree"><PlanNode v-for="(t, i) in plan.plan.tasks" :key="i" :t="t" :code="`A${i + 1}`" :depth="1" :day="day" /></div>
    <div class="ai-row"><Btn kind="primary" icon="check" :disabled="busy" @click="create">{{ _t('建立專案') }}</Btn></div>
  </div>
</template>
