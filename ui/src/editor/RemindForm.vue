<script setup>
import { computed, reactive } from 'vue';
import { _t } from '../tt.js';
import HelpTip from '../parts/HelpTip.vue';
import { useEditor } from './card.js';

const props = defineProps({ row: Object }), { row } = props;
const { kit, shown, saver, commit } = useEditor();
const { REMINDS, REPEATS, UNIT, WEEK } = kit;
const d = row.draft(), due = computed(() => shown('due_at'));
const first = (d.repeat || '').split(':')[0];
const form = reactive({ remind: d.remind == null ? '' : String(d.remind), rule: first, every: String(d.repeat_every || 1),
  days: first === 'weekly' && d.repeat.includes(':') ? d.repeat.split(':')[1].split(',').map(Number) : [] });
const dueDay = () => new Date(due.value.slice(0, 10) + 'T00:00').getDay() || 7;
const oneDay = () => { if (form.rule === 'weekly' && !form.days.length && due.value) form.days = [dueDay()]; };      // every week on some day at least
oneDay();

const remindHint = computed(() => {
  const m = due.value ? kit.remindMoment({ due_at: due.value, remind: form.remind === '' ? null : Number(form.remind) }) : null;
  return !due.value ? _t('沒有到期日就不會提醒：先在「期間」設定到期日') : m ? _t('提醒：{0}', kit.fmtMoment(m)) : _t('不提醒');
});
function setRemind(e) {
  form.remind = e.target.value;
  commit('remind', { remind: form.remind === '' ? null : Number(form.remind) }, { match: row.match(['remind']),
    onOk: f => { row.ok(f); if (f.due_at && f.remind != null) kit.askPermission(true); } });
}

const rule = computed(() => (!form.rule ? null : form.rule === 'weekly' ? (form.days.length ? `weekly:${form.days.join(',')}` : 'weekly') : form.rule));
const repeatHint = computed(() => {
  if (!due.value) return rule.value ? _t('⚠ 重複需要到期日：下一次依到期日推算') : _t('⚠ 重複需要到期日：先在「期間」設定到期日');
  if (!rule.value) return '';
  const n = Math.max(1, Number(form.every) || 1), r = rule.value === 'monthly' ? `monthly:${Number(due.value.slice(8, 10))}` : rule.value;
  return _t('{0}。到期時會問你是否結案；結案後下一張（{1}）會自動排進「週期工作」。', kit.repeatText(r, n, due.value), kit.fmt(kit.nextDue(due.value, r, n), true));
});
function send() {
  const n = Math.min(365, Math.max(1, Number(form.every) || 1)), body = { repeat: rule.value, repeat_every: n };
  if (rule.value && !due.value) saver.fail('repeat', _t('重複的卡片需要設定到期日'), { view: body });
  else commit('repeat', body, { match: row.match(['repeat', 'repeat_every']), onOk: row.ok });
}
function setRule(e) {
  form.rule = e.target.value;
  if (form.rule !== 'weekly') form.days = [];
  oneDay();
  send();
}
function setDay(n) {
  form.days = form.days.includes(n) ? form.days.filter(x => x !== n) : [...form.days, n].sort((a, b) => a - b);
  oneDay();
  send();
}
</script>

<template>
  <div class="kb-ed-sub">
    <select class="select input-sm" :disabled="!due" :aria-label="_t('提醒')" :value="form.remind" @change="setRemind"><option v-for="[v, name] in REMINDS" :key="v" :value="v">{{ name }}</option></select>
    <span class="kb-ed-hint">{{ remindHint }}</span>
  </div>
  <div class="kb-ed-sub">
    <span class="kb-ed-sub-l"><span>{{ _t('重複') }}</span><HelpTip :text="kit.TIPS.repeat" /></span>
    <div class="kb-repeat">
      <select class="select input-sm" :disabled="!due && !first" :aria-label="_t('重複')" :value="form.rule" @change="setRule"><option v-for="[v, name] in REPEATS" :key="v" :value="v">{{ name }}</option></select>
      <label class="kb-every-box" :hidden="!form.rule || form.rule === 'weekdays'"><span>{{ _t('每') }}</span><input class="input input-sm kb-every" type="number" min="1" max="365" :aria-label="_t('每幾個單位重複一次')" :value="form.every" @input="form.every = $event.target.value" @change="send"><span class="kb-every-unit">{{ UNIT[form.rule] || '' }}</span></label>
    </div>
    <div class="kb-weekdays" role="group" :aria-label="_t('星期')" :hidden="form.rule !== 'weekly'"><button v-for="n in 7" :key="n" type="button" class="kb-wd" :data-d="n" :aria-pressed="form.days.includes(n)" @click="setDay(n)">{{ WEEK[n % 7] }}</button></div>
    <p class="kb-repeat-hint">{{ repeatHint }}</p>
  </div>
</template>
