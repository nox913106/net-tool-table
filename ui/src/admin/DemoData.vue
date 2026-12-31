<script setup>
/* 示範資料: demo staff in 7 departments and a one-year data-centre rebuild project (app/demo.py) */
import { ref } from 'vue';
import { _t, api, toast } from '../tt.js';
import Btn from '../parts/Btn.vue';
import { useLive } from './live.js';
import ActionCard from './parts/ActionCard.vue';

const props = defineProps({ confirmDialog: Function });
const st = ref(null), text = ref(''), busy = ref(false);      // st null: not known, both buttons are there
let turn = 0;
async function load() {
  const my = ++turn, got = await api('/api/system/demo');
  if (my !== turn) return;
  st.value = got;
  text.value = st.value.loaded ? _t('已建立：{0} 位示範人員、{1} 張卡片', st.value.people, st.value.tasks) : _t('尚未建立');
}
load().catch(() => {});
useLive('_demo_data', () => { load().catch(() => {}); });

async function change(method, done) {
  busy.value = true;
  try {
    const r = await api('/api/system/demo', { method });
    toast(done(r));
    await load();
  } catch (e) { toast(e.message, true); }
  busy.value = false;
}
async function make() {
  if (!(await props.confirmDialog(_t('建立示範資料？'), _t('會建立 16 位示範人員（管理部、專案管理部、現場部、網路部、資安部、稽核部、會計部）、一年期的主機房改建專案與 23 張日常卡片，卡片都標上 #示範。示範人員只存在這個系統裡，不能登入，也不會寫入 AD。建議只在測試機使用。'), _t('建立'), false))) return;
  change('POST', r => _t('已建立示範資料：{0} 個專案項目、{1} 位人員', r.items, r.people));
}
async function remove() {
  if (!(await props.confirmDialog(_t('移除示範資料？'), _t('會刪除示範專案、日常卡片與示範人員（包含之後在這些卡片上的留言與工時）。其他資料不受影響。'), _t('移除'), true))) return;
  change('DELETE', r => _t('已移除 {0} 張卡片、{1} 位示範人員', r.tasks, r.people));
}
</script>

<template>
  <ActionCard icon="sparkles" :title="_t('示範資料')" :state="text" :text="_t('測試用：7 個部門的示範人員，加上一年期的主機房改建專案（設備採購、網路架構設計、施工、設定、分期驗收、總結驗收）與各部門的日常卡片，狀態有進行中、待確認、暫緩、逾期、卡住與取消。')">
    <Btn kind="primary" icon="sparkles" :hidden="st?.loaded" :disabled="busy" @click="make">{{ _t('建立示範資料') }}</Btn>
    <Btn kind="ghost" icon="trash" :hidden="st && !st.loaded" :disabled="busy" @click="remove">{{ _t('移除示範資料') }}</Btn>
  </ActionCard>
</template>
