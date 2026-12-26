<script setup>
/* The Gantt of the project. It is drawn by gantt.js, which also follows the changes; nothing here may touch what is in the box. */
import { onMounted, ref } from 'vue';

const props = defineProps({ id: Number, kit: Object });
const box = ref(null);
onMounted(() => props.kit.gantt(box.value, props.id));
</script>

<template>
  <div ref="box" />
</template>
