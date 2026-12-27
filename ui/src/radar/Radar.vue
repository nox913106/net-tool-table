<script setup>
/* 任務雷達: only what needs attention is drawn; an everyday card shows when it (or a subtask) has a problem, the rest are one "N 正常" bubble. A project is one hexagon,
   placed by its next milestone and coloured by its health; a click shows the radar of the project. The other tab is every alert. */
import { computed, onBeforeUnmount, reactive, ref, shallowRef, watch } from 'vue';
import { _t, store } from '../tt.js';
import Alerts from './Alerts.vue';
import { everything, md, project, ringCounts, RINGS } from './radar.js';
import Scope from './Scope.vue';

const props = defineProps({ board: Object, items: Array, turn: Number });         // turn: counts the changes of the board; the button that makes it small goes in the slot
const { board } = props;
const state = reactive({ project: null, all: false, tab: 'radar', type: 'all', mine: store.get('radar-mine', false) });
const cards = computed(() => { void props.turn; return board.tasks; });

const ana = shallowRef(null);
const analyse = async () => { ana.value = await board.projectAnalysis().catch(() => ana.value); };
document.addEventListener('tt:analysis', analyse);
onBeforeUnmount(() => document.removeEventListener('tt:analysis', analyse));
board.load().then(analyse).catch(() => {});

// ------------------------------------------------------------------ the radar of a project
const about = computed(() => (state.project && cards.value.some(t => t.id === state.project) && ana.value?.projects.find(p => p.id === state.project)) || null);
watch(() => state.project && ana.value && !about.value, gone => { if (gone) state.project = null; });              // closed or deleted meanwhile
const rows = ref(null);                            // { of: the project they were read for, list }
let last = 0;
watch([() => state.project, () => props.turn, ana], async () => {
  const of = state.project, mark = ++last;
  if (!of) { rows.value = null; return; }
  const list = await board.ganttRows().catch(() => null);
  if (mark === last) rows.value = { of, list: list || (rows.value?.of === of ? rows.value.list : []) };             // not one that comes late
});
const one = computed(() => (about.value && rows.value?.of === state.project ? project(about.value, rows.value.list, ana.value, cards.value, state.all) : null));
const all = computed(() => everything(props.items, ana.value, cards.value, state.all));

const problems = computed(() => ana.value && ana.value.problems.filter(p => !state.project || p.project === state.project));
const counts = computed(() => ringCounts(props.items)), over = computed(() => (ana.value?.load || []).filter(r => r.over).length);
const me = computed(() => { void props.turn; return board.meInfo?.user?.id || 0; });

function setMine(v) { state.mine = v; store.set('radar-mine', v); }
function overload() { state.tab = 'list'; state.type = 'overload'; }
function go([what, id, path]) {
  if (what === 'project') state.project = id;
  else if (what === 'sub') board.openNavigator(id, path);
  else board.openTask(id);
}
async function open(p) {
  if (p.type === 'overload') { store.set('projects-tab', 'load'); location.hash = '#/projects'; return; }
  const card = board.tasks.find(t => t.id === p.card);
  if (!card) return;
  if (p.key.startsWith('t:')) { board.openTask(card.id); return; }
  const by = new Map((await board.ganttRows().catch(() => [])).map(r => [r.id, r])), path = [];
  for (let x = by.get(+p.key.slice(2)), n = 0; x && n < 1000; x = x.parent ? by.get(x.parent) : null, n++) path.unshift(x.id);
  board.openNavigator(card, path);
}
</script>

<template>
  <div class="radar-head">
    <span class="radar-title">{{ _t('任務雷達') }}</span>
    <div class="radar-tabs" role="tablist">
      <button type="button" role="tab" class="radar-tab" :aria-selected="String(state.tab === 'radar')" @click="state.tab = 'radar'">{{ _t('雷達') }}</button><!--
   --><button type="button" role="tab" class="radar-tab" :aria-selected="String(state.tab === 'list')" @click="state.tab = 'list'">{{ _t("警示 {0}", problems?.length || 0) }}</button>
    </div>
    <slot />
  </div>
  <div class="radar-crumb" :hidden="!about">
    <template v-if="about"><button type="button" class="radar-back" @click="state.project = null">{{ _t('‹ 全部') }}</button><a :href="'#/project/' + about.id" class="radar-crumb-t">⬡ {{ about.title }}</a><span class="radar-crumb-s">{{ about.next ? `◆ ${about.next.title} ${md(about.next.due)}` : '' }}</span></template>
  </div>
  <div class="radar-body" :hidden="state.tab !== 'radar'">
    <Scope :nodes="(one || all).nodes" :normal="(one || all).normal" :all="state.all" :sectors="one?.sectors" :step="one?.W" @go="go" @all="state.all = !state.all" />
    <div class="radar-legend">
      <template v-if="one">
        <span v-for="s in one.sectors" :key="s.id" class="radar-key radar-phase" :class="s.bad ? 'is-crit' : 'is-ok'" :title="_t('{0}：未完成 {1} 項，有問題 {2} 項', s.title, s.open, s.bad)"><span class="radar-phase-i">{{ s.mark }}</span><span class="radar-phase-t">{{ s.title }}</span><b>{{ s.bad || '' }}</b></span>
        <span class="radar-key-help">{{ _t('數字＝有問題的項目　◆ 里程碑') }}</span>
      </template>
      <template v-else>
        <span v-for="([label, , cls], i) in RINGS" :key="label" class="radar-key" :class="'is-' + cls"><i />{{ label + ' ' }}<b>{{ counts[i] }}</b></span>
        <span class="radar-key-sep" />
        <button v-if="over" type="button" class="radar-key is-warn radar-over" :title="_t('{0} 人本週預估工時超過上限', over)" @click="overload"><i />{{ _t('超載 ') }}<b>{{ over }}</b></button>
        <span class="radar-key-help">{{ _t('⬡ 專案　◆ 卡片　● 子任務') }}</span>
      </template>
    </div>
  </div>
  <div class="radar-list" :hidden="state.tab !== 'list'">
    <Alerts v-if="state.tab === 'list'" :problems="problems" :type="state.type" :mine="state.mine" :me="me" @open="open" @type="v => { state.type = v; }" @mine="setMine" />
  </div>
</template>
