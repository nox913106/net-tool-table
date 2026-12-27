<script setup>
/* A text box for a description or a comment. common.js puts its editor (toolbar, @ names) in its place and writes every change into it as Markdown.
   What is in it belongs to the box: `text` is only what it starts with, so that nothing drawn again touches what is being typed. */
import { onMounted, ref } from 'vue';
import { useEditor } from './card.js';
import { richInput } from '../tt.js';

const props = defineProps({ text: String, people: { type: Boolean, default: undefined } });      // people: names can be looked up; not said: as in the editor it is in
const emit = defineEmits(['type']);
const people = props.people ?? useEditor().kit.meInfo.people;
const box = ref(null);

onMounted(() => {
  box.value.value = props.text || '';
  richInput(box.value, { people });
});
function set(v) { if (box.value) box.value.value = v; }
defineExpose({
  text: () => box.value?.value ?? '',
  set,
  /** after a line between (AI 建議) */
  append(v) {
    set((box.value.value.trim() ? box.value.value.trimEnd() + '\n\n' : '') + v);
    box.value.dispatchEvent(new Event('input'));
  },
  /** a moment later: the editor is put in place first */
  focus(atEnd = false) {
    setTimeout(() => {
      box.value?.focus();
      if (atEnd) box.value?.setSelectionRange?.(box.value.value.length, box.value.value.length);
    }, 0);
  },
  has: x => !!box.value?.parentNode.contains(x),
});
</script>

<template>
  <textarea ref="box" @input="emit('type', $event.target.value)" />
</template>
