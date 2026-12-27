<script setup>
/* An answer of the AI: headings, lists, tables, bold and code (TTAI.md in aiassist.js, which escapes the text). */
defineProps({ text: String });
const html = t => TTAI.md(t);
</script>

<template>
  <!-- eslint-disable-next-line vue/no-v-html -- TTAI.md escapes the text first -->
  <div class="ai-md" v-html="html(text)" />
</template>
