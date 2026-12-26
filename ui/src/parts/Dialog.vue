<script setup>
/* A dialog over the page: Esc and a press beside it close it. The buttons go in the slot `foot`. */
import { onBeforeUnmount, onMounted } from 'vue';
import { _t } from '../tt.js';
import IconBtn from './IconBtn.vue';

defineProps({ title: String, wide: Boolean, cross: Boolean });       // cross: also an ✕ at the top
const emit = defineEmits(['close']);
const key = e => { if (e.key === 'Escape') emit('close'); };
onMounted(() => document.addEventListener('keydown', key));
onBeforeUnmount(() => document.removeEventListener('keydown', key));
</script>

<template>
  <Teleport to="body">
    <div class="modal" @mousedown.self="emit('close')">
      <div class="modal-card" :class="{ 'modal-wide': wide }" role="dialog" aria-modal="true" :aria-label="title">
        <div class="modal-head"><h3>{{ title }}</h3><IconBtn v-if="cross" icon="x" :aria-label="_t('關閉視窗')" @click="emit('close')" /></div>
        <div class="modal-body"><slot /></div>
        <div class="modal-foot"><slot name="foot" /></div>
      </div>
    </div>
  </Teleport>
</template>
