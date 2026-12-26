<script setup>
defineOptions({ inheritAttrs: false });             // a class is for the table, not for the box around it
defineProps({ heads: Array });
</script>

<!-- A table that scrolls sideways in its own box; the rows go in the slot. -->
<template>
  <div class="adm-scroll">
    <table v-bind="$attrs" class="adm-table"><thead><tr><th v-for="(h, i) in heads" :key="i">{{ h }}</th></tr></thead><tbody><slot /></tbody></table>
  </div>
</template>
