<script setup>
/* One subtask in the tree: grip, ▸, number, status, title, overdue, who, due, done / total; ⋯ when open. */
import { computed } from 'vue';
import { _t, Avatar, Icon, lang, toast } from '../tt.js';
import { useEditor } from './card.js';
import MenuButton from './MenuButton.vue';
import Rename from './Rename.vue';

const props = defineProps({ x: Object, act: Object, held: Boolean, drop: String });       // x: { c, depth, has, folded, exp }
const ed = useEditor(), { kit, isHist } = ed, th = ed.threads.value;
const { CLOSED, STATUS } = kit;

const c = computed(() => props.x.c), s = computed(() => c.value.task);
const view = f => th.view(c.value, f);
const key = computed(() => view('status') || 'new'), st = computed(() => STATUS[key.value] || STATUS.new);
const due = computed(() => view('due_at')), time = computed(() => kit.timing({ status: key.value, due_at: due.value }));
const code = computed(() => th.code(c.value.id)), title = computed(() => th.titleOf(c.value));
const open = computed(() => th.openId.value === c.value.id);
const rename = computed(() => open.value && s.value.can_edit && !isHist());
const movable = computed(() => th.filter.value === 'all' && th.canOrder(c.value.task_parent_id || null));
const kids = computed(() => th.kidsOf(c.value.id).filter(k => k.task.status !== 'canceled'));
const who = computed(() => view('assignee'));

function press() {
  if (!rename.value) { props.act.toggle(c.value); return; }
  th.renaming.value = c.value.id;
  th.focusOn(`ren:${c.value.id}`);
}
function row(e) { if (!e.target.closest('button, input, a, textarea, select, .rt')) props.act.toggle(c.value); }
function keys(e) {
  if (!e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') || e.target.matches('input, textarea, select')) return;
  e.preventDefault(); e.stopPropagation();
  props.act.move(c.value, e.key === 'ArrowUp' ? -1 : 1);
}
async function toComment() {
  if (!confirm(_t('把「{0}」改回一般留言？（工時記錄會保留）', s.value.title))) return;
  th.openId.value = null;
  if (await th.put(c.value, { is_task: false })) toast(_t('已改回一般留言（在「留言」分頁）'));
}
const more = button => { const x = c.value; return [
  { text: _t('在任務視窗開啟 →'), run: () => th.inWindow(x) },
  x.can_make_task && !isHist() ? { text: _t('轉成卡片'), run: () => kit.toCard(x, th.converter) } : null,
  kit.canMoveSub(x, th.mover) ? { text: _t('移到其他主項…'), run: () => kit.movePicker(button, x, th.mover) } : null,
  !x.task_parent_id && x.can_make_task && !props.x.has && !isHist() ? { text: _t('改回一般留言'), run: toComment } : null,
  x.can_delete && !isHist() ? { text: _t('刪除'), danger: true, run: () => th.remove(x) } : null,
]; };
</script>

<template>
  <div class="kb-ed-trow" :class="{ 'is-open': open, 'is-closed': CLOSED.has(key), 'is-main': !x.depth, dragging: held, 'drop-before': drop === 'before', 'drop-after': drop === 'after' }" :style="{ '--d': x.depth }" :data-id="c.id"
    :draggable="movable" :data-drop="movable ? _t('放在這裡') : null" @click="row" @keydown="keys" @dragstart="act.take($event, c)" @dragend="act.end()" @dragover="act.over($event, c)" @drop="act.drop($event, c)">
    <span class="kb-ed-tmain">
      <span v-if="movable" class="kb-ed-tgrip" aria-hidden="true" :title="_t('拖曳調整順序（或 Alt+↑/↓）')"><Icon name="grip" /></span>
      <button v-if="x.has" class="kb-ed-tchev" type="button" :data-k="'chev:' + c.id" :aria-expanded="x.exp" :aria-label="x.exp ? _t('收合 {0}', code || s.title) : _t('展開 {0}', code || s.title)" @click="act.chevron(x)">{{ x.exp ? '▾' : '▸' }}</button>
      <span v-else class="kb-ed-tchev" aria-hidden="true" />
      <span class="kb-ed-tcode">{{ code }}</span>
      <span class="kb-ed-tst" :style="{ '--c': st.color }">{{ lang === 'en' ? st.label : st.zh }}</span>
      <Rename v-if="th.renaming.value === c.id" :c="c" />
      <button v-else class="kb-ed-ttitle" type="button" :data-k="'title:' + c.id" :aria-expanded="open" :title="rename ? _t('點一下改名（Esc 收起）') : open ? _t('收起') : movable ? _t('點一下展開編輯；Alt+↑/↓ 調整順序') : _t('點一下展開編輯')" @click="press">{{ title }}</button>
    </span>
    <span class="kb-ed-tmeta">
      <span v-if="s.priority === 'high'" class="kb-ed-tflag" :title="_t('高優先')"><Icon name="flag" /></span>
      <span v-if="due && s.remind != null && !CLOSED.has(key)" class="kb-ed-tbell kb-ed-rowmeta" :title="_t('提醒：{0}', kit.fmtMoment(kit.remindMoment({ ...s, due_at: due })))"><Icon name="bell" /></span>
      <span v-if="x.folded && x.has" class="kb-ed-tplus" :title="_t('已結案，下層收合')">+{{ th.below(c.id).length }}</span>
      <span v-if="time.due === 'overdue'" class="kb-ed-tlate">{{ time.dueText }}</span>
      <template v-if="kit.meInfo.people"><Avatar v-if="who" class="kb-ed-rowmeta" :of="who" :size="20" /><span v-else class="kb-ed-tnobody kb-ed-rowmeta" aria-hidden="true" /></template>
      <span class="kb-ed-tdue kb-ed-rowmeta" :class="'due-' + (time.due || '')">{{ due ? kit.fmt(due) : '' }}</span>
      <span class="kb-ed-tprog kb-ed-rowmeta">{{ x.has ? `${kids.filter(k => k.task.status === 'complete').length}/${kids.length}` : '' }}</span>
      <MenuButton v-if="open" class="kb-ed-tmore" :data-k="'more:' + c.id" :aria-label="_t('更多：{0}', code || s.title)" :title="_t('更多')" :items="more" :name="_t('更多')">⋯</MenuButton>
    </span>
  </div>
</template>
