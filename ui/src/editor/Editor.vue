<script setup>
/* The card editor (編輯卡片 / 新增卡片): head, the tabs 內容 / 留言 / 附件 / 活動紀錄, and the foot. Every field saves by itself as soon as it is
   changed. A new card (task: null) is filled in here, made with 建立, and the same window goes on. Opened by board-editor.js. */
import { computed, nextTick, onBeforeUnmount, onMounted, provide, ref, watch } from 'vue';
import { _t, cardAt, Icon, nameOf, popupOpen, toast, topModal, utcLocalDay, utcLocalFull } from '../tt.js';
import Blocked from './Blocked.vue';
import { EDITOR, makeEditor } from './card.js';
import Comments from './Comments.vue';
import Dates from './Dates.vue';
import Desc from './Desc.vue';
import Files from './Files.vue';
import Foot from './Foot.vue';
import Head from './Head.vue';
import Kind from './Kind.vue';
import Log from './Log.vue';
import Owner from './Owner.vue';
import Remind from './Remind.vue';
import Schedule from './Schedule.vue';
import Tags from './Tags.vue';
import { makeThreads } from './threads.js';
import Tree from './Tree.vue';

const props = defineProps({ kit: Object, card: Object, defaults: Object, giveBack: Function, end: Function });     // card: null for a new one; end(): takes the window away
const { kit } = props;
const ed = makeEditor(kit, props.card, props.defaults), { task, t, tab, saver, isRO, isHist, canEdit, canPlan, canAdd, canAssign } = ed;
provide(EDITOR, ed);

const wrap = ref(null), box = ref(null), body = ref(null), tabStrip = ref(null), bar = ref(null);
ed.wrap = () => wrap.value;
ed.onTop = () => topModal() === wrap.value;
ed.leaving = (node, fn) => kit.leaving(node, ed.onTop, fn);
ed.scrollTop = () => { body.value.scrollTop = 0; };

function startThreads() { ed.threads.value = makeThreads(ed); ed.threads.value.start(); }
if (task.value) startThreads();

// ---- tabs
const comments = computed(() => { const th = ed.threads.value; return th?.loaded.value ? th.cards.value.length : ''; });
const tabs = computed(() => [['content', _t('內容'), ''], ['comments', _t('留言'), comments.value, _t('建立卡片後可以留言')],
  ['files', _t('附件'), ed.fileList.value.length], ['log', _t('活動紀錄'), '', _t('建立卡片後才有活動紀錄')]].map(([key, name, n, later]) => ({ key, name, n, later: task.value ? null : later || null })));
ed.focusTab = k => box.value.querySelector(`#kb-ed-tab-${k}`)?.focus({ preventScroll: true });
async function setTab(k) {
  tab.value = k;
  if (k === 'log') ed.log?.load();                                   // each time it opens: what changed since
  await nextTick();
  ed.scrollTop();
  if (wrap.value.scrollTop > tabStrip.value.offsetTop) wrap.value.scrollTop = tabStrip.value.offsetTop;      // phones: the window scrolls as a whole
}
function tabKey(e, k) {
  if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
  e.preventDefault();
  const live = tabs.value.filter(x => !x.later).map(x => x.key), next = live[(live.indexOf(k) + (e.key === 'ArrowRight' ? 1 : -1) + live.length) % live.length];
  setTab(next);
  ed.focusTab(next);
}

const made = computed(() => (t.value.owner ? _t('{0} 建立於 ', nameOf(t.value.owner)) : _t('建立於 ')) + (t.value.created_at ? utcLocalFull(t.value.created_at) : '')
  + (t.value.completed_at ? _t(' · 完成於 {0}', utcLocalFull(t.value.completed_at)) : '')
  + (t.value.mentions?.length ? _t(' · 協作：{0}', t.value.mentions.map(nameOf).join(kit.SEP)) : ''));

// ---- closing: what is open is saved first; asked about when something was refused or is typed and not sent. after(): once it is closed
let closing = false, gone = false;
ed.requestClose = async after => {
  if (closing || gone) return;
  closing = true;
  try {
    if (!task.value) {
      if ((t.value.title || '').trim() && !(await kit.askBox(_t('這張新卡片還沒建立，關閉後剛才填的內容不會保留。仍要關閉？'), _t('不建立，關閉')))) return;
    } else {
      const a = document.activeElement, th = ed.threads.value;
      if (a !== document.body && wrap.value.contains(a)) a.blur?.();                    // dates, the tag box: used when they are left
      ed.title.save(); ed.desc.save();
      ed.rows.forEach(r => r.close());
      await Promise.all([saver.flush(), th.flush()]);
      if (gone) return;
      if ((saver.failed().length || th.failed().length || th.dirty()) && !(await kit.askBox(_t('有尚未儲存或送出的內容，仍要關閉？'), _t('仍要關閉')))) return;
    }
    if (gone) return;
    ed.close();
    after?.();
  } finally { closing = false; }
};
ed.close = () => {
  document.querySelectorAll('.kb-menu').forEach(m => m.close?.(false));
  props.end();
  props.giveBack();
};

