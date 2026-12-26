<script setup>
/* A box for a value that is written in another way than it is kept: a number, or a word of the server in the reader's language.
   What is typed stays as it is typed for as long as it means the value: '' on the way to another number, '0.' on the way to 0.5. */
import { computed, ref } from 'vue';

const props = defineProps({ read: { type: Function, default: v => v }, show: { type: Function, default: v => v ?? '' } });     // read(text): the value; show(value): the text
const value = defineModel({ type: [String, Number] });
const typed = ref(null);
const text = computed(() => (typed.value !== null && props.read(typed.value) === value.value ? typed.value : props.show(value.value)));
function type(v) { typed.value = v; value.value = props.read(v); }
</script>

<template>
  <input class="input" :value="text" @input="type($event.target.value)">
</template>
