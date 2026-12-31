<script setup>
/* 任務視窗: the subtasks of one card, level by level. At the top where one is, 搜尋 and the save status; then two columns, and the item that is shown (the card
   itself when there is none). Every field saves by itself. Keys while no box has the focus: ↑ ↓ the same level, ← up, → down, / search. Opened by board-window.js. */
import { onBeforeUnmount, onMounted, provide, ref, shallowRef, watch } from 'vue';
import { EDITOR } from '../editor/card.js';
import { _t, cardAt, popupOpen } from '../tt.js';
import Columns from './Columns.vue';
import Item from './Item.vue';
import { makeNav } from './nav.js';
import Overview from './Overview.vue';
import Top from './Top.vue';

const props = defineProps({ kit: Object, card: Object, start: Number, giveBack: Function, end: Function });      // start: the item to show; end(): takes the window away
const { kit } = props;
const nav = makeNav(kit, props.card, props.start ?? null), { loaded, error, cur, current, note } = nav, th = shallowRef(nav);
provide(EDITOR, { kit, nav, threads: th });
const wrap = ref(null), box = ref(null), panes = ref(null);
nav.wrap = () => wrap.value;
nav.panes = () => panes.value;

// ---- closing: what is open is saved first; asked about when something was refused or is typed and not sent. after(): once it is closed
let closing = false, gone = false;
nav.requestClose = async after => {
  if (closing || gone) return;
  closing = true;
  try {
    const a = document.activeElement;
    if (wrap.value.contains(a) && a.matches('input')) a.blur();      // a date, the estimate: used when they are left
    if (nav.titleEditing.value != null) nav.commitTitle(false);
    if (nav.descEditing.value != null) nav.commitDesc(false);
    await nav.flush();
    if (gone || ((nav.failed().length || nav.dirty()) && !(await kit.askBox(_t('有尚未儲存或送出的內容，仍要關閉？'), _t('仍要關閉'))))) return;
    document.querySelectorAll('.kb-menu').forEach(m => m.close?.(false));
    props.end();
    props.giveBack();
    after?.();
  } finally { closing = false; }
};

// ---- keys
function key(e) {
  if (e.key === 'Escape' && !e.defaultPrevented && !kit.ime(e) && nav.onTop() && !popupOpen(e.key)) { e.preventDefault(); nav.requestClose(); }
}
/** The arrows and /, before the page behind sees them. A menu and the picture viewer, on top of the window, keep theirs. */
function move(e) {
  if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', '/'].includes(e.key) || e.altKey || e.ctrlKey || e.metaKey || (e.shiftKey && e.key !== '/') || kit.ime(e) || e.defaultPrevented) return;
  if (!nav.onTop() || popupOpen(e.key) || document.querySelector('.kb-menu, .help-bubble')) return;
  const a = document.activeElement, c = current.value;
  if (nav.isField(a) || a?.closest('.rt, .kb-nav-editing')) return;
  if (e.key === '/') { e.preventDefault(); e.stopPropagation(); nav.search.focus(); return; }
  let to;                                                           // undefined: nowhere to go
  if (e.key === 'ArrowRight') to = nav.kidsOf(c?.id ?? null)[0]?.id;
  else if (c && e.key === 'ArrowLeft') to = c.task_parent_id || null;
  else if (c) { const level = nav.kidsOf(c.task_parent_id || null); to = level[level.findIndex(x => x.id === c.id) + (e.key === 'ArrowDown' ? 1 : -1)]?.id; }
  if (!loaded.value || to === undefined) return;
  e.preventDefault(); e.stopPropagation();
  nav.go(to, { key: true });
}

// ---- files pasted or dropped: to the item shown
const hot = ref(false);
const target = () => { const c = current.value; return c?.can_edit_body && !nav.hist() ? c : null; };
function take(list) { const c = target(), ok = c ? kit.attachFiles(list) : []; if (ok.length) nav.addFiles(c, ok); }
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
  e.preventDefault(); e.stopPropagation();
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

// ---- a change made elsewhere (other people, the sync of the standalone edition, the board)
let soon = null, tabKeys = null;
function changed() { clearTimeout(soon); soon = setTimeout(nav.changed, 120); }
const here = { shut: () => nav.requestClose() };                     // while the window is open, the address of the page is that of the item shown
const address = () => cardAt.show(here, nav.id + (cur.value == null ? '' : '/s/' + cur.value));
watch(cur, address);
onMounted(() => {
  address();
  wrap.value.shut = after => nav.requestClose(after);                // closeOpenWork() of board-controls.js
  tabKeys = kit.tabInside(wrap.value, box.value);
  document.addEventListener('keydown', move, true);
  document.addEventListener('keydown', key);
  document.addEventListener('keydown', tabKeys);
  document.addEventListener('tt:tasks', changed);
  document.body.classList.add('modal-open');
  nav.start();
});
onBeforeUnmount(() => {
  gone = true;
  cardAt.gone(here);
  clearTimeout(soon);
  nav.stop();
  document.removeEventListener('keydown', move, true);
  document.removeEventListener('keydown', key);
  document.removeEventListener('keydown', tabKeys);
  document.removeEventListener('tt:tasks', changed);
  if (![...document.querySelectorAll('.modal:not([hidden])')].some(m => m !== wrap.value)) document.body.classList.remove('modal-open');
});
const keys = _t('鍵盤：{0} 同層切換，{1} 上一層，{2} 下一層，{3} 搜尋，{4} 先關選單', '<kbd>↑</kbd> <kbd>↓</kbd>', '<kbd>←</kbd>', '<kbd>→</kbd>', '<kbd>/</kbd>', '<kbd>Esc</kbd>');
</script>

<template>
  <div ref="wrap" class="modal kb-nav-modal" @mousedown.self="nav.requestClose()" @paste="paste" @dragenter="enter" @dragover="over" @dragleave="out" @drop="drop">
    <div ref="box" class="modal-card kb-nav" role="dialog" aria-modal="true" :aria-label="_t('任務視窗')">
      <div class="kb-nav-toast" role="status" :hidden="!note">{{ note }}</div>
      <Top />
      <div class="kb-nav-ro" role="note" :hidden="!nav.readOnly.value">{{ nav.readOnly.value }}</div>
      <div ref="panes" class="kb-nav-panes" :class="{ 'is-root': loaded && !current }">
        <Columns />
        <div class="kb-nav-detail" role="region" :aria-label="_t('內容')">
          <p v-if="!loaded" class="kb-nav-empty">{{ error || _t('載入中…') }}</p>
          <Item v-else-if="current" :key="cur" :c="current" /><Overview v-else />
        </div>
      </div>
      <!-- eslint-disable-next-line vue/no-v-html -- a translated text with the names of the keys -->
      <div class="kb-nav-foot"><span class="kb-nav-keys" v-html="keys" /><span class="spacer" /><span>{{ _t('每個欄位改了就存；換任務不會重畫整個視窗，捲動位置保留') }}</span></div>
      <div class="kb-nav-dropmask" :hidden="!hot">{{ hot ? _t('放開：附加到 {0}', nav.nameOf(current)) : '' }}</div>
    </div>
  </div>
</template>
