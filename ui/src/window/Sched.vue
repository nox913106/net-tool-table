<script setup>
/* 排程（甘特）of the item. The block itself is that of board-schedule.js; it is made anew when something in it was changed elsewhere, but not while somebody works in it. */
import { computed, ref, shallowRef, watch } from 'vue';
import Made from '../parts/Made.vue';
import { _t, store, toast } from '../tt.js';
import { useNav } from './nav.js';
import SideBox from './SideBox.vue';

const KEYS = ['milestone', 'deps', 'win', 'started_at', 'start_at', 'due_at', 'base_start', 'base_due'];
const props = defineProps({ c: Object });
const nav = useNav(), { kit, t, schedOpen: open } = nav;
const view = f => nav.view(props.c, f), can = computed(() => !!props.c.task.can_plan && !nav.hist());
const box = ref(null), block = shallowRef(null);
let late = false;

const state = computed(() => {
  const st = nav.statusOf(props.c), due = view('due_at'), base = props.c.task.base_due;
  if (st === 'complete') return [_t('已完成'), 'is-ok'];
  if (st === 'canceled' || !due) return ['', ''];
  if (nav.lateOf(props.c)) return [_t('延誤 {0} 天', Math.max(1, kit.dayDiff(kit.now(), kit.parse(due).date))), 'is-late'];
  const slip = base ? kit.dayNum(due) - kit.dayNum(base) : 0;
  return slip > 0 ? [_t('延誤 {0} 天', slip), 'is-late'] : [_t('準時'), 'is-ok'];
});

function make() {
  late = false;
  block.value = open.value ? kit.scheduleBlock({ key: `s:${props.c.id}`, editable: can.value, started: !!props.c.task.can_edit, sub: can.value && t.value.can_edit !== false, onDep: nav.goDep,
    item: { ...props.c.task, ...Object.fromEntries(KEYS.map(k => [k, view(k)])), milestone: !!view('milestone'), deps: view('deps') || [] }, onChange: save }).el : null;
}
/** all: the predecessors with their names, to be shown until the answer comes */
function save(part, all) {
  if (part.milestone && !view('due_at')) { toast(_t('里程碑需要到期日'), true); make(); return; }          // make(): not ticked again
  nav.put(props.c, part, part.deps ? { deps: all.deps } : part);
}
const working = () => !!box.value?.$el.contains(document.activeElement) && nav.isField(document.activeElement);
watch(() => JSON.stringify([open.value, KEYS.map(view), can.value, t.value.can_edit]), () => { if (block.value && open.value && working()) late = true; else make(); }, { immediate: true });
const left = () => { if (late) kit.afterPress(() => { if (late && !working()) make(); }); };
watch(open, v => store.set('kb-nav-sched-open', v));
</script>

<template>
  <SideBox id="kb-nav-sched" ref="box" v-model:open="open" :name="_t('排程（甘特）')" :state="state[0]" :look="state[1]" :tip="kit.TIPS.sched" @focusout="left"><Made v-if="block" :el="block" /></SideBox>
</template>
