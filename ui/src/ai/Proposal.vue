<script setup>
/* A change 賈維斯 suggests. Only the one who approves can take it over, skip it, or put it back. */
import { computed, inject } from 'vue';
import { _t } from '../tt.js';
import Btn from '../parts/Btn.vue';
import { ACTION, SOURCE, when } from './words.js';

const props = defineProps({ i: Object });
const { st, busy, item } = inject('jarvis');
const a = computed(() => props.i.action || {});
const text = computed(() => (['append_note', 'add_subtask', 'set_blocked'].includes(a.value.action) ? a.value.text : null));
const facts = computed(() => { const { start, due, assignee, action } = a.value; return [start && _t('開始 {0}', start), due && _t('到期 {0}', due), assignee && action === 'add_subtask' && _t('負責 {0}', assignee)].filter(Boolean).join(' · '); });
const waits = computed(() => props.i.status === 'pending');
</script>

<template>
  <div class="aipm-item p" :class="'risk-' + i.risk">
    <div class="aipm-it-head"><span class="aipm-tag">{{ ACTION[a.action] || '' }}</span><b>{{ i.title }}</b><span class="aipm-risk">{{ i.risk === 'high' ? _t('影響較大') : _t('影響較小') }}</span></div>
    <p v-if="i.detail" class="hint">{{ i.detail }}</p>
    <small v-if="facts" class="hint">{{ facts }}</small>
    <pre v-if="text" class="aipm-pre">{{ text }}</pre>
    <p v-if="i.error" class="ai-err">{{ _t('無法套用：{0}', i.error) }}</p>
    <div class="aipm-row">
      <small class="hint">{{ SOURCE[i.source] || '' }} · {{ when(i.created_at) }}</small><span class="spacer" />
      <small v-if="!st.can_approve && waits" class="aipm-wait-ok">{{ _t('等待核准') }}</small>
      <template v-if="st.can_approve && waits">
        <Btn class="btn-sm" kind="primary" icon="check" :disabled="!!busy" @click="item(i, 'apply')">{{ _t('核准採用') }}</Btn>
        <Btn class="btn-sm" kind="ghost" :disabled="!!busy" @click="item(i, 'dismiss')">{{ _t('略過') }}</Btn>
      </template>
      <Btn v-else-if="st.can_approve && i.undo" class="btn-sm" kind="ghost" icon="rotate-ccw" :disabled="!!busy" @click="item(i, 'undo')">{{ _t('復原') }}</Btn>
    </div>
  </div>
</template>
