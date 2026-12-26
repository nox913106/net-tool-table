<script setup>
/* 我的工作 (#/mine): everything assigned to me, whatever card or project it is in and on whatever level, by due date.
   The list is made in projects.js (`kit.myItems`): the number at the side and the page of one project use it as well. */
import { computed, onBeforeUnmount, onBeforeUpdate, onMounted, onUpdated, ref, shallowRef } from 'vue';
import { _t } from '../tt.js';
import PageHead from '../parts/PageHead.vue';

const props = defineProps({ board: Object, kit: Object });
const { day, md, st, todayN, myItems } = props.kit;

const data = shallowRef(null), failed = ref(false);
let turn = 0;
async function read() {
  const my = ++turn, items = await myItems(true).catch(() => null);
  if (my !== turn) return;                         // the board has changed again, or the page has been left
  failed.value = !items;
  if (items) data.value = { items, today: todayN() };
}
onMounted(async () => {
  document.addEventListener('tt:tasks', read);     // also when the cards come for the first time
  const my = turn, there = await props.board.load().then(() => true, () => false);
  if (my !== turn) return;
  if (there || props.board.tasks.length) read(); else failed.value = true;                  // the last reading failed: the cards from before are still there
});
onBeforeUnmount(() => { turn++; document.removeEventListener('tt:tasks', read); });

// left: days until it is due (null: no date)
const GROUPS = [[_t('逾期'), 'var(--danger)', left => left < 0], [_t('今天'), 'var(--warning)', left => left === 0],
  [_t('本週'), 'var(--text)', left => left > 0 && left <= 7], [_t('之後'), 'var(--text-3)', left => left > 7], [_t('未排日期'), 'var(--text-3)', left => left === null]];
const groups = computed(() => {
  const all = data.value.items.map(x => ({ ...x, left: x.due ? day(x.due) - data.value.today : null }));
  return GROUPS.map(([label, color, has]) => ({ label, color, items: all.filter(x => has(x.left)) })).filter(g => g.items.length);
});

// A row that goes to another group is a new one there, and would lose the focus.
const box = ref(null);
let held = null;
onBeforeUpdate(() => { const x = document.activeElement; held = box.value?.contains(x) ? x : null; });
onUpdated(() => {
  if (!held || document.activeElement === held) return;
  box.value.querySelector(`[data-key="${held.dataset.key}"]`)?.focus({ preventScroll: true });
});
</script>

<template>
  <PageHead icon="user" :title="_t('我的工作')" :desc="_t('指派給你的所有項目：不分一般卡或專案，也不分在第幾層，依到期日排序。')" />
  <div ref="box" class="pj-mine">
    <p v-if="failed" class="hint">{{ _t('無法讀取資料') }}</p>
    <p v-else-if="!data" class="hint">{{ _t('載入中…') }}</p>
    <p v-else-if="!data.items.length" class="hint">{{ _t('沒有指派給你的未完成項目。') }}</p>
    <template v-if="data">
      <section v-for="g in groups" :key="g.label" class="pj-grp">
        <h3 :style="{ color: g.color }">{{ _t('{0}（{1}）', g.label, g.items.length) }}</h3>
        <button v-for="x in g.items" :key="x.key" type="button" class="pj-mw" :data-key="x.key" :style="{ '--c': x.kind === 'proj' ? 'var(--proj, #7c3aed)' : 'var(--text-3)' }" @click="x.open()">
          <span class="pj-kind" :class="x.kind">{{ x.kind === 'proj' ? _t('專案') : _t('一般') }}</span>
          <b class="pj-mw-t">{{ x.title }}</b>
          <span class="pj-mw-when" :class="{ late: x.left < 0 }">{{ x.left < 0 ? _t('逾期 {0} 天', -x.left) : md(x.due) }}</span>
          <span class="pj-st" :style="{ '--c': st(x.status).color }">{{ st(x.status).zh }}</span>
          <small class="pj-mw-src">{{ x.src }}</small>
        </button>
      </section>
    </template>
  </div>
</template>
