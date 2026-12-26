<script setup>
import { _t } from '../../tt.js';

defineProps({ of: String });
const NAMES = { cloud: _t('雲端'), onprem: _t('地端') };
</script>

<!-- Whether an AI service is outside or inside the company. -->
<template><span class="ai-loc" :class="'ai-loc-' + of">{{ NAMES[of] || of }}</span></template>
