<script setup>
/* The format of a report: the last one chosen is remembered. */
import { computed, ref } from 'vue';
import { _t, store } from '../tt.js';

const props = defineProps({ formats: Array, scales: Array, period: Boolean });     // period: the report of a period, which is not made for MS Project
const saved = store.get('export-format', 'xlsx');
const chosen = ref(props.formats.some(([v]) => v === saved) ? saved : 'xlsx'), scale = ref(store.get('export-scale', 'auto'));
const now = computed(() => (props.period && chosen.value === 'mspdi' ? 'xlsx' : chosen.value));
function choose(v) { chosen.value = v; store.set('export-format', v); }
function zoom(v) { scale.value = v; store.set('export-scale', v); }
defineExpose({ value: () => ({ format: now.value, scale: scale.value }) });
</script>

<template>
  <div class="kb-fmt" role="radiogroup" :aria-label="_t('匯出格式')">
    <label v-for="[v, name, about] in formats" :key="v" class="kb-fmt-opt" :class="{ 'is-on': v === now, 'is-off': period && v === 'mspdi' }">
      <input type="radio" name="kb-fmt" :value="v" :checked="v === now" :disabled="period && v === 'mspdi'" @change="choose(v)">
      <span><strong>{{ name }}</strong><small>{{ period && v === 'mspdi' ? _t('時段工作報告只有 Excel 格式') : about }}</small><!--
     --><select v-if="v === 'gantt' && v === now" class="select input-sm" :aria-label="_t('甘特圖刻度')" :value="scale" @change="zoom($event.target.value)"><option v-for="[s, text] in scales" :key="s" :value="s">{{ text }}</option></select></span>
    </label>
  </div>
</template>
