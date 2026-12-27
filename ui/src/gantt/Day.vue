<script setup>
/* A date of the panel. save(v) → was it taken? If not, it shows the stored one again. */
import { computed, ref } from 'vue';
import DateBox from '../editor/DateBox.vue';

const props = defineProps({ day: String, label: String, save: Function });
const box = ref(null), stored = computed(() => (props.day || '').slice(0, 10));
async function done(v) { if (!await props.save(v)) box.value?.reset(stored.value); }
</script>

<template>
  <DateBox ref="box" class="input gs-in gs-date" :aria-label="label" :model-value="stored" @done="done" />
</template>
