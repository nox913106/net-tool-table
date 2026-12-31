<script setup>
/* The top of the editor: what it is, the title, status and priority, 在任務視窗開啟, ⋯ and ×. */
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue';
import { _t, cardAt, esc, Icon, nameOf, svg, toast } from '../tt.js';
import { useEditor } from './card.js';
import FieldError from './FieldError.vue';
import MenuButton from './MenuButton.vue';

const emit = defineEmits(['block']);                      // ⛔ 標記卡住… was chosen
const ed = useEditor(), { kit, task, t, shown, canEdit, canPlan, canMove, isRO, isHist, saver, commit, titleNote } = ed;
const project = computed(() => (shown('kind') || 'ops') === 'project');
const label = computed(() => `${!task.value ? _t('新增卡片') : isHist() ? _t('歷史案件') : isRO() ? _t('檢視卡片') : _t('編輯卡片')} // ${project.value ? _t('專案') : _t('維運')}`);

// ---- the title: pressed, a box; Enter or leaving it saves, Esc puts it back. A new card: always a box, Enter makes the card.
const box = ref(null), input = ref(null), h1 = ref(null);
const editing = ref(false), text = ref('');
let base = null, forced = false, unwatch = null, noteTimer = null;     // forced: opened by a refused save (not by a press), closes when that is gone

function start(value, byFailure) {
  editing.value = true;
  forced = byFailure;
  base = shown('title');
  text.value = value ?? base ?? '';
  unwatch = ed.leaving(box.value, () => save());
}
function end() { editing.value = false; forced = false; base = null; unwatch?.(); unwatch = null; }
const focusTitle = async () => { await nextTick(); h1.value?.focus(); };
async function edit() {
  if (!canEdit() || editing.value) return;
  start(null, false);
  await nextTick();
  input.value?.focus(); input.value?.select();
}
function save() {
  if (!editing.value) return;
  const v = text.value.trim(), was = base;
  if (!v) { saver.drop('title'); note(_t('標題不能空白，已改回原本的標題')); end(); return; }
  if (v === (was || '').trim()) { saver.drop('title'); end(); return; }
  end();
  commit('title', { title: v }, { match: () => ({ title: was }) });
}
function note(msg) {
  titleNote.value = msg;
  clearTimeout(noteTimer);
  noteTimer = setTimeout(() => { titleNote.value = ''; }, 4000);
}
function type(e) { if (task.value) text.value = e.target.value; else ed.set({ title: e.target.value }); }
function key(e) {
  if (kit.ime(e)) return;
  if (e.key === 'Enter') { e.preventDefault(); if (task.value) { save(); focusTitle(); } else ed.create(); }
  else if (e.key === 'Escape' && task.value) { e.preventDefault(); e.stopPropagation(); saver.drop('title'); end(); focusTitle(); }
}
watch(() => ed.failOf('title'), f => {
  if (f && f.kind !== 'conflict') { if (task.value && !editing.value) start(f.job?.view?.title, true); }
  else if (forced) end();
});
ed.reverts.push([['title'], end]);
ed.title = { save, note, focus: () => (input.value || h1.value)?.focus(), typed: () => (editing.value ? text.value.trim() : '') };
onBeforeUnmount(() => { unwatch?.(); clearTimeout(noteTimer); });

// ---- status, priority
const status = computed(() => kit.STATUS[shown('status')] || kit.STATUS.new);
const priority = computed(() => shown('priority') || 'normal');
const priorityName = computed(() => (kit.PRIORITIES.find(p => p[0] === priority.value) || kit.PRIORITIES[1])[1]);
function setStatus(v) {
  const was = shown('status');
  if (!task.value) { commit('status', { status: v }); return; }
  if (v !== was && !kit.confirmClosing(v, t.value.title, kit.openSubs(t.value))) return;
  kit.choosing(v, was, t.value.title, kit.alongSubs(t.value, v), more => commit('status', { status: v, ...more }, { view: { status: v }, match: () => ({ status: t.value.status }) }));
}
const statuses = () => [
  task.value && kit.isSummary(t.value) && t.value.status !== 'canceled' ? { hint: kit.SUMMARY_HINT } : null,
  ...kit.STATUSES.map(s => ({ text: kit.statusText(s), c: s.color, on: shown('status') === s.key, run: () => setStatus(s.key) }))];
