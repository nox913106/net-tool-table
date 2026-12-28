<script setup>
/* 排程（甘特）: closed, it says what is set. Open, the block itself is that of board-schedule.js, shared with the task window; it is made anew
   when something in it was changed elsewhere, but not while somebody works in it. */
import { computed, onMounted, ref, shallowRef, watch } from 'vue';
import { _t, store } from '../tt.js';
import HelpTip from '../parts/HelpTip.vue';
import Made from '../parts/Made.vue';
import { pick, useEditor } from './card.js';
import FieldError from './FieldError.vue';

const KEYS = ['milestone', 'deps', 'win', 'started_at'], ALL = [...KEYS, 'base_start', 'base_due'];
const ed = useEditor(), { kit, task, t, shown, canEdit, canPlan, saver } = ed;
const open = ref(store.get('kb-sched-open', false) === true), section = ref(null), block = shallowRef(null);
let base = null, late = false;

const summary = computed(() => {
  const st = shown('started_at'), deps = shown('deps') || [];
  return [st ? _t('實際開始 {0}', `${+st.slice(5, 7)}/${+st.slice(8, 10)}`) : _t('還沒開始'), deps.length ? _t('{0} 個前置任務', deps.length) : _t('無前置任務'),
    shown('milestone') ? _t('里程碑') : _t('非里程碑')].join(kit.DOT);
});
const slip = computed(() => {
  if (!t.value.base_due || !shown('due_at')) return null;
  const d = kit.dayNum(shown('due_at')) - kit.dayNum(t.value.base_due);
  return { late: d > 0, text: d > 0 ? _t('基準線延誤 {0} 天', d) : d < 0 ? _t('基準線提前 {0} 天', -d) : _t('基準線準時') };
});

function make() {
  late = false;
  if (!open.value) { block.value = null; return; }
  base = pick(t.value, ALL);
  block.value = kit.scheduleBlock({ key: task.value ? `t:${task.value.id}` : null, editable: canPlan(), started: canEdit(), card: canEdit() ? task.value || null : null,
    item: { ...t.value, ...Object.fromEntries(ALL.map(k => [k, shown(k) ?? null])), deps: shown('deps') || [] },
    onChange: save, onBaseline: () => ed.fresh(kit.find(task.value.id)) }).el;
}
function save(part) {
  const k = Object.keys(part)[0];
  if (k === 'milestone' && part.milestone && !shown('due_at')) { saver.fail('milestone', _t('里程碑需要到期日：先在「期間」設定到期日'), { view: part }); return; }
  if (k === 'milestone' && !part.milestone && ed.failOf('milestone')?.kind === 'local') { saver.drop('milestone'); return; }
  const titles = [...(base.deps || []), ...(t.value.deps || [])];
  ed.commit(k, k === 'win' ? { win: part.win || null } : part, {
    view: k === 'deps' ? { deps: part.deps.map(x => ({ ...x, title: titles.find(y => y.key === x.key)?.title })) } : part,
    match: () => ({ [k]: k === 'deps' ? kit.depsOut(base.deps) : base[k] ?? null }),
    onOk: f => { base = { ...base, ...pick(f, ALL) }; } });
}
const working = () => !!section.value?.contains(document.activeElement);
watch(() => JSON.stringify([ALL.map(k => shown(k) ?? null), shown('due_at'), canEdit(), canPlan(), !!task.value]), () => { if (open.value && working()) late = true; else make(); }, { flush: 'post' });
const left = () => { if (late) kit.afterPress(() => { if (late && !working()) make(); }); };
onMounted(make);

function toggle(e) {
  if (e.target.closest('.help-tip')) return;
  open.value = !open.value;
  store.set('kb-sched-open', open.value);
  make();
}
function escape(e) {
  const bad = KEYS.filter(k => ed.invalid([k]));
  if (!bad.length || e.defaultPrevented) return;
  e.preventDefault(); e.stopPropagation();
  bad.forEach(k => saver.drop(k));
  make();
}
ed.reverts.push([KEYS, make]);
</script>

<template>
  <section ref="section" class="kb-ed-sched kb-ed-errable" :class="{ 'is-invalid': ed.invalid(KEYS) }" @keydown.esc="escape" @focusout="left">
    <button class="kb-ed-sched-toggle" type="button" :aria-expanded="open" @click="toggle">
      <span class="kb-ed-chev" aria-hidden="true">{{ open ? '▾' : '▸' }}</span><span class="kb-ed-sched-name">{{ _t('排程（甘特）') }}</span><HelpTip :text="kit.TIPS.sched" /><span v-if="slip" class="kb-ed-slip" :class="{ 'is-late': slip.late }">{{ slip.text }}</span>
    </button>
    <div v-if="open" class="kb-ed-sched-body"><Made v-if="block" :el="block" /></div>
    <div v-else class="kb-ed-sched-sum">{{ summary }}</div>
    <FieldError :keys="KEYS" drop />
  </section>
</template>
