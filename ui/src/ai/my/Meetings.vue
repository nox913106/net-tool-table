<script setup>
/* The notes of a meeting made into minutes, and the meetings so far. */
import { inject, onMounted, reactive, ref, shallowRef } from 'vue';
import { _t, api, Icon, toast } from '../../tt.js';
import Btn from '../../parts/Btn.vue';
import Field from '../../parts/Field.vue';
import TextArea from '../../parts/TextArea.vue';
import TextBox from '../../parts/TextBox.vue';
import { isoDay } from '../words.js';

const { my, left } = inject('my');
const f = reactive({ title: '', day: isoDay(new Date()), project: '', text: '' });
const box = ref(null), busy = ref(false), error = ref(''), projects = shallowRef([]);
onMounted(async () => {
  const known = () => (window.TTBoard?.all?.() || []).filter(t => t.kind === 'project' && !t.history);
  projects.value = known();
  if (!projects.value.length) { await window.TTBoard?.load().catch(() => {}); projects.value = known(); }        // the first page after starting: the cards are still on their way
});
const day = m => m.held_on || m.at.slice(0, 10);

async function go() {
  if (f.text.trim().length < 10) { toast(_t('請貼上會議內容'), true); box.value.$el.focus(); return; }
  busy.value = true;
  error.value = '';
  try {
    const r = await api('/api/aipm-my/meetings', { method: 'POST', body: { title: f.title.trim(), held_on: f.day || null, text: f.text, project_id: f.project ? Number(f.project) : null } });
    if (!left()) location.hash = `#/aipm/meetings/${r.id}`;
  } catch (e) { error.value = e.message; busy.value = false; }
}
</script>

<template>
  <section class="ai-card">
    <h2><Icon name="users" />{{ _t('整理一場會議') }}</h2>
    <p class="hint">{{ _t('不錄音：開完會把筆記或重點貼上來，賈維斯整理出摘要、決議、待辦與未決問題。待辦會變成建議的新工作，由專案負責人或看板管理人核准；相關項目可以一鍵記錄。') }}</p>
    <div class="sys-form">
      <Field :label="_t('會議名稱')"><TextBox v-model="f.title" maxlength="200" :placeholder="_t('例如：UPS 更換協調會')" /></Field>
      <Field :label="_t('日期')"><TextBox v-model="f.day" type="date" /></Field>
      <Field :label="_t('相關專案')"><select v-model="f.project" class="select"><option value="">{{ _t('（由賈維斯判斷）') }}</option><option v-for="p in projects" :key="p.id" :value="p.id">{{ p.title }}</option></select></Field>
    </div>
    <TextArea ref="box" v-model="f.text" rows="10" :placeholder="_t('貼上會議筆記、逐字稿或重點（誰說了什麼、決定了什麼、誰要做什麼、什麼時候）')" />
    <div class="ai-row ai-btns"><Btn kind="primary" icon="sparkles" :disabled="busy" @click="go">{{ _t('整理會議紀錄') }}</Btn></div>
    <div><div v-if="busy" class="ai-wait"><Icon name="sparkles" />{{ _t('賈維斯正在整理會議紀錄…') }}</div><p v-else-if="error" class="ai-err">{{ error }}</p></div>
  </section>
  <section class="ai-card">
    <h2><Icon name="file" />{{ _t('會議紀錄（{0}）', my.meetings.length) }}</h2>
    <div v-if="my.meetings.length" class="my-works"><a v-for="m in my.meetings" :key="m.id" class="my-work" :href="`#/aipm/meetings/${m.id}`"><b>{{ m.title }}</b><small class="hint">{{ day(m) }}{{ m.mine ? '' : ' · ' + _t('別人整理的') }}</small></a></div>
    <p v-else class="hint">{{ _t('還沒有會議紀錄。') }}</p>
  </section>
</template>
