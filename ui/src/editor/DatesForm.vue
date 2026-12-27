<script setup>
import { reactive, ref } from 'vue';
import { _t } from '../tt.js';
import { same, split, useEditor } from './card.js';
import DateBox from './DateBox.vue';

const props = defineProps({ row: Object }), { row } = props;
const { kit, shown, saver, commit } = useEditor();
const { now, pad } = kit;
const milestone = !!shown('milestone');                 // only a due date
const d0 = row.draft(), [sd, st] = split(d0.start_at), [dd, dt] = split(d0.due_at);
const form = reactive({ sd, st, dd, dt });
const at = (d, t) => (d ? d + (t ? 'T' + t : '') : null);
const start = () => (milestone ? null : at(form.sd, form.st)), due = () => at(form.dd, form.dt);

const hint = ref('');
function said() {
  const s = start(), d = due(), out = [];
  if (s) out.push(_t('開始：{0}', kit.fmt(s, true)));
  if (d) {
    out.push(_t('到期：{0}{1}', kit.fmt(d, true), d.includes('T') ? '' : _t('（當天結束前）')));
    const m = kit.remindMoment({ due_at: d, remind: shown('remind') });
    out.push(m ? _t('提醒：{0}', kit.fmtMoment(m)) : _t('不提醒'));
  } else out.push(_t('沒有到期日就不會提醒'));
  hint.value = out.join(' · ');
}
said();

function go() {
  if (!row.open.value) return;                          // closed with Esc while a typed date waited
  kit.afterPress(said);                                 // it may need one line more: what is being pressed would move away
  const s = start(), d = due(), body = milestone ? { due_at: d } : { start_at: s, due_at: d };
  if (s && d && s.slice(0, 10) > d.slice(0, 10)) { saver.fail('dates', _t('開始日不能晚於到期日'), { view: body }); return; }
  if (milestone && !d) { saver.fail('dates', _t('里程碑需要到期日'), { view: body }); return; }
  const base = row.base();
  if (!d && (base.repeat || shown('repeat'))) {
    if (!confirm(_t('清除到期日也會取消重複（{0}）。確定嗎？', kit.repeatText(shown('repeat'), shown('repeat_every'), base.due_at)))) {
      [form.dd, form.dt] = split(base.due_at);
      said();
      return;
    }
    body.repeat = null;
  }
  if (Object.keys(body).every(k => same(body[k], base[k]))) { saver.drop('dates'); return; }
  commit('dates', body, { match: row.match(Object.keys(body)), onOk: f => { row.ok(f); if (f.due_at && f.remind != null) kit.askPermission(true); } });
}

const plus = n => { const d = now(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const toMonday = () => (8 - now().getDay()) % 7 || 7;
const lines = [
  ...(milestone ? [] : [{ name: _t('開始'), d: 'sd', t: 'st', day: _t('開始日'), time: _t('開始時間'), tip: _t('時間（選填）'), chips: [[_t('今天'), () => plus(0)], [_t('明天'), () => plus(1)], [_t('清除'), null]] }]),
  { name: milestone ? _t('到期（里程碑）') : _t('到期'), d: 'dd', t: 'dt', day: _t('到期日'), time: _t('到期時間'), tip: _t('時間（選填；不填＝當天結束前）'),
    chips: [[_t('今天'), () => plus(0)], [_t('明天'), () => plus(1)], [_t('下週一'), () => plus(toMonday())], [_t('一週後'), () => plus(7)], [_t('清除'), null]] },
];
function chip(line, day) {
  form[line.d] = day ? day() : '';
  if (!day) form[line.t] = '';
  go();
}
</script>

<template>
  <div v-for="x in lines" :key="x.d" class="kb-ed-dt">
    <span class="kb-ed-dt-l">{{ x.name }}</span>
    <div class="kb-dt">
      <DateBox v-model="form[x.d]" class="input input-sm" :aria-label="x.day" @done="go" />
      <input class="input input-sm kb-time" type="time" :value="form[x.t]" :title="x.tip" :aria-label="x.time" @input="form[x.t] = $event.target.value" @change="go">
    </div>
    <div class="kb-date-chips"><button v-for="[name, day] in x.chips" :key="name" class="chip kb-date-chip" type="button" @click="chip(x, day)">{{ name }}</button></div>
  </div>
  <p class="kb-ed-hint">{{ hint }}</p>
</template>
