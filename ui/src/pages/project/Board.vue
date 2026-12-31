<script setup>
/* The work of the project on every level, and its everyday cards, by status. Dragged to another column, an item gets that status. */
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue';
import { _t, api, dragGhost, toast, wbs } from '../../tt.js';
import keepFocus from '../../focus.js';
import HelpTip from '../../parts/HelpTip.vue';

const props = defineProps({ data: Object, archived: Boolean, board: Object, kit: Object, openRow: Function, openCard: Function });
const emit = defineEmits(['moved']);
const { day, md, st, closed, column, cardChips } = props.kit;
const TIP = {
  board: _t('每張小卡是專案裡的一項工作（各層都有），依狀態分欄。把卡拖到其他欄就改它的狀態；上層的狀態、完成度會自動彙總。點一下卡片在導覽視窗打開。'),
  code: _t('卡片左下的標示是階層前綴（例如 A1、一、），由專案卡的「階層前綴」決定，看得出它在第幾層。'),
  phase: _t('紫色標籤是它所屬的階段（第一層），方便在同一欄裡分辨是哪個階段的工作。'),
  summary: _t('「摘要」是底下還有工作的項目：狀態由下層彙總，不能拖；要改狀態，請拖它底下的工作。'),
  ops: _t('「一般卡」是歸屬這個專案的日常卡片，拖動會改那張卡片本身的狀態。過期未結案與週期工作的一般卡放在「進行中」欄；放回原來的欄位，狀態不會變。'),
  done: _t('「完成」欄也包含已取消的項目。'),
};

// What is drawn. New data waits while a card is being dragged: the browser forgets the drag when that card is drawn again.
const shown = shallowRef(props.data), over = ref(null);           // over: the column under the dragged card
let dragging = false, from = null;                                // from: the column it was taken from
watch(() => props.data, d => { if (!dragging) shown.value = d; });

/** → [{ key, title, status, sum, chips: [[text, class, title], …], who, open }] */
const items = computed(() => {
  const { card, cards, rows, path, today } = shown.value;
  const cardOf = new Map([card, ...cards].map(c => [c.id, c])), byId = new Map(rows.map(r => [r.id, r]));
  const codes = new Map([...cardOf.keys()].map(id => [id, wbs.paths(rows.filter(r => r.card === id))]));
  const summary = new Set(rows.map(r => r.parent));                // its status follows the work below
  const drawn = rows.filter(r => !r.milestone), shows = new Set(drawn.map(r => r.card));     // an everyday card with items below is shown by them
  return [...drawn.map(r => {
    const ids = path(r), level = ids.length + 1, sum = summary.has(r.id), late = r.due_at && day(r.due_at) < today && !closed(r.status);
    const phase = r.card === card.id ? byId.get(ids[0]).title : cardOf.get(r.card).title;
    return { key: 's:' + r.id, title: r.title, status: r.status, sum, who: r.assignee?.name, open: () => props.openRow(r), chips: [
      sum && [_t('摘要'), 'pj-sum'], [wbs.label(wbs.styleOf(cardOf.get(r.card)), codes.get(r.card).get(r.id)) || '', '', _t('第 {0} 層', level)], phase && level > 2 && [phase, 'pj-phase'],
      r.due_at && (late ? [_t('逾期 {0} 天', today - day(r.due_at)), 'due-overdue'] : [_t('{0} 到期', md(r.due_at))])].filter(Boolean) };
  }), ...cards.filter(t => !shows.has(t.id)).map(t => ({ key: 't:' + t.id, title: t.title, status: t.status, open: () => props.openCard(t), chips: cardChips(t) }))];
});
const cols = computed(() => ['planning', 'new', 'ongoing', 'pending', 'onhold', 'complete'].map(key => ({ key, ...st(key),
  items: items.value.filter(x => column(x.status) === key) })));

/** Empty columns are strips, as on the main board, so that the others fit on the screen; a card can be dropped on a strip. */
const strip = c => !c.items.length && items.value.length > 0;
const grid = computed(() => (cols.value.some(strip) ? cols.value.map(c => (strip(c) ? '52px' : 'minmax(var(--pj-col), 1fr)')).join(' ') : ''));

