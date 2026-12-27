<script setup>
/* 類型: 一般（維運）or 專案; the project it belongs to; how the levels below are numbered. */
import { computed } from 'vue';
import { _t, wbs } from '../tt.js';
import { useEditor } from './card.js';
import KindForm from './KindForm.vue';
import useRow from './row.js';
import Row from './Row.vue';

const { kit, shown, canEdit, tasks } = useEditor();
const row = useRow({ keys: ['kind', 'project_id', 'outline_style'], fields: ['kind', 'project_id', 'outline_style'], can: canEdit });
const text = computed(() => {
  const own = shown('outline_style'), program = (shown('kind') || 'ops') === 'project';
  const project = !program && shown('project_id') ? tasks().find(x => x.id === shown('project_id')) : null;
  const style = own || (project ? wbs.styleOf(project) : 'alpha'), example = wbs.STYLES.find(s => s[0] === style)?.[1];
  const levels = (!own && project ? _t('跟隨專案') + ' ' : '') + (example ? _t('階層 {0}', example) : kit.STYLE_NAMES[style] || '');
  return [program ? _t('專案') : _t('一般（維運）'), project ? _t('歸屬「{0}」', project.title) : null, levels].filter(Boolean).join(kit.DOT);
});
</script>

<template>
  <Row :row="row" :label="_t('類型')" tip="kind">
    <template #text><span>{{ text }}</span></template>
    <template #form><KindForm :row="row" /></template>
  </Row>
</template>
