<script setup>
/* One project (#/project/ID): how it stands, its Gantt, its work by status and as a list. A history project is only to look at.
   The head and the items are read apart from one another, and which tab is open changes nothing that is on its way. */
import { computed, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue';
import { _t, api } from '../tt.js';
import Board from './project/Board.vue';
import Gantt from './project/Gantt.vue';
import Head from './project/Head.vue';
import List from './project/List.vue';

const props = defineProps({ id: Number, first: String, board: Object, kit: Object });       // first: the tab to begin with
const { day, todayN, myItems, attached, tools } = props.kit;
const TABS = [['gantt', _t('甘特圖')], ['board', _t('專案看板')], ['list', _t('清單')]];

const card = shallowRef(null), nothing = ref(''), tab = ref(props.first);                   // nothing: why there is no project to show
const archived = computed(() => !!card.value?.history);
let left = false;
/** The board's own card is changed in place: a copy, so that the page sees it. */
const look = () => { const c = props.board.find(props.id); if (c) card.value = { ...c }; return !!c; };

function begin() {
  if (!look()) return false;
  nothing.value = '';
  readHead();
  readRows();                                      // also for the Gantt (which asks for the same): the board and the list are there at once then
  props.kit.toolsKnown().then(() => { if (!left) can.value = tools(card.value); });
  return true;
}
function changed() {
  if (!card.value) { begin(); return; }
  if (look()) can.value = tools(card.value);       // else it has just been deleted: what was there stays
  readRows();
}
onMounted(async () => {
  document.addEventListener('tt:tasks', changed);  // also when the cards come for the first time
  document.addEventListener('tt:analysis', readHead);
  const there = await props.board.load().then(() => true, () => false);
  if (left || card.value || begin()) return;
  const past = await api(`/api/tasks?history=1&project=${props.id}`).catch(() => null);      // 歷史區: it and its cards
  if (left || card.value) return;
  if (past) props.board.remember(past);
  if (!begin()) nothing.value = there && past ? _t('找不到這個專案，或你沒有權限看到它。') : _t('無法讀取資料');
});
onBeforeUnmount(() => {
  left = true;
  headTurn++;
  rowsTurn++;
  document.removeEventListener('tt:tasks', changed);
  document.removeEventListener('tt:analysis', readHead);
});

// ------------------------------------------------------------------ how it stands, and what needs me elsewhere
const known = ref(false), analysis = shallowRef(null), elsewhere = ref(0), can = shallowRef({});
let headTurn = 0;
async function readHead() {
  if (!card.value) return;
  const my = ++headTurn, a = archived.value ? null : await props.board.projectAnalysis().catch(() => null);
  if (my !== headTurn) return;
  if (a) analysis.value = a;                       // else what was known before
  can.value = tools(card.value);
  known.value = true;
  if (archived.value) return;
  const items = await myItems(), today = todayN();
  if (my === headTurn) elsewhere.value = items.filter(x => x.due && day(x.due) <= today && !x.src.includes(card.value.title)).length;
}

// ------------------------------------------------------------------ the items, for the board and the list
const data = shallowRef(null), failed = ref(false);
let rowsTurn = 0;
async function readRows() {
  const my = ++rowsTurn;
  const all = await (archived.value ? api(`/api/tasks/gantt?project=${props.id}`) : props.board.ganttRows()).catch(() => null);
  if (my !== rowsTurn) return;
  failed.value = !all;
  if (!all) return;
  const cards = attached(props.id).map(t => ({ ...t })), of = new Set([props.id, ...cards.map(t => t.id)]);
  const rows = all.filter(r => of.has(r.card)), byId = new Map(rows.map(r => [r.id, r]));
  /** The ids from the top level down to that item. */
  const path = r => { const ids = []; for (let x = r, n = 0; x && n < 1000; x = byId.get(x.parent), n++) ids.unshift(x.id); return ids; };
  data.value = { card: card.value, cards, rows, path, today: todayN() };
}
function choose(k) {
  tab.value = k;
  if (k !== 'gantt') readRows();
}
const now = c => props.board.find(c.id) || c;
const openRow = r => props.board.openNavigator(now(r.card === props.id ? card.value : { id: r.card }), data.value.path(r));
const openCard = t => props.board.openEditor(now(t));
</script>

<template>
  <p v-if="!card" class="hint">{{ nothing || _t('載入中…') }}</p>
  <template v-else>
    <div class="pj-head">
      <Head v-if="known" :card="card" :a="analysis" :archived="archived" :tools="can" :board="board" :kit="kit" :go="to => kit.switchTo(to, tab)" />
    </div>
    <div class="pj-strip" :hidden="!elsewhere">
      <template v-if="elsewhere"><span class="pj-strip-l">{{ _t('其他地方') }}</span><a href="#/mine">{{ _t('你在其他地方還有 {0} 項今天到期或逾期', elsewhere) }}</a></template>
    </div>
    <div class="pj-tabs" role="tablist">
      <button v-for="[k, text] in TABS" :key="k" class="pj-tab" type="button" role="tab" :aria-selected="tab === k" @click="choose(k)">{{ text }}</button>
    </div>
    <div class="pj-pane">
      <Gantt v-if="tab === 'gantt'" :id="id" :kit="kit" :find="board.find" />
      <template v-else>
        <p v-if="failed" class="hint">{{ _t('無法讀取資料') }}</p>
        <p v-else-if="!data" class="hint">{{ _t('載入中…') }}</p>
        <Board v-if="data && tab === 'board'" :data="data" :archived="archived" :board="board" :kit="kit" :open-row="openRow" :open-card="openCard" @moved="readRows(); readHead()" />
        <List v-else-if="data" :data="data" :kit="kit" :open-row="openRow" :open-card="openCard" />
      </template>
    </div>
  </template>
</template>
