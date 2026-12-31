<script setup>
/* 每週回顧 (#/weekly): one week per person or per project, for going through it together in a meeting, and for the weekly mail.
   The lists are worked out by the server (app/weekly.py); how they are folded, the mail and the files are in weekly.js (`kit`). */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import { _t, _tc, api, cardAt, store, toast, topModal } from '../tt.js';
import Btn from '../parts/Btn.vue';
import PageHead from '../parts/PageHead.vue';
import AskExcel from './weekly/AskExcel.vue';
import Fold from './weekly/Fold.vue';
import Item from './weekly/Item.vue';
import Mail from './weekly/Mail.vue';
import Top from './weekly/Top.vue';
import { S, useWeek } from './weekly/week.js';

const props = defineProps({ board: Object, kit: Object });
const { zone, range, shift, gid, foldDone, foldNext, foldPlan, planSub, holdSub } = props.kit;
const NARROW = matchMedia('(max-width: 860px)');

// ------------------------------------------------------------------ the week
const data = shallowRef(null), busy = ref(false), failed = ref(''), typing = ref(false);
let turn = 0, owed = false;                        // owed: it should have been read again, but someone was typing
async function load(quiet = false) {
  const my = ++turn, z = zone();
  owed = false;
  if (!quiet) busy.value = true;
  try {
    const d = await api('/api/weekly?' + new URLSearchParams({ tz: z.tz, tz_name: z.tz_name, ...(S.week ? { week: S.week } : {}) }));
    if (my !== turn) return;
    if (quiet && typing.value) owed = true;        // the item could leave its list, and take the text with it
    else {
      data.value = d;
      failed.value = '';
    }
  } catch (e) { if (my === turn && !quiet) failed.value = e.message; }
  if (my === turn) busy.value = false;
}
useWeek({ data, kit: props.kit, board: props.board, typing, reload: () => load(true) });
watch(typing, on => { if (!on && owed) load(true); });
function week(n) {
  S.week = shift(data.value.week.from, n);
  S.open = null;
  load();
}

// something changed on the board: the week is read again
const stamp = () => props.board.tasks.reduce((a, t) => a + '|' + t.id + t.updated_at + t.status + t.comments, '');
let timer = 0, mark = props.board.tasks.length ? stamp() : null;                          // null: the board is not there yet, and its first reading is no change
function onTasks() {
  const now = stamp(), same = mark === null || now === mark;
  mark = now;
  if (same) return;
  clearTimeout(timer);
  timer = setTimeout(() => {
    if (!data.value) return;
    if (typing.value) owed = true; else load(true);
  }, 400);
}

// ------------------------------------------------------------------ who is shown
const depts = computed(() => S.by === 'people' && data.value ? [...new Set(data.value.people.map(g => g.department).filter(Boolean))].sort() : []);
const groups = computed(() => {
  const d = data.value;
  if (!d) return [];
  const list = d[S.by].filter(g => S.by === 'projects' || !S.dept || g.department === S.dept);
  const mine = S.by === 'people' ? list.findIndex(g => g.id === d.me && g.id != null) : -1;
  return mine > 0 ? [list[mine], ...list.filter((_, i) => i !== mine)] : list;       // my own first
});
const at = computed(() => Math.max(0, groups.value.findIndex(g => gid(g) === S.cur)));
const g = computed(() => groups.value[at.value]);
// It is written down who that is: the same person stays when the order or the list changes.
watch([data, () => S.by, () => S.dept], () => {
  if (S.dept && !depts.value.includes(S.dept)) S.dept = '';
  if (g.value) S.cur = gid(g.value);
});
watch(() => [S.by, S.dept, S.hot, S.meet, S.cur], () => { failed.value = ''; });     // the week before the one that could not be read
const mine = computed(() => {
  const d = data.value;
  return d.me != null ? d.people.find(p => p.id === d.me) : S.by === 'people' ? g.value : d.people[0];
});

// what has been talked about: of one week, in my profile
const seen = ref([]), mark1 = x => S.by + ':' + gid(x);
watch(data, d => { const v = store.get('weekly-seen', null); seen.value = v && v.week === d.week.from ? v.keys : []; });

