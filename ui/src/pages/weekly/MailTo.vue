<script setup>
/* Recipients like in Outlook: typing searches the address book (accounts here, AD / Entra), a choice or a typed address
   becomes a bubble with ✕. `of`: from useRecipients(). */
import { nextTick, onBeforeUnmount, ref } from 'vue';
import { _t, Avatar } from '../../tt.js';
import { mailbook } from './recipients.js';
import { theWeek } from './week.js';

const props = defineProps({ of: Object, id: String, label: String });
const { board, kit: { person, SPLIT } } = theWeek();
const all = ref(null), input = ref(null), pop = ref(null);
const focus = () => input.value.focus({ preventScroll: true });
defineExpose({ focus });

const found = ref([]), at = ref(0), place = ref({});
let moved = false, timer = null, later = null, seq = 0;               // moved: chosen with the arrows. seq: only the answer to the last question counts
function hide() {
  found.value = [];
  seq++;
  clearTimeout(timer);
}
onBeforeUnmount(() => { hide(); clearTimeout(later); });

function show(list) {
  found.value = list;
  at.value = 0;
  moved = false;
  const r = all.value.getBoundingClientRect(), w = Math.min(Math.max(r.width, 340), innerWidth - 16);
  place.value = { width: `${w}px`, left: `${Math.max(8, Math.min(r.left, innerWidth - w - 8))}px`, top: `${r.bottom + 4}px` };
}
/** The text is taken over with every key, also in the middle of a word of an input method: drawing the box again must not
    put an older one back. Splitting it and searching wait for the word. */
function typed(e) {
  const to = props.of;
  to.type(input.value.value);
  if (e.isComposing) return;
  if (SPLIT.test(to.typed)) to.flush();
  const q = to.typed.trim(), low = q.toLowerCase();
  clearTimeout(timer);
  seq++;                                                               // an answer still on its way is for older text
  if (!q) { hide(); return; }
  show(found.value.filter(p => `${p.name}\n${p.email}`.toLowerCase().includes(low)));
  timer = setTimeout(async () => {
    const my = ++seq;
    try {
      const r = await mailbook(q);
      if (my === seq && document.activeElement === input.value) show((r || []).filter(p => !to.has(p.email)));
    } catch { if (my === seq) hide(); }
  }, 180);
}
function pick(p) {
  props.of.type('');
  hide();
  props.of.add({ name: p.name === p.email ? '' : p.name, email: p.email });
  input.value.focus();
}

function key(e) {
  if (e.isComposing || e.keyCode === 229) return;                      // the IME's keys stay the IME's
  const to = props.of, n = found.value.length, text = to.typed.trim(), whole = () => { hide(); to.flush(); };
  if (n && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
    moved = true;
    at.value = (at.value + (e.key === 'ArrowDown' ? 1 : n - 1)) % n;
    nextTick(() => pop.value?.children[at.value]?.scrollIntoView({ block: 'nearest' }));
  } else if (n && e.key === 'Escape') {
    e.stopPropagation();                                               // the dialog around it stays
    hide();
  } else if ((e.key === 'Enter' || (e.key === 'Tab' && !e.shiftKey)) && text) {
    // the highlighted row wins when it was chosen with the arrows, or the text is only the start of its address
    const low = text.toLowerCase(), hit = found.value[at.value];
    if (hit && (moved || (hit.email.length > low.length && hit.email.toLowerCase().startsWith(low)))) pick(hit);
    else if (person(text)) { whole(); if (e.key !== 'Enter') return; }
    else if (hit) pick(hit);
    else if (e.key !== 'Enter') return;
  } else if (e.key === ' ' && person(text)) whole();
  else if (e.key === 'Backspace' && !to.typed && to.list.length) to.remove(to.list.at(-1));
  else return;
  e.preventDefault();
}
function left() {
  board.afterPress(props.of.flush);                                    // a bubble makes the box higher: not before the click that took the focus away has found its button
  later = setTimeout(() => { if (document.activeElement !== input.value) hide(); }, 120);
}
</script>

<template>
  <div class="field">
    <label class="field-label" :for="id">{{ label }}</label>
    <div ref="all" class="input wk-to" @mousedown.self.prevent="focus">
      <span v-for="p in of.list" :key="p.email" class="wk-to-chip" :title="p.email"><span class="wk-to-name">{{ p.name || p.email }}</span><button class="wk-to-x" type="button" tabindex="-1" :aria-label="_t('移除 {0}', p.name || p.email)" @click="of.remove(p); focus()">✕</button></span>
      <input :id="id" ref="input" type="text" autocomplete="off" spellcheck="false" role="combobox" aria-autocomplete="list" :aria-expanded="found.length > 0" :placeholder="of.list.length ? '' : _t('輸入姓名或信箱搜尋')"
        :value="of.typed" @input="typed" @compositionend="typed({})" @keydown="key" @blur="left">
    </div>
    <Teleport to="body">
      <div v-if="found.length" ref="pop" class="mention-pop wk-to-pop" role="listbox" :style="place">
        <div v-for="(p, i) in found" :key="p.email" class="mention-item" :class="{ active: i === at }" role="option" :aria-selected="i === at" @mousedown.prevent="pick(p)">
          <Avatar :of="{ username: p.email, display_name: p.name }" :size="24" />
          <span class="mention-text"><strong>{{ p.name }}</strong><small>{{ p.email + (p.department ? ` · ${p.department}` : '') }}</small></span>
          <em v-if="p.kind === 'group'" class="mention-rel">{{ _t('群組') }}</em><em v-else-if="p.kind === 'contact'" class="mention-rel">{{ _t('聯絡人') }}</em>
        </div>
      </div>
    </Teleport>
  </div>
</template>
