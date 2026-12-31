<script setup>
/* 子任務 (the right column of 內容): figures, filters, and the tree with one row open. */
import { computed, onMounted, onBeforeUnmount, ref } from 'vue';
import { _t, dragGhost, lang, popupOpen, store } from '../tt.js';
import { useEditor } from './card.js';
import RowEditor from './RowEditor.vue';
import { rest } from './threads.js';
import TreeRow from './TreeRow.vue';

const ed = useEditor(), { kit } = ed, th = ed.threads.value;
const { CLOSED, STATUS } = kit;
const { tree, filter, foldClosed, opened, expanded, openId, adding, drafts, kidsOf, byId, upward, nameOf } = th;
const column = ref(null);
onMounted(() => { th.column = column.value; });
onBeforeUnmount(() => { th.column = null; });

const items = computed(() => tree.value.items);
const mains = computed(() => { void items.value; return kidsOf(null).filter(c => c.task.status !== 'canceled'); });
const live = computed(() => items.value.filter(c => c.task.status !== 'canceled'));
const done = computed(() => live.value.filter(c => c.task.status === 'complete').length);
const isLate = c => kit.timing({ status: c.task.status, due_at: c.task.due_at }).due === 'overdue';
/** the overdue items counted (one that is late only because a lower one is late is not counted again), the oldest first */
const late = computed(() => {
  const all = items.value.filter(isLate), ids = new Set(all.map(c => c.id));
  const lateBelow = id => kidsOf(id).some(k => ids.has(k.id) || lateBelow(k.id));
  return all.filter(c => !lateBelow(c.id)).sort((a, b) => (a.task.due_at < b.task.due_at ? -1 : 1));
});

// ---- the figures
const sum = f => items.value.reduce((n, c) => n + (c.task[f] || 0), 0);
const days = (a, b) => kit.dayDiff(a, b), dayOf = v => kit.parse(v).date;
const oldest = computed(() => (late.value.length ? _t('最久 {0} 天（{1}）', days(kit.now(), dayOf(late.value[0].task.due_at)), nameOf(late.value[0])) : _t('沒有逾期')));
const span = computed(() => {
  const of = f => items.value.map(c => c.task[f]).filter(Boolean).sort(), a = of('start_at')[0], b = of('due_at').at(-1);
  const left = b ? days(dayOf(b), kit.now()) : null;
  return { text: a || b ? `${a ? kit.fmt(a) : '—'} → ${b ? kit.fmt(b) : '—'}` : '—',
    left: left == null ? _t('未設定') : left > 0 ? _t('還有 {0} 天', left) : left === 0 ? _t('今天到期') : _t('已過 {0} 天', -left) };
});
const segments = computed(() => ['complete', 'ongoing', 'pending', 'onhold', 'new', 'planning', 'canceled']
  .map(k => ({ s: STATUS[k], n: items.value.filter(c => (c.task.status || 'new') === k).length })).filter(x => x.n));
const said = computed(() => segments.value.map(x => `${kit.stName(x.s)} ${x.n}`).join(kit.SEP));
const canceled = computed(() => items.value.length - live.value.length);

// ---- the filters
const isMine = c => !!c.task.assignee?.username && c.task.assignee.username.toLowerCase() === (kit.meInfo.user?.username || '').toLowerCase();
const filters = computed(() => [['all', _t('全部'), () => true], ['open', _t('未完成'), c => !CLOSED.has(c.task.status)], ['late', _t('逾期'), isLate],
  ...(kit.meInfo.people ? [['mine', _t('我負責'), isMine]] : [])].map(([key, name, test]) => ({ key, name, test, n: key === 'late' ? late.value.length : items.value.filter(test).length })));

// ---- the rows
const folds = (c, depth) => filter.value === 'all' && foldClosed.value && depth === 0 && CLOSED.has(c.task.status) && !opened.has(c.id);
const rows = computed(() => {
  const out = [], test = filter.value === 'all' ? null : filters.value.find(f => f.key === filter.value)?.test;
  const show = test ? new Set(items.value.filter(test).flatMap(c => upward(c).map(x => x.id))) : null;       // with those above them
  const walk = (pid, depth) => kidsOf(pid).forEach(c => {
    if (show && !show.has(c.id)) return;
    const has = kidsOf(c.id).length > 0, folded = folds(c, depth), exp = has && !folded && (show ? true : expanded.has(c.id));
    out.push({ c, depth, has, folded, exp });
    if (exp) walk(c.id, depth + 1);
  });
  walk(null, 0);
  return out;
});
const parents = computed(() => items.value.filter(c => kidsOf(c.id).length));
const allOpen = computed(() => parents.value.every(c => expanded.has(c.id) && !folds(c, c.task_parent_id ? 1 : 0)));
function openAll() {
  if (allOpen.value) { expanded.clear(); opened.clear(); }
  else { parents.value.forEach(c => expanded.add(c.id)); kidsOf(null).forEach(c => opened.add(c.id)); }
}
function fold(e) { foldClosed.value = e.target.checked; opened.clear(); store.set('kb-fold-closed', foldClosed.value); }
function chevron({ c, folded }) {
  if (folded) { opened.add(c.id); expanded.add(c.id); }
  else if (filter.value === 'all') { if (expanded.has(c.id)) expanded.delete(c.id); else expanded.add(c.id); }
}
function toggle(c) {
  openId.value = openId.value === c.id ? null : c.id;
  th.renaming.value = null;
  th.focusOn(`title:${c.id}`);
}