const priorities = () => kit.PRIORITIES.map(([v, name]) => ({ html: (v === 'high' ? svg('flag') : '') + esc(name), on: priority.value === v,
  run: () => v !== priority.value && commit('priority', { priority: v }) }));

// ---- the project it belongs to (a project belongs to none)
const projects = () => ed.tasks().filter(x => kit.isProject(x) && x.id !== task.value?.id && !x.history).sort((a, b) => (a.rank ?? 1e9) - (b.rank ?? 1e9));
const belongs = computed(() => shown('project_id') || null);
const projectName = computed(() => (belongs.value ? ed.tasks().find(x => x.id === belongs.value)?.title || _t('其他專案') : ''));
/** its PMs besides me: they see the card and may change when it is done */
const pms = computed(() => {
  ed.tasks();
  const own = new Set([t.value.owner, ...(shown('assignees') || [])].map(p => p?.id));             // they see their card anyhow
  return belongs.value && canMove() ? kit.otherPms(belongs.value).filter(p => !own.has(p.id)).map(nameOf).join(_t('、')) : '';
});
const setProject = v => v !== belongs.value && commit('project_id', { project_id: v || 0 }, { view: { project_id: v } });
/** The PM of a project may only take somebody else's card out of it; then it is out of their sight. (By level: any project, as its editor.) */
async function takeOut() {
  if (!await kit.askBox(_t('把這張卡片移出「{0}」？', projectName.value) + '\n' + _t('這是別人的卡片：移出後你可能看不到它，也只有負責人可以放回來。負責人會收到通知。'), _t('移出專案'))) return;
  await saver.flush();
  try {
    const r = await kit.assignProjects([{ id: task.value.id, project_id: null, was: belongs.value }]);
    if (!r.moved.length) { toast(_t('沒有移出：別人剛改過所屬專案'), true); return; }
    toast(_t('已移出專案'));
    ed.close();
  } catch (e) { toast(e.message, true); }
}
const choices = () => (canMove() ? [
  { hint: projects().length ? kit.TIPS.project : _t('還沒有專案：先新增一張類型是「專案」的卡片') },
  projects().some(p => kit.otherPms(p.id).length) ? { hint: _t('放進有 PM 的專案後，PM 會看得到這張卡片，並可以調整時程。') } : null,
  { text: _t('不歸屬任何專案'), on: !belongs.value, run: () => setProject(null) },
  ...projects().map(p => ({ text: kit.otherPms(p.id).length ? _t('{0}（PM：{1}）', p.title, kit.otherPms(p.id).map(nameOf).join(_t('、'))) : p.title, on: belongs.value === p.id, run: () => setProject(p.id) }))]
  : [{ text: _t('移出這個專案…'), run: takeOut }]);

// ---- ⋯
function more() {
  const flag = !kit.CLOSED.has(t.value.status) && canEdit(), id = task.value.id;
  return [
    flag ? { text: t.value.blocked ? _t('修改卡住原因…') : _t('⛔ 標記卡住…'), run: () => emit('block') } : null,
    window.TTAI?.on ? { html: svg('sparkles') + esc(_t('AI 建議')), run: () => TTAI.suggest({ card_id: id, title: t.value.title }, canEdit() ? v => ed.desc.edit(v) : null) } : null,
    window.TTAI?.on && window.TTAIPM && !isHist() ? { html: svg('sparkles') + esc(_t('賈維斯')), run: () => TTAIPM.open(id, { target: { card: id, sub: null } }) } : null,
    { html: svg('link') + esc(_t('複製連結')), run: () => cardAt.copy(id) },
  ];
}
const inWindow = () => ed.requestClose(() => kit.openNavigator(kit.find(task.value.id) || task.value));
</script>

