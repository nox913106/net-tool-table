<script setup>
/* The questions of 賈維斯 are answered together: picking an option or writing only fills an answer in; one button sends all of them, and 賈維斯 plans once with them.
   Those left blank stay for later. */
import { computed, inject, reactive, watch } from 'vue';
import { _t, api } from '../tt.js';
import Btn from '../parts/Btn.vue';
import Question from './Question.vue';

const props = defineProps({ list: Array });
const { st, busy, run, item } = inject('jarvis');
const answers = reactive({});                                         // question id → what is filled in
watch(() => props.list, l => { for (const id of Object.keys(answers)) if (!l.some(q => q.id === Number(id))) delete answers[id]; });
const canAnswer = q => q.assignee_id === st.value.me || st.value.can_approve;
const mine = computed(() => props.list.filter(canAnswer));
const filled = computed(() => mine.value.map(q => ({ id: q.id, text: (answers[q.id] || '').trim() })).filter(a => a.text));

async function send() {
  const list = filled.value;
  if (await run(() => api(`/api/aipm/${st.value.root.id}/answers`, { method: 'POST', body: { answers: list } }), _t('賈維斯正在依你的 {0} 個回答一起調整…', list.length)) === true)
    list.forEach(a => { if ((answers[a.id] || '').trim() === a.text) delete answers[a.id]; });
}
function skip(q) { delete answers[q.id]; item(q, 'dismiss'); }
</script>

<template>
  <div class="aipm-qs">
    <p v-if="mine.length > 1" class="hint">{{ _t('可以一次回答多題，也可以只回答幾題（沒填的會留著）。選項與自己寫的回答都只是先填好，按下方「送出」才會一起交給賈維斯。') }}</p>
    <template v-for="q in list" :key="q.id">
      <Question v-if="canAnswer(q)" v-model="answers[q.id]" :q="q" :busy="!!busy" @skip="skip(q)" />
      <div v-else class="aipm-item q">
        <div class="aipm-it-head"><code v-if="q.code">{{ q.code }}</code><b>{{ q.title }}</b></div>
        <small class="hint">{{ _t('等 {0} 回答', q.assignee || _t('專案負責人')) }}</small>
      </div>
    </template>
    <div v-if="mine.length" class="aipm-qbar">
      <span class="aipm-qcount">{{ _t('已填 {0} / {1} 題', filled.length, mine.length) }}</span><span class="spacer" />
      <Btn class="btn-sm" kind="primary" icon="send" :disabled="!!busy || !filled.length" @click="send">{{ filled.length ? _t('送出 {0} 個回答，讓賈維斯一起調整', filled.length) : _t('送出回答') }}</Btn>
    </div>
  </div>
</template>
