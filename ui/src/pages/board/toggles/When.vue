<script setup>
/* 期間: start and due, saved when a date is finished. The time of day is kept; it is changed in the window of the card. */
import { reactive, ref, watch } from 'vue';
import { _t } from '../../../tt.js';
import DateBox from '../../../editor/DateBox.vue';

const props = defineProps({ r: Object, kit: Object });           // r: the line (lines.js)
const emit = defineEmits(['save']);                              // save(body, the values it was made from)
const { fmt, now, pad } = props.kit;
const split = v => [(v || '').slice(0, 10), (v || '').slice(10)];
const saved = () => ({ start_at: props.r.start_at || null, due_at: props.r.due_at || null });
let base = saved();
const form = reactive({ start_at: split(base.start_at)[0], due_at: split(base.due_at)[0] }), note = ref('');
const only = props.r.milestone;                                  // a milestone has one date

/** changed by somebody else meanwhile: shown, but not over a date that was not saved */
watch(() => [props.r.start_at, props.r.due_at], () => {
  const next = saved();
  for (const k of ['start_at', 'due_at']) if (form[k] === split(base[k])[0]) form[k] = split(next[k])[0];
  base = next;
});

function go() {
  note.value = '';
  const next = {}, is = k => (form[k] ? form[k] + (split(base[k])[1] || '') : null);
  for (const k of only ? ['due_at'] : ['start_at', 'due_at']) if (is(k) !== base[k]) next[k] = is(k);
  if (!Object.keys(next).length) return;
  if (only && !form.due_at) { note.value = _t('里程碑需要到期日'); return; }
  if (!only && form.start_at && form.due_at && form.start_at > form.due_at) { note.value = _t('開始日不能晚於到期日'); return; }
  if (props.r.repeat && 'due_at' in next && !next.due_at) {
    if (!confirm(_t('清除到期日也會取消重複（{0}）。確定嗎？', props.kit.repeatText(props.r.card.repeat, props.r.card.repeat_every, base.due_at)))) { form.due_at = split(base.due_at)[0]; return; }
    next.repeat = null;
  }
  const was = Object.fromEntries(Object.keys(next).map(k => [k, k === 'repeat' ? props.r.card.repeat : base[k]]));
  base = { ...base, ...next };
  emit('save', next, was);
}
const plus = n => { const d = now(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const monday = () => plus((8 - now().getDay()) % 7 || 7);
const lines = [...(only ? [] : [['start_at', _t('開始'), [[_t('今天'), () => plus(0)], [_t('明天'), () => plus(1)], [_t('清除'), () => '']]]]),
  ['due_at', only ? _t('到期（里程碑）') : _t('到期'), [[_t('今天'), () => plus(0)], [_t('明天'), () => plus(1)], [_t('下週一'), monday], [_t('一週後'), () => plus(7)], ...(only ? [] : [[_t('清除'), () => '']])]]];
function chip(k, day) { form[k] = day(); go(); }
const time = k => split(props.r[k])[1];
</script>

<template>
  <div v-for="[k, name, chips] in lines" :key="k" class="tg-pop-date">
    <label><span>{{ name }}</span><DateBox v-model="form[k]" class="input input-sm" :aria-label="name" @done="go" /></label>
    <small v-if="time(k)" class="hint">{{ _t('時間 {0}（要改時間請開啟視窗）', fmt(r[k]).split(' ').pop()) }}</small>
    <div class="kb-date-chips"><button v-for="[text, day] in chips" :key="text" class="chip kb-date-chip" type="button" @click="chip(k, day)">{{ text }}</button></div>
  </div>
  <p v-if="note" class="tg-pop-note" role="alert">{{ note }}</p>
</template>
