<script setup>
/* An element that a script outside Vue has made and keeps up to date (`el`), at this place in the page. Without a box around it, so that it is laid out as if it stood in the template.
   Another `el` takes the place of the one before in one step: the page never gets shorter for a moment, which would move what is scrolled. */
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';

const props = defineProps({ el: Object });
const at = ref(null);
onMounted(() => at.value.before(props.el));
watch(() => props.el, (el, was) => was.replaceWith(el), { flush: 'sync' });
onBeforeUnmount(() => props.el.remove());
</script>

<template>
  <span ref="at" hidden />
</template>
