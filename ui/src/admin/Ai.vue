<script setup>
/* 後台「AI 接入點」 (/admin#ai): the settings, the services, a place to try them, and the last calls. Each part keeps what is typed in it when
   the others read their data again. */
import { ref, shallowRef } from 'vue';
import { _t, api, toast } from '../tt.js';
import AiServices from './AiServices.vue';
import AiSettings from './AiSettings.vue';
import AiTryOut from './AiTryOut.vue';
import { useLive } from './live.js';
import Card from './parts/Card.vue';
import Table from './parts/Table.vue';

defineProps({ auth: Boolean, confirmDialog: Function });             // auth: the server edition; only there is 賈維斯
const D = shallowRef(null), calls = shallowRef([]), error = ref('');
let turn = 0;
/** Reads everything again; gives the new data, or nothing after an error or when a later reading has begun. */
async function load() {
  const my = ++turn;
  let got;
  try { got = await api('/api/ai'); } catch (e) {
    if (my === turn) { if (D.value) toast(e.message, true); else error.value = e.message; }
    return null;
  }
  const used = await api('/api/ai/usage').catch(() => []);
  if (my !== turn) return null;
  D.value = got;
  calls.value = used || [];
  return got;
}
load();
useLive(['ai', '_ai'], load);

const PURPOSE = { test: _t('測試'), playground: _t('測試台'), ask: _t('提問') };
</script>

<template>
  <p v-if="error && !D" class="hint">{{ error }}</p>
  <template v-if="D">
    <AiSettings :now="D.settings" :auth="auth" :reload="load" />
    <AiServices :data="D" :auth="auth" :reload="load" :confirm-dialog="confirmDialog" />
    <AiTryOut :data="D" />
    <Card icon="history" :title="_t('最近的呼叫')">
      <Table v-if="calls.length" :heads="[_t('時間'), _t('服務'), _t('模型'), _t('用途'), _t('結果'), 'token', _t('費用'), _t('耗時')]">
        <tr v-for="(r, i) in calls" :key="i" :class="{ 'lv-row-fail': !r.ok }">
          <td class="nowrap">{{ r.at.slice(5, 16) }}</td><td>{{ r.provider_name }}</td><td class="mono-sm">{{ r.model }}</td>
          <td>{{ PURPOSE[r.purpose] || r.purpose }}</td><td>{{ r.ok ? _t('成功') : r.error || _t('失敗') }}</td>
          <td class="nowrap">{{ r.ok ? `${r.input_tokens}+${r.output_tokens}` : '' }}</td><td class="nowrap">{{ r.cost ? `${r.cost} ${r.currency || ''}` : '' }}</td>
          <td class="nowrap">{{ r.latency_ms != null ? `${(r.latency_ms / 1000).toFixed(1)}s` : '' }}</td>
        </tr>
      </Table>
      <p v-else class="hint">{{ _t('還沒有呼叫紀錄') }}</p>
    </Card>
  </template>
</template>