// ------------------------------------------------------------------ dragging
function start(e, x) {
  e.dataTransfer.setData('text/plain', x.key);
  dragGhost(e, x.title, _t('目前：{0}　放到要改的狀態', st(x.status).zh), st(x.status).color);
  dragging = true;
  from = column(x.status);
  requestAnimationFrame(() => { if (dragging) document.body.classList.add('kb-is-dragging'); });   // not at once: the browser would give the drag up
}
function end() {
  dragging = false;
  from = null;
  over.value = null;
  document.body.classList.remove('kb-is-dragging');
  shown.value = props.data;
}
onBeforeUnmount(end);
const leave = (e, key) => { if (over.value === key && !e.currentTarget.contains(e.relatedTarget)) over.value = null; };
function drop(e, status) {
  const [kind, id] = (e.dataTransfer.getData('text/plain') || '').split(':');
  const was = from;
  end();
  if (props.archived || was === status) return;       // put back: it stays as it is
  const send = async job => {
    try {
      await job();
      await props.board.load(true);
      await props.board.ganttRows(true);
      emit('moved');
    } catch (err) { toast(err.message, true); }
  };
  if (kind === 's') {
    const byId = new Map(shown.value.rows.map(r => [r.id, r])), r = byId.get(+id);
    if (!r) return;                                // deleted by someone meanwhile
    if (props.board.canceledAbove([props.board.find(r.card)?.status, ...shown.value.path(r).slice(0, -1).map(x => byId.get(x).status)], status)) return;
    send(() => api(`/api/tasks/${r.card}/comments/${r.id}/task`, { method: 'PUT', body: { status } }));
  } else if (kind === 't') {
    const t = props.board.find(+id);
    if (t && !props.board.confirmClosing(status, t.title, props.board.openSubs(t))) return;
    props.board.choosing(status, was, t?.title, t ? props.board.alongSubs(t, status) : 0, more => send(() => props.board.save(+id, { status, ...more })));
  }                                                // else something else was dropped here
}

const box = ref(null);
keepFocus(box);
</script>

<template>
  <p class="hint">{{ archived ? _t('這個專案結案時各層工作（階段 A、B… 與底下的工作）與歸屬的一般卡的狀態（歷史案件，只能檢視）。') : _t('這個專案的各層工作（階段 A、B… 與底下的工作）與歸屬的一般卡，依狀態分欄；拖到其他欄改狀態，上層狀態會自動彙總。') }}</p>
  <div class="pj-legend">
    <span>{{ _t('怎麼用') }}<HelpTip :text="TIP.board" /></span>
    <span><span class="kb-chip">A1</span><HelpTip :text="TIP.code" /></span>
    <span><span class="kb-chip pj-phase">{{ _t('階段') }}</span><HelpTip :text="TIP.phase" /></span>
    <span><span class="kb-chip pj-sum">{{ _t('摘要') }}</span><HelpTip :text="TIP.summary" /></span>
    <span><span class="kb-chip">{{ _t('一般卡') }}</span><HelpTip :text="TIP.ops" /></span>
  </div>
  <div ref="box" class="kb pj-kb" :style="{ gridTemplateColumns: grid }">
    <section v-for="c in cols" :key="c.key" class="kb-col" :class="{ 'drop-over': over === c.key, 'kb-col-empty': strip(c) }" :style="{ '--st': c.color }" :data-status="c.key"
      :title="strip(c) ? `${c.label}${c.zh ? `（${c.zh}）` : ''}` : null"
      @dragover.prevent="over = c.key" @dragleave="leave($event, c.key)" @drop.prevent="drop($event, c.key)">
      <header class="kb-col-head">
        <span class="kb-dot" /><span class="kb-name"><strong>{{ c.label }}</strong><span class="kb-zh">{{ c.zh }}</span></span>
        <HelpTip v-if="c.key === 'complete'" :text="TIP.done" />
        <span class="kb-count">{{ c.items.length }}</span>
      </header>
      <div class="kb-list">
        <article v-for="x in c.items" :key="x.key" class="kb-card pj-item" :class="{ 'is-summary': x.sum }" :draggable="!archived && !x.sum" tabindex="0" :data-key="x.key"
          :title="x.sum ? _t('摘要：狀態由下層彙總，不能拖') : null" @click="x.open()" @dragstart="start($event, x)" @dragend="end">
          <div class="kb-card-title"><span>{{ x.title }}</span></div>
          <div class="kb-chips"><span v-for="[text, kind, title] in x.chips" :key="kind + text" class="kb-chip" :class="kind" :title="title">{{ text }}</span></div>
          <div v-if="x.who" class="hint">{{ x.who }}</div>
        </article>
        <div v-if="!c.items.length" class="kb-empty">{{ archived ? '—' : _t('拖曳到這裡') }}</div>
        <div v-if="over === c.key && !archived" class="kb-placeholder"><span>{{ _t('放在這裡') }}</span></div>
      </div>
    </section>
  </div>
</template>
