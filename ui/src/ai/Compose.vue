<script setup>
/* Where one writes to 賈維斯: the text and screenshots, pasted, dropped or chosen. In the slots: a row above it (top), and beside the button for screenshots (extra). */
import { ref } from 'vue';
import { _t, Icon } from '../tt.js';
import Btn from '../parts/Btn.vue';
import TextArea from '../parts/TextArea.vue';
import { addPictures, dropPictures, isEmpty, isImage } from './note.js';

const props = defineProps({ note: Object, busy: Boolean, placeholder: String, blind: String });      // blind: said when the AI cannot see pictures
const emit = defineEmits(['send']);
const told = props.note, box = ref(null), hot = ref(false);

function send() {
  if (props.busy) return;
  if (isEmpty(props.note)) box.value.$el.focus(); else emit('send');
}
function paste(e) {
  const files = [...(e.clipboardData?.files || [])].filter(isImage);
  if (files.length) { e.preventDefault(); addPictures(props.note, files); }
}
function drop(e) { hot.value = false; addPictures(props.note, e.dataTransfer?.files || []); }
function choose() {
  const input = Object.assign(document.createElement('input'), { type: 'file', accept: 'image/*', multiple: true });
  input.addEventListener('change', () => addPictures(props.note, input.files));
  input.click();
}
</script>

<template>
  <div class="aipm-compose" :class="{ drag: hot }" @dragover.prevent="hot = true" @dragleave="hot = false" @drop.prevent="drop">
    <slot name="top" />
    <TextArea ref="box" v-model="told.text" rows="3" :placeholder="placeholder" @paste="paste" @keydown.enter.ctrl.exact.prevent="send" @keydown.enter.meta.exact.prevent="send" />
    <div class="aipm-thumbs"><span v-for="p in note.pics" :key="p.preview" class="aipm-thumb"><img :src="p.preview" :alt="p.file.name"><button type="button" class="kb-thumb-x" :disabled="busy" :aria-label="_t('移除')" @click="dropPictures(note, [p])"><Icon name="x" /></button></span></div>
    <div class="aipm-row">
      <Btn class="btn-sm" kind="ghost" icon="image" :disabled="busy" @click="choose">{{ _t('截圖') }}</Btn>
      <slot name="extra" />
      <span class="spacer" /><small class="hint">Ctrl+Enter</small>
      <Btn class="btn-sm" kind="primary" icon="send" :disabled="busy" @click="send">{{ _t('送出') }}</Btn>
    </div>
    <p v-if="blind" class="hint">{{ blind }}</p>
  </div>
</template>
