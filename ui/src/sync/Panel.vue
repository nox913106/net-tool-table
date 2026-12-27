<script setup>
/* 伺服器同步: links this copy with a server, or says how it stands, and what wants a decision. */
import { ref, watch } from 'vue';
import { _t, api, toast } from '../tt.js';
import Btn from '../parts/Btn.vue';
import Dialog from '../parts/Dialog.vue';
import Connect from './Connect.vue';
import Records from './Records.vue';
import State from './State.vue';

const props = defineProps({ st: Object, kit: Object });
const linking = ref(false), syncing = ref(false);

const records = ref(null);
let asked = 0;
async function read() {
  const turn = ++asked, rows = await api('/api/sync/client/log').catch(() => records.value || []);
  if (turn === asked) records.value = rows;                  // else it is being read again
}
watch(() => [props.st.linked, props.st.conflicts], ([linked]) => { if (linked) read(); }, { immediate: true });

function linked(s) {
  props.kit.take(s);
  toast(s.error ? _t('已連結，但同步失敗：') + s.error : _t('已連線，開始同步'), !!s.error);
  setTimeout(() => location.reload(), 1200);                 // the board now works as this account (people, assignees, @)
  window.TTBoard?.refresh?.();
}
async function now() {
  syncing.value = true;
  try {
    const s = await api('/api/sync/client/now', { method: 'POST' });
    props.kit.take(s);
    toast(s.online === false ? _t('連不到伺服器，修改會保留到恢復連線') : s.error || _t('同步完成'), s.online === false || !!s.error);
    await read();
  } catch (ex) { toast(ex.message, true); }
  syncing.value = false;
}
async function unlink() {
  const { pending } = props.st;
  if (!confirm(_t('中斷和伺服器的連線？\n這台電腦上的資料會保留，之後可以重新連線。') + (pending ? _t('\n注意：還有 {0} 筆修改沒送出，重新連線後才會送出。', pending) : ''))) return;
  try { props.kit.take(await api('/api/sync/client/disconnect', { method: 'POST' })); } catch (ex) { toast(ex.message, true); }
}
async function settled() {
  await read();
  props.kit.refresh();
  window.TTBoard?.refresh?.();
}
function card(id) {
  props.kit.show(false);
  window.TTBoard?.openTask(id);
}
</script>

<template>
  <Dialog icon="refresh" :title="_t('伺服器同步')" card="sync-card" still @close="kit.show(false)">
    <Connect v-if="!st.linked" v-model:sending="linking" :st="st" @linked="linked" />
    <template v-else>
      <State :st="st" :kit="kit" />
      <Records :rows="records" @settled="settled" @card="card" />
    </template>
    <template #foot>
      <template v-if="!st.linked">
        <Btn kind="ghost" @click="kit.show(false)">{{ _t('關閉視窗') }}</Btn>
        <Btn kind="primary" icon="refresh" type="submit" form="sync-connect" :disabled="linking">{{ linking ? _t('連線中…') : _t('連線並同步') }}</Btn>
      </template>
      <template v-else>
        <Btn kind="ghost" class="btn-danger" @click="unlink">{{ _t('中斷連線') }}</Btn><span class="spacer" />
        <Btn kind="ghost" @click="kit.show(false)">{{ _t('關閉視窗') }}</Btn>
        <Btn kind="primary" icon="refresh" :disabled="syncing || st.syncing" @click="now">{{ syncing ? _t('同步中…') : _t('立即同步') }}</Btn>
      </template>
    </template>
  </Dialog>
</template>
