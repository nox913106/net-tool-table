<script setup>
/* 自動備份: when copies are made, and the copies there are. The form and the list are separate: a new list does not touch what is not saved yet. */
import { reactive, ref, shallowRef } from 'vue';
import { _t, api, Icon, toast } from '../tt.js';
import { follow } from '../draft.js';
import Btn from '../parts/Btn.vue';
import Field from '../parts/Field.vue';
import IconBtn from '../parts/IconBtn.vue';
import PickFile from '../parts/PickFile.vue';
import Switch from '../parts/Switch.vue';
import TextBox from '../parts/TextBox.vue';
import { useLive } from './live.js';

const props = defineProps({ confirmDialog: Function });
const B = shallowRef(null), error = ref('');
const f = reactive({});
const shown = b => ({ enabled: b.enabled, time: b.time, keep_days: b.keep_days, full_days: [...(b.full_days || [6])], inc_enabled: b.inc_enabled !== false, inc_every_hours: b.inc_every_hours || 6 });
let turn = 0, draft = null;
async function load() {
  const my = ++turn;
  try {
    const got = await api('/api/system/backup');
    if (my !== turn) return;
    if (draft) draft.take(shown(got)); else draft = follow(Object.assign(f, shown(got)), shown(got));
    B.value = got;
  } catch (e) {
    if (my !== turn) return;
    if (B.value) toast(e.message, true); else error.value = e.message;
  }
}
load();
useLive(['_sys_backup', 'backups'], load);

const DAYS = [_t('一'), _t('二'), _t('三'), _t('四'), _t('五'), _t('六'), _t('日')];
const flip = i => { f.full_days = f.full_days.includes(i) ? f.full_days.filter(x => x !== i) : [...f.full_days, i]; };
async function save() {
  const sent = { ...f };
  try {
    B.value = await api('/api/system/backup', { method: 'PUT', body: { ...sent, keep_days: Number(sent.keep_days), inc_every_hours: Number(sent.inc_every_hours) } });
    draft.saved(sent, shown(B.value));
    toast(_t('已儲存'));
  } catch (e) { toast(e.message, true); }
}

const busy = reactive({});
async function now(kind) {
  busy[kind] = true;
  try {
    const r = await api('/api/system/backups', { method: 'POST', body: { kind } });
    toast(_t('已備份：{0}', r.name) + (r.check ? _t('（{0}）', r.check) : ''), r.check_ok === false);
    await load();
  } catch (e) { toast(e.message, true); }
  busy[kind] = false;
}
const pick = ref(null);
async function upload([file]) {
  const form = new FormData();
  form.append('file', file);
  try {
    const b = await api('/api/system/backups/upload', { method: 'POST', form });
    toast(_t('已上傳：{0}，可以按「還原」', b.name));
    load();
  } catch (e) { toast(e.message, true); }
}
const path = b => `/api/system/backups/${encodeURIComponent(b.name)}`, when = t => t.replace('T', ' ');
async function restore(b) {
  if (!(await props.confirmDialog(_t('還原 {0} 的備份？', when(b.created)),
    _t('資料庫、圖示、所有附件與加密設定會換成這份備份的內容（帳號、看板、連結、設定）。還原前會先驗證每個檔案的檢查碼，並自動再備份一次目前的狀態。還原後需要重新登入。'), _t('還原')))) return;
  try {
    const r = await api(path(b) + '/restore', { method: 'POST' });
    toast(_t('已還原（還原前的狀態存成 {0}）', r.safety_backup) + (r.missing_videos ? ' ' + _t('有 {0} 支教學影片不在備份資料夾裡，請到「教學影片」重新上傳。', r.missing_videos) : ''));
    setTimeout(() => location.reload(), r.missing_videos ? 5000 : 1200);      // on whatever page is open by then: everything it shows is from before
  } catch (e) { toast(e.message, true); }
}
async function remove(b) {
  const warn = b.needed_by ? _t('有 {0} 份增量備份需要這份備份的檔案，刪掉後它們就無法還原。', b.needed_by) + '\n' : '';
  if (!(await props.confirmDialog(_t('刪除這份備份？'), warn + b.name, _t('刪除')))) return;
  try {
    await api(path(b) + (b.needed_by ? '?force=true' : ''), { method: 'DELETE' });
    load();
  } catch (e) { toast(e.message, true); }
}

