<script setup>
/* 提醒 and 重複, on one row: 1 天前・每週一 */
import { computed } from 'vue';
import { _t } from '../tt.js';
import { useEditor } from './card.js';
import RemindForm from './RemindForm.vue';
import useRow from './row.js';
import Row from './Row.vue';

const { kit, shown, canEdit } = useEditor();
const row = useRow({ keys: ['remind', 'repeat'], fields: ['remind', 'repeat', 'repeat_every'], can: canEdit });
const text = computed(() => {
  const rm = shown('remind'), due = shown('due_at'), rule = shown('repeat');
  return (!due ? _t('不提醒') : (kit.REMINDS.find(x => x[0] === (rm == null ? '' : String(rm))) || kit.REMINDS[0])[1]) + kit.DOT
    + (rule ? kit.repeatText(rule, shown('repeat_every') || 1, due) : _t('不重複'));
});
</script>

<template>
  <Row :row="row" :label="_t('提醒')" tip="remind">
    <template #text><span :class="{ 'kb-ed-muted': shown('remind') == null && !shown('repeat') }">{{ text }}</span></template>
    <template #form><RemindForm :row="row" /></template>
  </Row>
</template>
