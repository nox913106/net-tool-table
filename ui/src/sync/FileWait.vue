<script setup>
/* An attachment was opened that has not come from the server yet: where it stands, 立即下載, and it opens when it is here. */
import { computed, onBeforeUnmount, ref } from 'vue';
import { _t, api, toast } from '../tt.js';
import Btn from '../parts/Btn.vue';
import Dialog from '../parts/Dialog.vue';
import { hhmm, percent, size } from './texts.js';

const props = defineProps({ item: Object, open: Function });
const emit = defineEmits(['close']);
const at = `/api/sync/client/file/${props.item.id}`;
const r = ref(null), problem = ref(''), blocked = ref(false), asking = ref(false);
let timer = null, over = false;
onBeforeUnmount(() => { over = true; clearTimeout(timer); });

function take(now) {
  if (over) return;                                          // closed, or opened, while it was asked
  problem.value = '';
  if (now.state !== 'done') { r.value = now; return; }
  over = true;
  clearTimeout(timer);
  window.TTBoard?.refresh?.();
  if (!props.open || props.open() !== false) emit('close');
  else blocked.value = true;                                 // the browser did not allow the new tab: a click opens it
}
async function ask() {
  try { take(await api(at)); } catch (ex) { problem.value = ex.message; }
  if (!over) timer = setTimeout(ask, 1000);
}
ask();
async function atOnce() {
  asking.value = true;
  try { take(await api(at + '/now', { method: 'POST' })); } catch (ex) { toast(ex.message, true); }
  asking.value = false;
}
const done = computed(() => percent(r.value?.done, r.value?.size));
const text = computed(() => {
  const f = r.value;
  if (blocked.value) return _t('已下載完成。');
  if (problem.value || !f) return problem.value;
  if (!f.linked) return _t('這台電腦沒有連線到伺服器，無法下載附件。');
  return {
    active: () => _t('正在從伺服器下載：{0}／{1}（{2}%）', size(f.done), size(f.size), done.value),
    wait: () => _t('下載失敗（{0}），將於 {1} 重試', f.error || '', f.retry_at ? hhmm(f.retry_at) : '—'),
    bad: () => _t('伺服器上的這個檔案無法使用：{0}', f.error || ''),
    queued: () => _t('附件還在從伺服器下載（第 {0} 個，共 {1} 個）', f.position || 1, f.total || 1),
  }[f.state]?.() ?? _t('附件還在從伺服器下載');
});
const note = computed(() => {
  const f = r.value;
  if (!f || blocked.value) return '';
  return f.linked && f.online === false ? _t('目前連不到伺服器，恢復連線後會自動下載。') : f.state === 'bad' ? '' : _t('下載完成後會自動開啟。');
});
const opened = () => setTimeout(() => emit('close'), 50);    // after the link has done its work
</script>

<template>
  <Dialog icon="download" :title="_t('附件還沒下載到這台電腦')" box="sync-file" card="sync-file-card" still @close="emit('close')">
    <div class="sync-file-name">{{ item.name }}</div>
    <p>{{ text }}</p>
    <div class="sync-bar" :hidden="blocked || r?.state !== 'active'"><span :style="{ width: done + '%' }" /></div>
    <p class="hint">{{ note }}</p>
    <template #foot>
      <span class="spacer" /><Btn kind="ghost" @click="emit('close')">{{ _t('關閉視窗') }}</Btn>
      <Btn v-if="blocked" kind="primary" icon="external" :href="item.url" target="_blank" rel="noopener" @click="opened">{{ _t('開啟') }}</Btn>
      <Btn v-else kind="primary" icon="download" :hidden="!!r && (!r.linked || r.state === 'active')" :disabled="asking" @click="atOnce">{{ _t('立即下載') }}</Btn>
    </template>
  </Dialog>
</template>
