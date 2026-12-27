<script setup>
/* 時段搜尋: the quick choices, two dates, only what is not finished; under the button. */
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { _t, toast } from '../../tt.js';
import DateBox from '../../editor/DateBox.vue';
import Btn from '../../parts/Btn.vue';
import ExportPeriod from './ExportPeriod.vue';

const props = defineProps({ period: Object, tool: Object });         // tool: the button with its ✕
const emit = defineEmits(['close']);                                 // close(true): the focus goes back to the button
const { button, clear, exportPeriod, kit, range } = props.period;
const a = ref(range.value?.from || ''), b = ref(range.value?.to || ''), open = ref(range.value ? range.value.open : kit.openPref), note = ref('');
const chosen = range.value?.preset;
const typed = computed(() => !!(a.value || b.value) && (a.value !== (range.value?.from || '') || b.value !== (range.value?.to || '')));
const span = (x, y) => _t('{0}～{1}', kit.rangeDay(x), kit.rangeDay(y));

/** The dates in the boxes are used: when the typing is done, or (final) with 完成 and 匯出報表. An end before the start waits: the other box may be next. */
function commit(final) {
  if (!final && pressing) return undefined;
  note.value = '';
  if (a.value && b.value && b.value < a.value) {
    if (!final) { note.value = _t('「到」早於「從」：請改其中一個日期，或按「完成」對調為 {0}', span(b.value, a.value)); return undefined; }
    [a.value, b.value] = [b.value, a.value];
    toast(_t('結束日早於開始日，已對調為 {0}', span(a.value, b.value)));
  }
  const from = a.value || null, to = b.value || null, r = range.value, same = !!r && r.from === from && r.to === to;
  if (!from && !to) return r ? kit.setRange(null) : undefined;
  if (same && r.open === open.value) return undefined;
  return kit.setRange({ from, to, open: open.value, preset: same ? r.preset : null });
}
function preset(k) {
  kit.setRange({ ...kit.presetRange(k), open: open.value });
  emit('close', true);
}
function unfinished(on) {
  open.value = kit.openPref = on;
  if (range.value) kit.setRange({ ...range.value, open: on });
}
function none() { emit('close', true); clear(); }
function done() { commit(true); emit('close', true); }
async function report() {
  await commit(true);
  emit('close', true);
  exportPeriod();
}

// A button is being pressed: the date box that is left by it uses nothing (the button does). Else the warning above the buttons would come or go,
// and the button would move away from under the mouse before it is let go.
let pressing = false;
function press(e) {
  if (!e.target.closest('button')) return;
  pressing = true;
  addEventListener('mouseup', () => setTimeout(() => { pressing = false; }), { once: true, capture: true });     // after the click
}

// ------------------------------------------------------------------ where it is: under the button, all of it on the screen
const box = ref(null), at = ref({});
function place() {
  const r = button.value.getBoundingClientRect(), w = Math.min(360, innerWidth - 16), h = box.value.offsetHeight, below = r.bottom + 6;
  at.value = { width: `${w}px`, left: `${Math.max(8, Math.min(r.left, innerWidth - w - 8))}px`,
    top: `${below + h > innerHeight - 8 && r.top - h - 6 > 8 ? r.top - h - 6 : Math.max(8, Math.min(below, innerHeight - h - 8))}px` };
}
const size = new ResizeObserver(place);            // the warning came, …
const beside = e => { if (!box.value.contains(e.target) && !props.tool.contains(e.target)) emit('close', false); };
onMounted(() => {
  place();
  size.observe(box.value);
  addEventListener('resize', place);
  document.addEventListener('mousedown', beside, true);
  (box.value.querySelector('.kb-rg-presets [aria-pressed="true"]') || box.value.querySelector('.kb-rg-presets button')).focus();
});
onBeforeUnmount(() => { size.disconnect(); removeEventListener('resize', place); document.removeEventListener('mousedown', beside, true); });
</script>

<template>
  <Teleport to="body">
    <div ref="box" class="kb-rg-pop" role="dialog" :aria-label="_t('時段搜尋')" :style="at" @keydown.esc.prevent.stop="emit('close', true)" @mousedown.capture="press">
      <div class="kb-rg-pop-head"><b>{{ _t('時段搜尋') }}</b><span class="hint">{{ _t('找出日期落在這段時間的卡片與子任務') }}</span></div>
      <div class="kb-rg-presets" role="group" :aria-label="_t('快速選擇')">
        <button v-for="[k, text] in kit.RANGE_PRESETS" :key="k" class="btn btn-sm" type="button" :aria-pressed="chosen === k" @click="preset(k)">{{ text }}</button>
      </div>
      <div class="kb-rg-custom">
        <label class="kb-rg-field"><span>{{ _t('從') }}</span><DateBox v-model="a" class="input input-sm" :aria-label="_t('從（開始日期）')" @done="commit(false)" /></label>
        <span class="kb-rg-dash" aria-hidden="true">～</span>
        <label class="kb-rg-field"><span>{{ _t('到') }}</span><DateBox v-model="b" class="input input-sm" :aria-label="_t('到（結束日期）')" @done="commit(false)" /></label>
      </div>
      <p class="hint kb-rg-hint">{{ _t('任一格可以留空＝不限（例如只填「從」就是這天以後）') }}</p>
      <p class="kb-rg-note" :class="{ 'is-warn': note }" role="status" aria-live="polite">{{ note }}</p>
      <label class="kb-rg-open"><input type="checkbox" :checked="open" @change="unfinished($event.target.checked)"><span>{{ _t('只看未完成') }}</span></label>
      <div class="kb-rg-pop-foot">
        <Btn class="btn-sm" kind="ghost" icon="x" :disabled="!range" @click="none">{{ _t('清除') }}</Btn>
        <span class="spacer" />
        <ExportPeriod :period="period" :typed="typed" @go="report" />
        <Btn class="btn-sm" kind="primary" @click="done">{{ _t('完成') }}</Btn>
      </div>
    </div>
  </Teleport>
</template>
