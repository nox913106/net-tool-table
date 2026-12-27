<script setup>
/* A button that opens a small menu under it. The menu, and aria-expanded on the button, are drawn by the kit (board-controls.js): do not bind that here. */
import { onMounted, ref } from 'vue';
import { useEditor } from './card.js';

const props = defineProps({ items: Function, name: String });    // items(button): made anew each time it opens; name: of the menu
const { kit } = useEditor();
const button = ref(null);
onMounted(() => kit.menuButton(button.value, () => props.items(button.value), props.name));
</script>

<template>
  <button ref="button" type="button"><slot /></button>
</template>
