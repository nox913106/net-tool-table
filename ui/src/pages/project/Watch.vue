<script setup>
/* Which notifications of this project I get. */
import { onBeforeUnmount, onMounted, ref } from 'vue';
import { _t, api, toast } from '../../tt.js';

const props = defineProps({ id: Number });
const url = `/api/tasks/${props.id}/watch`;
const MODES = [['all', _t('通知：全部')], ['mine', _t('通知：只跟我有關')], ['digest', _t('通知：每日摘要')], ['off', _t('通知：關閉')]];

const mode = ref('all'), note = ref(''), unknown = ref(false);
let kept = null, turn = 0;                         // kept: what the server has
async function read() {
  const my = ++turn, w = await api(url).catch(() => null);
  if (my !== turn) return;                         // another one has been chosen meanwhile
  unknown.value = !w;
  if (!w) return;
  mode.value = kept = w.mode;
  note.value = w.default ? _t("\n（目前是預設值：{0}）", w.lead ? _t('負責人預設「全部」') : _t('參與者預設「只跟我有關」')) : '';
}
onMounted(read);
onBeforeUnmount(() => { turn++; });

async function choose(e) {
  const my = ++turn, to = mode.value = e.target.value;
  try {
    await api(url, { method: 'PUT', body: { mode: to } });
    kept = to;
    note.value = '';
    toast(_t('已更新這個專案的通知設定'));
  } catch (err) {
    toast(err.message, 'error');
    if (my !== turn) return;
    if (kept) mode.value = kept; else read();
  }
}
</script>

<template>
  <select v-if="!unknown" class="select pj-watch" :aria-label="_t('這個專案的通知')" :title="_t('每天在「每日提醒時間」送出：落後基準線、跨專案前置延誤、時段衝突、3 天內到期的里程碑') + note" :value="mode" @change="choose">
    <option v-for="[v, text] in MODES" :key="v" :value="v">{{ text }}</option>
  </select>
</template>
