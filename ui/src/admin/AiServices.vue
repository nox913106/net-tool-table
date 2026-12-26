<script setup>
/* AI 服務: the list, and the dialog for one of them. */
import { reactive, ref, shallowRef } from 'vue';
import { _t, api, toast, Icon } from '../tt.js';
import Btn from '../parts/Btn.vue';
import AiEditor from './AiEditor.vue';
import AiService from './AiService.vue';
import Table from './parts/Table.vue';

const props = defineProps({ data: Object, auth: Boolean, reload: Function, confirmDialog: Function });
const groups = Object.entries(props.data.groups).map(([g, name]) => [name, Object.entries(props.data.presets).filter(([, p]) => p.group === g)]);
const preset = ref(groups.flatMap(([, l]) => l)[0]?.[0]);
const editing = shallowRef(null);                 // { p } a service, { preset } a new one
const edited = reactive({});                      // id → how often: what a test of it said is from before
async function saved() {
  const id = editing.value.p?.id;
  if (id) edited[id] = (edited[id] || 0) + 1;
  editing.value = null;
  toast(_t('已儲存'));
  await props.reload();
}
async function remove(p) {
  if (!(await props.confirmDialog(_t('刪除「{0}」？', p.name), _t('用量紀錄會保留。'), _t('刪除')))) return;
  try { await api(`/api/ai/providers/${p.id}`, { method: 'DELETE' }); await props.reload(); } catch (e) { toast(e.message, true); }
}
</script>

<template>
  <section class="panel settings-card">
    <div class="adm-card-head">
      <h3 class="settings-card-title"><Icon name="grid" />{{ _t('AI 服務（{0} 個，可用 {1} 個）', data.providers.length, data.usable) }}</h3>
      <span class="spacer" />
      <select v-model="preset" class="select"><optgroup v-for="[name, list] in groups" :key="name" :label="name"><option v-for="[k, p] in list" :key="k" :value="k">{{ p.label }}</option></optgroup></select>
      <Btn kind="primary" icon="plus" @click="editing = { preset }">{{ _t('新增服務') }}</Btn>
    </div>
    <Table v-if="data.providers.length" class="ai-table" :heads="[_t('優先'), _t('名稱'), _t('位置'), _t('協定／模型'), _t('計費／本期'), _t('本期呼叫'), _t('狀態'), _t('啟用'), '']">
      <AiService v-for="p in data.providers" :key="`${p.id} ${edited[p.id]}`" :p="p" :kinds="data.kinds" :billing="data.billing" :reload="reload" @edit="editing = { p }" @remove="remove(p)" />
    </Table>
    <p v-else class="hint">{{ _t('還沒有任何 AI 服務。從右上角選一個範本（雲端或地端），按「新增服務」。') }}</p>
    <p class="hint">{{ _t('優先數字小的先用（備援模式）。「測試」用固定的短句測試連線，不會送出公司資料，也不受總開關與雲端限制影響。') }}</p>
    <AiEditor v-if="editing" :p="editing.p" :preset="editing.preset" :data="data" :auth="auth" @close="editing = null" @saved="saved" />
  </section>
</template>
