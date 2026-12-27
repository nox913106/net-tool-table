<script setup>
/* What is around the Gantt: the toolbar, the legend, and the panel with one item. The rows and the bars are drawn by gantt.js (TTGantt.chart) into two
   empty boxes; nothing here may change them. It also has the changes that are stored, for this frame and for the one before it.
   board: the board it can follow (the board page); project: the id of a project (its page), with nothing to filter. */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import { _t, _tc } from '../tt.js';
import Btn from '../parts/Btn.vue';
import Choice from '../parts/Choice.vue';
import SearchBox from '../parts/SearchBox.vue';
import Segmented from '../parts/Segmented.vue';
import Switch from '../parts/Switch.vue';
import Columns from './Columns.vue';
import Side from './Side.vue';

const props = defineProps({ chart: Function, board: Object, project: Number, find: Function });
const emit = defineEmits(['linked']);
const well = ref(null), tip = ref(null), side = ref(null);
const g = shallowRef(null), turn = ref(0);            // turn: drawn again, or another item was chosen
onMounted(() => {
  const told = () => { turn.value++; };
  g.value = props.chart({ well: well.value, tip: tip.value, board: props.board, project: props.project, painted: told, chosen: told });
  if (props.board) emit('linked', g.value.state.linked);
});
onBeforeUnmount(() => g.value.stop());

const SCALES = [['day', _tc('scale', '日')], ['week', _tc('scale', '週')], ['month', _tc('scale', '月')]], WHOSE = [['all', _t('全部')], ['mine', _t('只看我的')]];
const now = computed(() => { void turn.value; return g.value ? { ...g.value.state, count: g.value.countText() } : {}; });
const item = computed(() => { void turn.value; return (g.value?.sel && g.value.find(g.value.sel)) || null; });
// another item: the panel stays where it was scrolled to, so that the same field of several can be seen one after another
watch(() => item.value?.key, () => { const top = side.value.scrollTop; nextTick(() => { side.value.scrollTop = top; }); });
const past = computed(() => { void turn.value; return !!props.project && !!props.find(props.project)?.history; });
const q = ref('');
function search(text) { q.value = text; g.value.set({ q: text.trim().toLowerCase() }); }
function link(on) { emit('linked', on); g.value.set({ linked: on }); }
</script>

<template>
  <div class="gantt-host" :class="{ 'has-side': item }">
    <div class="gantt-tools">
      <Switch v-if="board" class="gantt-link" :title="_t('開啟：顯示與看板相同的卡片（篩選、人員專注、標籤），點長條會在看板上指出卡片；關閉：甘特圖獨立篩選')" :on="now.linked" @set="link"><span>{{ _t('與看板連動') }}</span></Switch>
      <span class="gantt-solo-tools" :hidden="now.linked || !!project">
        <SearchBox class="input-sm gantt-q" :label="_t('搜尋')" :placeholder="_t('搜尋卡片或子任務')" :model-value="q" @update:model-value="search" />
        <Choice class="input-sm gantt-who" :aria-label="_t('顯示誰的工作')" :options="WHOSE" :model-value="now.who || 'all'" @update:model-value="g.set({ who: $event })" />
        <Switch :on="now.hideClosed" @set="g.set({ hideClosed: $event })"><span>{{ _t('隱藏完成／取消') }}</span></Switch>
      </span>
      <Switch :title="_t('沒有開始日、到期日，子任務也都沒有日期的卡片不列出')" :hidden="!!project" :on="now.hideUndated" @set="g.set({ hideUndated: $event })"><span>{{ _t('隱藏未排日期') }}</span></Switch>
      <span class="spacer" />
      <Btn class="btn-sm" icon="chevron-down" @click="g.unfoldAll()">{{ _t('全部展開') }}</Btn>
      <Btn class="btn-sm" icon="chevron-right" @click="g.foldAll()">{{ _t('全部收合') }}</Btn>
      <Btn class="btn-sm" icon="clock" @click="g.today()">{{ _t('今天') }}</Btn>
      <Segmented :title="_t('時間刻度')" :options="SCALES" :model-value="now.zoom" @update:model-value="g.set({ zoom: $event })" />
      <Columns :g="g" :turn="turn" />
      <Btn class="btn-sm" icon="download" :title="_t('匯出目前甘特圖上的卡片：Excel 甘特圖或 MS Project')" @click="g.exportCards()">{{ _t('匯出') }}</Btn>
      <span class="hint gantt-count">{{ now.count }}</span>
    </div>
    <div class="gantt-legend">
      <span class="gl gl-ms">{{ _t('里程碑') }}</span><span class="gl gl-dep">{{ _t('前置相依') }}</span><span class="gl gl-bad">{{ _t('排程衝突') }}</span><span class="gl gl-base">{{ _t('基準線') }}</span>
      <span class="gl gl-start">{{ _t('實際開始') }}</span><span class="gl gl-late">{{ _t('逾期') }}</span><span class="hint">{{ past ? _t('歷史案件，只能檢視') : _t('拖曳長條改日期，拖邊緣改開始／到期') }}</span>
    </div>
    <div class="gantt-main">
      <div ref="well" class="gantt-well" tabindex="-1" />
      <aside ref="side" class="gantt-side" :aria-label="_t('項目詳情')" :hidden="!item"><Side v-if="item" :key="item.key" :g="g" :x="item" /></aside>
    </div>
    <div ref="tip" class="gantt-tip" hidden />
  </div>
</template>
