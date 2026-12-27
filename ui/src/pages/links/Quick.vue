<script setup>
import { computed } from 'vue';

const props = defineProps({ groups: Array });      // [{ region, items: [{ name, url }] }]
const sorted = computed(() => [...props.groups].sort((a, b) => !a.region - !b.region));        // those of no region last
</script>

<template>
  <div class="quick-groups">
    <template v-for="(g, i) in sorted" :key="i">
      <div v-if="g.region" class="quick-group">
        <div class="quick-group-label">{{ g.region }}</div>
        <div class="chip-row"><a v-for="(x, j) in g.items" :key="j" class="chip quick-chip" :href="x.url" target="_blank" rel="noopener" :title="x.url"><span class="chip-dot" />{{ x.name }}</a></div>
      </div>
      <div v-else class="chip-row"><a v-for="(x, j) in g.items" :key="j" class="chip quick-chip" :href="x.url" target="_blank" rel="noopener" :title="x.url"><span class="chip-dot" />{{ x.name }}</a></div>
    </template>
  </div>
</template>
