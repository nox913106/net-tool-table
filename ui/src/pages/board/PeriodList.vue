<script setup>
/* 時段內的工作: what falls in the period, of the cards the board shows. A row that is not ticked stays out of the report, with everything under it. */
import { computed, nextTick, ref, useId, watch } from 'vue';
import { _t, _tc, Avatar, nameOf, store } from '../../tt.js';
import keepFocus from '../../focus.js';
import Btn from '../../parts/Btn.vue';
import ExportPeriod from './ExportPeriod.vue';

const props = defineProps({ period: Object, who: Boolean, kit: Object });       // who: with the names of people
const { again, clear, exportPeriod, include, includeAll, keyOf, kit: words, openHit, plan, range } = props.period;
const FIRST = 150, INCLUDED = _t('匯出報表時包含這一項（取消勾選＝不匯出它和它下面的項目）'), id = useId();
const folded = ref(store.get('kb-range-list', true) === false), all = ref(false);        // all: not only the first ones
watch(range, r => { if (!r) all.value = false; });
const rows = computed(() => (all.value ? plan.value.list : plan.value.list.slice(0, FIRST)).map(h => {
  const x = h.s || h.t, project = !h.s && props.kit.isProject(h.t), out = plan.value.out.get(keyOf(h));
  return { h, key: keyOf(h), out, project, title: x.title, person: h.s ? h.s.assignee : props.kit.leadOf(h.t), st: props.kit.STATUS[x.status] || props.kit.STATUS.new,
    open: h.s ? _t('開啟任務視窗') : project ? _t('開啟專案頁') : _t('開啟卡片') };
}));
const cards = computed(() => plan.value.list.filter(h => !h.s).length);
const mine = computed(() => [...plan.value.out.values()].some(w => w !== 'sel'));          // left out here, not by what is selected on the board

function fold() {
  folded.value = !folded.value;
  store.set('kb-range-list', !folded.value);
}
function tick(h, on) { include(h, on); again(); }
const toggle = ref(null), both = ref(null);
/** 全部包含 or 全部排除: the button that was pressed may be gone then */
async function every(on) {
  if (on) includeAll(); else plan.value.list.forEach(h => include(h, false));
  again();
  await nextTick();
  if (document.activeElement === document.body) (both.value?.querySelector('button') || toggle.value)?.focus();
}
const list = ref(null);
keepFocus(list);
</script>

<template>
  <section v-if="range" class="kb-rg-panel" :aria-label="_t('時段內的工作')">
    <div class="kb-rg-bar">
      <button ref="toggle" class="kb-rg-toggle" type="button" :aria-expanded="!folded" :aria-controls="id" @click="fold">
        <span class="kb-rg-caret" aria-hidden="true">{{ folded ? '▸' : '▾' }}</span><b>{{ _t('時段內的工作') }}</b><span class="kb-rg-span">{{ words.rangeText(range) }}</span>
      </button>
      <span class="kb-rg-sum">{{ _t('共 {0} 項（卡片 {1}、子任務 {2}）', plan.list.length, cards, plan.list.length - cards) }}</span>
      <span ref="both" class="kb-rg-xs" role="group" :aria-label="_t('匯出報表排除的項目')"><!--
     --><span v-if="plan.out.size" class="kb-rg-xn">{{ _t('已排除 {0} 項', plan.out.size) }}</span><!--
     --><Btn v-if="mine" class="btn-sm" kind="ghost" :title="_t('勾回全部項目（多選中排除的卡片除外）')" @click="every(true)">{{ _t('全部包含') }}</Btn><!--
     --><Btn v-if="plan.out.size < plan.list.length" class="btn-sm" kind="ghost" :title="_t('取消勾選全部項目，再勾回要匯出的')" @click="every(false)">{{ _t('全部排除') }}</Btn><!--
   --></span>
      <span v-if="range.open" class="kb-rg-flag">{{ _t('只看未完成') }}</span>
      <span class="spacer" />
      <span class="kb-rg-acts"><ExportPeriod :period="period" @go="exportPeriod" /><Btn class="btn-sm" kind="ghost" icon="x" @click="clear">{{ _t('清除時段') }}</Btn></span>
    </div>
    <template v-if="!folded">
      <ul v-if="rows.length" :id="id" ref="list" class="kb-rg-list" :class="{ 'no-who': !who }">
        <li v-for="r in rows" :key="r.key" class="kb-rg-li" :class="{ 'is-out': r.out }">
          <label class="kb-rg-inc" :title="r.out && r.out !== 'self' ? words.OUT_NOTE[r.out] : INCLUDED"><input type="checkbox" :data-key="'box ' + r.key" :aria-label="_t('匯出時包含：{0}', r.title)"
                 :checked="!r.out" :disabled="!!r.out && r.out !== 'self'" @change="tick(r.h, $event.target.checked)"></label>
          <button class="kb-rg-row" type="button" :data-key="r.key" :title="r.open" @click="openHit(r.h)">
            <span class="kb-rg-when"><span v-for="g in words.rangeDays(r.h.m)" :key="g.label" class="kb-rg-date"><b>{{ g.label }}</b><span v-for="k in g.ks" :key="k" class="kb-rg-why" :class="'why-' + k">{{ words.RANGE_WHY[k] }}</span></span></span>
            <span class="kb-rg-main">
              <span class="kb-rg-title"><span v-if="r.h.s && r.h.code" class="kb-rg-code">{{ r.h.code }}</span><span v-if="!r.h.s" class="kb-rg-kind" :class="{ 'is-project': r.project }">{{ r.project ? _t('專案') : _tc('rg', '卡片') }}</span><span class="kb-rg-name">{{ r.title }}</span></span>
              <span v-if="r.h.s" class="kb-rg-path">{{ r.h.path.join(' › ') }}</span>
              <span v-if="r.out" class="kb-rg-outnote">{{ words.OUT_NOTE[r.out] }}</span>
            </span>
            <span v-if="who" class="kb-rg-who"><Avatar v-if="r.person" :of="r.person" :size="20" /><span>{{ r.person ? nameOf(r.person) : _t('未指派') }}</span></span>
            <span class="kb-rg-st" :style="{ '--c': r.st.color }"><i /><span>{{ r.st.zh }}</span></span>
          </button>
        </li>
      </ul>
      <p v-else :id="id" class="kb-rg-empty">{{ _t('這段時間沒有符合的工作（也套用看板目前的篩選）') }}</p>
      <Btn v-if="rows.length < plan.list.length" class="btn-sm kb-rg-more" @click="all = true">{{ _t('再顯示 {0} 項', plan.list.length - rows.length) }}</Btn>
    </template>
  </section>
</template>
