<script setup>
/* The board: columns by status, or one row per person (依人員). f: what is chosen on the page { who, kind, project, lanes, hideClosed, focus }.
   The Gantt and the 時段 list follow it: they are told (`kb:view`) and ask what it shows (`cards`). */
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, shallowRef, watch } from 'vue';
import { _t, Avatar, dragGhost, Icon, nameOf } from '../../tt.js';
import keepFocus from '../../focus.js';
import Card from './Card.vue';
import makeModel from './model.js';
import People from './People.vue';
import QuickAdd from './QuickAdd.vue';
import TagChip from './TagChip.vue';

const props = defineProps({ f: Object, board: Object, kit: Object, failed: Boolean, small: Boolean });     // failed: the cards could not be read; small: the one on the home page
const { board, kit, f } = props, { STATUS, STATUSES, CLOSED, SEP, stName } = kit;
const model = makeModel(kit, board, f, { ranged: !props.small });
const root = ref(null);

// ------------------------------------------------------------------ what is drawn
// The board has changed: count on, and everything is worked out anew. Not while a card is dragged: the browser forgets a drag when the card is drawn again.
const turn = ref(0), selecting = ref(board.selecting), picked = shallowRef(new Set(kit.selection));
let drag = null, waiting = false;                  // drag: { id, row, from, alone }
const now = make => computed(() => { void turn.value; return make(); });
const cols = now(() => model.columns().map(c => ({ ...c, cards: c.tasks.map(model.look) })));
const rows = now(() => (f.lanes ? model.rows(cols.value) : []).map(r => ({ ...r, cells: r.cells.map(c => ({ ...c, cards: c.tasks.map(t => looks.value.get(t.id)) })) })));
const looks = computed(() => new Map(cols.value.flatMap(c => c.cards.map(x => [x.id, x]))));
const people = now(() => (board.meInfo.people && !props.small ? model.involved() : null));
const tag = now(() => kit.tagFilter && { name: kit.tagFilter, on: true, color: kit.tagColor(kit.tagFilter), n: board.tasks.filter(t => kit.tagPass(t) && !(f.hideClosed && CLOSED.has(t.status))).length });

/** Told at once, not after the drawing: what changes the period says so right after this. */
function tell() {
  if (f.focus != null && !f.lanes && !people.value?.some(x => x.id === f.focus)) f.focus = null;      // nothing of theirs is left
  root.value?.dispatchEvent(new CustomEvent('kb:view'));
}
function changed() {
  if (drag) waiting = true; else turn.value++;
  selecting.value = board.selecting;
  tell();
}
const pick = () => { picked.value = new Set(kit.selection); };
watch(() => ({ ...f }), tell);
watch(() => f.lanes, () => adding.clear());

// ------------------------------------------------------------------ empty columns are folded; pressed, they open until the page is loaded again
const opened = reactive(new Set()), adding = reactive(new Set());        // adding: quick add is open there
const empty = c => !c.cards.length && (f.focus != null || !opened.has(c.key)) && !adding.has(c.key);
/** The column the dragged card leaves empty is folded as well, and a folded one opens while the card is over it. */
const left = c => !!lifted.value?.alone && lifted.value.from === c.key;
const folded = c => !f.lanes && (empty(c) || left(c)) && !(lifted.value && over.value?.key === c.key);
const unfold = c => { if (folded(c)) opened.add(c.key); };
const grid = computed(() => (!f.lanes && cols.value.some(folded) ? cols.value.map(c => (folded(c) ? '52px' : 'minmax(var(--kb-col-min), 1fr)')).join(' ') : ''));
/** By person: a column with no card in any row is narrow (still a place to drop one), so that the others stay on the screen. */
const thin = c => !c.cards.length;
const tracks = computed(() => (f.lanes ? { '--kb-lane-cols': cols.value.map(c => (thin(c) ? '64px' : 'var(--kb-lane-w)')).join(' '), '--kb-lane-min': cols.value.reduce((w, c) => w + (thin(c) ? 72 : 198), 210) + 'px' } : {}));
const wip = c => (CLOSED.has(c.key) || c.key === 'recurring' ? null : kit.wipLevel(c.cards.length));

/** Only one project is shown: a new card belongs to it, else it would be gone as soon as it is there. */
const into = () => (Number(f.project) ? { project_id: Number(f.project) } : {});
function add(c) {
  if (c.key === 'recurring') board.openEditor(null, { status: 'recurring', repeat: 'weekly', ...into() }); else adding.add(c.key);
}
function more(c, title) { adding.delete(c.key); board.openEditor(null, { status: c.key, title, ...into() }); }
const addFor = r => board.openEditor(null, { status: 'new', ...into(), assignees: r.me ? [] : [{ id: r.p.id, username: r.p.username, name: nameOf(r.p), department: r.p.department }] });

