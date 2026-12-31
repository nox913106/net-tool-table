<script setup>
/* 暫緩 was chosen where work is still open below: does that go along? (holding() in frontend/assets/js/board-core.js) */
import { onMounted, ref } from 'vue';
import { _t } from '../tt.js';
import Btn from '../parts/Btn.vue';
import Dialog from '../parts/Dialog.vue';

// n: how many below are not on hold; item: it is a subtask; held: it is on hold itself, only those below are not
// answer(true): together; (false): only this one; (null): all stays as it is
const props = defineProps({ title: String, n: Number, item: Boolean, held: Boolean, answer: Function, end: Function });
const yes = ref(null);
function say(v) { props.end(); props.answer(v); }
onMounted(() => yes.value.$el.focus());
</script>

<template>
  <Dialog :title="_t('子任務要一起暫緩嗎？')" icon="pause" role="alertdialog" card="kb-hold" stay refocus @close="say(null)">
    <p>{{ held ? _t('「{0}」已經是暫緩，底下還有 {1} 個沒完成的子任務不是暫緩。', title, n) : _t('「{0}」底下還有 {1} 個沒完成的子任務。', title, n) }}</p>
    <p class="hint">{{ _t('已完成或取消的子任務不會變。之後要繼續時，子任務要各自改回來。') }}</p>
    <template #foot>
      <Btn kind="ghost" @click="say(null)">{{ _t('取消') }}</Btn>
      <Btn v-if="!held" @click="say(false)">{{ item ? _t('只改這一項') : _t('只改這張卡片') }}</Btn>
      <Btn ref="yes" kind="primary" @click="say(true)">{{ _t('一起暫緩') }}</Btn>
    </template>
  </Dialog>
</template>
