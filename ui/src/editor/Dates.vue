<script setup>
/* 期間: start and due. */
import { computed } from 'vue';
import { _t } from '../tt.js';
import { useEditor } from './card.js';
import DatesForm from './DatesForm.vue';
import useRow from './row.js';
import Row from './Row.vue';

const ed = useEditor(), { kit, shown, canEdit } = ed;
const row = ed.dates = useRow({ keys: ['dates'], fields: ['start_at', 'due_at', 'repeat'], can: canEdit });
const ymd = v => (v ? v.slice(0, 10).replace(/-/g, '/') + (v.length > 10 ? ' ' + v.slice(11, 16) : '') : '—');
const late = computed(() => { const due_at = shown('due_at'); return due_at && !shown('milestone') ? kit.timing({ status: shown('status'), due_at }) : {}; });
</script>

<template>
  <Row :row="row" :label="_t('期間')">
    <template #text>
      <template v-if="shown('milestone')">
        <span v-if="shown('due_at')" class="kb-ed-mono">◆ {{ ymd(shown('due_at')) }}</span>
        <span v-else class="kb-ed-muted">{{ _t('里程碑：還沒有到期日') }}</span>
      </template>
      <span v-else-if="!shown('start_at') && !shown('due_at')" class="kb-ed-muted">{{ _t('未設定') }}</span>
      <template v-else>
        <span class="kb-ed-mono">{{ ymd(shown('start_at')) }} → {{ ymd(shown('due_at')) }}</span>
        <span v-if="late.due === 'overdue' || late.due === 'today'" class="kb-chip" :class="'due-' + late.due">{{ late.dueText }}</span>
      </template>
    </template>
    <template #form><DatesForm :row="row" /></template>
  </Row>
</template>
