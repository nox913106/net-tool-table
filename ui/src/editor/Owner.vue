<script setup>
/* 負責人 */
import { computed } from 'vue';
import { _t, Avatar, nameOf } from '../tt.js';
import { useEditor } from './card.js';
import OwnerForm from './OwnerForm.vue';
import useRow from './row.js';
import Row from './Row.vue';

const { task, shown, canAssign } = useEditor();
const row = useRow({ keys: ['assignees'], fields: ['assignees'], can: canAssign });
const people = computed(() => shown('assignees') || []);
</script>

<template>
  <Row :row="row" :label="_t('負責人')" tip="owner">
    <template #text>
      <span v-if="people.length" class="kb-ed-people"><span v-for="p in people" :key="p.username" class="kb-ed-person"><Avatar :of="p" :size="20" /><span>{{ nameOf(p) }}</span></span></span>
      <span v-else class="kb-ed-muted">{{ canAssign() ? _t('未指派') : task ? _t('未指派（只有建立者、管理員或上級可以指派）') : _t('新卡片會指派給你自己') }}</span>
    </template>
    <template #form><OwnerForm :row="row" /></template>
  </Row>
</template>
