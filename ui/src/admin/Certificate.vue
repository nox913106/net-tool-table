<script setup>
/* The certificate of the web server: which one, a new one from two files or texts, or one made here. */
import { ref, shallowRef, watch } from 'vue';
import { _t, api, toast } from '../tt.js';
import Btn from '../parts/Btn.vue';
import PickFile from '../parts/PickFile.vue';
import TextArea from '../parts/TextArea.vue';
import Steps from './parts/Steps.vue';
import SysCard from './parts/SysCard.vue';
import { useApply } from './steps.js';

const props = defineProps({ now: Object, confirmDialog: Function });
const c = shallowRef(props.now), crt = ref(''), key = ref(''), crtFile = ref(null), keyFile = ref(null);
watch(() => props.now, now => { c.value = now; });
const { steps, wait } = useApply();

async function apply(body) {
  let r;
  try { r = await api('/api/system/tls', { method: 'POST', body }); } catch (e) { toast(e.message, true); return; }
  if (crt.value === body.cert_pem) crt.value = '';
  if (key.value === body.key_pem) key.value = '';
  if (!(await wait(r.id))?.ok) return;
  await new Promise(done => setTimeout(done, 1200));
  try {
    const T = await api('/api/system/tls');
    if (T.helper) c.value = T.cert;
  } catch { /* the browser does not know the new certificate yet: what is shown stays until the page is opened again */ }
}
async function self() {
  if (await props.confirmDialog(_t('重新產生自簽憑證？'), _t('會換掉目前使用中的憑證（舊的會留一份在 previous/）。'), _t('產生'), false)) apply({ selfsigned: true });
}
</script>

<template>
  <SysCard icon="lock" :title="_t('HTTPS 憑證')" :intro="_t('貼上或選擇正式憑證（PEM），會先檢查憑證與私鑰是否成對、是否過期；nginx 不接受時自動換回原本的。')">
    <div v-if="c" class="cert-info">
      <div><strong>{{ c.self_signed ? _t('自簽憑證') : _t('正式憑證') }}</strong><span class="badge" :class="{ 'badge-alert': c.days_left < 30 }">{{ _t('剩 {0} 天', c.days_left) }}</span></div>
      <small>{{ _t('主旨：{0}', c.subject) }}</small>
      <small v-if="!c.self_signed">{{ _t('簽發者：{0}', c.issuer) }}</small>
      <small>{{ _t('名稱：{0}', c.names.join(_t('、')) || '—') }}</small>
      <small>{{ _t('到期：{0}', c.not_after.slice(0, 10)) }}</small>
    </div>
    <p v-else class="hint">{{ _t('讀不到目前的憑證') }}</p>
    <div class="sys-form">
      <div class="field span-all">
        <span class="field-label">{{ _t('憑證（fullchain）') }}</span>
        <TextArea v-model="crt" class="mono" rows="4" :placeholder="_t('-----BEGIN CERTIFICATE-----（伺服器憑證在前，接著中繼憑證：fullchain）')" />
        <div><Btn class="btn-sm" kind="ghost" icon="upload" @click="crtFile.pick()">{{ _t('從檔案讀取') }}</Btn><PickFile ref="crtFile" accept=".pem,.crt,.cer,.key,.txt" @files="async ([f]) => { crt = await f.text(); }" /></div>
      </div>
      <div class="field span-all">
        <span class="field-label">{{ _t('私鑰') }}</span>
        <TextArea v-model="key" class="mono" rows="4" :placeholder="_t('-----BEGIN PRIVATE KEY-----（不能有密碼保護）')" />
        <div><Btn class="btn-sm" kind="ghost" icon="upload" @click="keyFile.pick()">{{ _t('從檔案讀取') }}</Btn><PickFile ref="keyFile" accept=".pem,.crt,.cer,.key,.txt" @files="async ([f]) => { key = await f.text(); }" /></div>
      </div>
    </div>
    <Steps :steps="steps" />
    <div class="sys-actions">
      <Btn icon="refresh" @click="self">{{ _t('重新產生自簽憑證') }}</Btn>
      <span class="spacer" />
      <Btn kind="primary" icon="upload" @click="apply({ cert_pem: crt, key_pem: key })">{{ _t('套用新憑證') }}</Btn>
    </div>
  </SysCard>
</template>
