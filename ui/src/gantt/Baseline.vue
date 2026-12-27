<script setup>
/* 基準線: how it stands to it; for who may change the card: set / set again (a subtask: its current dates; a card: the card and all its subtasks, as in the editor),
   cleared, and for a subtask the two dates by hand. */
import { computed } from 'vue';
import { _t, toast } from '../tt.js';
import Btn from '../parts/Btn.vue';
import Day from './Day.vue';

const props = defineProps({ g: Object, x: Object, edit: Boolean, store: Function });
const { g } = props, sub = props.x.kind !== 't', dayOf = v => (v || '').slice(0, 10);
const has = computed(() => !!(props.x.base_due || props.x.base_start));
const text = computed(() => (has.value ? TTBoard.baselineText({ ...props.x, due_at: props.x.due }) : _t('還沒有設定')));
const sure = () => !has.value || confirm(_t('用目前的日期取代原本的基準線？'));

function save(start, due) {
  if (start && due && start > due) { toast(_t('原定開始不能晚於原定到期'), true); return false; }
  return g.inOrder(() => props.store({ base_start: start || null, base_due: due || null }, _t('基準線')));
}
const card = clear => g.inOrder(async () => { await g.cardBaseline(props.x, clear); await g.refresh(); });
function set() {
  const due = dayOf(props.x.due);
  if (sub && !due) toast(_t('這一項沒有到期日，請先設定日期，或直接填原定日期'), true);
  else if (sure()) { if (sub) save(props.x.milestone ? due : dayOf(props.x.start) || due, due); else card(false); }
}
const clear = () => (sub ? save(null, null) : card(true));
</script>

<template>
  <b v-if="!edit">{{ text }}</b>
  <div v-else class="gs-base"><b>{{ text }}</b>
    <div v-if="sub" class="gs-dates">
      <Day :day="x.base_start" :label="_t('原定開始')" :title="_t('原定開始')" :save="v => save(v, dayOf(x.base_due))" /><span>–</span><Day :day="x.base_due" :label="_t('原定到期')" :title="_t('原定到期')" :save="v => save(dayOf(x.base_start), v)" />
    </div>
    <div class="gs-actions-inline">
      <Btn class="btn-sm" kind="ghost" icon="flag" :title="sub ? _t('把這一項目前的開始／到期日存成原定日期，不影響其他項目') : _t('把這張卡片與所有子任務目前的開始／到期日存成原定日期，之後可以看延誤天數')" @click="set">{{ has ? _t('重設基準線') : _t('設定基準線') }}</Btn>
      <Btn v-if="has" class="btn-sm" kind="ghost" icon="x" @click="clear">{{ _t('清除') }}</Btn>
    </div>
  </div>
</template>
