<script setup>
/* The description on a card, on one flowing line, with its links and names. It is drawn by common.js, again only when it has changed. */
import { onMounted, ref, watch } from 'vue';
import { nameOf, richText } from '../../tt.js';

const props = defineProps({ text: String, names: Array });       // names: the people it may mention
const box = ref(null);
const draw = () => box.value.replaceChildren(...richText(props.text, props.names, { inline: true }).childNodes);
onMounted(draw);
watch(() => props.text + '\n' + props.names.map(p => p && nameOf(p)), draw, { flush: 'post' });
</script>

<template>
  <div ref="box" class="rich rich-inline kb-card-desc" />
</template>
