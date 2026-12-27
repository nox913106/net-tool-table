<script setup>
import { computed } from 'vue';
import { _t } from '../tt.js';

const props = defineProps({ spent: Number, planned: Number });
const part = computed(() => (props.planned ? Math.round(props.spent / props.planned * 100) : 0));
</script>

<!-- How much of the planned time was used. -->
<template>
  <div class="kb-nav-bar" role="img" :aria-label="planned ? _t('已用 {0}%', part) : _t('沒有預估')"><i :class="{ 'is-over': planned && spent > planned }" :style="{ width: Math.min(100, part) + '%' }" /></div>
</template>
