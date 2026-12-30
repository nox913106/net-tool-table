<script setup>
/* 待辦看板 (#/board): the board with its filters, by status or by person, alone or with the Gantt (gantt.js draws that). */
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref } from 'vue';
import { _t, nameOf, store } from '../tt.js';
import Btn from '../parts/Btn.vue';
import PageHead from '../parts/PageHead.vue';
import Segmented from '../parts/Segmented.vue';
import Switch from '../parts/Switch.vue';
import Gantt from '../gantt/Gantt.vue';
import Kanban from './board/Kanban.vue';
import Period from './board/Period.vue';
import PeriodList from './board/PeriodList.vue';
import Strip from './board/Strip.vue';
import Toggles from './board/Toggles.vue';
import usePeriod from './board/period.js';

// me: who is signed in; asked: what the address asks for, as the links from the war room (/dashboard) do: { user: id | dept: name, kind: ops | project, status: a column }
const props = defineProps({ board: Object, kit: Object, me: Object, asked: Object, gantt: Function, chart: Function });      // chart: the drawing alone (gantt.js); gantt: with the frame of the version before
const { board, kit } = props;
const people = !!props.me?.people, linked = Object.keys(props.asked).length > 0;      // people: several work on it (else there is nobody to choose, and there are no rows)

let gone = false;                                  // the page has been left

// ------------------------------------------------------------------ what is shown: kept for the account, but not what the address asks for
const KINDS = [['all', _t('全部')], ['ops', _t('一般')], ['project', _t('專案')]];
const LAYOUTS = [['cols', _t('看板'), 'kanban'], ['list', _t('展開清單'), 'toggles'], ...(people ? [['lanes', _t('依人員'), 'users']] : []), ['gantt', _t('甘特圖'), 'calendar'], ['split', _t('看板＋甘特'), 'layout']];
const known = (list, v, other) => (list.some(([x]) => x === v) ? v : other);
const mode = ref(known(LAYOUTS, store.get('board-layout', store.get('board-lanes', false) ? 'lanes' : 'cols'), 'cols'));
const { user, dept, kind, status } = props.asked;
const f = reactive({
  who: !people ? 'all' : user ? `user:${user}` : dept ? `dept:${dept}` : linked ? 'all' : store.get('board-filter', 'all'),
  kind: known(KINDS, kind, linked ? 'all' : known(KINDS, store.get('board-kind', 'all'), 'all')),
  project: 'all',                                                                     // 'all' | 'none' | the id of one
  lanes: mode.value === 'lanes', hideClosed: !status && !!store.get('board-hide-closed', false), focus: null,
});
const setKind = v => { f.kind = v; store.set('board-kind', v); };
const setWho = v => { f.who = v; store.set('board-filter', v); };
// kept as its uid: a standalone copy has the choices of the account too, and there the project has another id
let keptProject = linked ? 'all' : store.get('board-project', 'all');
function openProject() {
  if (!keptProject) return;
  const it = keptProject === 'none' ? 'none' : board.tasks.find(t => t.uid === keptProject && t.kind === 'project')?.id;
  if (it) { f.project = String(it); keptProject = null; }
}
openProject();
const setProject = v => { keptProject = null; f.project = v; store.set('board-project', board.find(Number(v))?.uid || v); };
const setClosed = v => { f.hideClosed = v; store.set('board-hide-closed', v); };
async function setMode(v) {
  mode.value = v;
  f.lanes = v === 'lanes';
  store.set('board-layout', v);
  await nextTick();
  if (gone) return;
  kanban.value.tell();                             // the Gantt is drawn by its width: now that it is there
  openGantt();
}

// ------------------------------------------------------------------ whose cards
const turn = ref(0), names = new Map();            // names: what the choices were called, for one that is chosen and has no cards any more
const whose = computed(() => {
  void turn.value;
  const on = new Map(board.tasks.flatMap(t => [t.owner, ...(t.assignees || [])]).filter(Boolean).map(p => [String(p.id), p]));
  const view = props.me.board?.view || 'own', team = props.me.team || [], byName = (a, b) => nameOf(a).localeCompare(nameOf(b), 'zh-Hant');
  const out = [['all', view === 'all' ? _t('全部卡片') : _t('我看得到的全部')], ['mine', _t('只看我的')], ...(team.length ? [['team', _t('我和下級（{0} 人）', team.length)]] : []),
    ...(view === 'own' ? team.map(p => [`user:${p.id}`, _t('下級：{0}', p.name)]) : [
      ...[...new Set(board.tasks.flatMap(t => t.departments || []))].sort((a, b) => a.localeCompare(b, 'zh-Hant')).map(d => [`dept:${d}`, _t('部門：{0}', d)]),
      ...[...on.values()].sort(byName).map(p => [`user:${p.id}`, p.department ? _t('{0}（{1}）', nameOf(p), p.department) : nameOf(p)])])];
  out.forEach(([v, text]) => names.set(v, text));
  return out.some(([v]) => v === f.who) || !names.has(f.who) ? out : [...out, [f.who, names.get(f.who)]];
});

// ------------------------------------------------------------------ which project
const titles = new Map();                          // as `names`
const projects = computed(() => {
  void turn.value;
  const out = board.tasks.filter(kit.isProject).sort((a, b) => (a.rank ?? 1e9) - (b.rank ?? 1e9) || a.title.localeCompare(b.title, 'zh-Hant')).map(t => [String(t.id), t.title]);
  out.forEach(([v, text]) => titles.set(v, text));
  return ['all', 'none', ...out.map(([v]) => v)].includes(f.project) || !titles.has(f.project) ? out : [...out, [f.project, titles.get(f.project)]];
});
const addCard = () => board.openEditor(null, Number(f.project) ? { project_id: Number(f.project) } : {});