// ---- ＋ 新增子任務: the box stays for the next one
function add() { adding.value = !adding.value; th.focusOn(adding.value ? 'newtop' : 'addtop'); }
let sending = false;
async function newKey(e) {
  if (kit.ime(e)) return;
  if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); drafts.delete('newtop'); adding.value = false; th.focusOn('addtop'); return; }
  const v = e.target.value.trim();
  if (e.key !== 'Enter' || !v) return;
  e.preventDefault(); e.stopPropagation();
  if (sending) return;
  sending = true;
  if (await th.add(v)) drafts.set('newtop', rest(drafts.get('newtop') || '', v));
  sending = false;
}

// ---- the order: Alt+↑ / Alt+↓, or dragged among the items at the same place
function move(c, d) {
  const pid = c.task_parent_id || null;
  if (!th.canOrder(pid)) return;
  const ids = kidsOf(pid).map(x => x.id), i = ids.indexOf(c.id), j = i + d;
  if (i < 0 || j < 0 || j >= ids.length) return;
  [ids[i], ids[j]] = [ids[j], ids[i]];
  th.order(ids, pid, c.id);
}
const held = ref(null), over = ref(null);               // { id, pid }; { id, after }
const act = {
  chevron, toggle, move,
  take(e, c) {
    if (e.target !== e.currentTarget) return;
    e.dataTransfer.effectAllowed = 'move';
    dragGhost(e, c.task.title, _t('拖到要放的位置'), (STATUS[th.view(c, 'status')] || STATUS.new).color);
    e.dataTransfer.setData('application/x-tool-table-subtask', String(c.id));
    th.hold();
    requestAnimationFrame(() => { held.value = { id: c.id, pid: c.task_parent_id || null }; });     // the browser has its picture of the row by then
  },
  end() { held.value = over.value = null; th.release(); },
  over(e, c) {
    if (!held.value || held.value.id === c.id || held.value.pid !== (c.task_parent_id || null)) return;
    e.preventDefault(); e.stopPropagation();
    const r = e.currentTarget.getBoundingClientRect(), after = e.clientY > r.top + r.height / 2;
    if (over.value?.id !== c.id || over.value.after !== after) over.value = { id: c.id, after };
  },
  drop(e, c) {
    if (!held.value || held.value.id === c.id || held.value.pid !== (c.task_parent_id || null)) return;
    e.preventDefault(); e.stopPropagation();
    const { id, pid } = held.value, after = over.value?.id === c.id && over.value.after;
    const ids = kidsOf(pid).map(x => x.id).filter(x => x !== id);
    ids.splice(ids.indexOf(c.id) + (after ? 1 : 0), 0, id);
    act.end();
    th.order(ids, pid, id);
  },
};

/** Esc in the open row, when no box in it took it: the row closes first, then the dialog */
function escape(e) {
  if (kit.ime(e) || e.defaultPrevented || openId.value == null || popupOpen(e.key) || !e.target.closest('.kb-ed-tedit, .kb-ed-trow.is-open')) return;
  e.preventDefault(); e.stopPropagation();
  th.closeRow();
}
const isOpen = c => openId.value === c.id && !!byId(c.id);
</script>

