<script setup>
/* A box that finds people by name or account (and in AD, when a service account is set).
   Without `at` the whole box is the search: `pick` hands over the person. With `at` it is a text in which "@ab" searches,
   and the pick is written into it as "@account". As TT.mentionInput, for the pages made with Vue. */
import { nextTick, onBeforeUnmount, ref } from 'vue';
import { _t, api, Avatar, nameOf } from '../tt.js';

defineOptions({ inheritAttrs: false });             // a class given to it is for the box: Vue would not know (the list is a second root)
const props = defineProps({ placeholder: String, at: Boolean });
const emit = defineEmits(['pick', 'escape']);
const text = defineModel({ type: String, default: '' });
const box = ref(null), found = ref([]), now = ref(0), place = ref({});
defineExpose({ focus: () => box.value.focus() });

let timer = null, turn = 0;                       // turn: only the answer to the last question counts
function hide() {
  clearTimeout(timer);
  turn++;
  found.value = [];
}
onBeforeUnmount(hide);

/** What is searched for, or null. */
function wanted() {
  const before = box.value.value.slice(0, box.value.selectionStart);
  return (props.at ? /(?:^|[^A-Za-z0-9_@.])@([A-Za-z0-9._\-\u3400-\u9fff]{0,30})$/ : /^@?([A-Za-z0-9._\-\u3400-\u9fff]{1,30})$/).exec(before)?.[1] ?? null;
}
function typed() {
  text.value = box.value.value;
  const q = wanted();
  if (q === null) { hide(); return; }
  clearTimeout(timer);
  timer = setTimeout(async () => {
    const my = ++turn;
    try {
      const got = await api('/api/people?q=' + encodeURIComponent(q));
      if (my !== turn) return;
      const r = box.value.getBoundingClientRect();
      place.value = { left: r.left + 'px', top: r.bottom + 4 + 'px', width: Math.min(340, r.width) + 'px' };
      now.value = 0;
      found.value = got || [];
    } catch { if (my === turn) hide(); }
  }, 160);
}

async function pick(p) {
  const caret = box.value.selectionStart, v = box.value.value, from = v.slice(0, caret).lastIndexOf('@');
  hide();
  if (!props.at) {
    text.value = '';
    emit('pick', p);
    return;
  }
  text.value = v.slice(0, from) + '@' + p.username + ' ' + v.slice(caret);
  await nextTick();
  box.value.setSelectionRange(from + p.username.length + 2, from + p.username.length + 2);
  box.value.focus();
}

function key(e) {
  if (e.isComposing || e.keyCode === 229) return;  // the input method's keys (choosing a character) stay its own
  const n = found.value.length;
  if (!n) { if (e.key === 'Escape') emit('escape'); return; }
  if (e.key === 'ArrowDown') now.value = (now.value + 1) % n;
  else if (e.key === 'ArrowUp') now.value = (now.value - 1 + n) % n;
  else if (e.key === 'Escape') hide();
  else if (e.key === 'Enter' || e.key === 'Tab') pick(found.value[now.value]);
  else return;
  e.preventDefault();
  e.stopPropagation();                            // a dialog around it does not close with the list
}
const tone = { [_t('上級')]: 'up', [_t('下級')]: 'down', [_t('同級')]: 'peer' };
</script>

<!-- The list is on the body: a table that scrolls would cut it off. Pressing on it keeps the focus in the box. -->
<template>
  <input ref="box" v-bind="$attrs" class="input" :placeholder="placeholder" :value="text" @input="typed" @keydown="key" @blur="hide">
  <Teleport to="body">
    <div v-if="found.length" class="mention-pop" role="listbox" :style="place">
      <div v-for="(p, i) in found" :key="p.username" class="mention-item" :class="{ active: i === now }" role="option" @mousedown.prevent="pick(p)">
        <Avatar :of="p" :size="24" />
        <span class="mention-text"><strong>{{ nameOf(p) }}</strong><small>@{{ p.username }}{{ p.department ? ` · ${p.department}` : '' }}</small></span>
        <em v-if="p.relation" class="mention-rel" :class="'rel-' + (tone[_t(p.relation)] || 'x')">{{ _t(p.relation) }}</em>
      </div>
    </div>
  </Teleport>
</template>
