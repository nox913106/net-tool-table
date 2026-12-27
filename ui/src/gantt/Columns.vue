<script setup>
/* 欄位: which columns the table of the Gantt has, and (dragging ⋮⋮) in which order; the table widens to hold them. */
import { computed, nextTick, onBeforeUnmount, ref } from 'vue';
import { _t } from '../tt.js';
import Btn from '../parts/Btn.vue';

const props = defineProps({ g: Object, turn: Number });       // turn: something changed in it
const btn = ref(null), pop = ref(null), on = ref(false), at = ref({}), held = ref(null);      // held: the column in the hand
const rows = computed(() => { void props.turn; const c = props.g.columns; return c.order.map(k => ({ k, name: k === 'name' ? _t('名稱（固定）') : c.label(k), on: k === 'name' || c.chosen.has(k) })); });
const chosen = keys => props.g.columns.set({ chosen: new Set(keys) });
const tick = (k, yes) => chosen(yes ? [...props.g.columns.chosen, k] : [...props.g.columns.chosen].filter(x => x !== k));
const all = () => chosen(props.g.columns.order.filter(k => k !== 'name'));
const reset = () => { const { first } = props.g.columns; props.g.columns.set({ chosen: new Set(first.chosen), order: [...first.order] }); };

function outside(e) { if (!pop.value?.contains(e.target) && !btn.value.$el.contains(e.target)) shut(); }
function shut() { on.value = false; document.removeEventListener('mousedown', outside); }
async function open() {
  if (!on.value) document.addEventListener('mousedown', outside);
  on.value = true;
  await nextTick();
  if (!pop.value) return;
  const r = btn.value.$el.getBoundingClientRect(), { offsetWidth: w, offsetHeight: h } = pop.value;
  at.value = { top: `${Math.min(r.bottom + 6, innerHeight - h - 8)}px`, left: `${Math.max(8, Math.min(r.right - w, innerWidth - w - 8))}px` };
}
onBeforeUnmount(shut);

function lift(k, e) { held.value = k; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', k); }
function over(k, e) {
  if (!held.value || held.value === k) return;
  e.preventDefault();
  const b = e.currentTarget.getBoundingClientRect(), was = props.g.columns.order, order = was.filter(x => x !== held.value);
  order.splice(order.indexOf(k) + (e.clientY > b.top + b.height / 2 ? 1 : 0), 0, held.value);
  if (order.join() !== was.join()) props.g.columns.set({ order });
}
</script>

<template>
  <Btn ref="btn" class="btn-sm" icon="list" :title="_t('選擇表格要顯示的欄位')" @click="open">{{ _t('欄位') }}</Btn>
  <Teleport to="body">
    <div v-if="on" ref="pop" class="gantt-colmenu" role="dialog" :aria-label="_t('表格欄位')" :style="at">
      <div class="gcm-head">{{ _t('表格欄位（拖曳 ⋮⋮ 調整順序）') }}</div>
      <div class="gcm-list">
        <label v-for="c in rows" :key="c.k" class="gcm-row" :class="{ 'is-fixed': c.k === 'name', 'is-drag': held === c.k }" draggable="true" @dragstart="lift(c.k, $event)" @dragend="held = null" @dragover="over(c.k, $event)">
          <span class="gcm-grip" aria-hidden="true">⋮⋮</span><input type="checkbox" :checked="c.on" :disabled="c.k === 'name'" @change="tick(c.k, $event.target.checked)"><span>{{ c.name }}</span>
        </label>
      </div>
      <div class="gcm-foot"><Btn class="btn-sm" kind="ghost" @click="all">{{ _t('全選') }}</Btn><Btn class="btn-sm" kind="ghost" @click="reset">{{ _t('恢復預設') }}</Btn></div>
      <p class="hint">{{ _t('表格太窄時，次要的欄位會先收起來；拖曳表格與時間軸之間的分隔線可以加寬。') }}</p>
    </div>
  </Teleport>
</template>
