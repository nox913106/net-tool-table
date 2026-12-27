<script setup>
/* A linked copy must be of the same version as the server. While it is not, this covers the page: the copy fetches that version from the server and starts
   itself again, and the page is read again when it is back. */
import { computed, ref, watch } from 'vue';
import { _t, api, toast } from '../tt.js';
import Btn from '../parts/Btn.vue';
import Dialog from '../parts/Dialog.vue';

const props = defineProps({ now: Object, kit: Object });     // now: { state, build, server, error, installer }
const busy = computed(() => ['downloading', 'restarting'].includes(props.now.state)), asking = ref(false);
watch(() => props.now.state, s => { if (s === 'restarting') props.kit.awaitRestart(props.now.build); }, { immediate: true });
async function again() {
  asking.value = true;
  try { props.kit.take(await api('/api/sync/client/update', { method: 'POST' })); } catch (ex) { toast(ex.message, true); }
  asking.value = false;
}
</script>

<template>
  <Dialog icon="refresh" :title="busy ? _t('正在更新 IPMS') : _t('需要更新 IPMS')" role="alertdialog" box="sync-update" card="sync-update-card" stay>
    <template v-if="busy">
      <div class="sync-update-spin" />
      <p>{{ now.state === 'downloading' ? _t('伺服器已更新，正在下載同一版本…') : _t('下載完成，IPMS 正在重新啟動，畫面會自動重新整理。') }}</p>
      <p class="muted">{{ _t('請勿關閉 IPMS 視窗。資料不會受影響。') }}</p>
    </template>
    <template v-else>
      <p>{{ now.error || _t('這份 IPMS 的版本與伺服器不同') }}</p>
      <p class="muted">{{ _t('更新完成前不會同步；你在這台電腦上的修改都會保留，更新後自動送出。') }}</p>
    </template>
    <p class="sync-update-ver">{{ _t('這台電腦 {0} · 伺服器 {1}', now.build || '—', now.server || '—') }}</p>
    <template v-if="!busy" #foot>
      <Btn v-if="now.state === 'installer' && now.installer" kind="ghost" :href="now.installer" target="_blank" rel="noopener">{{ _t('下載完整安裝程式') }}</Btn>
      <span class="spacer" /><Btn kind="primary" icon="refresh" :disabled="asking" @click="again">{{ now.state === 'failed' ? _t('重試更新') : _t('重新檢查') }}</Btn>
    </template>
  </Dialog>
</template>
