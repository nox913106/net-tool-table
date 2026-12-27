<script setup>
import { computed } from 'vue';
import { _t, Icon } from '../../tt.js';
import { theSite } from './site.js';

const { site, turn } = theSite(), MODES = [['grid', _t('格狀')], ['list', _t('清單')]];
const mode = computed(() => { void turn.value; return site.viewMode(); });
</script>

<!-- Tiles or a list: for all these pages, and remembered. -->
<template>
  <div class="segmented" role="group" :aria-label="_t('顯示方式')"><button v-for="[m, label] in MODES" :key="m" type="button" :aria-pressed="mode === m" :title="label" @click="site.setView(m)"><Icon :name="m" /><span class="seg-label">{{ label }}</span></button></div>
</template>
