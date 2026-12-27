<script setup>
import { _t, Icon } from '../../tt.js';
import Tile from '../../parts/Tile.vue';

defineProps({ crumbs: Array, title: String, desc: String, meta: String, tile: Object, icon: String, color: String });       // crumbs: [{ id?, name }]; tile: { icon, name, … } or icon + color
</script>

<!-- Where the page is, its picture and name; what can be done with it is in the slot. -->
<template>
  <div class="page-head">
    <nav class="crumbs" :aria-label="_t('路徑')">
      <a href="#/"><Icon name="home" /><span>{{ _t('首頁') }}</span></a>
      <template v-for="(c, i) in crumbs" :key="i">
        <span class="crumb-sep"><Icon name="chevron-right" /></span>
        <a v-if="c.id && i < crumbs.length - 1" :href="`#/f/${c.id}`">{{ c.name }}</a><span v-else class="crumb-current">{{ c.name }}</span>
      </template>
    </nav>
    <div class="page-title-row">
      <Tile v-if="tile" v-bind="tile" :size="56" /><span v-else class="tile" :style="{ '--tile': '56px', '--tile-color': color }"><Icon :name="icon" /></span>
      <div class="page-title-text">
        <h1 class="page-title">{{ title }}</h1>
        <p v-if="desc" class="page-desc">{{ desc }}</p>
        <div v-if="meta" class="page-meta">{{ meta }}</div>
      </div>
      <div v-if="$slots.default" class="page-tools"><slot /></div>
    </div>
  </div>
</template>
