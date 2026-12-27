<script setup>
/* The dialog for one AI service: an existing one (p), or a new one from a template (preset). Its key never comes back from the server. */
import { computed, onMounted, reactive, ref } from 'vue';
import { _t, api, toast } from '../tt.js';
import Btn from '../parts/Btn.vue';
import Dialog from '../parts/Dialog.vue';
import Field from '../parts/Field.vue';
import TextArea from '../parts/TextArea.vue';
import TextBox from '../parts/TextBox.vue';
import Toggle from '../parts/Toggle.vue';

const props = defineProps({ p: Object, preset: String, data: Object, auth: Boolean, onSaved: Function });      // onSaved: also when this was closed meanwhile
const emit = defineEmits(['close']);
const pre = props.p ? {} : props.data.presets[props.preset] || {};
const start = props.p || {
  name: pre.label, kind: pre.kind, location: pre.location || 'cloud', billing: pre.billing || (pre.location === 'onprem' ? 'self_hosted' : 'token'), base_url: pre.base_url, model: pre.model,
  api_version: pre.api_version, region: pre.region, token_param: pre.token_param || 'max_tokens', send_temperature: pre.kind !== 'anthropic', vision: pre.vision, currency: 'USD', reset_day: 1,
  priority: Math.max(0, ...props.data.providers.map(x => x.priority)) + 10, price_in: pre.price_in || 0, price_out: pre.price_out || 0, monthly_budget: 0, monthly_fee: 0, monthly_token_quota: 0,
};
const TEXTS = ['name', 'location', 'kind', 'base_url', 'model', 'deployment', 'api_version', 'region', 'token_param', 'billing', 'currency', 'extra_body', 'note'];
const NUMBERS = ['priority', 'price_in', 'price_out', 'monthly_budget', 'monthly_fee', 'monthly_token_quota', 'reset_day'];
const f = reactive({ ...Object.fromEntries([...TEXTS, ...NUMBERS].map(k => [k, start[k] ?? ''])), send_temperature: !!start.send_temperature, vision: !!start.vision });
const key = ref(''), forget = ref(false);         // forget: the stored key goes when this is saved
const keyHint = computed(() => (forget.value ? _t('（儲存後清除）') : props.p?.key_set ? _t('••••••••（已設定；留空 = 不變）') : start.location === 'onprem' ? _t('地端服務通常不需要') : _t('API 金鑰')));
function clear() {
  forget.value = true;
  key.value = '';
}

const busy = ref(false);
async function save() {
  const values = { ...f, ...Object.fromEntries(NUMBERS.map(k => [k, Number(f[k] || 0)])), send_temperature: f.send_temperature ? 1 : 0, vision: f.vision ? 1 : 0 };
  if (!props.p) values.preset = props.preset;
  busy.value = true;
  try {
    await api(props.p ? `/api/ai/providers/${props.p.id}` : '/api/ai/providers', { method: props.p ? 'PUT' : 'POST', body: { values, api_key: key.value || (props.p && !forget.value ? null : '') } });     // null: as it is
    emit('close');
    props.onSaved(props.p?.id);
  } catch (e) { toast(e.message, true); }
  busy.value = false;
}
const nameBox = ref(null);
onMounted(() => nameBox.value.$el.focus());
const EXTRA = _t('例如 Claude 的 {"output_config": {"effort": "high"}}，或 OpenAI 相容服務的 {"top_p": 0.9}');
</script>

