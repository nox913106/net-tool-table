<script setup>
/* One item of the Gantt, changed in place: every field is stored as soon as it is changed (the description with its button). x is new after each change; what is
   being typed is in the boxes themselves and stays. Another item is another panel (:key). */
import { computed } from 'vue';
import { _t, _tc, nameOf } from '../tt.js';
import Btn from '../parts/Btn.vue';
import HelpTip from '../parts/HelpTip.vue';
import IconBtn from '../parts/IconBtn.vue';
import Baseline from './Baseline.vue';
import Day from './Day.vue';
import Fact from './Fact.vue';
import Name from './Name.vue';
import Text from './Text.vue';
import Who from './Who.vue';

const props = defineProps({ g: Object, x: Object });
const { g } = props, tips = TTBoard.TIPS || {}, PRIORITIES = [['low', _t('低')], ['normal', _t('一般')], ['high', _t('高')]];
const at = computed(() => g.about(props.x));
const below = computed(() => props.x.kids.length > 0), card = props.x.kind === 't';
const edit = computed(() => at.value.canEdit), plan = computed(() => at.value.canPlan);          // plan: when it is done (also the PM of its project)
const own = computed(() => edit.value && !below.value), dates = computed(() => plan.value && !below.value);          // not those of the work below it
const priority = computed(() => props.x.priority || 'normal');
/** → was it taken? If not, the box shows again what is stored. */
async function store(body, what) {
  const ok = await g.change(props.x, body, what);
  await g.refresh();
  return ok;
}
async function status(e) {
  const v = e.target.value;
  if (TTBoard.canceledAbove(at.value.above, v)) e.target.value = props.x.status;
  else if (!await store({ status: v }, _t('狀態'))) e.target.value = props.x.status;
}
async function prio(e) { if (!await store({ priority: e.target.value }, _t('優先'))) e.target.value = priority.value; }
async function milestone(e) { if (!await store({ milestone: e.target.checked }, _t('里程碑'))) e.target.checked = !!props.x.milestone; }
const day = (field, what) => v => store({ [field]: g.dated(props.x, field, v) }, what);
</script>

<template>
  <div class="gs-head">
    <div v-if="at.up" class="gs-parent"><span>{{ _t('上層：') }}</span><button class="gs-up" type="button" @click="g.goTo(at.up.key)">{{ g.named(at.up) }}</button></div>
    <span v-else class="hint">{{ card ? _t('主卡') : '' }}</span>
    <span class="spacer" /><IconBtn icon="x" :aria-label="_t('關閉面板')" @click="g.select(null)" />
  </div>
  <div class="gs-title">
    <span class="g-type" :class="'ty-' + at.type">{{ at.typeName }}</span><code>#{{ x.code }}</code><span v-if="x.prefix" class="g-pfx">{{ x.prefix }}</span>
    <Name v-if="edit" :name="x.title" :save="v => store({ title: v }, _t('名稱'))" /><h3 v-else>{{ x.title }}</h3>
  </div>
  <div class="gs-status">
    <select v-if="own" class="select gs-in" :aria-label="_t('狀態')" :value="x.status" @change="status"><option v-for="[v, text] in g.states(x)" :key="v" :value="v">{{ text }}</option></select>
    <span v-else class="g-st" :style="{ '--c': at.st.color }" :title="below ? _t('由下層彙總') : ''"><i />{{ at.st.zh || x.status }}</span>
    <HelpTip :text="tips.status" /><span v-if="at.late" class="g-d is-late">{{ _t('逾期') }}</span>
  </div>
  <h4>{{ _t('人員') }}</h4>
  <Fact :name="_t('負責')" :tip="tips.owner">
    <Who v-if="edit && (!card || x.card?.can_assign !== false)" :people="at.owners" :save="u => store(card ? { assignees: u ? [u] : [] } : { assignee: u }, _t('負責'))" />
    <b v-else>{{ at.owners.map(nameOf).join(_t('、')) || x.who || '—' }}</b>
  </Fact>
  <h4>{{ _t('日期與進度') }}</h4>
  <Fact :name="x.milestone ? _t('日期') : _t('期間')" :tip="below ? tips.derived : x.milestone ? tips.milestone : null">
    <Day v-if="dates && x.milestone" :day="x.due" :label="_t('日期')" :save="day('due_at', _t('日期'))" />
    <div v-else-if="dates" class="gs-dates">
      <Day :day="x.start" :label="_t('起始日期')" :save="day('start_at', _t('起始日期'))" /><span>–</span><Day :day="x.due" :label="_t('完成日期')" :save="day('due_at', _t('完成日期'))" />
      <small v-if="at.days !== null" class="hint">{{ _tc('span', '{0} 天', at.days) }}</small>
    </div>
    <!-- a summary spans its work: the way to where the dates are set -->
    <div v-else-if="below" class="gs-derived"><b>{{ at.line }}</b>
      <small class="hint">{{ _t('有下層工作，期間由下層推算，不能在這裡設定。請到最底層的工作設定日期，例如：') }}<button class="gs-up" type="button" @click="g.goTo(at.leaf.key)">{{ g.named(at.leaf) }}</button></small></div>
    <b v-else>{{ at.line }}</b>
  </Fact>
  <label v-if="dates" class="gs-check"><input type="checkbox" :checked="x.milestone" @change="milestone"><span>{{ _t('里程碑（只有一個日期）') }}</span><HelpTip :text="tips.milestone" /></label>
  <Fact :name="_t('優先')">
    <select v-if="plan" class="select gs-in" :aria-label="_t('優先')" :value="priority" @change="prio"><option v-for="[v, text] in PRIORITIES" :key="v" :value="v">{{ text }}</option></select>
    <b v-else>{{ PRIORITIES.find(([v]) => v === priority)?.[1] || priority }}</b>
  </Fact>
  <Fact :name="_t('完成度')" :tip="tips.pct"><b>{{ at.pct }}%</b></Fact>
  <Fact :name="_t('實際開始')" :tip="tips.started"><b>{{ x.started_at ? g.ymd(x.started_at) : _t('還沒開始') }}</b></Fact>
  <Fact :name="_t('基準線')" :tip="tips.baseline"><Baseline :g="g" :x="x" :edit="edit && x.card?.can_edit !== false" :store="store" /></Fact>
  <Fact :name="_t('前置')" :tip="tips.deps"><b>{{ at.deps.join(_t('、')) || _t('沒有') }}</b></Fact>
  <Fact v-if="below" :name="_t('下層')" :tip="tips.below"><b>{{ _t('{0} 項', x.kids.length) }}</b></Fact>
  <h4>{{ _t('說明') }}</h4>
  <Text :g="g" :x="x" :edit="edit" />
  <div class="gs-actions"><Btn class="btn-sm" icon="external" @click="g.open(x)">{{ _t('開啟完整編輯') }}</Btn><span class="hint">{{ edit ? _t('改了就存；前置、附件、提醒等請開完整編輯') : plan ? _t('你是這個專案的 PM：可以調整日期與優先順序，改了就存並通知負責人') : _t('你只能檢視這個項目') }}</span></div>
</template>
