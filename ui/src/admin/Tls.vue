<script setup>
/* 後台「HTTPS 憑證」 (/admin#tls): the certificate, ports and name of the server; the network ranges for the standalone edition. */
import { ref, shallowRef } from 'vue';
import { _t, api } from '../tt.js';
import Certificate from './Certificate.vue';
import { reader, useLive } from './live.js';
import Ports from './Ports.vue';
import SyncNets from './SyncNets.vue';
import SysCard from './parts/SysCard.vue';

const props = defineProps({ auth: Boolean, confirmDialog: Function });        // auth: the server edition, with accounts
const T = shallowRef(null), N = shallowRef(null), nets = shallowRef(null), error = ref('');
(async () => {
  T.value = await api('/api/system/tls').catch(() => ({ helper: false }));
  try { if (T.value.helper) N.value = await api('/api/system/network'); } catch (e) { error.value = e.message; }
  if (props.auth) nets.value = await api('/api/system/sync-nets').catch(() => null);
})();
let turn = 0;
useLive('tls', async () => {                      // when it cannot be read, what is shown stays
  const my = ++turn;
  try {
    const now = await api('/api/system/tls'), net = now.helper ? await api('/api/system/network') : null;
    if (my !== turn) return;
    if (net) N.value = net;
    T.value = now;
  } catch { /* the certificate or the port of this address has just been changed */ }
});
if (props.auth) useLive('_sys_syncnets', reader('/api/system/sync-nets', got => { nets.value = got; }));
</script>

<template>
  <div class="sys-grid">
    <template v-if="T?.helper">
      <Certificate :now="T.cert" :confirm-dialog="confirmDialog" />
      <Ports v-if="N" :now="N" :confirm-dialog="confirmDialog" />
      <p v-if="error" class="hint">{{ error }}</p>
    </template>
    <SysCard v-else-if="T" icon="globe" :title="_t('HTTPS 憑證與連線埠')" :intro="_t('這個環境沒有由安裝腳本設定的 nginx（Windows 單機版或開發模式），這一區不適用。')" />
    <SyncNets v-if="nets" :now="nets" />
  </div>
</template>