// ------------------------------------------------------------------ dragging
const lifted = shallowRef(null), over = shallowRef(null), height = ref('');       // lifted: `drag`, once the browser has its picture; over: { key, row, before: card id | null = at the end }
const same = (a, b) => a === b || (a && b && a.key === b.key && a.row === b.row && a.before === b.before);
const aim = to => { if (lifted.value && !same(over.value, to)) over.value = to; };
/** The column under x. The gaps between them count for the nearer one; the column that is aimed at keeps a little more, so that it does not flicker.
    By their place in the layout (offsetLeft): the one aimed at is drawn larger, and must not cover its neighbour. */
function colAt(x) {
  const base = root.value.getBoundingClientRect().left + root.value.clientLeft - root.value.scrollLeft;
  let best = null, far = Infinity;
  for (const c of root.value.querySelectorAll(':scope > .kb-col')) {
    const l = base + c.offsetLeft, r = l + c.offsetWidth, d = (x < l ? l - x : x > r ? x - r : 0) - (over.value?.key === c.dataset.status ? 6 : 0);
    if (d < far) { far = d; best = c; }
  }
  return far <= 40 ? best : null;
}
/** Before which card of the list: the first whose middle is below y */
function beforeAt(list, y) {
  const next = [...list.querySelectorAll('.kb-card')].find(x => { const r = x.getBoundingClientRect(); return +x.dataset.id !== drag.id && y < r.top + r.height / 2; });
  return next ? +next.dataset.id : null;
}
const accept = e => { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; };
/** When a column opens, something else is under the pointer: without this, a card that is let go right then is not dropped. */
const enter = (e, may) => { if (drag && may) accept(e); };

function take(e, x) {
  if (!x.movable || selecting.value) { e.preventDefault(); return; }            // also when a link on the card is dragged
  const card = e.currentTarget, from = x.status;
  drag = { id: x.id, row: f.lanes ? model.rowOf(x.t) : null, from, alone: cols.value.find(c => c.key === from)?.cards.length === 1 };
  e.dataTransfer.effectAllowed = 'move';
  e.dataTransfer.setData('application/x-tool-table-task', String(x.id));
  dragGhost(e, x.title, _t('目前：{0}　放到要改的狀態', STATUS[from].zh), STATUS[from].color);
  height.value = `${Math.max(52, Math.min(card.offsetHeight, 120))}px`;
  requestAnimationFrame(() => {                    // not at once: the browser gives a drag up when the layout changes in its first moment
    if (!drag) return;
    lifted.value = drag;
    document.body.classList.add('kb-is-dragging');
  });
}
function end() {
  drag = lifted.value = over.value = null;
  document.body.classList.remove('kb-is-dragging');
  if (waiting) { waiting = false; turn.value++; }
}
function overBoard(e) {
  if (!drag || f.lanes) return;
  const c = colAt(e.clientX);
  if (c) accept(e);
  aim(c && { key: c.dataset.status, row: null, before: beforeAt(c.querySelector('.kb-list'), e.clientY) });
}
function outOf(e, key = null, row = null) {
  if (drag && !e.currentTarget.contains(e.relatedTarget) && (key === null ? !f.lanes : over.value?.key === key && over.value.row === row)) aim(null);
}
/** The cards a list shows, without the one that is dropped there */
const others = (list, id) => list.cards.filter(x => x.id !== id).map(x => x.id);
function dropOnBoard(e) {
  const c = drag && !f.lanes && colAt(e.clientX);
  if (!c) return;
  e.preventDefault();
  e.stopPropagation();
  const id = drag.id, key = c.dataset.status, to = over.value?.key === key ? over.value.before : beforeAt(c.querySelector('.kb-list'), e.clientY);
  end();
  kit.moveTo(id, key, to, others(cols.value.find(x => x.key === key), id));
}
function overCell(e, key, row) {
  if (!drag || drag.row !== row) return;           // from status to status, not from person to person
  accept(e);
  aim({ key, row, before: beforeAt(e.currentTarget, e.clientY) });
}
function dropOnCell(e, key, r) {
  if (!drag || drag.row !== r.id) return;
  e.preventDefault();
  e.stopPropagation();
  const id = drag.id, before = over.value?.before ?? null;
  end();
  kit.moveTo(id, key, before, others(r.cells.find(c => c.key === key), id));
}
const here = (key, row, before) => { const o = over.value; return !!o && o.key === key && o.row === row && o.before === before; };

