<script setup>
/* A dialog over the page: Esc and a press beside it close it (a press not when it should `stay`). The buttons go in the slot `foot`, what belongs next to the title in `head`. */
import { onBeforeUnmount, onMounted, onUnmounted, ref } from 'vue';
import { _t, Icon, topModal } from '../tt.js';
import IconBtn from './IconBtn.vue';

const props = defineProps({
  title: String, wide: Boolean,
  role: { type: String, default: 'dialog' },       // alertdialog: a question that opens by itself
  label: String,                                   // what it is called, when the title says more than that
  stay: Boolean,
  cross: Boolean,                                  // also an ✕ at the top
  icon: String, box: String, card: String,         // an icon before the title; classes for the whole and for the card
  refocus: Boolean,                                // afterwards the focus is where it was before
  still: Boolean,                                  // the page behind it does not scroll
});
const emit = defineEmits(['close']);
const all = ref(null), before = document.activeElement;
/** Only the one on top: a dialog can open another (the icons, a question). */
const key = e => { if (e.key === 'Escape' && !e.isComposing && e.keyCode !== 229 && topModal() === all.value) emit('close'); };      // not the Esc of an input method
onMounted(() => { document.addEventListener('keydown', key); if (props.still) document.body.classList.add('modal-open'); });
onBeforeUnmount(() => document.removeEventListener('keydown', key));
onUnmounted(() => {
  if (props.still && !document.querySelector('.modal:not([hidden])')) document.body.classList.remove('modal-open');
  if (props.refocus && before?.isConnected) before.focus({ preventScroll: true });
});
function beside(e) {
  if (props.stay) return;
  if (props.refocus) e.preventDefault();           // the press would take the focus away again
  emit('close');
}
</script>

<template>
  <Teleport to="body">
    <div ref="all" class="modal" :class="box" @mousedown.self="beside">
      <div class="modal-card" :class="[card, { 'modal-wide': wide }]" :role="role" aria-modal="true" :aria-label="label || title">
        <div class="modal-head"><h3><Icon v-if="icon" :name="icon" /><span v-if="icon">{{ title }}</span><template v-else>{{ title }}</template></h3><IconBtn v-if="cross" icon="x" :aria-label="_t('關閉視窗')" @click="emit('close')" /><slot name="head" /></div>
        <div class="modal-body"><slot /></div>
        <div v-if="$slots.foot" class="modal-foot"><slot name="foot" /></div>
      </div>
    </div>
  </Teleport>
</template>
