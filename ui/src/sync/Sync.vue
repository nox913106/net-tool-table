<script setup>
/* A standalone copy: the button in the bar at the top that says how it stands with its server, and what opens from there. sync.js reads the state again and again. */
import { computed } from 'vue';
import { _t } from '../tt.js';
import FileWait from './FileWait.vue';
import Panel from './Panel.vue';
import { filesText, look } from './texts.js';
import Update from './Update.vue';

// st: the state (GET /api/sync/client); open: the window; file: { item, open, key } of an attachment that is not here yet
// kit: { take(st), refresh(), show(open), noFile(), awaitRestart(build) }
const props = defineProps({ st: Object, open: Boolean, file: Object, kit: Object });
const v = computed(() => look(props.st));
const title = computed(() => v.value.title + (props.st.conflicts ? _t('\n{0} 筆衝突等你選擇保留哪個版本', props.st.conflicts) : '')
  + (props.st.linked && props.st.files?.left ? '\n' + _t('附件：{0}', filesText(props.st.files)) : ''));
</script>

<template>
  <button class="sync-pill" :class="v.cls" type="button" :aria-label="_t('同步狀態')" :title="title" @click="kit.show(true)">
    <span class="sync-dot" /><span class="sync-text">{{ v.text }}</span><span v-if="st.conflicts" class="sync-conf">{{ _t('{0} 衝突', st.conflicts) }}</span>
  </button>
  <Panel v-if="open" :st="st" :kit="kit" />
  <FileWait v-if="file" :key="file.key" :item="file.item" :open="file.open" @close="kit.noFile()" />
  <Update v-if="st.linked && st.update?.state" :now="st.update" :kit="kit" />
</template>
