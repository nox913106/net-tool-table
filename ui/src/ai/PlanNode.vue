<script setup>
/* One item of a plan, with those below it. */
import { _t } from '../tt.js';

const props = defineProps({ t: Object, code: String, depth: Number, out: Boolean, day: Function });      // out: one above it is ticked off
const task = props.t;
const when = t => (t.milestone ? props.day(t.start_day) : _t('{0}–{1}（{2} 天）', props.day(t.start_day), props.day(t.start_day + Math.max(0, t.days - 1)), t.days));
</script>

<template>
  <div>
    <div class="ai-plan-node" :class="{ off: !task.keep }" :style="{ '--depth': depth }">
      <label class="ai-plan-chk"><input v-model="task.keep" type="checkbox" :disabled="out"></label>
      <details class="ai-plan-info">
        <summary><code>{{ code }}</code>{{ ' ' }}<b>{{ t.title }}</b>{{ t.milestone ? ' ◆' : '' }}<small class="hint">{{ ' · ' + when(t) }}</small></summary>
        <p v-if="t.description">{{ t.description }}</p>
        <div v-if="t.flow.length"><small class="ai-sub">{{ _t('執行流程') }}</small><ol><li v-for="(x, i) in t.flow" :key="i">{{ x }}</li></ol></div>
        <div v-if="t.screenshots.length"><small class="ai-sub">{{ _t('紀錄所需截圖') }}</small><ul><li v-for="(x, i) in t.screenshots" :key="i">{{ '📷 ' + x }}</li></ul></div>
      </details>
    </div>
    <div class="ai-plan-kids"><PlanNode v-for="(c, i) in t.children" :key="i" :t="c" :code="depth === 1 ? `${code}-${i + 1}` : `${code}.${i + 1}`" :depth="depth + 1" :out="out || !task.keep" :day="day" /></div>
  </div>
</template>
