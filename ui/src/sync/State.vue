<script setup>
/* With which server, as whom, since when, and the attachments that are still to come. */
import { computed, ref, watch } from 'vue';
import { _t, api, toast } from '../tt.js';
import Choice from '../parts/Choice.vue';
import { ago, filesText, look, netText, percent } from './texts.js';

const props = defineProps({ st: Object, kit: Object });
const v = computed(() => look(props.st)), files = computed(() => props.st.files);

/* The speed of the attachments: 自動 has no limit in the office and does not fill up the tunnel of a VPN (app/netkind.py tells which; help: 單機版與同步). */
const RATES = [['auto', _t('自動（內網不限速、VPN 2 MB/s）')], ['1m', '1 MB/s'], ['512k', '512 KB/s'], ['off', _t('不限速')]];
const stored = () => files.value?.rate || 'auto', rate = ref(stored());
watch(stored, r => { rate.value = r; });
async function choose(r) {
  rate.value = r;
  try {
    const s = await api('/api/sync/client/rate', { method: 'POST', body: { rate: r } });
    props.kit.take(s);
    rate.value = s.files?.rate || 'auto';
    toast(_t('已更新附件下載速度'));
  } catch (ex) { toast(ex.message, true); rate.value = stored(); }
}
</script>

<template>
  <div class="sync-status">
    <div class="sync-kv"><span>{{ _t('狀態') }}</span><span class="sync-pill sync-inline" :class="v.cls"><span class="sync-dot" /><span>{{ v.text }}</span></span></div>
    <div class="sync-kv"><span>{{ _t('伺服器') }}</span><span>{{ st.server }}</span></div>
    <div class="sync-kv"><span>{{ _t('帳號') }}</span><span>{{ _t('{0}（{1}）', st.user.display_name || st.user.username, st.user.username) }}</span></div>
    <div class="sync-kv"><span>{{ _t('上次同步') }}</span><span>{{ ago(st.last_ok) }}</span></div>
    <div v-if="st.error" class="sync-kv"><span>{{ _t('訊息') }}</span><span class="sync-err-text">{{ st.error }}</span></div>
    <div v-if="files && (files.left || files.bad)" class="sync-kv">
      <span>{{ _t('附件') }}</span>
      <span class="sync-files"><span>{{ filesText(files) }}</span><div v-if="files.active" class="sync-bar"><span :style="{ width: percent(files.active.done, files.active.size) + '%' }" /></div></span>
    </div>
    <div class="sync-kv sync-kv-rate">
      <span>{{ _t('下載速度') }}</span>
      <span class="sync-files">
        <Choice :model-value="rate" :options="RATES" class="input-sm sync-rate" :aria-label="_t('附件下載速度')" @update:model-value="choose" />
        <small class="sync-net">{{ netText(st) }}</small><small class="hint">{{ _t('附件在背景逐一下載，中斷後從斷點接續。') }}</small>
      </span>
    </div>
  </div>
</template>
