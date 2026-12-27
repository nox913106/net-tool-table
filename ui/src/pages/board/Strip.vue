<script setup>
/* How the projects stand, above the board: no need to open 專案總覽 to know that one is late. */
import { computed, onBeforeUnmount, onMounted, shallowRef } from 'vue';
import { _t } from '../../tt.js';

const props = defineProps({ board: Object });
const projects = shallowRef([]);
let turn = 0;
async function read() {
  const my = ++turn, a = await props.board.projectAnalysis().catch(() => null);
  if (my === turn) projects.value = a?.projects || [];
}
onMounted(() => { document.addEventListener('tt:analysis', read); read(); });
onBeforeUnmount(() => { turn++; document.removeEventListener('tt:analysis', read); });

const live = computed(() => projects.value.filter(p => !['complete', 'canceled'].includes(p.status)));
const late = computed(() => live.value.filter(p => p.slip > 0));
const bad = computed(() => live.value.filter(p => p.problem_items).length);
const week = computed(() => {
  const now = new Date(), today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  return live.value.filter(p => p.next && Date.parse(p.next.due) >= today && (Date.parse(p.next.due) - today) / 864e5 <= 7);
});
</script>

<template>
  <div v-if="projects.length" class="board-strip">
    <span class="board-strip-l">{{ _t('專案') }}</span><span>{{ _t('{0} 個進行中', live.length) }}</span>
    <a v-if="late.length" href="#/projects">{{ _t('{0} 個落後（最多 {1} 天）', late.length, Math.max(...late.map(p => p.slip))) }}</a>
    <a v-if="bad" href="#/projects">{{ _t('{0} 個有問題', bad) }}</a>
    <span v-if="week.length">{{ _t('本週里程碑：') }}<template v-for="(p, i) in week" :key="p.id">{{ i ? _t('、') : '' }}<a :href="`#/project/${p.id}`">{{ p.next.title }} {{ p.next.due.slice(5).replace('-', '/') }}</a></template></span>
  </div>
</template>
