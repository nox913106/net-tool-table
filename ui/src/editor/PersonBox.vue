<script setup>
/* A box that looks people up while a name is typed (the list under it is drawn by common.js) and gives the one that was chosen. */
import { onMounted, ref } from 'vue';
import { mentionInput } from '../tt.js';

const emit = defineEmits(['choose']);
const box = ref(null);
onMounted(() => mentionInput(box.value, { onPick: p => emit('choose', p) }));
defineExpose({ focus: () => box.value?.focus(), el: box });
</script>

<template>
  <input ref="box">
</template>