// ---- a new card: 建立
const making = ref(false);
ed.create = async () => {
  if (making.value) return;                                          // Enter in the title once more: not a second card
  const title = (t.value.title || '').trim();
  if (!title) { ed.title.note(_t('請輸入標題')); ed.title.focus(); return; }
  ed.rows.forEach(r => r.close());
  ed.desc.save();
  const bad = saver.failed(), x = t.value;
  if (bad.length) { toast(bad[0][1].err.message, true); return; }
  const data = { title, description: (x.description || '').trim() || null, status: x.status, priority: x.priority || 'normal', start_at: x.milestone ? null : x.start_at, due_at: x.due_at,
    remind: x.remind ?? null, repeat: x.repeat || null, repeat_every: Math.min(365, Math.max(1, Number(x.repeat_every) || 1)), tags: x.tags || [], kind: x.kind || 'ops' };
  if (data.kind !== 'project' && x.project_id) data.project_id = x.project_id;
  if (x.outline_style) data.outline_style = x.outline_style;
  if (x.milestone) data.milestone = true;
  if (x.deps?.length) data.deps = kit.depsOut(x.deps);
  if (x.win) data.win = x.win;
  if (x.started_at) data.started_at = x.started_at;
  if (canAssign()) data.assignees = (x.assignees || []).map(p => p.username);
  const wrong = data.milestone && !data.due_at ? _t('里程碑需要到期日')
    : data.start_at && data.due_at && data.start_at.slice(0, 10) > data.due_at.slice(0, 10) ? _t('開始日不能晚於到期日')
    : data.repeat && !data.due_at ? _t('重複的卡片需要設定到期日') : null;
  if (wrong) { toast(wrong, true); ed.dates.openIt(); return; }
  making.value = true;
  let saved;
  try { saved = await kit.save(null, data); } catch (e) { toast(e.message, true); making.value = false; return; }
  const files = ed.files.waiting();
  let failed = 0;
  for (const f of files) { try { await kit.uploadFile(saved.id, f.file, 'card'); } catch (e) { failed++; toast(e.message, true); } }
  files.forEach(f => f.preview && URL.revokeObjectURL(f.preview));
  if (files.length) await kit.load(true).catch(() => {});
  toast(_t('已新增「{0}」', title) + (files.length ? _t('（{0} 個附件）', files.length - failed) : ''));
  if (data.due_at && data.remind !== null) kit.askPermission(true);
  making.value = false;
  if (gone) return;
  ed.fresh(kit.find(saved.id) || saved);                             // the same window goes on, now saving each change
  ed.files.reset();
  startThreads();
};

// ---- a change made elsewhere (other people, the sync of the standalone edition, the board): shown in what is not being edited
let soon = null;
function changed() {
  clearTimeout(soon);
  soon = setTimeout(() => {
    ed.boardChanged();
    const x = task.value && kit.find(task.value.id);
    if (!x) return;
    if (x !== task.value) ed.fresh(x);
    ed.threads.value?.sync(x);
    if (tab.value === 'log') ed.log?.load();
  }, 120);
}

// ---- files pasted or dropped: on 留言 into the comment being written, anywhere else to the card
const hot = ref(false);
const target = () => (tab.value === 'comments' ? (task.value && !isHist() ? ed.threads.value.composer?.addFiles : null) : canEdit() ? ed.files.add : null);
function take(files) {
  const to = target(), ok = kit.attachFiles(files);
  if (!to || !ok.length) return;
  to(ok);
  if (tab.value === 'content') toast(_t('已加入 {0} 個附件（在「附件」分頁）', ok.length));
}
function paste(e) {
  const files = [...(e.clipboardData?.items || [])].filter(i => i.kind === 'file');
  if (!files.length || !target()) return;
  e.preventDefault();
  take(files);
}
const hasFiles = e => [...(e.dataTransfer?.types || [])].includes('Files');
function enter(e) { if (hasFiles(e)) e.stopPropagation(); }           // not the portal's "add a program" overlay
function over(e) {
  if (!hasFiles(e)) return;
  e.stopPropagation(); e.preventDefault();
  hot.value = !!target();
  e.dataTransfer.dropEffect = hot.value ? 'copy' : 'none';
}
function out(e) { if (e.target === wrap.value || !wrap.value.contains(e.relatedTarget)) hot.value = false; }
function drop(e) {
  if (!hasFiles(e)) return;
  e.preventDefault(); e.stopPropagation();
  hot.value = false;
  take(e.dataTransfer.files);
}

