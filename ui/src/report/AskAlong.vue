<script setup>
/* 暫緩 or 規劃中 was chosen where work is still open below: does that go along? (choosing() in frontend/assets/js/board-core.js) */
import { computed, onMounted, ref } from 'vue';
import { _t } from '../tt.js';
import Btn from '../parts/Btn.vue';
import Dialog from '../parts/Dialog.vue';

// n: how many below are not at this status; item: it is a subtask; same: it is at this status itself, only those below are not
// answer(true): together; (false): only this one; (null): all stays as it is
const props = defineProps({ status: String, title: String, n: Number, item: Boolean, same: Boolean, answer: Function, end: Function });
const words = computed(() => (props.status === 'planning'
  ? { icon: 'edit', ask: _t('子任務要一起改成規劃中嗎？'), yes: _t('一起改成規劃中'), same: _t('「{0}」已經是規劃中，底下還有 {1} 個沒完成的子任務不是規劃中。', props.title, props.n) }
  : { icon: 'pause', ask: _t('子任務要一起暫緩嗎？'), yes: _t('一起暫緩'), same: _t('「{0}」已經是暫緩，底下還有 {1} 個沒完成的子任務不是暫緩。', props.title, props.n) }));
const yes = ref(null);
function say(v) { props.end(); props.answer(v); }
onMounted(() => yes.value.$el.focus());
</script>

<template>
  <Dialog :title="words.ask" :icon="words.icon" role="alertdialog" card="kb-hold" stay refocus @close="say(null)">
    <p>{{ same ? words.same : _t('「{0}」底下還有 {1} 個沒完成的子任務。', title, n) }}</p>
    <p class="hint">{{ _t('已完成或取消的子任務不會變。之後要繼續時，子任務要各自改回來。') }}</p>
    <template #foot>
      <Btn kind="ghost" @click="say(null)">{{ _t('取消') }}</Btn>
      <Btn v-if="!same" @click="say(false)">{{ item ? _t('只改這一項') : _t('只改這張卡片') }}</Btn>
      <Btn ref="yes" kind="primary" @click="say(true)">{{ words.yes }}</Btn>
    </template>
  </Dialog>
</template>
