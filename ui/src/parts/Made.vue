<script setup>
/* An element that a script outside Vue has made and keeps up to date (`el`), at this place in the page. Without a box around it, so that it is laid out as if it stood in the template. */
import { onBeforeUnmount, onMounted, ref } from 'vue';

const props = defineProps({ el: Object });
const at = ref(null);
onMounted(() => at.value.after(props.el));
onBeforeUnmount(() => props.el.remove());
</script>

<template>
  <span ref="at" hidden />
</template>
