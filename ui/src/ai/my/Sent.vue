<script setup>
/* What was passed on to those who approve. */
import { _t } from '../../tt.js';

defineProps({ list: Array });
</script>

<template>
  <div class="my-sent"><b>{{ _t('已送交核准：') }}</b><ul><li v-for="(s, n) in list" :key="n">{{ s.title }}{{ s.approvers?.length ? _t('（核准人：{0}）', s.approvers.join(_t('、'))) : '' }}</li></ul></div>
</template>
