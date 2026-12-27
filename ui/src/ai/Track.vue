<script setup>
/* Something 賈維斯 keeps an eye on. */
import { inject } from 'vue';
import { _t } from '../tt.js';
import Btn from '../parts/Btn.vue';

defineProps({ i: Object });
const { busy, item } = inject('jarvis');
</script>

<template>
  <div class="aipm-item t">
    <div class="aipm-it-head"><code v-if="i.code">{{ i.code }}</code><b>{{ i.title }}</b><span v-if="i.due" class="aipm-due">{{ _t('{0} 前', i.due.slice(5)) }}</span></div>
    <p v-if="i.detail" class="hint">{{ i.detail }}</p>
    <div class="aipm-row"><span class="spacer" />
      <Btn class="btn-sm" icon="check" :disabled="!!busy" @click="item(i, 'resolve')">{{ _t('已完成') }}</Btn>
      <Btn class="btn-sm" kind="ghost" :disabled="!!busy" @click="item(i, 'dismiss')">{{ _t('不用追') }}</Btn>
    </div>
  </div>
</template>
