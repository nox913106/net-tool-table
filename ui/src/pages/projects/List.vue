<script setup>
/* The projects, one line each, in the order of the managers. */
import { computed, onBeforeUpdate, onUpdated, ref } from 'vue';
import { _t, api, Icon, nameOf, toast } from '../../tt.js';
import Line from './Line.vue';
import Suspects from './Suspects.vue';

const props = defineProps({ a: Object, cards: Array, today: Number, chosen: Set, board: Object, kit: Object, read: Function });
const { day, md, st, openBaseline } = props.kit;
const HEAD = [_t('排序'), _t('專案'), _t('狀態'), _t('完成'), _t('排程'), _t('下個里程碑'), _t('問題'), _t('時程')];

const shown = p => !props.chosen || props.chosen.has(p.id);
const rows = computed(() => props.a.projects.filter(shown).map(p => {
  const card = props.cards.find(c => c.id === p.id);
  return { p, card, owner: card?.owner && nameOf(card.owner), base: card && card.can_edit !== false,
    flags: Object.entries(p.problems).filter(([, n]) => n).map(([k, n]) => [k, `${props.board.PROBLEM_ZH[k]} ${n}`]),
    slip: p.slip == null ? '—' : p.slip > 0 ? _t('落後 {0} 天', p.slip) : p.slip < 0 ? _t('提前 {0} 天', -p.slip) : _t('準時') };
}));
/** The days the lines of all of them run over. */
const span = computed(() => {
  const T = props.today, ps = rows.value.map(r => r.p);
  return [Math.min(T - 14, ...ps.map(p => day(p.start) ?? T)), Math.max(T + 60, ...ps.map(p => day(p.end) ?? day(p.due) ?? T))];
});
const open = p => { location.hash = `#/project/${p.id}`; };

// ------------------------------------------------------------------ ▲▼
let order = null, sending = Promise.resolve(), last = 0, moved = false;    // order: asked for, not on the page yet
function move(p, d) {
  const all = order || props.a.projects.map(x => x.id), some = all.filter(id => shown({ id }));
  const other = some[some.indexOf(p.id) + d];      // the neighbour among the shown ones
  if (other === undefined) return;
  const my = ++last, ids = order = all.map(id => id === p.id ? other : id === other ? p.id : id);
  sending = sending.then(async () => {             // one after the other, so that the last one is what is kept and shown
    try {
      await api('/api/tasks/projects/order', { method: 'POST', body: { ids } });
      moved = true;
    } catch (e) { toast(e.message, true); }
    if (moved && my === last) await props.board.projectAnalysis(true).catch(() => {});
    if (moved && my === last) await props.read();
    if (my !== last) return;                       // pressed again meanwhile: that one goes on
    order = null;
    moved = false;
  });
}
// A line that changes its place would lose the focus; and ▲ is off when it is the first one: ▼ then.
const table = ref(null);
let held = null;
onBeforeUpdate(() => { const x = document.activeElement; held = table.value?.contains(x) ? x : null; });
onUpdated(() => {
  if (!held?.isConnected || (document.activeElement === held && !held.disabled)) return;
  (held.disabled ? held.parentNode.querySelector('button:enabled') : held)?.focus({ preventScroll: true });
});
</script>

<template>
  <p v-if="a.can_rank" class="hint">{{ _t('用 ▲▼ 調整專案的先後：雷達、警示清單與這張表都照這個順序。') }}</p>
  <div v-if="rows.length" ref="table" class="pj-tw">
    <table class="pj-table">
      <thead><tr><th v-for="h in HEAD" :key="h">{{ h }}</th></tr></thead>
      <tbody>
        <tr v-for="({ p, card, owner, base, flags, slip }, i) in rows" :key="p.id" class="pj-row" :class="{ ok: !p.problem_items }" tabindex="0" @click="open(p)" @keydown.enter.self="open(p)">
          <td class="n">
            <template v-if="a.can_rank">
              <button class="pj-mv" type="button" :aria-label="_t('往前')" :disabled="!i" @click.stop="move(p, -1)">▲</button>
              <button class="pj-mv" type="button" :aria-label="_t('往後')" :disabled="i === rows.length - 1" @click.stop="move(p, 1)">▼</button>
            </template>
            <span>{{ ` #${p.rank ?? '—'}` }}</span>
          </td>
          <td><b>{{ p.title }}</b><div v-if="owner" class="hint">{{ owner }}</div></td>
          <td><span class="pj-st" :style="{ '--c': st(p.status).color }">{{ st(p.status).zh }}</span></td>
          <td class="n"><span class="pj-bar"><i :style="{ width: p.pct + '%' }" /></span>{{ ` ${p.pct}%` }}</td>
          <td class="n pj-slip" :style="{ color: p.slip > 0 ? 'var(--danger)' : 'inherit' }">
            <span>{{ slip }}</span>
            <button v-if="base" class="pj-base-btn" type="button" :aria-label="_t('調整基準線')" :title="p.base_due || p.base_start ? _t('調整基準線（原定 {0}）', md(p.base_due || p.base_start)) : _t('設定基準線')" @click.stop="openBaseline(card, () => read())"><Icon name="flag" /></button>
          </td>
          <td><template v-if="p.next"><span>{{ `◆ ${p.next.title} ` }}</span><span class="hint">{{ md(p.next.due) }}</span></template><template v-else>—</template></td>
          <td>
            <span v-if="flags.length" class="pj-flags"><span v-for="[k, text] in flags" :key="k" class="pj-flag" :class="k">{{ text }}</span></span>
            <span v-else class="hint">{{ _t('正常') }}</span>
          </td>
          <td class="pj-tl"><Line :p="p" :span="span" :today="today" :day="day" /></td>
        </tr>
      </tbody>
    </table>
  </div>
  <p v-else class="hint">{{ _t('還沒有專案。按「新增專案」，或把下方看起來像專案的卡片轉為專案。') }}</p>
  <Suspects :board="board" :cards="cards" :read="read" />
</template>
