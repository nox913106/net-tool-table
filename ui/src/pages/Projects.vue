<script setup>
/* 專案總覽 (#/projects): the projects side by side, the load of the people, and where projects get in each other's way.
   All of it is worked out by the server (app/projects.py); the board has the cards, the dates and the dialog of the baseline
   are in projects.js (`kit`), which the page of one project uses as well. */
import { computed, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue';
import { _t, store } from '../tt.js';
import Btn from '../parts/Btn.vue';
import PageHead from '../parts/PageHead.vue';
import Links from './projects/Links.vue';
import List from './projects/List.vue';
import Load from './projects/Load.vue';
import Picker from './projects/Picker.vue';
import Waiting from './projects/Waiting.vue';

const props = defineProps({ board: Object, kit: Object });
const TABS = [['list', _t('專案')], ['load', _t('人員負載')], ['links', _t('時段與跨專案')]];

// ------------------------------------------------------------------ what is shown: the analysis, the cards and the day they were read
const data = shallowRef(null), failed = ref(false);
let turn = 0, there = false;
async function read() {
  if (!there) return;                              // the cards have not come yet
  const my = ++turn, a = await props.board.projectAnalysis().catch(() => null);
  if (my !== turn) return;
  failed.value = !a;
  if (a) data.value = { a, cards: [...props.board.tasks], today: props.kit.todayN() };   // a new list: the board changes its own in place
}
onMounted(async () => {
  document.addEventListener('tt:tasks', read);
  const my = turn;
  await props.board.load().catch(() => {});
  if (my !== turn) return;                         // the page has been left
  there = true;
  read();
});
onBeforeUnmount(() => { turn++; there = false; document.removeEventListener('tt:tasks', read); });

const confirms = computed(() => !!data.value && !!props.board.meInfo.people && props.board.meInfo.board?.edit === 'all');       // once the page is there
const tab = ref(store.get('projects-tab', 'list'));
function show(k) {
  tab.value = k;
  store.set('projects-tab', k);
  read();
}

// ------------------------------------------------------------------ which projects: null = all; kept in my profile
const pick = shallowRef(store.get('projects-pick', null)), find = ref('');
const all = computed(() => data.value?.a.projects || []);
const chosen = computed(() => pick.value && all.value.some(p => pick.value.includes(p.id)) ? new Set(pick.value) : null);   // nothing left of them: all
function choose(ids) {
  pick.value = ids;
  store.set('projects-pick', ids);
}
</script>

<template>
  <PageHead icon="layout" :title="_t('專案總覽')" :desc="_t('所有專案一列一個，依主管排序；一般（維運）卡片不會混進來。')">
    <template #tools>
      <Btn icon="upload" :title="_t('匯入 Excel 工作進度報告（類型為「專案」的列會建立專案），先預覽再套用')" @click="board.importXlsx()">{{ _t('匯入 Excel') }}</Btn>
      <Btn icon="plus" kind="primary" @click="board.openEditor(null, { kind: 'project' })">{{ _t('新增專案') }}</Btn>
    </template>
  </PageHead>
  <Waiting v-if="confirms" :board="board" />
  <div class="pj-tabs" role="tablist">
    <button v-for="[k, text] in TABS" :key="k" class="pj-tab" type="button" role="tab" :aria-selected="tab === k" @click="show(k)">{{ text }}</button>
  </div>
  <div class="pj-over">
    <p v-if="failed" class="hint">{{ _t('讀不到專案資料') }}</p>
    <p v-else-if="!data" class="hint">{{ _t('載入中…') }}</p>
    <Load v-else-if="tab === 'load'" v-bind="data" :kit="kit" />
    <template v-else>
      <Picker v-if="all.length > 1" v-model:find="find" :all="all" :chosen="chosen" @choose="choose" />
      <Links v-if="tab === 'links'" v-bind="data" :kit="kit" :chosen="chosen" @card="c => board.openNavigator(c)" />
      <List v-else v-bind="data" :board="board" :kit="kit" :chosen="chosen" :read="read" />
    </template>
  </div>
</template>
