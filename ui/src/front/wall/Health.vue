<script setup>
import { inject } from 'vue';
import { _t } from '../../tt.js';
import Panel from './Panel.vue';

const { data } = inject('wall');
const SAYS = { ok: _t('正常'), warn: _t('注意'), fail: _t('異常') };
</script>

<template>
  <Panel class="dash-health" icon="monitor" :title="_t('系統狀態')">
    <div v-if="data.health.length" class="dash-lights"><div v-for="h in data.health" :key="h.group" class="dash-light" :class="h.level"><i></i><span>{{ h.group }}</span><small>{{ SAYS[h.level] || h.level }}</small></div></div>
    <div v-else class="dash-empty">{{ _t('沒有檢查項目') }}</div>
  </Panel>
</template>
