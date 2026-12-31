<script setup>
/* 展開清單: every card is a line that opens in place to its description and subtasks, at every level. What the lines say is worked out in
   toggles/lines.js; the cards are those of the board with the same filters (f). keep: what is typed and not added yet, also while another view is looked at. */
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, shallowRef } from 'vue';
import { _t, api, store, toast } from '../../tt.js';
import keepFocus from '../../focus.js';
import Rich from '../../parts/Rich.vue';
import Segmented from '../../parts/Segmented.vue';
import makeModel from './model.js';
import AddLine from './toggles/AddLine.vue';
import makeLines, { GROUPS, LEVELS, statusName } from './toggles/lines.js';
import Pop from './toggles/Pop.vue';
import Row from './toggles/Row.vue';
import When from './toggles/When.vue';
import Who from './toggles/Who.vue';

const props = defineProps({ f: Object, board: Object, kit: Object, me: Object, keep: Object });       // me: who is signed in (null: nobody else works on it)
const { board, kit } = props, { STATUS, STATUSES } = kit;
const people = !!props.me;
const model = makeModel(kit, board, props.f), lines = makeLines(kit, board, model, props.f);
const root = ref(null);
let gone = false;

// ------------------------------------------------------------------ the cards and their subtasks, read again when something has changed
const turn = ref(0), rows = shallowRef(null), failed = ref(false), selecting = ref(board.selecting), picked = shallowRef(new Set(kit.selection));
let last = null;                                   // the newest reading: an older one that comes later is not shown
function read() {
  const mine = last = (async () => {
    let got = null;
    try { got = await api('/api/tasks/gantt?detail=1'); } catch { /* what was read before stays */ }
    if (gone) return;
    if (mine !== last) { await last; return; }
    if (got) rows.value = got;
    failed.value = !got;
  })();
  return mine;
}
const changed = () => { turn.value++; selecting.value = board.selecting; };
const pick = () => { picked.value = new Set(kit.selection); };

// ------------------------------------------------------------------ how it is grouped, and what is open: kept for the account
// level: how far everything is open (null: the groups, without the finished ones); keys: the lines that are the other way round
const groupings = GROUPS.filter(([k]) => k !== 'person' || people), saved = store.get('board-list-open', null);
const by = ref(groupings.some(([k]) => k === store.get('board-list-by', 'status')) ? store.get('board-list-by', 'status') : 'status');
const fold = reactive({ level: LEVELS.some(([k]) => k === saved?.level) ? saved.level : null, keys: new Set(Array.isArray(saved?.keys) ? saved.keys : []) });
const inPeriod = reactive({ keys: new Set(), of: null });         // with a 時段, what falls in it is open; that is not kept
const period = computed(() => { void turn.value; return board.range ? JSON.stringify(board.range) : null; });
const keys = () => {
  if (!period.value) return fold.keys;
  if (inPeriod.of !== period.value) { inPeriod.keys = new Set(); inPeriod.of = period.value; }
  return inPeriod.keys;
};
const first = (own, what) => (period.value ? own : what === 'group' ? (fold.level ? fold.level !== 'groups' : own) : fold.level === 'all' && own);       // by itself, before it was pressed
const isOpen = (key, own, what) => first(own, what) !== keys().has(key);
function keepOpen() { if (!period.value) store.set('board-list-open', { level: fold.level, keys: [...fold.keys].slice(-400) }); }
function flip(key) {
  const k = keys();
  if (k.has(key)) k.delete(key); else k.add(key);
  keepOpen();
}
function setLevel(v) {
  if (period.value) { toast(_t('有時段時，符合的項目會自動展開')); return; }
  fold.level = v;
  fold.keys = new Set();
  adding.clear();
  keepOpen();
}
const setBy = v => { by.value = v; store.set('board-list-by', v); };
const level = computed(() => (period.value || fold.keys.size ? null : fold.level));

// ------------------------------------------------------------------ the lines
const pend = reactive({}), adding = reactive(new Set()), limits = reactive({});
const list = computed(() => { void turn.value; return lines.build(rows.value, { by: by.value, isOpen, adding, limits, pend, byHand: k => fold.level !== 'all' && keys().has(k) }, failed.value); });
const lineOf = key => list.value.find(l => l.type === 'row' && l.key === key);
const at = key => root.value?.querySelector(`[data-key="${CSS.escape(key)}"]`);
const none = computed(() => !list.value.some(l => l.type === 'group' && l.n));