<template>
  <div class="kb-ed-head">
    <p class="kb-ed-label">{{ label }}</p>
    <div ref="box" class="kb-ed-titlebox kb-ed-errable" :class="{ 'is-invalid': ed.invalid(['title']) }">
      <input v-if="!task || editing" ref="input" class="input kb-ed-title-in" maxlength="200" :aria-label="_t('標題')" :placeholder="_t('要做什麼？')" :value="task ? text : t.title" @input="type" @keydown="key">
      <h1 v-else-if="canEdit()" ref="h1" class="kb-ed-title can-edit" tabindex="0" role="button" :title="_t('點一下編輯')" @click="edit" @keydown.enter.prevent="edit" @keydown.space.prevent="edit">{{ shown('title') || '' }}</h1>
      <h1 v-else class="kb-ed-title">{{ shown('title') || '' }}</h1>
    </div>
    <MenuButton class="kb-ed-chip kb-ed-st" :class="{ 'is-static': !canEdit() }" :style="{ '--c': status.color }" :disabled="!canEdit()" :title="canEdit() ? _t('狀態（點一下修改）') : _t('狀態')" :items="statuses" :name="_t('狀態')">
      <span class="kb-ed-chip-dot" aria-hidden="true" /><span>{{ kit.statusText(status) }}</span>
    </MenuButton>
    <MenuButton class="kb-ed-chip" :class="{ 'is-high': priority === 'high', 'is-static': !canPlan() }" :disabled="!canPlan()" :items="priorities" :name="_t('優先順序')">
      <Icon v-if="priority === 'high'" name="flag" /><span>{{ _t('優先：{0}', priorityName) }}</span>
    </MenuButton>
    <button class="kb-ed-hbtn is-strong" type="button" :hidden="!task" :title="_t('任務視窗：子任務由左至右逐層展開')" @click="inWindow">{{ _t('在任務視窗開啟') }}</button>
    <!-- as one: × never ends up alone on a line of its own -->
    <span class="kb-ed-hact">
      <MenuButton class="kb-ed-hbtn kb-ed-icon kb-ed-more" :hidden="!task" :aria-label="_t('更多')" :title="_t('更多')" :items="more" :name="_t('更多')">⋯</MenuButton>
      <button class="kb-ed-hbtn kb-ed-icon kb-ed-x" type="button" :aria-label="_t('關閉視窗')" :title="_t('關閉視窗')" @click="ed.requestClose()"><Icon name="x" /></button>
    </span>
    <div v-if="task || (!project && canMove())" class="kb-ed-projline">
      <MenuButton v-if="!project && (canMove() || belongs)" class="kb-ed-chip kb-ed-proj" :class="{ 'is-static': !canPlan(), 'is-none': !belongs }" :disabled="!canPlan()" :items="choices" :name="_t('歸屬專案')">
        <Icon name="folder" /><span>{{ projectName ? _t('歸屬專案：{0}', projectName) : _t('歸屬專案：無') }}</span>
      </MenuButton>
      <span v-if="pms && !project" class="kb-ed-projpm">{{ _t('PM {0} 看得到這張卡片，可以調整時程', pms) }}</span>
      <button v-if="task" class="kb-ed-chip kb-copylink" type="button" :title="_t('複製這張卡片的連結：貼給同事，點開就是這張卡片（對方要有權限看到它）')" @click="cardAt.copy(task.id)"><Icon name="link" /><span>{{ _t('複製連結') }}</span></button>
    </div>
    <div class="kb-ed-err" role="alert" :hidden="!titleNote">{{ titleNote }}</div>
    <FieldError :keys="['title']" />
    <FieldError :keys="['status', 'priority', 'project_id']" drop />
  </div>
</template>
