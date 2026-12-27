<script setup>
/* What 賈維斯 waits for from me: its questions, and the projects with suggestions to decide on. */
import { onMounted, shallowRef } from 'vue';
import { _t, api, Icon } from '../tt.js';

const all = shallowRef(null);
onMounted(async () => {
  if (!window.TTAIPM) return;
  try { const r = await api('/api/aipm/inbox'); if (r.enabled) all.value = r; } catch { /* the page is there without it */ }
});
const open = id => window.TTAIPM.open(id);
</script>

<template>
  <section v-if="all" class="ai-card aipm-inbox">
    <h2><Icon name="sparkles" />{{ _t('賈維斯待處理') }}</h2>
    <p v-if="!all.questions.length && !all.projects.length" class="hint">{{ _t('目前沒有賈維斯的問題或待確認的建議。在專案頁按「賈維斯」開始對話。') }}</p>
    <button v-for="q in all.questions" :key="'q' + q.id" class="aipm-inrow" type="button" @click="open(q.card_id)"><b>{{ q.title }}</b><small class="hint">{{ [q.card_title, q.code, _t('賈維斯的問題')].filter(Boolean).join(' · ') }}</small></button>
    <button v-for="p in all.projects" :key="p.card_id" class="aipm-inrow" type="button" @click="open(p.card_id)"><b>{{ p.title }}</b><small class="hint">{{ _t('{0} 項建議待確認', p.n) }}</small></button>
  </section>
</template>