// ------------------------------------------------------------------ saving: shown at once, sent one after the other; refused, the stored value is back
const queue = {};                                  // line → { last: promise, jobs: Set }
function put(r, body, view = body, was = null) {
  const key = r.key, q = queue[key] ||= { last: Promise.resolve(), jobs: new Set() }, job = { view, off: false };
  const if_match = was || Object.fromEntries(Object.keys(body).map(k => [k, r[k] ?? null]));
  pend[key] = { ...pend[key], ...view };
  q.jobs.add(job);
  const show = () => { q.jobs.delete(job); const left = Object.assign({}, ...[...q.jobs].map(j => j.view)); if (Object.keys(left).length) pend[key] = left; else delete pend[key]; };
  q.last = q.last.then(async () => {
    if (job.off) return;
    try {
      if (r.sub) await api(`/api/tasks/${r.card.id}/comments/${r.id}/task`, { method: 'PUT', body: { ...body, if_match } });
      else await board.save(r.id, { ...body, if_match });
    } catch (e) {
      toast(_t('「{0}」沒有儲存：{1}', r.title, e.message), true);
      q.jobs.forEach(j => { j.off = true; });                     // they were based on this one
      q.jobs.clear();
    }
    const was = board.find(r.card.id)?.status;
    if (r.sub || body.below || job.off) await fresh();
    show();
    const then = r.sub && !job.off && board.find(r.card.id)?.status;       // it follows its subtasks: all of them finished, so is the card
    if (then && then !== was) landed({ id: r.card.id, title: r.card.title }, then, true);
  });
  return q.last;
}
/** The cards and the subtasks as they are now */
async function fresh() {
  const before = last;
  await board.load(true).catch(() => {});          // tells everybody (tt:tasks), this list as well: it is reading the subtasks again
  await (last === before ? read() : last);
}

function setStatus(r, v) {
  const send = more => put(r, { status: v, ...more }, { status: v }, { status: r.status });
  if (!r.sub) {
    if (v !== r.status) kit.moveTo(r.id, v, null, [], () => landed(r, v));
    else kit.choosing(v, v, r.title, kit.alongSubs(now(r), v), send);
    return;
  }
  const kids = id => r.kidsOf.get(id) || [], st = x => x.status;
  if (v !== r.status && (kit.canceledAbove([r.card.status, ...above(r).map(st)], v) || !kit.confirmClosing(v, r.title, kit.openBelow(kids, r.id, st)))) return;
  kit.choosing(v, r.status, r.title, kit.alongBelow(kids, r.id, st, v), send, { item: true });
}
function above(r) {
  const byId = new Map([...r.kidsOf.values()].flat().map(x => [x.id, x])), out = [];
  for (let x = byId.get(r.sub.parent); x && out.length < 1000; x = byId.get(x.parent)) out.push(x);
  return out;
}
/** It went to another group: said, when that one is folded. (That a card was finished by hand is said by the board itself.) */
function landed(r, v, byItself) {
  if (by.value !== 'status' || (v === 'complete' && !byItself) || board.find(r.id)?.status !== v) return;
  if (!list.value.find(l => l.key === `g:${v}`)?.open) toast(_t('「{0}」移到「{1}」', r.title, statusName(STATUS[v])));
}

// ------------------------------------------------------------------ the small windows for people and dates
const pop = ref(null);                             // { what: 'who' | 'when', key }
const popRow = computed(() => (pop.value ? lineOf(pop.value.key) : null));
const popButton = () => (pop.value ? at(`${pop.value.what}:${pop.value.key}`) : null);
const openPop = (what, r) => { pop.value = pop.value?.what === what && pop.value.key === r.key ? null : { what, key: r.key }; };
function closePop(back) {
  const b = popButton();
  pop.value = null;
  if (back) b?.focus({ preventScroll: true });
}
function savePeople(r, next) {
  if (r.sub) put(r, { assignee: next[0]?.username || '' }, { assignee: next[0] || null }, { assignee: r.assignees[0]?.username || null });
  else put(r, { assignees: next.map(p => p.username) }, { assignees: next }, { assignees: r.assignees.map(p => p.username) });
}

