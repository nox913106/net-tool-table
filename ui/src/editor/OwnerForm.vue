<script setup>
import { shallowRef, useTemplateRef } from 'vue';
import { _t, Avatar, Icon, nameOf } from '../tt.js';
import { useEditor } from './card.js';
import PersonBox from './PersonBox.vue';

const props = defineProps({ row: Object }), { row } = props;
const { commit } = useEditor();
const list = shallowRef([...(row.draft().assignees || [])]);
const box = useTemplateRef('box');

function send(next) {
  list.value = next;
  commit('assignees', { assignees: next.map(p => p.username) }, { view: { assignees: next }, onOk: row.ok,
    match: () => ({ assignees: (row.base().assignees || []).map(p => p.username) }) });
}
function add(p) {
  if (!list.value.some(x => x.username === p.username)) send([...list.value, { username: p.username, name: nameOf(p), department: p.department }]);
}
function remove(p) { send(list.value.filter(x => x.username !== p.username)); box.value.focus(); }
</script>

<template>
  <div class="kb-assignees">
    <span v-for="p in list" :key="p.username" class="kb-person"><Avatar :of="p" :size="22" /><span>{{ nameOf(p) }}</span><button type="button" class="kb-person-x" :aria-label="_t('移除 {0}', nameOf(p))" @click="remove(p)"><Icon name="x" /></button></span>
    <PersonBox ref="box" class="input kb-assign-input" :placeholder="_t('輸入姓名或帳號，指派負責人…')" :aria-label="_t('指派負責人')" @choose="add" />
  </div>
</template>
