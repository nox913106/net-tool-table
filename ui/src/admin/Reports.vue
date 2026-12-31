<script setup>
/* 後台「報表範本」 (/admin#reports) */
import { ref } from 'vue';
import { _t, api, Icon, toast } from '../tt.js';
import Btn from '../parts/Btn.vue';
import PickFile from '../parts/PickFile.vue';
import TextBox from '../parts/TextBox.vue';
import { useLive } from './live.js';

const props = defineProps({ confirmDialog: Function });
const info = ref(null), error = ref('');
let turn = 0;
async function load() {
  const my = ++turn;
  try {
    const got = await api('/api/reports/template');
    if (my !== turn) return;
    info.value = got;
    error.value = '';
  } catch (e) {
    if (my !== turn) return;
    if (info.value) toast(e.message, true); else error.value = e.message;        // what is shown stays
  }
}
load();
useLive('reports', load);

const pick = ref(null);
async function upload([file]) {
  const form = new FormData();
  form.append('file', file);
  try { await api('/api/reports/template', { method: 'POST', form }); toast(_t('已上傳日報範本')); } catch (e) { toast(e.message, true); }
  load();
}
async function remove() {
  if (!(await props.confirmDialog(_t('移除日報範本？'), _t('移除後「日報」按鈕會無法產出，直到重新上傳。'), _t('移除')))) return;
  try { await api('/api/reports/template', { method: 'DELETE' }); toast(_t('已移除')); } catch (e) { toast(e.message, true); }
  load();
}

// which cards use the template: one or more tags (on the card or its project); none = every card
const typed = ref('');
let queue = Promise.resolve();
/** change(tags) gives the new list. One after the other, so that each starts from what the one before it has stored. */
function save(change) {
  queue = queue.then(async () => {
    const tags = change(info.value.tags || []);
    try {
      info.value.tags = (await api('/api/reports/template/tags', { method: 'PUT', body: { tags } })).tags;
      toast(_t('已儲存套用標籤'));
      return true;
    } catch (e) { toast(e.message, true); }
    return false;
  });
  return queue;
}
async function add(e) {
  const text = typed.value;
  if (e.isComposing || !text.trim()) return;
  e.preventDefault();
  if (await save(tags => [...tags, text.trim().replace(/^[#＃]/, '')]) && typed.value === text) typed.value = '';
}
</script>

<template>
  <section class="panel rpt-panel">
    <p v-if="error" class="hint">{{ error }}</p>
    <template v-else-if="info">
      <h3 class="rpt-h"><Icon name="file" />{{ _t('日報 Daily Progress Report') }}</h3>
      <template v-if="info.exists">
        <p><span class="badge">{{ _t('已上傳') }}</span>{{ ' ' }}<span class="hint">{{ _t('{0} · {1} KB', info.updated, Math.round(info.size / 1024)) }}</span>{{ ' ' }}<span v-for="t in info.tags || []" :key="t" class="badge">#{{ t }}</span></p>
        <p v-if="info.problems?.length" class="kb-readonly">{{ info.problems.join(_t('；')) }}</p>
      </template>
      <p v-else class="hint">{{ _t('還沒有上傳。請上傳公司的日報 Excel（含 Daily Progress Report、Onsite Picture、HSEQ 等分頁）。') }}</p>
      <ul class="hint rpt-list">
        <li>{{ _t('產出時只改資料格：表頭、風險勾選、五個施工工項（超過 5 列自動加列，含 Complete 勾選框）、現場進度、備註、現場照片（超過 3 張自動加）、HSEQ 統計與人員；其餘格式、勾選框、註解、列印設定都保持原樣。') }}</li>
        <li>{{ _t('範本裡原本的範例內容（文字與照片）在產出時會被換掉。') }}</li>
        <li>{{ _t('連線的單機版第一次產出時會自動從伺服器取得範本。') }}</li>
      </ul>
      <div class="rpt-actions">
        <Btn kind="primary" icon="upload" @click="pick.pick()">{{ info.exists ? _t('更換範本') : _t('上傳範本') }}</Btn>
        <Btn v-if="info.exists" icon="download" href="/api/reports/template/file">{{ _t('下載目前的範本') }}</Btn>
        <Btn v-if="info.exists" kind="danger" icon="trash" @click="remove">{{ _t('移除範本') }}</Btn>
        <PickFile ref="pick" accept=".xlsx" @files="upload" />
      </div>
      <div v-if="info.exists" class="rpt-tagbox">
        <h4>{{ _t('套用標籤') }}</h4>
        <p class="hint">{{ _t('只有帶這些標籤的卡片或專案（專案有標籤，底下的卡片也算）會出現「日報」按鈕，也只有它們能產出。') }}</p>
        <div class="rpt-tags">
          <button v-for="t in info.tags || []" :key="t" type="button" class="rpt-tag" :title="_t('移除')" @click="save(tags => tags.filter(x => x !== t))">#{{ t }} ×</button>
          <TextBox v-model="typed" class="input-sm" :placeholder="_t('輸入標籤後按 Enter，例如 CFXD')" :aria-label="_t('套用標籤')" @keydown.enter="add" />
          <span v-if="!info.tags?.length" class="hint">{{ _t('沒有設定：所有卡片都會出現「日報」按鈕') }}</span>
        </div>
      </div>
    </template>
  </section>
</template>