// ------------------------------------------------------------------ what can be done with a card
const openCard = x => { if (x.isProject && !props.small) location.hash = `#/project/${x.id}`; else board.openEditor(x.t); };
const act = { open: openCard, window: x => board.openNavigator(x.t), tag: kit.setTagFilter, pick: kit.toggleSelect, begin: id => { board.setSelecting(true); kit.toggleSelect(id, true); }, take, end };
/** Every card with the tag, also those another filter leaves out */
const tagged = () => kit.intoProject(board.tasks.filter(kit.tagPass).map(t => t.id), kit.tagFilter);
const ticked = c => { const n = c.cards.filter(x => picked.value.has(x.id)).length; return { all: n > 0 && n === c.cards.length, some: n > 0 && n < c.cards.length }; };
const pickAll = (c, on) => c.cards.forEach(x => kit.toggleSelect(x.id, on));

// ------------------------------------------------------------------ for the Gantt, the war room's links and the 時段 list
const flashCard = ref(null), flashCol = ref(null);
const flash = (on, what, ms) => { on.value = what; setTimeout(() => { if (on.value === what) on.value = null; }, ms); };
defineExpose({
  get root() { return root.value; },
  cards: (o = {}) => model.cards(o.range !== false),
  scopeText: model.scopeText,
  tell,
  /** The card in view, and lit up for a moment. */
  flash(id) {
    const x = root.value.querySelector(`.kb-card[data-id="${id}"]`);
    if (!x) return false;
    x.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'center' });
    flash(flashCard, id, 1400);
    return true;
  },
  /** The same for a column. */
  async showStatus(key) {
    if (!STATUS[key]) return;
    opened.add(key);
    await nextTick();
    root.value?.querySelector(`.kb-list[data-status="${key}"]`)?.closest('.kb-col')?.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
    flash(flashCol, key, 1600);
  },
});

const escape = e => { if (e.key === 'Escape' && f.focus != null && !document.querySelector('.modal:not([hidden])')) f.focus = null; };
onMounted(() => {
  kit.boards.add(changed);
  document.addEventListener('tt:selection', pick);
  document.addEventListener('keydown', escape);
});
onBeforeUnmount(() => {
  kit.boards.delete(changed);
  document.removeEventListener('tt:selection', pick);
  document.removeEventListener('keydown', escape);
  end();
});
keepFocus(root);
</script>

