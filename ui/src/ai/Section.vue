<script setup>
/* One group of what is waiting, that can be folded. `open`: at the start; from then on it is as the reader left it. */
import { Icon } from '../tt.js';

const { open } = defineProps({ icon: String, title: String, n: Number, open: { type: Boolean, default: true } }), first = open;
</script>

<template>
  <details class="aipm-sec" :open="first"><summary><i><Icon :name="icon" /></i><b>{{ title }}</b><span class="aipm-n">{{ n }}</span></summary><div><slot /></div></details>
</template>
