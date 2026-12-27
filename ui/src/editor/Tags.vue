<script setup>
/* 標籤 */
import { computed } from 'vue';
import { _t } from '../tt.js';
import { useEditor } from './card.js';
import useRow from './row.js';
import Row from './Row.vue';
import Tag from './Tag.vue';
import TagsForm from './TagsForm.vue';

const { shown, canEdit } = useEditor();
const row = useRow({ keys: ['tags'], fields: ['tags'], can: canEdit });
const tags = computed(() => shown('tags') || []);
</script>

<template>
  <Row :row="row" :label="_t('標籤')">
    <template #text>
      <span v-if="tags.length" class="kb-ed-tags"><Tag v-for="x in tags" :key="x" :name="x" /></span>
      <span v-else class="kb-ed-muted">{{ _t('沒有標籤') }}</span>
    </template>
    <template #form><TagsForm :row="row" /></template>
  </Row>
</template>