<template>
  <People v-if="people" :people="people" :focus="f.focus" :statuses="STATUSES" :shown="STATUSES.filter(s => !(f.hideClosed && CLOSED.has(s.key)))" :sep="SEP" :hidden="f.lanes" @focus="f.focus = $event" />
  <div v-if="tag" class="kb-tagbar">
    <span class="kb-tagbar-label">{{ _t('篩選標籤') }}</span><TagChip :tag="tag" @click="kit.setTagFilter(null)" />
    <span class="hint">{{ _t('{0} 張卡片', tag.n) }}</span><span class="spacer" />
    <button v-if="!small" type="button" class="btn btn-sm btn-ghost" :title="_t('把有這個標籤的卡片一次放進專案')" @click="tagged"><Icon name="folder" />{{ _t('歸到專案…') }}</button>
    <button type="button" class="btn btn-sm btn-ghost" @click="kit.setTagFilter(null)"><Icon name="x" />{{ _t('清除') }}</button>
  </div>
  <p v-if="failed" class="hint">{{ _t('無法讀取資料') }}</p>
  <div ref="root" v-bind="$attrs" class="kb" :class="{ 'kb-full': !small, 'kb-lanes': f.lanes, 'kb-focus': f.focus != null && !f.lanes, 'kb-has-folded': !f.lanes && cols.some(empty), 'is-selecting': selecting }"
    :style="{ '--kb-cols': cols.length, gridTemplateColumns: grid, ...tracks }" @dragenter="enter($event, !f.lanes && colAt($event.clientX))" @dragover="overBoard" @dragleave="outOf($event)" @drop="dropOnBoard">
    <template v-if="!f.lanes">
      <section v-for="c in cols" :key="c.key" class="kb-col" :class="{ 'kb-col-empty': folded(c), 'kb-drag-folded': left(c) && folded(c), 'drop-over': over?.key === c.key, 'kb-flash': flashCol === c.key }" :style="{ '--st': c.color }" :data-status="c.key" :data-key="c.key"
        :title="empty(c) ? _t('{0}：沒有卡片，點一下展開', stName(c)) : null" :tabindex="empty(c) ? 0 : null" @click="unfold(c)" @keydown.enter.self="unfold(c)" @keydown.space.self="empty(c) && ($event.preventDefault(), unfold(c))">
        <header class="kb-col-head">
          <span class="kb-dot" />
          <span class="kb-name"><strong>{{ c.label }}</strong><span class="kb-zh">{{ stName(c) === c.label ? '' : c.zh }}<span v-if="wip(c)" class="kb-wip" :class="'is-' + wip(c).cls" :title="wip(c).tip">{{ wip(c).text }}</span></span></span>
          <label v-if="selecting && c.cards.length" class="kb-col-select" :title="_t('全選這一欄')"><input type="checkbox" :checked.prop="ticked(c).all" :indeterminate.prop="ticked(c).some" @change="pickAll(c, $event.target.checked)"></label>
          <span class="kb-count">{{ left(c) ? 0 : c.cards.length }}</span>
          <button v-if="opened.has(c.key) && !c.cards.length && f.focus == null" type="button" class="kb-col-fold" :title="_t('收合這一欄')" :aria-label="_t('收合這一欄')" @click.stop="opened.delete(c.key)"><Icon name="chevron-left" /></button>
        </header>
        <div class="kb-list" :data-status="c.key">
          <p v-if="c.key === 'overdue'" class="kb-col-note">{{ _t('過了到期日還沒結案的卡片。拖到其他欄就不會再被移回來。') }}</p>
          <template v-for="x in c.cards" :key="x.id">
            <div v-if="here(c.key, null, x.id)" class="kb-placeholder" :style="{ height }"><span>{{ _t('放在這裡') }}</span></div>
            <Card :x="x" :act="act" :selecting="selecting" :picked="picked.has(x.id)" :held="lifted?.id === x.id" :flash="flashCard === x.id" />
          </template>
          <div v-if="!c.cards.length" class="kb-empty" :hidden="over?.key === c.key">{{ c.key === 'recurring' ? _t('重複性工作會排在這裡') : CLOSED.has(c.key) ? '—' : _t('拖曳卡片到這裡') }}</div>
          <div v-if="here(c.key, null, null)" class="kb-placeholder" :style="{ height }"><span>{{ _t('放在這裡') }}</span></div>
        </div>
        <template v-if="!CLOSED.has(c.key) && c.key !== 'overdue'">
          <QuickAdd v-if="adding.has(c.key)" :ime="kit.ime" :add="title => board.save(null, { title, status: c.key, ...into() })" @close="adding.delete(c.key)" @more="more(c, $event)" />
          <button v-else type="button" class="kb-add" @click.stop="add(c)"><Icon name="plus" /><span>{{ _t('新增卡片') }}</span></button>
        </template>
      </section>
    </template>
    <template v-else>
      <div class="kb-lane kb-lane-head">
        <div class="kb-lane-who"><strong>{{ _t('人員') }}</strong></div>
        <div v-for="c in cols" :key="c.key" class="kb-lane-col" :class="{ 'is-thin': thin(c) }" :style="{ '--st': c.color }" :title="thin(c) ? `${c.label}${c.zh ? `（${c.zh}）` : ''}` : null"><span class="kb-dot" /><strong v-if="!thin(c) || !c.zh">{{ c.label }}</strong><span class="kb-zh">{{ c.zh }}</span><span class="kb-count">{{ c.cards.length }}</span></div>
      </div>
      <div v-for="r in rows" :key="r.id" class="kb-lane" :class="{ 'has-late': r.late }" :data-person="r.id">
        <div class="kb-lane-who">
          <span v-if="r.none" class="kb-lane-none"><Icon name="user" /></span><Avatar v-else :of="r.p" :size="30" />
          <div class="kb-lane-name">
            <strong>{{ nameOf(r.p) + (r.me ? _t('（我）') : '') }}</strong><small>{{ r.about }}</small>
            <span class="kb-lane-stats"><span>{{ _t('{0} 進行', r.open) }}</span><span v-if="r.late" class="is-late">{{ _t('{0} 逾期', r.late) }}</span></span>
          </div>
          <button v-if="r.add" type="button" class="kb-link-btn" :title="r.me ? _t('新增我的卡片') : _t('新增卡片並指派給 {0}', nameOf(r.p))" @click="addFor(r)"><Icon name="plus" /><span>{{ _t('新增') }}</span></button>
        </div>
        <div v-for="c in r.cells" :key="c.key" class="kb-list kb-lane-cell" :class="{ 'drop-over': over?.key === c.key && over.row === r.id }" :style="{ '--st': c.color }" :data-status="c.key"
          @dragenter="enter($event, drag?.row === r.id)" @dragover="overCell($event, c.key, r.id)" @dragleave="outOf($event, c.key, r.id)" @drop="dropOnCell($event, c.key, r)">
          <template v-for="x in c.cards" :key="x.id">
            <div v-if="here(c.key, r.id, x.id)" class="kb-placeholder" :style="{ height }"><span>{{ _t('放在這裡') }}</span></div>
            <Card :x="x" :act="act" :selecting="selecting" :picked="picked.has(x.id)" :held="lifted?.id === x.id" :flash="flashCard === x.id" />
          </template>
          <div v-if="here(c.key, r.id, null)" class="kb-placeholder" :style="{ height }"><span>{{ _t('放在這裡') }}</span></div>
        </div>
      </div>
      <p v-if="!rows.length" class="hint kb-lane-empty">{{ _t('沒有卡片') }}</p>
    </template>
  </div>
</template>
