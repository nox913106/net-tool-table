<script setup>
/* 歷史區 (#/history): main cards closed longer ago than the setting board_history_hours, everyday work and projects apart; view only.
   The cases are read once: nothing changes them any more. What does change is the board, where the names of their projects come from. */
import { computed, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue';
import { _t, api, Icon, nameOf, store, toast, utcLocalDay } from '../tt.js';
import Btn from '../parts/Btn.vue';
import Choice from '../parts/Choice.vue';
import PageHead from '../parts/PageHead.vue';
import SearchBox from '../parts/SearchBox.vue';

const props = defineProps({ board: Object, kit: Object });
const { day, st, ymd, isProject } = props.kit;
const TABS = [['ops', _t('維運')], ['project', _t('專案')]];
const STATUSES = [['', _t('完成與取消')], ['complete', _t('只看完成')], ['canceled', _t('只看取消')]];
const after = props.board.historyText();

const all = shallowRef(null), failed = ref('');
const tab = ref(store.get('history-tab', 'ops')), text = ref(''), status = ref(''), year = ref('');
let here = true;
onMounted(async () => {
  document.addEventListener('tt:tasks', boardChanged);
  let got;
  try { got = await api('/api/tasks?history=1'); } catch (e) { failed.value = e.message; return; }
  if (!here) return;
  props.board.remember(got);                       // the editor and the page of a project find them there, and the names below as well
  all.value = got;
});
onBeforeUnmount(() => { here = false; document.removeEventListener('tt:tasks', boardChanged); });

const changes = ref(0);
function boardChanged() { changes.value++; }
/** Made again when the board has changed, so that what is drawn with it is as well. */
const projectOf = computed(() => { void changes.value; return id => props.board.find(id)?.title || ''; });

const inTab = k => all.value.filter(t => isProject(t) === (k === 'project'));
const years = computed(() => {
  const found = new Set((all.value || []).map(t => utcLocalDay(t.closed_at).slice(0, 4)).filter(Boolean));
  return [['', _t('所有年份')], ...[...found].sort().reverse().map(y => [y, _t('{0} 年', y)])];
});
const shown = computed(() => {
  const kw = text.value.trim().toLowerCase();
  const words = t => [t.title, t.description, ...(t.tags || []).map(x => '#' + x), ...[t.owner, ...(t.assignees || [])].filter(Boolean).map(nameOf), projectOf.value(t.project_id)];
  return inTab(tab.value).filter(t => (!status.value || t.status === status.value) && (!year.value || utcLocalDay(t.closed_at).startsWith(year.value))
    && (!kw || words(t).some(v => (v || '').toLowerCase().includes(kw))));
});

const projects = computed(() => tab.value === 'project');
const heads = computed(() => (projects.value ? [_t('專案'), _t('負責'), _t('期間'), _t('相對基準線'), _t('狀態'), _t('結案')]
  : [_t('卡片'), _t('負責'), _t('所屬專案'), _t('到期'), _t('狀態'), _t('結案')]));
const who = t => (t.assignees || [])[0] || t.owner;
const slip = t => (t.base_due && t.due_at ? day(t.due_at) - day(t.base_due) : null);
const slipText = t => (slip(t) === null ? '—' : _t('{0}{1} 天', slip(t) > 0 ? '+' : '', slip(t)));

function choose(k) {
  tab.value = k;
  store.set('history-tab', k);
}
function open(t) {
  if (projects.value) location.hash = `#/project/${t.id}`;
  else props.board.openEditor(t);
}
function toExcel() {
  if (!all.value) return;                          // not there yet
  if (shown.value.length) props.board.exportReport(shown.value.map(t => t.id));
  else toast(_t('沒有可匯出的案件'), true);
}
</script>

<template>
  <PageHead icon="archive" :title="_t('歷史區')" :desc="_t('主卡結案（完成或取消）超過 {0} 就移到這裡：子任務、留言、工時、附件、甘特圖都保留，只能檢視，不能修改。', after)" />
  <div class="pj-tabs" role="tablist">
    <template v-if="all">
      <button v-for="[k, name] in TABS" :key="k" class="pj-tab" type="button" role="tab" :aria-selected="tab === k" @click="choose(k)">{{ name }}<span class="hist-n">{{ inTab(k).length }}</span></button>
    </template>
  </div>
  <div class="hist-tools">
    <SearchBox v-model="text" :placeholder="_t('搜尋標題、標籤、人員…')" :label="_t('搜尋歷史案件')" />
    <Choice v-model="status" :options="STATUSES" :aria-label="_t('狀態')" />
    <Choice v-model="year" :options="years" :aria-label="_t('結案年份')" />
    <span class="spacer"></span>
    <Btn icon="download" @click="toExcel">{{ _t('匯出 Excel') }}</Btn>
  </div>
  <div class="hist-body">
    <p v-if="failed" class="hint">{{ failed }}</p>
    <p v-else-if="!all" class="hint">{{ _t('載入中…') }}</p>
    <div v-else-if="!shown.length" class="empty small">
      <div class="empty-icon"><Icon name="archive" /></div>
      <h3>{{ all.length ? _t('沒有符合的歷史案件') : _t('還沒有歷史案件') }}</h3>
      <p>{{ _t('主卡完成或取消 {0}後，會自動移到這裡。', after) }}</p>
    </div>
    <template v-else>
      <div class="pj-tw">
        <table class="pj-table hist-table">
          <thead><tr><th v-for="h in heads" :key="h">{{ h }}</th></tr></thead>
          <tbody>
            <tr v-for="t in shown" :key="t.id" class="pj-row" tabindex="0" @click="open(t)" @keydown.enter="open(t)">
              <td><b>{{ t.title }}</b><span v-if="t.tags?.length" class="hint hist-tags">{{ ' ' + t.tags.map(x => '#' + x).join(' ') }}</span></td>
              <td>{{ who(t) ? nameOf(who(t)) : '—' }}</td>
              <template v-if="projects">
                <td class="n">{{ t.start_at || t.due_at ? `${ymd(t.start_at) || '—'} – ${ymd(t.due_at) || '—'}` : '—' }}</td>
                <td class="n" :class="{ bad: slip(t) > 0 }">{{ slipText(t) }}</td>
              </template>
              <template v-else>
                <td>{{ t.project_id ? projectOf(t.project_id) || _t('（專案）') : '—' }}</td>
                <td class="n">{{ ymd(t.due_at) || '—' }}</td>
              </template>
              <td><span class="pj-st" :style="{ '--c': st(t.status).color }">{{ st(t.status).zh }}</span></td>
              <td class="n">{{ utcLocalDay(t.closed_at) }}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p class="hint">{{ _t('{0} 件；點一列{1}。', shown.length, projects ? _t('開啟專案頁（甘特圖、專案看板、清單）') : _t('檢視卡片、子任務、留言與附件')) }}</p>
    </template>
  </div>
</template>
