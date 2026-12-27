<script setup>
/* The board on the home page: without the filters of the board page, and without its 時段. */
import { onBeforeUnmount, onMounted, reactive, ref } from 'vue';
import { _t, Icon } from '../../tt.js';
import Kanban from '../board/Kanban.vue';
import Part from './Part.vue';
import { theSite } from './site.js';

const props = defineProps({ title: String, hideClosed: Boolean });
const { site } = theSite(), { board } = site, failed = ref(false);
const f = reactive({ who: 'all', kind: 'all', lanes: false, hideClosed: props.hideClosed, focus: null });
const read = () => { failed.value = false; };      // the cards are there
onMounted(() => { document.addEventListener('tt:tasks', read); board.load().catch(() => { failed.value = !board.tasks.length; }); });
onBeforeUnmount(() => document.removeEventListener('tt:tasks', read));
</script>

<template>
  <Part class="section-board" icon="kanban" :title="title">
    <template #action>
      <div class="section-actions">
        <button class="section-link" type="button" @click="board.openEditor(null)"><Icon name="plus" />{{ _t('新增') }}</button>
        <a class="section-link" href="#/board">{{ _t('開啟') }}<Icon name="chevron-right" /></a>
      </div>
    </template>
    <Kanban :f="f" :board="board" :kit="board.kit" :failed="failed" :hidden="failed" small />
  </Part>
</template>
