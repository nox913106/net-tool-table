<script setup>
/* The files of a comment: pictures, and rows for documents. Drawn by the kit (board-files.js), again only when they change. */
import { computed, shallowRef, watch } from 'vue';
import Made from '../parts/Made.vue';
import { useEditor } from './card.js';

const props = defineProps({ list: Array, remove: Function });         // remove(item): each has a ×
const { kit } = useEditor();
const made = shallowRef(null);
const look = computed(() => JSON.stringify(props.list.map(x => [x.id, x.name, x.url, x.preview, x.size, !!x.uploading, !!x.missing])));
watch(look, () => { made.value = kit.thumbs(props.list, { size: 'sm', onRemove: props.remove }); }, { immediate: true });
</script>

<template>
  <Made :el="made" />
</template>
