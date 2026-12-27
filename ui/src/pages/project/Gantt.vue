<script setup>
/* The Gantt of the project. (kit.chart is not there yet: a script of the version before; that one draws the frame too, in a box that nothing here may touch.) */
import { onMounted, ref } from 'vue';
import Gantt from '../../gantt/Gantt.vue';

const props = defineProps({ id: Number, kit: Object, find: Function });
const box = ref(null);
onMounted(() => { if (!props.kit.chart) props.kit.gantt(box.value, props.id); });
</script>

<template>
  <Gantt v-if="kit.chart" :chart="kit.chart" :project="id" :find="find" />
  <div v-else ref="box" />
</template>
