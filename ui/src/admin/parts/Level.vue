<script setup>
import { _t } from '../../tt.js';

defineProps({ of: String, count: Number });
const NAMES = { ok: _t('正常'), warn: _t('注意'), fail: _t('失敗') };
</script>

<!-- 正常 / 注意 / 失敗, alone or with how many there are. -->
<template>
  <span class="tm-lv" :class="'lv-' + of">{{ NAMES[of] || of }}{{ count === undefined ? '' : ` ${count}` }}</span>
</template>