// ------------------------------------------------------------------ what can be done with a line
const now = r => board.find(r.card.id) || r.card;
function open(r, e) {
  if (selecting.value) { kit.toggleSelect(r.card.id); return; }
  if (e && (e.ctrlKey || e.metaKey)) { board.setSelecting(true); kit.toggleSelect(r.card.id, true); return; }
  if (r.sub) kit.openNavigator(now(r), [r.id]); else if (r.isProject) location.hash = `#/project/${r.id}`; else board.openEditor(now(r));
}
const whole = r => { if (r.sub) kit.openNavigator(now(r), [r.id]); else board.openEditor(now(r)); };
async function addBelow(r) {
  if (!r.open) flip(r.key);
  adding.add(r.key);
  await nextTick();
  at(`add:+${r.key}`)?.focus();
}
const act = {
  flip: r => flip(r.key), open, pick: kit.toggleSelect, tag: kit.setTagFilter, who: r => openPop('who', r), when: r => openPop('when', r),
  statuses: r => [!r.sub && kit.isSummary(r.card) && r.status !== 'canceled' ? { hint: kit.SUMMARY_HINT } : null,
    ...STATUSES.filter(s => !r.sub || !['recurring', 'overdue'].includes(s.key)).map(s => ({ text: statusName(s), c: s.color, on: r.status === s.key, run: () => setStatus(r, s.key) }))],
  more: r => [{ text: r.isProject ? _t('開啟專案') : r.sub ? _t('開啟') : _t('開啟卡片'), run: () => open(r) },
    r.isProject ? { text: _t('編輯專案卡'), run: () => whole(r) } : null,
    r.sub ? null : { text: _t('任務視窗'), run: () => kit.openNavigator(now(r)) },
    r.can.add ? { text: _t('新增子任務'), run: () => addBelow(r) } : null,
    r.can.move ? { text: _t('歸到專案…'), run: () => kit.intoProject([r.id]) } : null,
    r.can.remove ? { sep: true } : null, r.can.remove ? { text: _t('刪除'), danger: true, run: () => kit.deleteCard(now(r)) } : null],
};

// ------------------------------------------------------------------ new ones
async function addSub(r, title) {
  await api(`/api/tasks/${r.card.id}/subtasks`, { method: 'POST', body: r.sub ? { title, parent: r.id } : { title } });
  await fresh();
}
async function addCard(g, title) {
  const t = await board.save(null, { title, ...g.add });
  if (!list.value.some(l => l.type === 'group' && l.ids.includes(t.id))) toast(_t('已新增「{0}」，但目前的篩選不會顯示它', title));
}
async function startCard(g) {
  if (g.add.status === 'recurring') { board.openEditor(null, { ...g.add, repeat: 'weekly' }); return; }
  if (g.n && !g.open) flip(g.key);
  adding.add(g.key);
  await nextTick();
  at(`add:+${g.key}`)?.focus();
}
function endAdding(key, back) {
  adding.delete(key);
  if (back) nextTick(() => (at(`plus:${key}`) || at(`more:${key}`))?.focus({ preventScroll: true }));
}

// ------------------------------------------------------------------ choosing cards for the export
const ticked = g => { const n = g.ids.filter(id => picked.value.has(id)).length; return { all: n > 0 && n === g.ids.length, some: n > 0 && n < g.ids.length }; };

