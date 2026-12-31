<script setup>
/* 後台「教學影片」 (/admin#tutorials) */
import { computed, ref } from 'vue';
import { _t, api, svg, toast } from '../tt.js';
import PickFile from '../parts/PickFile.vue';
import { useLive } from './live.js';
import TutorialRow from './TutorialRow.vue';

const props = defineProps({ confirmDialog: Function });
const items = ref(null), error = ref('');
let turn = 0;
async function load() {
  const my = ++turn;
  try {
    const got = (await api('/api/tutorials?manage=1')).items;
    if (my !== turn) return;                      // read again meanwhile
    items.value = got;
    error.value = '';
  } catch (e) {
    if (my !== turn) return;
    if (items.value) toast(e.message, true); else error.value = e.message;        // what is shown stays
  }
}
load();
useLive('tutorials', load);
const mb = computed(() => (items.value.reduce((n, x) => n + x.size, 0) / 1048576).toFixed(1));

async function put(it, body) {
  try {
    const got = await api('/api/tutorials/' + it.id, { method: 'PUT', body }), now = items.value.find(x => x.id === it.id);
    if (now) Object.assign(now, got);
    toast(_t('已儲存'));
  } catch (e) { toast(e.message, true); }
}
async function move(from, to) {
  const ids = items.value.map(x => x.id);
  ids.splice(to, 0, ...ids.splice(from, 1));
  try { await api('/api/tutorials/order', { method: 'POST', body: { ids } }); } catch (e) { toast(e.message, true); }
  await load();
}
async function remove(it) {
  if (!(await props.confirmDialog(_t('刪除影片「{0}」？', it.title), _t('影片和字幕檔會從伺服器刪除，無法復原。'), _t('刪除')))) return;
  try { await api('/api/tutorials/' + it.id, { method: 'DELETE' }); toast(_t('已刪除')); } catch (e) { toast(e.message, true); }
  load();
}

// ---- uploading: it goes on when another page is opened
const pick = ref(null), over = ref(false);
const up = ref(null);                             // { at: percent, text } while it runs, then { failed } or { done }
let busy = false;
const choose = () => { if (!busy) pick.value.pick(); };
function drop(e) {
  over.value = false;
  send([...e.dataTransfer.files]);
}
function send(files) {
  if (busy || !files.length) return;
  if (files.reduce((n, f) => n + f.size, 0) > 500 * 1048576) { toast(_t('檔案太大（一次上限 500 MB）'), true); return; }
  busy = true;
  up.value = { at: 0, text: _t('上傳中…') };
  const fd = new FormData();
  files.forEach(f => fd.append('files', f));
  const x = new XMLHttpRequest();                 // (fetch cannot tell how much was sent)
  x.open('POST', '/api/tutorials/upload');
  x.setRequestHeader('X-Tool-Table', '1');
  x.setRequestHeader('X-Lang', window.TT_LANG);
  x.upload.addEventListener('progress', e => {
    if (!e.lengthComputable) return;
    const at = 100 * e.loaded / e.total;
    up.value = { at, text: e.loaded < e.total ? _t('上傳中… {0}%', Math.floor(at)) : _t('檢查檔案中…') };
  });
  x.addEventListener('loadend', () => {
    busy = false;
    let d = null;
    try { d = JSON.parse(x.responseText); } catch { /* an answer from nginx, or none */ }
    if (x.status === 200 && d) {
      up.value = { done: d };
      load();
    } else {
      up.value = { failed: typeof d?.detail === 'string' ? d.detail : x.status === 413 ? _t('檔案太大，或伺服器的 nginx 設定還沒更新（請重新執行一次升級）') : x.status ? `HTTP ${x.status}` : _t('連線中斷') };
    }
  });
  x.send(fd);
}
</script>

<template>
  <!-- eslint-disable-next-line vue/no-v-html -- an icon and a translated text with a <span> -->
  <div class="dropzone" :class="{ over }" role="button" tabindex="0" @click="choose" @keydown.enter.prevent="choose" @keydown.space.prevent="choose" @dragenter.prevent="over = true" @dragover.prevent="over = true" @dragleave="over = false" @drop.prevent="drop" v-html="_t('{0}<span>把 .zip 或 .mp4、.vtt、.srt 拖到這裡，或點一下選檔案（一次上限 500 MB）</span>', svg('upload'))" />
  <PickFile ref="pick" accept=".zip,.mp4,.vtt,.srt" multiple @files="send" />
  <div class="tut-up" aria-live="polite">
    <p v-if="up?.text" class="tut-bar"><progress max="100" :value="up.at" /><span>{{ up.text }}</span></p>
    <p v-else-if="up?.failed" class="kb-readonly">{{ _t('上傳失敗：{0}', up.failed) }}</p>
    <template v-else-if="up?.done">
      <p class="hint">{{ _t('完成：新增 {0} 支，取代 {1} 支，只換字幕 {2} 支。', up.done.added.length, up.done.replaced.length, up.done.subtitles.length) }}</p>
      <ul v-if="up.done.skipped.length" class="hint rpt-list"><li v-for="s in up.done.skipped.slice(0, 20)" :key="s.name">{{ _t('沒有使用 {0}：{1}', s.name, s.why) }}</li></ul>
    </template>
  </div>
  <ul class="hint rpt-list">
    <li>{{ _t('字幕檔要和影片同名，例如「03-看板-篩選.mp4」和「03-看板-篩選.zh-TW.vtt」；開頭的數字是順序，其餘是標題。') }}</li>
    <li>{{ _t('上傳同名的影片會取代舊的，標題、說明、對象和順序不變；只上傳字幕檔就只換字幕。') }}</li>
    <li>{{ _t('影片在備份資料夾裡只存一份，不會每份備份都重複存。連線的單機版會顯示同一份清單，第一次播放時下載。') }}</li>
  </ul>
  <section class="panel settings-card">
    <p v-if="error" class="hint">{{ error }}</p>
    <template v-else-if="items">
      <h3 class="settings-card-title">{{ _t('影片（{0}）', items.length) }}</h3>
      <p class="hint">{{ items.length ? _t('共 {0} MB。改號碼可以調整順序。', mb) : _t('還沒有影片。上傳後，左側功能欄會出現「教學影片」。') }}</p>
      <TutorialRow v-for="(it, n) in items" :key="it.id" :it="it" :n="n" :count="items.length" :put="put" :move="move" @remove="remove(it)" />
    </template>
  </section>
</template>
