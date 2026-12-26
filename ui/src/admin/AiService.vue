<script setup>
/* One AI service: two rows of the table, the second for what its test said. */
import { computed, ref, shallowRef } from 'vue';
import { _t, api, toast } from '../tt.js';
import Btn from '../parts/Btn.vue';
import Switch from '../parts/Switch.vue';
import AiPlace from './parts/AiPlace.vue';

const props = defineProps({ p: Object, kinds: Object, billing: Object, reload: Function });
defineEmits(['edit', 'remove']);
const path = `/api/ai/providers/${props.p.id}`;
const said = shallowRef(null), busy = ref(false);                   // said: { ok, text }; ok is null while it is asked
async function test() {
  busy.value = true;
  said.value = { ok: null, text: _t('測試中…') };
  try {
    const r = await api(path + '/test', { method: 'POST' }), s = (r.latency_ms / 1000).toFixed(1);
    said.value = { ok: r.ok, text: r.ok ? _t('成功（{0}，{1} 秒）：{2}', r.model, s, r.text) : _t('失敗（{0} 秒）：{1}', s, r.error) };
  } catch (e) { said.value = { ok: false, text: e.message }; }
  busy.value = false;
}
const chosen = ref(null);                         // the switch as it was just set, until that is stored or refused
async function turn(on) {
  chosen.value = on;
  try { await api(path, { method: 'PUT', body: { values: { enabled: on } } }); await props.reload(); } catch (e) { toast(e.message, true); }
  chosen.value = null;
}
const money = computed(() => {
  const p = props.p, u = p.usage, unit = p.currency || '';
  if (p.billing === 'token') return `${u.cost.toFixed(2)} ${unit}${p.monthly_budget ? ` / ${p.monthly_budget} ${unit}` : ''}`;
  if (p.billing !== 'monthly') return _t('自建');
  return p.monthly_token_quota ? `${u.tokens.toLocaleString()} / ${p.monthly_token_quota.toLocaleString()} token` : _t('月費 {0} {1}', p.monthly_fee || 0, unit);
});
</script>

<template>
  <tr :class="{ 'is-off': p.blocked }">
    <td class="nowrap">{{ p.priority }}</td>
    <td><b>{{ p.name }}</b><small v-if="p.note" class="adm-sub">{{ p.note }}</small></td>
    <td><AiPlace :of="p.location" /></td>
    <td><span>{{ kinds[p.kind] || p.kind }}</span><small class="adm-sub mono-sm">{{ p.model || p.deployment || '—' }}</small></td>
    <td class="nowrap"><span>{{ billing[p.billing] || p.billing }}</span><small class="adm-sub">{{ money }}</small></td>
    <td class="nowrap">{{ _t('{0} 次（成功 {1}）', p.usage.calls, p.usage.ok) }}</td>
    <td><span v-if="p.blocked" class="tm-lv lv-warn" :title="p.blocked">{{ _t('不可用') }}</span><span v-else class="tm-lv lv-ok">{{ _t('可用') }}</span><small v-if="p.blocked" class="adm-sub">{{ p.blocked }}</small></td>
    <td><Switch :on="chosen ?? !!p.enabled" @set="turn" /></td>
    <td class="nowrap"><Btn class="btn-sm" icon="zap" :disabled="busy" @click="test">{{ _t('測試') }}</Btn><Btn class="btn-sm" kind="ghost" icon="edit" @click="$emit('edit')">{{ _t('編輯') }}</Btn><Btn class="btn-sm" kind="ghost" icon="trash" :aria-label="_t('刪除')" @click="$emit('remove')" /></td>
  </tr>
  <tr class="ai-test-row"><td colspan="9"><div class="ai-test-res" :class="{ ok: said?.ok, fail: said?.ok === false }" :hidden="!said">{{ said?.text }}</div></td></tr>
</template>
