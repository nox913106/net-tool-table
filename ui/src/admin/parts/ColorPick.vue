<script setup>
import { _t } from '../../tt.js';

defineProps({ none: { type: String, default: () => _t('不指定（沿用上層 / 主題色）') } });
const color = defineModel({ type: String, default: '' });
const COLORS = ['#6366f1', '#3b82f6', '#06b6d4', '#10b981', '#22c55e', '#84cc16', '#eab308', '#f97316', '#ef4444', '#ec4899', '#a855f7', '#64748b'];
</script>

<!-- One of twelve colours, any other, or none. -->
<template>
  <div class="swatches">
    <button type="button" class="swatch swatch-none" :class="{ on: !color }" :title="none" @click="color = ''" />
    <button v-for="c in COLORS" :key="c" type="button" class="swatch" :class="{ on: color === c }" :title="c" :style="{ '--c': c }" @click="color = c" />
    <input type="color" class="swatch-custom" :title="_t('自訂顏色')" :value="color || '#6366f1'" @input="color = $event.target.value">
  </div>
</template>
