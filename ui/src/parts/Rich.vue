<script setup>
/* A text written with the rich editor, with its links and names. It is drawn by common.js, again only when it has changed. */
import { onMounted, ref, watch } from 'vue';
import { nameOf, richText } from '../tt.js';

const props = defineProps({ text: String, names: Array, inline: Boolean });       // names: the people it may mention; inline: on one flowing line
const box = ref(null);
const draw = () => box.value.replaceChildren(...richText(props.text, props.names, { inline: props.inline }).childNodes);
onMounted(draw);
watch(() => props.text + '\n' + props.names.map(p => p && nameOf(p)), draw, { flush: 'post' });
</script>

<template>
  <div ref="box" class="rich" :class="{ 'rich-inline': inline }" />
</template>
