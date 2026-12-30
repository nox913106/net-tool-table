<script setup>
/* 負責人: of a card as many as there are, of a subtask one. Each change is saved at once. */
import { onMounted, ref } from 'vue';
import { _t, Avatar, Icon, nameOf } from '../../../tt.js';
import PersonBox from '../../../editor/PersonBox.vue';
import Btn from '../../../parts/Btn.vue';

const props = defineProps({ r: Object, me: Object });            // r: the line (lines.js); me: who is signed in
const emit = defineEmits(['save', 'close']);                     // save(the people as they are to be)
const box = ref(null);
const slim = p => ({ id: p.id, username: p.username, name: nameOf(p), department: p.department });

function add(p) {
  if (props.r.sub) { emit('save', [slim(p)]); emit('close', true); return; }
  if (!props.r.assignees.some(x => x.username === p.username)) emit('save', [...props.r.assignees, slim(p)]);
}
function remove(p) { emit('save', props.r.assignees.filter(x => x.username !== p.username)); box.value.focus(); }
onMounted(() => box.value.focus());
</script>

<template>
  <div v-if="r.assignees.length" class="kb-assignees">
    <span v-for="p in r.assignees" :key="p.username" class="kb-person"><Avatar :of="p" :size="22" /><span>{{ nameOf(p) }}</span><!--
   --><button type="button" class="kb-person-x" :title="_t('取消指派')" :aria-label="_t('移除 {0}', nameOf(p))" @click="remove(p)"><Icon name="x" /></button></span>
  </div>
  <p v-else class="hint">{{ r.people.text && !r.sub ? _t('還沒有指派，由建立者 {0} 負責', r.people.text) : _t('未指派') }}</p>
  <PersonBox ref="box" class="input input-sm" :placeholder="r.sub && r.assignees.length ? _t('輸入姓名或帳號，改派給別人…') : _t('輸入姓名或帳號，指派負責人…')" :aria-label="_t('指派負責人')" @choose="add" />
  <div v-if="me && !r.assignees.some(p => p.username === me.username)"><Btn class="btn-sm" icon="user" @click="add(me)">{{ _t('指派給我') }}</Btn></div>
</template>
