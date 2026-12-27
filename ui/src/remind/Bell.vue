<script setup>
/* What the bell opens: the notes for the one signed in, and the work that needs attention. */
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { _t, Icon, utcLocalShort } from '../tt.js';
import keepFocus from '../focus.js';
import Btn from '../parts/Btn.vue';
import useBells from './bells.js';

// kit: remindKit in board-alerts.js; button: the bell, which closes this with the function it gets by hold()
const props = defineProps({ kit: Object, button: Object, hold: Function, closed: Function, end: Function });
const { kit } = props, turn = useBells(kit);
const notes = computed(() => { void turn.value; return kit.notes.slice(0, 12).map(n => ({ n, id: n.id, read: !!n.read, text: n.text, at: utcLocalShort(n.created_at), icon: kit.noteIcon(n) })); });
const unread = computed(() => { void turn.value; return kit.notes.some(n => !n.read); });
const items = computed(() => { void turn.value; return kit.alerts().map(a => ({ a, key: kit.alertKey(a) })); });
const may = computed(() => { void turn.value; return kit.permission(); });

const box = ref(null), at = ref({});
function close() { props.closed(); props.end(); }
props.hold(close);
const go = fn => { close(); fn(); };
const outside = e => { if (!box.value.contains(e.target) && !props.button.contains(e.target)) close(); };
const key = e => {
  if (e.key !== 'Escape') return;
  if (box.value.contains(document.activeElement)) props.button.focus();        // else it would be on nothing
  close();
};
onMounted(() => {
  const r = props.button.getBoundingClientRect();
  at.value = { top: `${r.bottom + 8}px`, right: `${Math.max(8, Math.min(window.innerWidth - r.right - 8, window.innerWidth - box.value.offsetWidth - 8))}px` };       // under the bell, never past the left edge (phones)
  document.addEventListener('mousedown', outside);
  document.addEventListener('keydown', key);
});
onBeforeUnmount(() => { document.removeEventListener('mousedown', outside); document.removeEventListener('keydown', key); });
keepFocus(box);
</script>

<template>
  <div ref="box" class="bell-pop glass" role="dialog" :aria-label="_t('待辦提醒')" :style="at">
    <template v-if="notes.length">
      <div class="bell-head"><strong>{{ _t('通知') }}</strong><button v-if="unread" class="section-link" type="button" @click="kit.markRead(kit.notes, {})">{{ _t('全部已讀') }}</button><span v-else class="badge">0</span></div>
      <div class="bell-list bell-notes">
        <button v-for="x in notes" :key="x.id" class="bell-item bell-note" :class="{ 'is-read': x.read }" type="button" :data-key="'n' + x.id" @click="go(() => kit.openNote(x.n))">
          <span class="bell-kind kind-note"><Icon :name="x.icon" /></span><span class="bell-text"><strong>{{ x.text }}</strong><small>{{ x.at }}</small></span>
        </button>
      </div>
    </template>
    <div class="bell-head"><strong>{{ _t('待辦提醒') }}</strong><span class="badge">{{ items.length }}</span></div>
    <div class="bell-list">
      <button v-for="{ a, key: k } in items" :key="k" class="bell-item" :class="'kind-' + a.kind" type="button" :data-key="k" @click="go(() => kit.openEditor(a.card || a.t))">
        <span class="bell-kind">{{ kit.KIND[a.kind] }}</span><span class="bell-text"><strong>{{ a.t.title }}</strong><small>{{ a.text }}</small></span>
      </button>
      <div v-if="!items.length" class="bell-empty">{{ _t('目前沒有需要注意的待辦 🎉') }}</div>
    </div>
    <p v-if="may.hint" class="hint">{{ may.hint }}</p>
    <div class="bell-foot"><Btn v-if="may.ask" class="btn-sm" icon="bell" @click="kit.askPermission()">{{ _t('開啟桌面通知') }}</Btn><span class="spacer" /><Btn class="btn-sm" kind="ghost" icon="kanban" href="/#/board" @click="close">{{ _t('開啟看板') }}</Btn></div>
  </div>
</template>
