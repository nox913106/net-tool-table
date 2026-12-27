<script setup>
/* A running timer, counting on by itself. elapsed: seconds, as they were at `at` (ms). */
import { computed, onBeforeUnmount, ref } from 'vue';

const props = defineProps({ elapsed: Number, at: Number });
const now = ref(Date.now()), tick = setInterval(() => { now.value = Date.now(); }, 1000);
onBeforeUnmount(() => clearInterval(tick));
const text = computed(() => {
  const n = Math.max(0, Math.floor((Math.max(now.value, props.at) - props.at) / 1000 + (Number(props.elapsed) || 0))), two = x => String(x).padStart(2, '0');
  return `${Math.floor(n / 3600)}:${two(Math.floor(n / 60) % 60)}:${two(n % 60)}`;
});
</script>

<template>
  <span class="kb-sf-clock" role="timer">{{ text }}</span>
</template>
