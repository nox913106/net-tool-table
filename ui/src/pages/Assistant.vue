<script setup>
/* AI 助理 (#/ai, #/ai/project/<id>[/<report>]; app/ai_assist.py): reports on what one may see, and a whole project planned from a description. */
import { onBeforeUnmount, onMounted, provide, ref, shallowRef } from 'vue';
import { _t, Icon } from '../tt.js';
import Inbox from '../ai/Inbox.vue';
import Make from '../ai/Make.vue';
import Reports from '../ai/Reports.vue';
import PageHead from '../parts/PageHead.vue';

defineProps({ project: Number, run: String });    // from the page of a project: for that one, and the report to begin with
const on = ref(null), projects = shallowRef([]);
let gone = false;
onBeforeUnmount(() => { gone = true; });
provide('left', () => gone);
onMounted(async () => {
  await TTAI.load();
  const cards = TTAI.on ? await window.TTBoard?.load().catch(() => []) : [];
  projects.value = (window.TTBoard?.tasks || cards || []).filter(t => t.kind === 'project');
  on.value = TTAI.on;
});
</script>

<template>
  <PageHead icon="sparkles" :title="_t('AI 助理')" :desc="_t('用後台設定的 AI 接入點整理進度、給處理建議、排下週工作，或生成整個專案。只會送出你看得到的工作。')" />
  <div v-if="on === false" class="empty">
    <div class="empty-icon"><Icon name="sparkles" /></div><h3>{{ _t('AI 助理尚未啟用') }}</h3>
    <p>{{ _t('請系統管理員到後台「系統設定 → AI 接入點」新增至少一個可用的服務並啟用。') }}</p>
  </div>
  <template v-else-if="on">
    <Inbox />
    <Reports :projects="projects" :project="project" :run="run" />
    <Make />
  </template>
</template>