const root = ref(null), strip = ref(null);
async function go(n) {
  S.cur = gid(groups.value[n]);
  S.open = null;
  await nextTick();
  if (NARROW.matches || root.value.getBoundingClientRect().top < 0) root.value.scrollIntoView({ block: 'start' });
}
function step(k) {
  const all = groups.value, n = at.value;
  if (!all.length) return;
  if (k > 0) {
    seen.value = [...new Set([...seen.value, mark1(all[n])])];
    store.set('weekly-seen', { week: data.value.week.from, keys: seen.value });
    if (n === all.length - 1) { toast(S.by === 'people' ? _t('每一位都討論完了') : _t('每個專案都討論完了')); return; }
  }
  go(Math.min(all.length - 1, Math.max(0, n + k)));
}
function onKey(e) {
  if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
  if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || topModal() || e.target.closest?.('input, textarea, select, [contenteditable="true"], dialog')) return;
  e.preventDefault();
  step(e.key === 'ArrowRight' ? 1 : -1);
}
// on a phone the names are one line that scrolls: the one shown is in it, also when a ✓ has made it wider
watch([at, groups, seen], async () => {
  await nextTick();
  const l = strip.value, c = l?.children[at.value];
  if (NARROW.matches && c && (c.offsetLeft < l.scrollLeft || c.offsetLeft + c.offsetWidth > l.scrollLeft + l.clientWidth)) l.scrollLeft = c.offsetLeft - 12;
});

// ------------------------------------------------------------------ the lists
const plan = computed(() => {
  const hot = new Set(g.value.hot), chg = foldDone(data.value, g.value.changed.filter(k => !hot.has(k)));
  return { chg, fresh: g.value.new.filter(k => !hot.has(k)), later: foldPlan(g.value.plan.filter(k => !hot.has(k))), held: foldPlan(g.value.hold, 'hold'),
    ...foldNext(data.value, g.value.next, new Set([...g.value.hot, ...g.value.changed, ...g.value.new])) };
});
/** [{ key, title, sub, list }], list: keys of items and folded lines */
const sections = computed(() => {
  const w = data.value.week, { chg, fresh, list: next, again, later, held } = plan.value, above = again ? _t('另有 {0} 項延續，上面已列出', again) : '';
  return [
    { key: 'hot', title: _t('要討論的'), sub: _t('過期、卡住或一再延期'), list: g.value.hot },
    ...(S.hot ? [] : [
      { key: 'changed', title: _t('本週異動'), sub: '', list: chg }, { key: 'new', title: _t('本週新建'), sub: '', list: fresh },
      { key: 'next', title: _t('下週預計'), sub: [next.length ? range(w.next_from, w.next_to) : '', above].filter(Boolean).join('　'), list: next, said: !!above },
      { key: 'plan', title: _t('規劃中'), sub: planSub(), list: later }, { key: 'hold', title: _tc('status', '暫緩'), sub: holdSub(), list: held }]),
  ].filter(s => s.list.length || s.said);
});
const folds = computed(() => S.hot ? [] : [...plan.value.chg, ...plan.value.list, ...plan.value.later, ...plan.value.held].filter(x => x.keys).map(f => gid(g.value) + '|' + f.id));
const unfolded = computed(() => folds.value.every(x => S.folds.has(x)));
function foldAll() {
  const off = unfolded.value;
  folds.value.forEach(x => off ? S.folds.delete(x) : S.folds.add(x));
}

// ------------------------------------------------------------------ the dialogs: about the week as it is when they are opened
const mail = shallowRef(null), ask = shallowRef(null);
function excel() {
  const o = { d: data.value, g: g.value, by: S.by };
  if (o.d[o.by].length < 2) props.kit.excel(o.d, o.g, false, o.by); else ask.value = o;
}

