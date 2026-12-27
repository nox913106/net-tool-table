<script setup>
import { ref } from 'vue';
import { _t, api, toast } from '../tt.js';

const props = defineProps({ r: Object });
const emit = defineEmits(['settled', 'card']);
const SIDES = [['mine', _t('我的')], ['theirs', _t('對方')]];
const busy = ref(false);
async function keep(side) {
  busy.value = true;
  try {
    await api('/api/sync/client/resolve', { method: 'POST', body: { id: props.r.id, keep: side } });
    toast(side === 'mine' ? _t('已改回你的版本，會同步到伺服器') : _t('已保留對方的版本'));
    emit('settled');                                         // it goes when the records have been read again: until then it is not asked twice
  } catch (ex) { toast(ex.message, true); busy.value = false; }
}
</script>

<template>
  <div class="sync-conflict">
    <div class="sync-c-head">
      <button v-if="r.card_id" type="button" class="link-btn" @click="emit('card')">{{ r.card || _t('（卡片）') }}</button><strong v-else>{{ r.card || _t('（已刪除）') }}</strong>
      <span class="hint">{{ `${r.what} · ${r.field}` }}</span>
    </div>
    <div class="sync-vers">
      <div v-for="[side, name] in SIDES" :key="side" class="sync-ver" :class="{ 'is-now': r.winner === side }"><span class="sync-ver-k">{{ name + (r.winner === side ? _t('（目前）') : '') }}</span><span class="sync-ver-v">{{ r[side] }}</span></div>
    </div>
    <div class="sync-c-act">
      <button type="button" class="btn btn-sm" :disabled="busy" @click="keep('mine')">{{ _t('用我的') }}</button><button type="button" class="btn btn-sm" :disabled="busy" @click="keep('theirs')">{{ _t('用對方的') }}</button>
    </div>
  </div>
</template>