const size = n => (n > 1073741824 ? `${(n / 1073741824).toFixed(2)} GB` : n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const inc = b => b.type === 'inc';
const about = b => [inc(b) ? _t('新增／變更 {0} 個檔案，共 {1}', b.added ?? 0, size(b.total || 0)) : b.files != null ? _t('{0} 個檔案，共 {1}', b.files, size(b.total || 0)) : '',
  inc(b) && b.chain?.length ? _t('需要 {0} 份較早的備份', b.chain.length) : '', b.needed_by ? _t('{0} 份增量依賴它', b.needed_by) : ''].filter(Boolean).join(' · ');
</script>

<template>
  <section class="panel settings-card sys-card auto-backup">
    <p v-if="error" class="hint">{{ error }}</p>
    <template v-else-if="B">
      <h3 class="settings-card-title"><Icon name="database" />{{ _t('自動備份（資料庫、所有附件與圖示、帳號與加密設定）') }}</h3>
      <div class="sys-form">
        <div class="field"><Switch :on="f.enabled" @set="f.enabled = $event"><span>{{ _t('完整備份') }}</span></Switch></div>
        <Field :label="_t('時間')"><TextBox v-model="f.time" type="time" /></Field>
        <div class="field"><span class="field-label">{{ _t('完整備份：每週') }}</span><div class="scope-box"><button v-for="(d, i) in DAYS" :key="i" type="button" class="scope-chip" :aria-pressed="f.full_days.includes(i)" @click="flip(i)">{{ d }}</button></div></div>
      </div>
      <div class="sys-form">
        <div class="field"><Switch :on="f.inc_enabled" @set="f.inc_enabled = $event"><span>{{ _t('增量備份') }}</span></Switch></div>
        <Field :label="_t('間隔')"><select v-model="f.inc_every_hours" class="select"><option v-for="h in [1, 2, 3, 4, 6, 8, 12, 24]" :key="h" :value="h">{{ _t('每 {0} 小時', h) }}</option></select></Field>
        <Field :label="_t('保留天數')"><TextBox v-model="f.keep_days" type="number" min="1" max="3650" /></Field>
      </div>
      <p class="hint">{{ _t('完整備份包含所有檔案；增量備份每次都有完整的資料庫，檔案只存上次備份後新增或變更的，還原時自動從較早的備份補齊並逐一核對檢查碼。每次備份都會檢查資料庫記錄的附件是否都在。超過保留天數的備份會刪除，但還有增量備份需要的會保留。') }}</p>
      <p class="hint">{{ B.last_run ? _t('上次自動備份：{0}　{1}', when(B.last_run), B.last_result) : _t('尚未執行過自動備份') }}</p>
      <div class="sys-actions">
        <Btn icon="database" :disabled="busy.full" @click="now('full')">{{ _t('立即完整備份') }}</Btn>
        <Btn icon="database" :disabled="busy.inc" @click="now('inc')">{{ _t('立即增量備份') }}</Btn>
        <Btn kind="ghost" icon="upload" @click="pick.pick()">{{ _t('上傳備份檔') }}</Btn>
        <PickFile ref="pick" accept=".gz,.tgz,application/gzip" @files="upload" />
        <span class="spacer" />
        <Btn kind="primary" icon="check" @click="save">{{ _t('儲存排程') }}</Btn>
      </div>
      <div class="bk-list">
        <div v-for="b in B.backups" :key="b.name" class="bk-row" :class="{ 'is-inc': inc(b) }">
          <span class="bk-when">{{ when(b.created) }}</span>
          <span class="bk-kind" :class="{ inc: inc(b) }">{{ b.kind }}</span>
          <span class="bk-size">{{ size(b.size) }}</span>
          <span class="bk-info"><span v-if="about(b)">{{ about(b) }}</span><span v-if="b.check" class="bk-check" :class="b.check_ok ? 'ok' : 'bad'">{{ (b.check_ok ? '✓ ' : '⚠ ') + b.check }}</span></span>
          <span class="bk-actions">
            <Btn class="btn-sm" kind="ghost" icon="download" :href="path(b)" :download="b.name" :title="inc(b) ? _t('下載時會把它需要的較早備份合成一份完整的檔案') : ''">{{ _t('下載') }}</Btn>
            <Btn class="btn-sm" icon="refresh" :disabled="b.complete === false" :title="b.complete === false ? _t('這份增量備份需要的備份檔不見了，無法還原') : ''" @click="restore(b)">{{ _t('還原') }}</Btn>
            <IconBtn icon="trash" class="danger" :title="_t('刪除')" @click="remove(b)" />
          </span>
        </div>
        <p v-if="!B.backups.length" class="hint">{{ _t('還沒有備份') }}</p>
      </div>
      <p class="hint">{{ _t('備份存放在伺服器的 {0}。下載的備份檔含有解密金鑰，請妥善保管。', B.dir) }}</p>
    </template>
  </section>
</template>