<template>
  <div ref="column" class="kb-ed-subs" @keydown.esc="escape">
    <template v-if="th.loaded.value">
      <div class="kb-ed-subhead">
        <h2 class="kb-ed-subh">{{ _t('子任務') }}</h2>
        <span v-if="items.length" class="kb-ed-subn">{{ _t('{0} 主項・{1} 項', mains.length, live.length) }}</span>
        <span class="spacer" />
        <button v-if="parents.length" class="btn btn-sm kb-ed-sbtn" type="button" data-k="expand" @click="openAll">{{ allOpen ? _t('全部收合') : _t('全部展開') }}</button>
        <button v-if="th.canAddTop()" class="btn btn-sm btn-primary kb-ed-addsub" type="button" data-k="addtop" :aria-expanded="adding" @click="add">{{ _t('＋ 新增子任務') }}</button>
      </div>
      <input v-if="adding && th.canAddTop()" class="input input-sm kb-ed-newsub" maxlength="200" data-k="newtop" :placeholder="_t('新增子任務名稱，按 Enter（Esc 取消）')" :aria-label="_t('新增子任務')"
        :value="drafts.get('newtop') || ''" @input="drafts.set('newtop', $event.target.value)" @keydown="newKey">

      <template v-if="items.length">
        <div class="kb-ed-tiles">
          <div class="kb-ed-tile"><div class="kb-ed-tile-l">{{ _t('完成') }}</div>
            <div class="kb-ed-tile-v"><span>{{ done }}</span><small> / {{ live.length }}{{ kit.DOT }}{{ live.length ? Math.round(done / live.length * 100) : 0 }}%</small></div>
            <div class="kb-ed-tile-s">{{ _t('主項 {0} / {1}', mains.filter(c => c.task.status === 'complete').length, mains.length) }}</div></div>
          <button class="kb-ed-tile is-btn" :class="{ 'is-late': late.length }" type="button" data-k="tile-late" :aria-pressed="filter === 'late'" :title="filter === 'late' ? _t('顯示全部子任務') : _t('只看逾期的子任務')" @click="filter = filter === 'late' ? 'all' : 'late'">
            <div class="kb-ed-tile-l">{{ _t('逾期') }}</div><div class="kb-ed-tile-v">{{ _t('{0} 項', late.length) }}</div><div class="kb-ed-tile-s">{{ oldest }}</div></button>
          <div class="kb-ed-tile"><div class="kb-ed-tile-l">{{ _t('工時') }}</div>
            <div class="kb-ed-tile-v"><span>{{ kit.fmtMin(sum('spent_minutes')) }}</span><small v-if="sum('estimate_minutes')"> / {{ kit.fmtMin(sum('estimate_minutes')) }}</small></div>
            <div class="kb-ed-tile-s">{{ _t('含所有下層') }}</div></div>
          <div class="kb-ed-tile"><div class="kb-ed-tile-l">{{ _t('期間') }}</div><div class="kb-ed-tile-v is-dates">{{ span.text }}</div><div class="kb-ed-tile-s">{{ span.left }}</div></div>
        </div>
        <div class="kb-ed-stbar">
          <div class="kb-ed-stbar-bar" role="img" :aria-label="said" :title="said">
            <span v-for="x in segments" :key="x.s.key" class="kb-ed-stbar-seg" :class="{ 'is-canceled': x.s.key === 'canceled' }" :style="{ flex: String(x.n), '--c': x.s.color }" :title="`${kit.stName(x.s)} ${x.n}`" />
          </div>
          <span v-if="canceled" class="kb-ed-stbar-n">{{ _t('{0} 項取消', canceled) }}</span>
        </div>
        <div class="kb-ed-filters" role="group" :aria-label="_t('篩選子任務')">
          <button v-for="f in filters" :key="f.key" class="kb-ed-fchip" :class="{ 'is-late': f.key === 'late' }" type="button" :data-k="'f-' + f.key" :aria-pressed="filter === f.key" @click="filter = f.key"><span>{{ f.name }}</span><span class="kb-ed-fchip-n">{{ f.n }}</span></button>
          <span class="spacer" />
          <label class="kb-ed-fold" :title="_t('完成或取消的主項只顯示一行，下層收起來（點 ▸ 單獨展開）')"><input type="checkbox" data-k="fold" :checked="foldClosed" @change="fold"><span>{{ _t('已完成的主項收合') }}</span></label>
        </div>
      </template>

      <div class="kb-ed-tree">
        <template v-for="x in rows" :key="x.c.id">
          <TreeRow :x="x" :act="act" :held="held?.id === x.c.id" :drop="over?.id === x.c.id ? (over.after ? 'after' : 'before') : null" />
          <RowEditor v-if="isOpen(x.c)" :c="x.c" :depth="x.depth" />
        </template>
        <p v-if="!rows.length" class="kb-ed-tempty">{{ items.length ? _t('沒有符合篩選的子任務') : th.canAddTop() ? _t('還沒有子任務：按「＋ 新增子任務」，或在「留言」分頁把留言設為子任務') : _t('沒有子任務') }}</p>
      </div>
      <p v-if="items.length" class="kb-ed-hint">{{ _t('點一列展開編輯，點 ▸ 只展開下層。逾期那一格可以直接篩選。') + (th.canOrder(null) ? (lang === 'en' ? ' ' : '') + _t('拖曳或 Alt+↑/↓ 調整順序。') : '') }}</p>
    </template>
    <p v-else class="kb-ed-muted">{{ th.error.value || _t('載入中…') }}</p>
  </div>
</template>
