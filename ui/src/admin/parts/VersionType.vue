<script setup>
import { _t } from '../../tt.js';

defineProps({ of: String });
const NAMES = { X: _t('核心架構'), Y: _t('功能'), Z: _t('修正'), '—': _t('初版') };
</script>

<!-- X, Y or Z: what kind of a change a version is. -->
<template>
  <span class="vtype" :class="'vtype-' + (/^[XYZ]$/.test(of) ? of : 'init')">{{ of }} {{ NAMES[of] }}</span>
</template>
