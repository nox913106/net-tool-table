<script setup>
/* The ports and the name nginx answers to. */
import { reactive, shallowRef, watch } from 'vue';
import { _t, api, toast } from '../tt.js';
import { follow } from '../draft.js';
import Btn from '../parts/Btn.vue';
import Field from '../parts/Field.vue';
import TextBox from '../parts/TextBox.vue';
import Steps from './parts/Steps.vue';
import SysCard from './parts/SysCard.vue';
import { useApply } from './steps.js';

const props = defineProps({ now: Object, confirmDialog: Function });
const shown = n => ({ https: n.https_port, http: n.http_port, fqdn: n.fqdn });
const f = reactive(shown(props.now)), draft = follow(f, shown(props.now));
watch(() => props.now, n => draft.take(shown(n)));
const moved = shallowRef(null);                   // the new address, when it is not the one of this page
const { steps, wait } = useApply();
async function save() {
  const https = Number(f.https), http = Number(f.http), fqdn = (f.fqdn || '').trim(), host = fqdn || location.hostname;
  if (!(await props.confirmDialog(_t('變更連線埠與名稱？'), _t('套用後網址會變成 https://{0}:{1}/。若埠號被占用或 nginx 不接受，會自動還原。', host, https), _t('套用'), false))) return;
  let r;
  try { r = await api('/api/system/network', { method: 'PUT', body: { https_port: https, http_port: http, fqdn } }); } catch (e) { toast(e.message, true); return; }
  moved.value = null;
  if ((await wait(r.id))?.ok && (String(https) !== location.port || (fqdn && fqdn !== location.hostname))) moved.value = { host, https };
}
</script>

<template>
  <SysCard icon="globe" :title="_t('連線埠與名稱')" :intro="_t('HTTP 一律轉到 HTTPS。服務本身只聽 127.0.0.1:{0}，不對外開放。', now.app_port)">
    <div class="sys-form">
      <Field :label="_t('HTTPS 埠')"><TextBox v-model="f.https" type="number" min="1" max="65535" /></Field>
      <Field :label="_t('HTTP 埠（0 = 不開，只用 HTTPS）')"><TextBox v-model="f.http" type="number" min="0" max="65535" /></Field>
      <Field :label="_t('伺服器名稱（FQDN）')" :hint="_t('用於 nginx server_name；重新產生自簽憑證時也會用它')"><TextBox v-model="f.fqdn" :placeholder="_t('portal.corp.local（留空 = 任何名稱）')" /></Field>
    </div>
    <Steps :steps="steps"><Btn v-if="moved" class="btn-sm" icon="external" :href="`https://${moved.host}:${moved.https}/admin#tls`">{{ _t('前往新網址 https://{0}:{1}/', moved.host, moved.https) }}</Btn></Steps>
    <div class="sys-actions"><Btn kind="primary" icon="check" @click="save">{{ _t('套用') }}</Btn></div>
  </SysCard>
</template>
