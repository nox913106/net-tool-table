<script setup>
defineProps({ rows: { type: Array, default: () => [] } });
</script>

<!-- Names and values, one below the other: [name, value, explanation]. -->
<template>
  <table class="adm-table kv">
    <tbody><tr v-for="(r, i) in rows" :key="i"><th>{{ r[0] }}</th><td><span>{{ r[1] }}</span><small v-if="r[2]" class="hint adm-sub">{{ r[2] }}</small></td></tr></tbody>
  </table>
</template>