// ------------------------------------------------------------------ opened from the war room: what is filtered
const from = computed(() => {
  void turn.value;
  const person = user && board.tasks.flatMap(t => [t.owner, ...(t.assignees || [])]).find(p => p && String(p.id) === user);
  return [user && _t('人員：{0}', person ? nameOf(person) : `#${user}`), dept && _t('部門：{0}', dept), status && _t('狀態：{0}', kit.STATUS[status]?.zh || status),
    kind === 'ops' ? _t('一般維運') : kind === 'project' ? _t('專案') : null].filter(Boolean).join(' · ');
});

// ------------------------------------------------------------------ the Gantt: made when it is first looked at, then kept
const toggles = ref(null), typed = reactive(new Map());                              // 展開清單; typed: the new items that are typed there
const kanban = ref(null), ganttBox = ref(null), solo = ref(false);         // solo: it does not follow the board
const period = usePeriod(kit.period, () => kanban.value);                    // 時段: a button and the list of what falls in it
const drawn = ref(false);
function openGantt() {
  if (drawn.value || !['gantt', 'split'].includes(mode.value)) return;
  drawn.value = true;
  if (props.chart || !props.gantt) return;
  props.gantt(ganttBox.value, { board: kanban.value, onLinked: on => { solo.value = !on; } });
}

// ------------------------------------------------------------------ the cards
const failed = ref(false), meta = ref(' ');
function changed() {
  openProject();
  turn.value++;
  meta.value = board.summary();
}
const read = () => { failed.value = false; };      // the cards are there (boards are also told of other things, such as how the projects stand)
onMounted(async () => {
  kit.boards.add(changed);
  document.addEventListener('tt:tasks', read);
  kanban.value.root.addEventListener('kb:view', period.again);
  openGantt();
  if (board.tasks.length) changed();
  const there = await board.load().then(() => true, () => false);
  if (gone) return;
  if (there || board.tasks.length) changed(); else failed.value = true;
  if (!whose.value.some(([v]) => v === f.who)) f.who = 'all';               // someone without cards, or a department that is gone
  if (status) { await nextTick(); (mode.value === 'list' ? toggles : kanban).value?.showStatus(status); }
});
onBeforeUnmount(() => { gone = true; kit.boards.delete(changed); document.removeEventListener('tt:tasks', read); });
</script>

<template>
  <div class="board-page" :class="{ 'board-split': mode === 'split', 'board-gantt-solo': mode === 'gantt' && solo }">
    <PageHead icon="kanban" :title="_t('待辦看板')" :desc="_t('拖曳卡片換狀態；設定開始日與到期日，時間到會在右上角 🔔 提醒。')" :meta="meta">
      <div class="page-tools">
        <div class="board-tools">
          <select v-if="people" class="select board-who" :title="_t('顯示誰的卡片')" :value="f.who" @change="setWho($event.target.value)"><option v-for="[v, text] in whose" :key="v" :value="v">{{ text }}</option></select>
          <select class="select board-project" :aria-label="_t('專案')" :title="_t('只看一個專案的全部工作，或還沒歸到專案的卡片')" :value="f.project" @change="setProject($event.target.value)"><!--
         --><option value="all">{{ _t('全部專案') }}</option><option value="none">{{ _t('未歸屬專案的卡片') }}</option><option v-for="[v, text] in projects" :key="v" :value="v">{{ _t('專案：{0}', text) }}</option></select>
          <Segmented class="board-kind" :title="_t('卡片類型')" :options="KINDS" :model-value="f.kind" @update:model-value="setKind" />
          <Period :period="period" />
          <Segmented class="board-layout" :title="_t('看板版面')" :options="LAYOUTS" :model-value="mode" @update:model-value="setMode" />
          <Switch :on="f.hideClosed" @set="setClosed"><span>{{ _t('隱藏完成／取消') }}</span></Switch>
          <Btn icon="check" :title="_t('多選卡片後匯出 Excel 工作進度報告，或匯入報告（也可以 Ctrl／⌘＋點卡片）')" :hidden="mode === 'gantt'" @click="board.setSelecting(!board.selecting)">{{ _t('選取／匯出') }}</Btn>
          <Btn icon="upload" :title="_t('匯入 Excel 工作進度報告（看板或專案匯出的格式，可新增或更新卡片、專案與子任務），先預覽再套用')" @click="board.importXlsx()">{{ _t('匯入 Excel') }}</Btn>
          <Btn icon="plus" kind="primary" @click="addCard">{{ _t('新增卡片') }}</Btn>
        </div>
      </div>
    </PageHead>
    <div v-if="linked" class="board-from"><span class="board-strip-l">{{ _t('戰情室') }}</span><span>{{ from }}</span><a href="#/board">{{ _t('顯示全部卡片') }}</a></div>
    <Strip :board="board" />
    <PeriodList :period="period" :who="people" :kit="kit" />
    <Kanban ref="kanban" :f="f" :board="board" :kit="kit" :failed="failed" :hidden="mode === 'gantt' || mode === 'list' || failed" />
    <Toggles v-if="mode === 'list' && !failed" ref="toggles" :f="f" :board="board" :kit="kit" :me="people ? me.user : null" :keep="typed" />
    <Gantt v-if="chart && drawn" class="board-gantt" :chart="chart" :board="kanban" :find="board.find" :hidden="mode !== 'gantt' && mode !== 'split'" @linked="solo = !$event" />
    <div v-if="!chart" ref="ganttBox" class="board-gantt" :hidden="mode !== 'gantt' && mode !== 'split'" />
  </div>
</template>