watch(() => S.meet && !!data.value, on => document.body.classList.toggle('wk-meeting', on));
onMounted(() => {
  document.addEventListener('keydown', onKey);
  document.addEventListener('tt:tasks', onTasks);
  props.board.load?.().catch(() => {});
  load();
});
onBeforeUnmount(() => {
  document.removeEventListener('keydown', onKey);
  document.removeEventListener('tt:tasks', onTasks);
  clearTimeout(timer);
  turn++;                                          // an answer still on its way is for nobody
  document.body.classList.remove('wk-meeting');
  if (!/^#\/weekly/.test(cardAt.page())) S.meet = false;
});
</script>

<template>
  <PageHead icon="calendar" :title="_t('每週回顧')" :desc="_t('一週的異動、新建與下週預計，開會時一位一位看過去。你看到的範圍和看板相同。')" />
  <div ref="root" class="wk" :class="{ 'is-busy': busy, 'is-meet': S.meet && data }">
    <div class="wk-top"><Top v-if="data" :depts="depts" :g="g" :mine="mine" @week="week" @mail="mail = { d: data, g: mine }" @excel="excel" /></div>
    <div class="wk-body">
      <p v-if="failed || !data" class="hint">{{ failed || _t('載入中…') }}</p>
      <template v-else>
        <nav v-if="g" ref="strip" class="wk-list" :aria-label="S.by === 'people' ? _t('人員') : _t('專案')">
          <button v-for="(x, n) in groups" :key="mark1(x)" class="wk-who" type="button" :aria-current="n === at" @click="go(n)">
            <span class="wk-ck" :title="seen.includes(mark1(x)) ? _t('已討論') : ''">{{ seen.includes(mark1(x)) ? '✓' : '' }}</span><b>{{ x.name }}</b><span class="wk-hot">{{ x.hot.length ? _t('{0} 項討論', x.hot.length) : '' }}</span>
            <small>{{ _t('異動 {0}・完成 {1}・新建 {2}・下週 {3}', x.changed.length, x.done, x.new.length, x.next.length) }}</small>
          </button>
        </nav>
        <component :is="g ? 'section' : 'div'" class="wk-main" :aria-label="g?.name">
          <p v-if="data.log_since" class="wk-warn">{{ _t('活動紀錄從 {0} 才開始，這一週的異動可能不完整。', data.log_since.replace(/-/g, '/')) }}</p>
          <p v-if="!g" class="wk-none">{{ _t('這一週沒有項目。') }}</p>
          <template v-else>
            <div class="wk-h">
              <h2>{{ g.name }}</h2><span v-if="g.pct != null">{{ _t('完成 {0}%', g.pct) }}</span><span>{{ at + 1 }} / {{ groups.length }}</span>
              <span v-if="!data.week.current" class="hint">{{ _t('狀態為該週結束時') }}</span>
              <template v-if="folds.length"><span class="spacer" /><Btn class="btn-sm btn-ghost" @click="foldAll"><span>{{ unfolded ? _t('全部收合') : _t('全部展開') }}</span></Btn></template>
            </div>
            <p v-if="S.hot && !g.hot.length" class="wk-none">{{ _t('沒有過期、卡住或一再延期的項目。') }}</p>
            <template v-for="s in sections" :key="mark1(g) + s.key">
              <h3 class="wk-sec">{{ s.title }}<small>{{ s.sub }}</small></h3>
              <template v-for="x in s.list" :key="x.id || x"><Fold v-if="x.keys" :f="x" :sec="s.key" :g="g" /><Item v-else :of="x" :sec="s.key" :g="g" /></template>
            </template>
            <div class="wk-foot">
              <Btn class="btn-sm" :disabled="!at" @click="step(-1)"><span>{{ S.by === 'people' ? _t('← 上一位') : _t('← 上一個') }}</span></Btn>
              <Btn class="btn-sm btn-primary" @click="step(1)"><span>{{ at === groups.length - 1 ? _t('討論完') : S.by === 'people' ? _t('討論完，下一位 →') : _t('討論完，下一個 →') }}</span></Btn>
            </div>
          </template>
        </component>
      </template>
    </div>
  </div>
  <Mail v-if="mail" v-bind="mail" @close="mail = null" />
  <AskExcel v-if="ask" v-bind="ask" @close="ask = null" />
</template>
