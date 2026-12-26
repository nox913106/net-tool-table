<script setup>
/* 測試台: one question to one or several services. */
import { computed, reactive, ref, shallowRef } from 'vue';
import { _t, api, toast } from '../tt.js';
import Btn from '../parts/Btn.vue';
import Field from '../parts/Field.vue';
import Segmented from '../parts/Segmented.vue';
import TextArea from '../parts/TextArea.vue';
import AiPlace from './parts/AiPlace.vue';
import SysCard from './parts/SysCard.vue';

const props = defineProps({ data: Object });
const question = ref(''), way = ref(null), busy = ref(false), out = shallowRef(null);          // out: { hint } or the answers
const mode = computed({ get: () => way.value ?? props.data.settings.mode, set: v => { way.value = v; } });      // until it is chosen here: as in the settings
const picked = reactive({});                      // id → chosen or not, where it was clicked; a service that cannot be used is never asked
const on = p => !p.blocked && (picked[p.id] ?? true);
const PLACE = { cloud: _t('雲端'), onprem: _t('地端') };
async function run() {
  const ids = props.data.providers.filter(on).map(p => p.id);
  if (!question.value.trim()) { toast(_t('請輸入要問的內容'), true); return; }
  if (!ids.length) { toast(_t('至少選一個可用的服務'), true); return; }
  busy.value = true;
  out.value = { hint: _t('等待回覆…') };
  try { out.value = await api('/api/ai/playground', { method: 'POST', body: { prompt: question.value, mode: mode.value, ids } }); } catch (e) { out.value = { hint: e.message }; }
  busy.value = false;
}
const about = x => `${x.model || ''} · ${(x.latency_ms / 1000).toFixed(1)}s` + (x.ok ? ` · ${x.input_tokens}+${x.output_tokens} token` + (x.cost ? ` · ${x.cost} ${x.currency || ''}` : '') : '');
const used = x => out.value.mode === 'fallback' && out.value.answer?.provider_id === x.provider_id;
</script>

<template>
  <SysCard icon="sparkles" :title="_t('測試台')" :intro="_t('實際問一次，比較不同模型的回答、速度與用量。會使用預設系統提示詞；雲端服務要先允許才會出現。這裡的呼叫也記錄在用量裡。')">
    <Field :label="_t('問題')"><TextArea v-model="question" rows="4" :placeholder="_t('輸入問題，例如：請把下面的機房巡檢紀錄整理成三點重點…')" /></Field>
    <div class="field">
      <span class="field-label">{{ _t('使用的服務') }}</span>
      <div class="scope-box"><button v-for="p in data.providers" :key="p.id" type="button" class="scope-chip" :aria-pressed="on(p)" :disabled="!!p.blocked" :title="p.blocked || ''" @click="picked[p.id] = !on(p)">{{ _t('{0}（{1}）', p.name, PLACE[p.location]) }}</button></div>
    </div>
    <div class="sys-actions adm-actions-left"><Segmented v-model="mode" :options="[['fallback', _t('備援')], ['parallel', _t('並行比較')]]" /><span class="spacer" /><Btn kind="primary" icon="sparkles" :disabled="busy" @click="run">{{ _t('送出') }}</Btn></div>
    <div class="ai-results">
      <p v-if="out?.hint" class="hint">{{ out.hint }}</p>
      <div v-for="(x, i) in out?.results" :key="i" class="ai-result" :class="[x.ok ? 'ok' : 'fail', { chosen: used(x) }]">
        <div class="ai-result-head"><b>{{ x.name }}</b><AiPlace :of="x.location" /><span class="spacer" /><small class="hint">{{ about(x) }}</small></div>
        <div class="ai-result-text">{{ x.ok ? x.text : x.error }}</div>
      </div>
    </div>
  </SysCard>
</template>
