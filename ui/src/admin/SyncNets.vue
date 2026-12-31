<script setup>
/* 單機版：內網／VPN 網段: how the 「自動」 download speed of a standalone copy tells the office network from a VPN. */
import { computed, reactive, ref, shallowRef, watch } from 'vue';
import { _t, api, toast } from '../tt.js';
import { follow, settle } from '../draft.js';
import Btn from '../parts/Btn.vue';
import Field from '../parts/Field.vue';
import TextArea from '../parts/TextArea.vue';
import SysCard from './parts/SysCard.vue';

const props = defineProps({ now: Object });
const N = shallowRef(props.now), busy = ref(false), bad = shallowRef(null);        // bad: { list, text }, which of the two was refused and why
const texts = n => ({ lan: (n.lan || []).join('\n'), vpn: (n.vpn || []).join('\n') });
const f = reactive(texts(props.now)), draft = follow(f, texts(props.now));
watch(() => props.now, n => { N.value = n; draft.take(texts(n)); });
const lanBox = ref(null), vpnBox = ref(null);
const you = computed(() => _t('你這台電腦目前的位址（伺服器看到的）：{0} → {1}', N.value.you || '—',
  N.value.you_are === 'vpn' ? _t('VPN 網段') : N.value.you_are === 'lan' ? _t('內網網段') : _t('不在任何網段（單機版自行判斷）')));
async function save() {
  const sent = { ...f };
  bad.value = null;
  busy.value = true;
  try {
    N.value = await api('/api/system/sync-nets', { method: 'PUT', body: { lan: sent.lan.split('\n'), vpn: sent.vpn.split('\n') } });
    settle(f, sent, texts(N.value));
    draft.saved(texts(N.value), texts(N.value));
    toast(_t('已儲存'));
  } catch (e) {
    const box = { lan: lanBox, vpn: vpnBox }[e.detail?.list];
    if (box) { bad.value = { list: e.detail.list, text: e.message }; box.value?.$el.focus(); } else toast(e.message, true);
  }
  busy.value = false;
}
</script>

<template>
  <SysCard icon="globe" :title="_t('單機版：內網／VPN 網段')" :intro="_t('單機版的附件下載速度選「自動」時：在內網不限速，經 VPN 最高 2 MB/s（避免塞滿 VPN 通道而斷線）。單機版會自己判斷（看連到伺服器用的是不是 VPN 網卡）；在這裡填網段可以讓判斷更準確：伺服器用單機版連進來的位址比對，兩邊都符合時以 VPN 網段為準，都不符合時由單機版自己判斷。')">
    <div class="sys-form">
      <Field :label="_t('內網網段')" :hint="_t('公司內部網路，一行一個：10.0.0.0/8、192.168.10.0/24，或單一位址')">
        <TextArea ref="lanBox" v-model="f.lan" class="mono" rows="4" spellcheck="false" :placeholder="'10.0.0.0/8\n192.168.10.0/24'" :aria-invalid="bad?.list === 'lan' || null" @input="bad = null" />
        <span class="sys-field-err" role="alert" :hidden="bad?.list !== 'lan'">{{ bad?.list === 'lan' ? bad.text : '' }}</span>
      </Field>
      <Field :label="_t('VPN 網段')" :hint="_t('SSL VPN 撥入後拿到的位址池，一行一個；可寫成範圍，例如 FortiGate 預設的 SSLVPN_TUNNEL_ADDR1 是 10.212.134.200-10.212.134.210（請以實際設定為準）')">
        <TextArea ref="vpnBox" v-model="f.vpn" class="mono" rows="4" spellcheck="false" placeholder="10.212.134.200-10.212.134.210" :aria-invalid="bad?.list === 'vpn' || null" @input="bad = null" />
        <span class="sys-field-err" role="alert" :hidden="bad?.list !== 'vpn'">{{ bad?.list === 'vpn' ? bad.text : '' }}</span>
      </Field>
    </div>
    <p class="hint">{{ you }}</p>
    <p class="hint">{{ _t('每欄最多 {0} 筆，支援 IPv4 與 IPv6；「#」之後是註解。單機版下一次同步（約一分鐘內）就會套用。', N.max || 50) }}</p>
    <div class="sys-actions"><Btn kind="primary" icon="check" :disabled="busy" @click="save">{{ _t('儲存網段') }}</Btn></div>
  </SysCard>
</template>
