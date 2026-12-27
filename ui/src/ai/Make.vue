<script setup>
/* 生成專案: a project planned from its description. It is only made when 建立專案 is pressed in the plan. */
import { reactive, ref } from 'vue';
import { _t, api, Icon, toast } from '../tt.js';
import Btn from '../parts/Btn.vue';
import Field from '../parts/Field.vue';
import TextArea from '../parts/TextArea.vue';
import TextBox from '../parts/TextBox.vue';
import Plan from './Plan.vue';
import { isoDay } from './words.js';

const f = reactive({ name: '', brief: '', start: isoDay(new Date()), end: '', levels: 3 });
const first = ref(null), busy = ref(false), error = ref(''), plans = ref(null), cur = ref(0);       // plans: { start, ok, failed, n }

const ticked = tasks => tasks.map(t => ({ ...t, keep: true, children: ticked(t.children) }));
async function go() {
  if (!f.name.trim()) { toast(_t('請輸入專案名稱'), true); first.value.$el.focus(); return; }
  const start = f.start;
  busy.value = true;
  error.value = '';
  try {
    const { drafts } = await api('/api/ai/project/draft', { method: 'POST', body: { name: f.name, brief: f.brief, start: start || null, end: f.end || null, levels: f.levels } });
    cur.value = 0;
    plans.value = { n: (plans.value?.n || 0) + 1, start, failed: drafts.filter(d => !d.ok), ok: drafts.filter(d => d.ok).map(d => ({ ...d, title: d.plan.title, plan: { ...d.plan, tasks: ticked(d.plan.tasks) } })) };
  } catch (e) { error.value = e.message; }
  busy.value = false;
}
const why = l => l.map(d => _t('{0}（{1}）', d.name, d.error)).join(_t('；'));
</script>

<template>
  <section class="ai-card">
    <h2><Icon name="layout" />{{ _t('生成專案') }}</h2>
    <p class="hint">{{ _t('描述專案，AI 會規劃主任務、子任務與時程，並為每一項寫出建議內容、任務執行流程與需要保留的截圖紀錄。先預覽、勾選要的項目，按「建立專案」才會真的建立。') }}</p>
    <div class="ai-form">
      <Field :label="_t('專案名稱')"><TextBox ref="first" v-model="f.name" maxlength="200" :placeholder="_t('例如：核心交換器汰換、主機房 UPS 更換')" /></Field>
      <Field :label="_t('開始日')"><TextBox v-model="f.start" type="date" /></Field>
      <Field :label="_t('希望完成日（選填）')"><TextBox v-model="f.end" type="date" /></Field>
      <Field :label="_t('拆到第幾層')"><select v-model="f.levels" class="select"><option v-for="n in [2, 3, 4, 5]" :key="n" :value="n">{{ _t('{0} 層', n) }}</option></select></Field>
    </div>
    <Field :label="_t('需求與範圍')"><TextArea v-model="f.brief" rows="5" :placeholder="_t('目標、範圍、限制與已知條件：設備型號、數量、停機窗口、驗收方式、參與部門…（越具體，規劃越準）')" /></Field>
    <div class="ai-row"><Btn kind="primary" icon="sparkles" :disabled="busy" @click="go">{{ _t('生成專案規劃') }}</Btn></div>
    <div class="ai-out">
      <div v-if="busy" class="ai-wait"><Icon name="sparkles" />{{ _t('AI 正在規劃專案（工作項目、執行流程、截圖紀錄）…可能需要一兩分鐘') }}</div>
      <p v-else-if="error" class="ai-err">{{ error }}</p>
      <div v-else-if="plans" class="ai-drafts">
        <p v-if="!plans.ok.length" class="ai-err">{{ _t('沒有可用的規劃：{0}', why(plans.failed)) }}</p>
        <template v-else>
          <div class="ai-tabs" :hidden="plans.ok.length < 2"><button v-for="(d, i) in plans.ok" :key="i" type="button" class="ai-tab" :aria-pressed="i === cur" @click="cur = i">{{ d.name }}</button></div>
          <Plan :key="`${plans.n}-${cur}`" :d="plans.ok[cur]" :start="plans.start" />
          <p v-if="plans.failed.length" class="hint">{{ _t('無法產生規劃的服務：{0}', why(plans.failed)) }}</p>
        </template>
      </div>
    </div>
  </section>
</template>