// ---- keys: Esc closes, after an open field, menu, name list or dialog on top took it; Tab stays inside
function key(e) {
  if (popupOpen(e.key) || !ed.onTop()) return;
  if (e.key === 'Escape' && !e.defaultPrevented && !kit.ime(e)) { e.preventDefault(); ed.requestClose(); }
}
let tabKeys = null, first = null;
const here = { shut: () => ed.requestClose() };                     // while the window is open, the address of the page is this card's
const address = () => { if (task.value) cardAt.show(here, task.value.id); };
watch(() => task.value?.id, address);                                // a new card has been made
onMounted(() => {
  address();
  wrap.value.shut = after => ed.requestClose(after);                 // closeOpenWork() of board-controls.js
  wrap.value.cardId = () => task.value?.id ?? null;
  tabKeys = kit.tabInside(wrap.value, box.value);
  document.addEventListener('keydown', key);
  document.addEventListener('keydown', tabKeys);
  document.addEventListener('tt:tasks', changed);
  document.body.classList.add('modal-open');
  first = setTimeout(() => { if (task.value && isRO()) ed.focusTab('content'); else ed.title.focus(); }, 30);
});
onBeforeUnmount(() => {
  gone = true;
  cardAt.gone(here);
  clearTimeout(first); clearTimeout(soon);
  ed.threads.value?.stop();
  document.removeEventListener('keydown', key);
  document.removeEventListener('keydown', tabKeys);
  document.removeEventListener('tt:tasks', changed);
  if (![...document.querySelectorAll('.modal:not([hidden])')].some(m => m !== wrap.value)) document.body.classList.remove('modal-open');
});
</script>

<template>
  <div ref="wrap" class="modal kb-ed-modal" @mousedown.self="ed.requestClose()" @paste="paste" @dragenter="enter" @dragover="over" @dragleave="out" @drop="drop">
    <div ref="box" class="modal-card kb-ed" role="dialog" aria-modal="true" :aria-label="task ? _t('編輯卡片') : _t('新增卡片')">
      <Head @block="bar.edit()" />
      <Blocked ref="bar" />
      <div class="kb-ed-ro" :class="{ 'is-history': isHist() }" :hidden="!isRO()">
        <template v-if="isHist()"><span><Icon name="archive" /></span><span>{{ _t('歷史案件：{0} 結案，超過 {1}，只能檢視，不能修改或留言。', utcLocalDay(t.closed_at), kit.historyText()) }}</span></template>
        <template v-else><span><Icon name="lock" /></span><span>{{ canAdd() ? _t('你是這個專案的 PM：可以調整日期、排程與優先順序，也可以新增子任務；其他內容由負責人修改。每次調整都會通知負責人。') : canPlan() ? _t('你是 PM：可以調整日期、排程與優先順序，也可以把卡片歸到專案；其他內容由負責人修改。每次調整都會通知負責人。') : _t('唯讀：這張卡片你可以檢視與留言，不能修改。') }}</span></template>
      </div>
      <div ref="tabStrip" class="kb-ed-tabs" role="tablist" :aria-label="_t('卡片內容')">
        <button v-for="x in tabs" :id="'kb-ed-tab-' + x.key" :key="x.key" class="kb-ed-tab" type="button" role="tab" :aria-controls="'kb-ed-pane-' + x.key" :aria-selected="tab === x.key" :tabindex="tab === x.key ? 0 : -1"
          :disabled="!!x.later" :title="x.later || ''" @click="setTab(x.key)" @keydown="tabKey($event, x.key)"><span>{{ x.name }}</span><span class="kb-ed-tab-n">{{ x.n }}</span></button>
      </div>
      <div ref="body" class="kb-ed-body">
        <div id="kb-ed-pane-content" class="kb-ed-pane kb-ed-cols" role="tabpanel" aria-labelledby="kb-ed-tab-content" :hidden="tab !== 'content'">
          <div class="kb-ed-left">
            <Desc />
            <section class="kb-ed-sec kb-ed-props"><h2 class="kb-ed-h">{{ _t('屬性') }}</h2><Owner v-if="kit.meInfo.people" /><Dates /><Kind /><Tags /><Remind /></section>
            <Schedule />
            <p class="kb-ed-meta" :hidden="!task">{{ task ? made : '' }}</p>
          </div>
          <div class="kb-ed-right">
            <Tree v-if="ed.threads.value" />
            <template v-else><h2 class="kb-ed-subh">{{ _t('子任務') }}</h2><p class="kb-ed-muted">{{ _t('建立卡片後可以新增子任務') }}</p></template>
          </div>
        </div>
        <div id="kb-ed-pane-comments" class="kb-ed-pane" role="tabpanel" aria-labelledby="kb-ed-tab-comments" :hidden="tab !== 'comments'">
          <Comments v-if="ed.threads.value" /><p v-else class="kb-ed-muted kb-ed-pad">{{ _t('建立卡片後可以留言') }}</p>
        </div>
        <div id="kb-ed-pane-files" class="kb-ed-pane" role="tabpanel" aria-labelledby="kb-ed-tab-files" :hidden="tab !== 'files'"><Files :hot="hot && tab === 'files'" /></div>
        <div id="kb-ed-pane-log" class="kb-ed-pane" role="tabpanel" aria-labelledby="kb-ed-tab-log" :hidden="tab !== 'log'">
          <Log v-if="task" /><div v-else class="kb-ed-log"><p class="kb-ed-muted">{{ _t('建立卡片後才有活動紀錄') }}</p></div>
        </div>
      </div>
      <Foot :making="making" />
      <div class="kb-ed-dropmask" :hidden="!hot">{{ tab === 'comments' ? _t('放開：附加到留言') : _t('放開：加入卡片附件') }}</div>
    </div>
  </div>
</template>
