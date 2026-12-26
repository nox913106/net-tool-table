<script setup>
/* 後台「備份還原」 (/admin#backup): the automatic copies, the portal as a JSON file, demo data. */
import { ref } from 'vue';
import { _t, api, toast } from '../tt.js';
import Btn from '../parts/Btn.vue';
import PickFile from '../parts/PickFile.vue';
import AutoBackup from './AutoBackup.vue';
import DemoData from './DemoData.vue';
import ActionCard from './parts/ActionCard.vue';

const props = defineProps({ confirmDialog: Function, reloadPortal: Function });      // reloadPortal: the other pages of the administration read what they show again

async function save() {
  try {
    const data = await api('/api/export');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
    a.download = `tool-table-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    toast(_t('已匯出'));
  } catch (e) { toast(e.message, true); }
}

const file = ref(null);
let replace = true;
function pick(all) {
  replace = all;
  file.value.pick();
}
const count = list => (list || []).reduce((n, x) => n + 1 + count(x.children), 0);
async function read([f]) {
  const all = replace;
  let data;
  try { data = JSON.parse(await f.text()); } catch { toast(_t('不是有效的 JSON 檔'), true); return; }
  const n = count(data.nodes);
  const text = all ? _t('會刪除目前所有內容、快速連結與設定（檔案內有待辦卡片時也會取代看板），換成檔案中的 {0} 個項目。建議先下載備份。', n)
    : _t('會把檔案中的 {0} 個項目與快速連結加到現有內容後面；檔案裡的設定會覆蓋目前設定。', n);
  if (!(await props.confirmDialog(all ? _t('取代全部內容？') : _t('附加匯入？'), text, all ? _t('取代') : _t('匯入'), all))) return;
  try {
    const r = await api('/api/import', { method: 'POST', body: { data, replace: all } });
    await props.reloadPortal();
    toast(_t('匯入完成：{0} 個項目、{1} 個快速連結', r.nodes, r.quick_links) + (r.tasks ? _t('、{0} 張待辦卡片', r.tasks) : ''));
  } catch (e) { toast(e.message, true); }
}
</script>

<template>
  <AutoBackup :confirm-dialog="confirmDialog" />
  <div class="backup-grid">
    <ActionCard icon="download" :title="_t('匯出')" :text="_t('設定、首頁版面、所有資料夾與連結、快速連結，打包成一個 JSON。可用來備份、搬家，或做成範本給別人直接套用。（圖示檔案不包含在內）')">
      <Btn kind="primary" icon="download" @click="save">{{ _t('下載 JSON') }}</Btn>
    </ActionCard>
    <ActionCard icon="upload" :title="_t('匯入')" :text="_t('從 JSON 匯入。「取代全部」會先清空；「附加」會加在現有內容之後。')">
      <Btn icon="plus" @click="pick(false)">{{ _t('匯入並附加') }}</Btn>
      <Btn kind="danger" icon="upload" @click="pick(true)">{{ _t('匯入並取代全部') }}</Btn>
      <PickFile ref="file" accept=".json,application/json" @files="read" />
    </ActionCard>
    <DemoData :confirm-dialog="confirmDialog" />
  </div>
</template>
