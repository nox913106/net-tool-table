<script setup>
/* People × weeks: the estimated hours that are due, over every project and everyday card. */
import { computed, ref } from 'vue';
import { _t } from '../../tt.js';

const props = defineProps({ a: Object, cards: Array, kit: Object });
const head = computed(() => [0, 1, 2, 3, 4, 5].map(k => {
  const d = props.kit.md(new Date(Date.parse(props.a.week0) + k * 7 * 864e5).toISOString());
  return k ? _t('{0} 週', d) : _t('本週 {0} 週', d);
}));
const level = h => h === 0 ? 0 : h <= props.a.load_hours * .6 ? 1 : h <= props.a.load_hours ? 2 : 3;

const at = ref(null);                              // [person, week] that was chosen
const row = computed(() => props.a.load.find(r => r.user === at.value?.[0]) || props.a.load.find(r => r.over) || props.a.load[0]);
const wk = computed(() => at.value && row.value.user === at.value[0] ? at.value[1] : 0);
const week = computed(() => row.value?.weeks[wk.value]);
const title = computed(() => _t('{0} · {1}：{2} 小時 / 上限 {3}', row.value.name, wk.value ? _t('第 {0} 週', wk.value + 1) : _t('本週'), week.value.hours, props.a.load_hours)
  + (week.value.no_estimate ? _t('（{0} 項未填預估，各以 {1} 小時計）', week.value.no_estimate, props.a.default_hours) : ''));
/** What the week is made of: by project, the most hours first. */
const parts = computed(() => {
  const by = new Map(), sum = l => l.reduce((n, i) => n + i.hours, 0);
  week.value.items.forEach(i => by.set(i.project || 0, [...by.get(i.project || 0) || [], i]));
  return [...by].map(([id, list]) => ({ id, name: id ? props.cards.find(c => c.id === id)?.title || '' : _t('一般'), hours: sum(list),
    text: _t('{0}h：{1}', sum(list), list.map(i => `${i.title}${i.estimated ? '' : _t('（未填）')}`).join(_t('、'))) })).sort((x, y) => y.hours - x.hours);
});
</script>

<template>
  <p class="hint">{{ _t('每格是當週到期的未完成項目預估工時合計（跨所有專案與一般卡），上限 {0} 小時；括號是未填預估的項目數（以 {1} 小時計）。點格子看是哪些專案疊在一起。上限在後台「設定 → 待辦看板」調整。', a.load_hours, a.default_hours) }}</p>
  <div v-if="a.load.length" class="pj-tw">
    <table class="pj-table pj-heat">
      <thead><tr><th>{{ _t('人員') }}</th><th v-for="h in head" :key="h">{{ h }}</th></tr></thead>
      <tbody>
        <tr v-for="r in a.load" :key="r.user">
          <td>{{ r.name }}<span v-if="r.over" class="pj-flag overload">{{ _t('超載') }}</span></td>
          <td v-for="(w, k) in r.weeks.slice(0, 6)" :key="k" :class="['h', 'l' + level(w.hours), { sel: r === row && k === wk }]" tabindex="0" :title="_t('{0} 項{1}', w.count, w.no_estimate ? _t('，{0} 項未填預估', w.no_estimate) : '')" @click="at = [r.user, k]" @keydown.enter="at = [r.user, k]"><b>{{ w.hours }}h</b><small v-if="w.no_estimate">{{ ` (${w.no_estimate}?)` }}</small></td>
        </tr>
      </tbody>
    </table>
  </div>
  <p v-else class="hint">{{ _t('這段期間沒有指派給人的到期項目。') }}</p>
  <div class="pj-load-detail">
    <template v-if="row">
      <h3>{{ title }}</h3>
      <div v-for="x in parts" :key="x.id" class="pj-load-row"><span class="pj-kind" :class="x.id ? 'proj' : 'ops'">{{ x.name }}</span><span>{{ x.text }}</span></div>
    </template>
  </div>
</template>