// ------------------------------------------------------------------ the keyboard: ↑ ↓ from line to line, → opens, ← closes or goes to the line above it
function move(e) {
  if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || !['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key) || e.target.matches('input, select, textarea')) return;
  const [, what, key] = /^(\w+):(.*)$/.exec(e.target.dataset.key || '') || [];
  const all = list.value.filter(l => l.type === 'row' || l.type === 'group'), i = all.findIndex(l => l.key === key), l = all[i];
  if (!l) return;
  const go = x => [what, 'name', 'fold', 'plus'].map(w => at(`${w}:${x.key}`)).find(b => b && !b.disabled && b.matches('button'))?.focus();
  e.preventDefault();
  if (e.key === 'ArrowUp') { if (all[i - 1]) go(all[i - 1]); return; }
  if (e.key === 'ArrowDown') { if (all[i + 1]) go(all[i + 1]); return; }
  const can = l.type === 'group' ? l.n > 0 : l.folds;
  if (e.key === 'ArrowRight') { if (can && !l.open) flip(l.key); else if (l.open && all[i + 1]) go(all[i + 1]); return; }
  if (l.open) flip(l.key); else if (l.type === 'row') { const up = all.slice(0, i).reverse().find(x => x.type === 'group' || x.depth < l.depth); if (up) go(up); }
}

defineExpose({
  /** A link from the war room: that status, open and in view */
  async showStatus(key) {
    if (!STATUS[key]) return;
    by.value = 'status';
    await nextTick();
    const g = list.value.find(l => l.key === `g:${key}`);
    if (g?.n && !g.open) keys().add(g.key);
    if (g?.n && !list.value.find(l => l.key === g.key).open) keys().delete(g.key);
    await nextTick();
    root.value?.querySelector(`[data-group="g:${key}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  },
});

onMounted(() => {
  kit.boards.add(changed);
  document.addEventListener('tt:tasks', read);
  document.addEventListener('tt:selection', pick);
  read();
});
onBeforeUnmount(() => {
  gone = true;
  kit.boards.delete(changed);
  document.removeEventListener('tt:tasks', read);
  document.removeEventListener('tt:selection', pick);
});
keepFocus(root);
</script>

<template>
  <div ref="root" class="tg-box" :class="{ 'is-selecting': selecting, 'no-people': !people }" @keydown="move">
    <div class="tg-tools">
      <span>{{ _t('分組') }}</span><Segmented :options="groupings" :aria-label="_t('分組')" :model-value="by" @update:model-value="setBy" />
      <span class="spacer" />
      <span>{{ _t('展開到') }}</span><Segmented :options="LEVELS" :aria-label="_t('展開到')" :model-value="level" @update:model-value="setLevel" />
    </div>
    <p v-if="failed" class="tg-failed" role="alert">{{ _t('無法讀取子任務') }}<button type="button" class="kb-link-btn" @click="read">{{ _t('重試') }}</button></p>
    <div class="tg">
      <div class="tg-row tg-head" aria-hidden="true"><span>{{ _t('項目') }}</span><span>{{ _t('狀態') }}</span><span v-if="people">{{ _t('負責人') }}</span><span>{{ _t('期間／到期') }}</span><span>{{ _t('完成') }}</span><span /></div>
      <template v-for="l in list" :key="l.key">
        <div v-if="l.type === 'group'" class="tg-row tg-g" :class="{ 'is-empty': !l.n }" :style="{ '--c': l.color }" :data-group="l.key">
          <div class="tg-t">
            <label v-if="selecting && l.n" class="tg-pick" :title="_t('全選這一組')"><input type="checkbox" :checked.prop="ticked(l).all" :indeterminate.prop="ticked(l).some" :aria-label="_t('全選 {0}', l.name)" @change="l.ids.forEach(id => kit.toggleSelect(id, $event.target.checked))"></label>
            <button type="button" class="tg-chev" :class="{ 'is-none': !l.n }" :disabled="!l.n" :aria-expanded="l.open" :aria-label="l.open ? _t('收合 {0}', l.name) : _t('展開 {0}', l.name)" :data-key="'fold:' + l.key" @click="flip(l.key)" />
            <span class="tg-gname" @click="l.n && flip(l.key)">{{ l.name }}</span><span class="tg-n">{{ l.n }}</span>
            <span v-if="l.late" class="tg-late">{{ _t('逾期 {0}', l.late) }}</span>
            <a v-if="l.link" class="tg-link" :href="l.link">{{ _t('專案頁 ›') }}</a>
          </div>
          <button v-if="l.add" type="button" class="tg-plus" :title="_t('新增卡片到「{0}」', l.name)" :aria-label="_t('新增卡片到「{0}」', l.name)" :data-key="'plus:' + l.key" @click="startCard(l)">＋</button>
        </div>
        <Row v-else-if="l.type === 'row'" :r="l" :act="act" :kit="kit" :people="people" :selecting="selecting" :picked="!l.sub && picked.has(l.id)" />
        <div v-else-if="l.type === 'text'" class="tg-desc" :style="{ '--d': l.depth }">
          <span v-if="l.x.plain && l.x.text">{{ l.x.text }}</span><Rich v-else-if="l.x.text" :text="l.x.text" :names="l.x.names" inline />
          <button v-if="l.x.more" type="button" @click="whole(l.x)">{{ l.x.more }} ›</button>
        </div>
        <p v-else-if="l.type === 'note'" class="tg-note" :style="{ '--d': l.depth }">{{ l.text }}</p>
        <div v-else-if="l.type === 'rest'" class="tg-rest"><button type="button" class="btn btn-sm" @click="limits[l.group] = l.next">{{ _t('還有 {0} 張卡片，再顯示一些', l.n) }}</button></div>
        <AddLine v-else :k="l.key" :style="{ '--d': l.depth }" :drafts="keep" :ime="kit.ime" :asked="adding.has(l.key.slice(1))" @close="endAdding(l.key.slice(1), $event)"
          :hint="l.type === 'card' ? _t('＋ 新增卡片到「{0}」，按 Enter', l.group.name) : l.x.sub ? _t('＋ 在「{0}」下新增，按 Enter', l.x.title) : _t('＋ 新增子任務，按 Enter')" :add="title => (l.type === 'card' ? addCard(l.group, title) : addSub(l.x, title))" />
      </template>
      <p v-if="none" class="hint tg-none">{{ _t('沒有符合篩選的卡片') }}</p>
    </div>
    <Pop v-if="popRow" :key="pop.what + pop.key" :at="popButton" :ime="kit.ime" :name="pop.what === 'who' ? _t('負責人') : _t('期間')" :title="popRow.title" @close="closePop">
      <Who v-if="pop.what === 'who'" :r="popRow" :me="me" @save="savePeople(popRow, $event)" @close="closePop" />
      <When v-else :r="popRow" :kit="kit" @save="(body, was) => put(popRow, body, body, was)" />
    </Pop>
  </div>
</template>
