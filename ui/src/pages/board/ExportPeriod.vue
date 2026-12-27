<script setup>
/* 匯出報表: the report of the period. Its words say how much is in it, or why there is nothing. */
import { computed } from 'vue';
import { Icon } from '../../tt.js';

const props = defineProps({ period: Object, typed: Boolean });       // typed: dates in the boxes that are not applied yet
defineEmits(['go']);
const { exportButton, plan } = props.period;
const b = computed(() => exportButton(plan.value, props.typed));
</script>

<template>
  <button class="btn btn-sm kb-rg-exp" :class="{ 'btn-primary': !b.off }" type="button" :aria-disabled="String(b.off)" :title="b.title" @click="b.off || $emit('go')"><Icon name="download" /><span>{{ b.label }}</span></button>
</template>