<template>
  <Dialog wide cross :title="p ? _t('編輯 AI 服務') : _t('新增 AI 服務：{0}', pre.label || '')" @close="$emit('close')">
    <div class="sys-form">
      <Field :label="_t('名稱')"><TextBox ref="nameBox" v-model="f.name" /></Field>
      <Field :label="_t('位置')"><select v-model="f.location" class="select"><option value="cloud">{{ _t('雲端（資料送到公司外部）') }}</option><option value="onprem">{{ _t('地端（資料不離開公司）') }}</option></select></Field>
      <Field :label="_t('呼叫協定')" :hint="_t('OpenAI 相容涵蓋 Ollama、vLLM、LM Studio、llama.cpp、LocalAI、公司閘道與多數雲端服務')"><select v-model="f.kind" class="select"><option v-for="(text, k) in data.kinds" :key="k" :value="k">{{ text }}</option></select></Field>
      <Field :label="_t('服務網址')" :hint="pre.hint"><TextBox v-model="f.base_url" :placeholder="_t('https://… 或 http://ai-host:11434/v1')" /></Field>
      <Field :label="_t('模型名稱')"><TextBox v-model="f.model" :placeholder="'claude-opus-5-5' + _t('、') + 'qwen3:32b…'" /></Field>
      <Field :label="_t('部署名稱（Azure）')" :hidden="f.kind !== 'azure_openai'"><TextBox v-model="f.deployment" /></Field>
      <Field :label="_t('API 版本（Azure）')" :hidden="f.kind !== 'azure_openai'"><TextBox v-model="f.api_version" /></Field>
      <Field :label="_t('區域（Bedrock）')" :hidden="f.kind !== 'bedrock'"><TextBox v-model="f.region" /></Field>
      <div class="field">
        <span class="field-label">{{ _t('API 金鑰') }}</span>
        <TextBox v-model="key" type="password" autocomplete="new-password" :placeholder="keyHint" />
        <button v-if="p?.key_set" type="button" class="kb-link-btn" @click="clear">{{ _t('清除金鑰') }}</button>
      </div>
      <Field :label="_t('輸出上限參數')" :hidden="!['openai', 'azure_openai'].includes(f.kind)"><select v-model="f.token_param" class="select"><option value="max_tokens">max_tokens</option><option value="max_completion_tokens">max_completion_tokens</option><option value="none">{{ _t('不傳送') }}</option></select></Field>
      <Field :label="_t('優先順序（小的先用）')"><TextBox v-model="f.priority" type="number" /></Field>
      <Field :label="_t('計費方式')"><select v-model="f.billing" class="select"><option v-for="(text, k) in data.billing" :key="k" :value="k">{{ text }}</option></select></Field>
      <div class="field" :hidden="f.billing !== 'token'">
        <span class="field-label">{{ _t('單價（每 100 萬 token：輸入／輸出）') }}</span>
        <div class="sys-test-row"><TextBox v-model="f.price_in" type="number" step="any" min="0" /><TextBox v-model="f.price_out" type="number" step="any" min="0" /><TextBox v-model="f.currency" style="max-width:6em" /></div>
      </div>
      <Field :label="_t('每期預算上限（0 = 不限）')" :hint="_t('用完就跳過，改用下一個服務')" :hidden="f.billing !== 'token'"><TextBox v-model="f.monthly_budget" type="number" step="any" min="0" /></Field>
      <Field :label="_t('月費（包月／自建攤提，供比較）')" :hidden="f.billing === 'token'"><TextBox v-model="f.monthly_fee" type="number" step="any" min="0" /></Field>
      <Field :label="_t('每期 token 額度（0 = 不限）')" :hidden="f.billing !== 'monthly'"><TextBox v-model="f.monthly_token_quota" type="number" min="0" /></Field>
      <Field :label="_t('每期起算日（每月幾號）')"><TextBox v-model="f.reset_day" type="number" min="1" max="28" /></Field>
      <div class="field span-all"><Toggle v-model="f.send_temperature" :label="_t('傳送溫度（目前的 Claude 模型不接受，預設不傳）')" /></div>
      <div v-if="auth" class="field span-all"><Toggle v-model="f.vision" :label="_t('可看圖片（模型支援看圖；賈維斯的截圖只送給勾選的服務）')" /></div>
      <div class="span-all"><Field :label="_t('額外參數（JSON，合併到請求內容）')" :hint="EXTRA"><TextArea v-model="f.extra_body" class="mono" rows="2" placeholder="{&quot;top_p&quot;: 0.9}" /></Field></div>
      <div class="span-all"><Field :label="_t('備註')"><TextArea v-model="f.note" rows="2" /></Field></div>
    </div>
    <template #foot>
      <Btn kind="ghost" @click="$emit('close')">{{ _t('取消') }}</Btn>
      <Btn kind="primary" icon="check" :disabled="busy" @click="save">{{ _t('儲存') }}</Btn>
    </template>
  </Dialog>
</template>
