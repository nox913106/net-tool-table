<script setup>
/* AI 接入點設定: whether and how the services are used, and what 賈維斯 does. */
import { reactive, watch } from 'vue';
import { _t, api, toast } from '../tt.js';
import { settle } from '../draft.js';
import Btn from '../parts/Btn.vue';
import Field from '../parts/Field.vue';
import Segmented from '../parts/Segmented.vue';
import TextArea from '../parts/TextArea.vue';
import TextBox from '../parts/TextBox.vue';
import Toggle from '../parts/Toggle.vue';
import SysCard from './parts/SysCard.vue';

const props = defineProps({ now: Object, auth: Boolean, reload: Function });
const JARVIS = ['images_to_cloud', 'aipm_enabled', 'aipm_patrol', 'aipm_daily', 'aipm_autostart'];           // only with accounts: neither shown nor sent without
const shown = s => ({ enabled: !!s.enabled, allow_cloud: !!s.allow_cloud, mode: s.mode, timeout: s.timeout, max_output_tokens: s.max_output_tokens, temperature: s.temperature, system_prompt: s.system_prompt || '',
  images_to_cloud: !!s.images_to_cloud, aipm_enabled: !!s.aipm_enabled, aipm_patrol: s.aipm_patrol || '08:30', aipm_daily: s.aipm_daily !== false, aipm_autostart: s.aipm_autostart !== false });
const f = reactive(shown(props.now));
watch(() => props.now, (now, before) => settle(f, shown(before), shown(now)));       // read again: what was not touched here shows what is stored now
async function save() {
  const sent = { ...f };
  const body = { ...sent, timeout: Number(sent.timeout), max_output_tokens: Number(sent.max_output_tokens), temperature: Number(sent.temperature), aipm_patrol: sent.aipm_patrol || '08:30' };
  if (!props.auth) JARVIS.forEach(k => { delete body[k]; });
  try {
    await api('/api/ai/settings', { method: 'PUT', body });
    toast(_t('已儲存'));
    const got = await props.reload();
    if (got) settle(f, sent, shown(got.settings));
  } catch (e) { toast(e.message, true); }
}
const MODES = [['fallback', _t('備援：依優先順序，失敗換下一個'), 'refresh'], ['parallel', _t('並行：所有可用的服務同時回答'), 'grid']];
</script>

<template>
  <SysCard icon="sparkles" :title="_t('AI 接入點設定')" :intro="_t('可以同時接入多個雲端與地端的 AI 服務、多種模型。<b>地端</b>（Ollama、vLLM、LM Studio、llama.cpp、LocalAI、公司 AI 閘道）的資料不離開公司；<b>雲端</b>（Claude、OpenAI、Gemini、Azure OpenAI、AWS Bedrock…）要打開下面的「允許使用雲端服務」才會使用。金鑰加密保存，不會再顯示；每次呼叫都記錄用量與費用。')">
    <Toggle v-model="f.enabled" :label="_t('啟用 AI 接入點')" />
    <Toggle v-model="f.allow_cloud" :label="_t('允許使用雲端服務（資料會送到公司外部）')" />
    <div class="field">
      <span class="field-label">{{ _t('呼叫方式') }}</span>
      <Segmented v-model="f.mode" :options="MODES" />
      <span class="hint">{{ _t('備援：先用優先順序最前面的可用服務，失敗、超過預算或額度時自動換下一個。並行：同時問所有可用的服務，每個模型的回答都會回傳，可以比較或彙整。') }}</span>
    </div>
    <div class="sys-form">
      <Field :label="_t('逾時（秒）')"><TextBox v-model="f.timeout" type="number" min="5" max="900" /></Field>
      <Field :label="_t('每次最多輸出（token）')"><TextBox v-model="f.max_output_tokens" type="number" min="64" max="128000" /></Field>
      <Field :label="_t('溫度（只送給勾選「傳送溫度」的服務）')"><TextBox v-model="f.temperature" type="number" min="0" max="2" step="0.1" /></Field>
    </div>
    <Field :label="_t('系統提示詞（預設）')" :hint="_t('功能沒有指定時使用；用來約束語氣、語言與「只根據提供的內容回答」')"><TextArea v-model="f.system_prompt" rows="4" /></Field>
    <template v-if="auth">
      <Toggle v-model="f.images_to_cloud" :label="_t('允許把截圖送到雲端服務（預設只送地端）')" />
      <h4 class="sys-sub">{{ _t('賈維斯') }}</h4>
      <p class="hint">{{ _t('賈維斯會讀整個專案、預估風險、追問、建議補充的工作與截圖紀錄；專案有變動時（每 10 分鐘檢查，同一專案最多每 30 分鐘一次）與每天的巡檢時間會主動檢視。硬性規則：賈維斯不會自己改任何東西，每一項變更都要專案負責人或看板管理人（看板總管理者 RW、該部門的部門看板管理者 RW）核准，已完成或取消的項目不會被變更；通知只送給相關、而且本來就看得到該卡片的帳號。') }}</p>
      <Toggle v-model="f.aipm_enabled" :label="_t('啟用賈維斯（AI 專案經理）')" />
      <Toggle v-model="f.aipm_daily" :label="_t('每日對齊：巡檢時間私訊每個人未來 14 天的工作（只列他自己的項目，含逾期與卡住）')" />
      <Toggle v-model="f.aipm_autostart" :label="_t('開始日自動開工：還是「新建」的工作在開始時間到了時自動改為「進行中」——有填時間的到那個時間、只填日期的在當天巡檢時間（每 10 分鐘檢查；可復原，通知負責人；硬性規則唯一的例外；不需要 AI 服務也會執行）')" />
      <div class="sys-form"><Field :label="_t('每日巡檢時間')" :hint="_t('進行中的專案每天檢視一次，結果通知專案負責人')"><TextBox v-model="f.aipm_patrol" type="time" /></Field></div>
    </template>
    <div class="sys-actions"><Btn kind="primary" icon="check" @click="save">{{ _t('儲存設定') }}</Btn></div>
  </SysCard>
</template>
