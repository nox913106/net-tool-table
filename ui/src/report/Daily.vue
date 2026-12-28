<script setup>
/* 日報 (Daily Progress Report) from the company's Excel template: the range, then every part of the template, filled in from the system and open to changes.
   產出 Excel downloads the template with it written in. */
import { computed, reactive, ref, shallowRef } from 'vue';
import { _t, api, ask, lang, toast, zoneBody } from '../tt.js';
import Btn from '../parts/Btn.vue';
import Dialog from '../parts/Dialog.vue';
import Field from '../parts/Field.vue';
import TextArea from '../parts/TextArea.vue';
import TextBox from '../parts/TextBox.vue';
import DailyPhotos from './DailyPhotos.vue';
import DailyRows from './DailyRows.vue';

const props = defineProps({ scope: String, ids: Array, scopes: Array, end: Function });            // scopes: [[card | project | cards, name, its ids], …] to choose from

const HEADER = [['employer', _t('業主 Employer')], ['contractor', _t('承包商 Contractor')], ['subcontractor', _t('分包商 Subcontractor')], ['author', _t('作者 Author')], ['project_no', _t('專案編號 Project No.')],
  ['project_name', _t('專案名稱 Project Name')], ['date', _t('日期 Date'), 'date'], ['time', _t('時間 Time'), 'time'], ['location', _t('地點 Location')], ['pm', _t('專案經理 Project Manager')], ['ehs', _t('環安衛經理 EHS Manager')]];
const SECTIONS = [['before', _t('事前準備/Before Ready')], ['live', _t('現場準備/Live Ready')], ['work', _t('工作/Work')], ['issue', _t('問題/Issue')], ['customer', _t('客戶/Customer')]];
const PROGRESS = [['start_date', _t('開始日期'), 'date'], ['start_time', _t('開始時間'), 'time'], ['end_date', _t('結束日期'), 'date'], ['end_time', _t('結束時間'), 'time'], ['delayed', _t('延誤日'), 'date'], ['pct', _t('總完成度 (%)'), 'number']];
const WORK = [['name', _t('名稱 Name'), 'minmax(0, 3fr)'], ['date', _t('日期'), '140px', 'date'], ['author', _t('作者'), '130px'], ['done', _t('完成'), '48px', 'check']];
const PEOPLE = [['name', _t('名字'), '1.2fr'], ['title', _t('職稱'), '1.2fr'], ['start', _t('日期(起)'), '140px', 'date'], ['end', _t('日期(迄)'), '140px', 'date'], ['hours', _t('小時數'), '80px'], ['remarks', _t('備註'), '1fr']];
const HSEQ = [[6, 10], [12, 19], [21, 30], [32, 36]];             // the rows of the template that belong together

const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const choices = props.scopes || [[props.scope, props.scope === 'project' ? _t('整個專案（含歸屬的卡片）') : props.scope === 'cards' ? _t('選取的 {0} 張卡片', props.ids.length) : _t('這張卡片')]];
const range = reactive({ scope: props.scope, start: today(), end: today(), all: false });

const S = ref(null), error = shallowRef(''), name = ref(''), busy = ref(false);          // S: what the server filled in, and what is changed here; null while it is being read
let last = 0;                                      // the reading that counts: an earlier one can be answered later
async function load() {
  const mine = ++last;
  S.value = null;
  error.value = '';
  const ids = (range.scope === 'project' && choices.find(c => c[0] === 'project')?.[2]) || props.ids;
  try {
    const got = await api('/api/reports/daily/prefill?' + new URLSearchParams({ scope: range.scope, ids: ids.join(','), start: range.all ? '' : range.start, end: range.all ? '' : range.end, ...zoneBody() }));
    if (mine !== last) return;
    SECTIONS.forEach(([k]) => { got.sections[k] ||= []; });
    got.hseq.labels.filter(x => HSEQ.some(([a, b]) => x.row >= a && x.row <= b)).forEach(x => { got.hseq.rows[x.row] ||= ['', '', '']; });
    S.value = got;
    name.value = `${got.header.date || today()}_${got.header.author || ''}_${got.header.project_name || ''}`.replace(/[\\/:*?"<>|]+/g, '_');
  } catch (e) { if (mine === last) error.value = e.message; }
}
load();

const set = (of, key, v) => { of[key] = v; };
const day = computed(() => S.value.header.date), someone = computed(() => ({ name: '', title: '', start: day.value, end: day.value, hours: '', remarks: '' }));
const hseq = computed(() => HSEQ.map(([a, b], i) => ({ title: S.value.hseq.groups[i] || '', rows: S.value.hseq.labels.filter(x => x.row >= a && x.row <= b) })));

async function make() {
  const s = S.value;
  busy.value = true;
  try {
    const body = { key: s.key, header: s.header, risks: s.risks, sections: s.sections, progress: s.progress, note: s.note || '', photos: s.photos.filter(p => p.include !== false).map(p => ({ id: p.id, caption: p.caption || '' })),
      itp: s.hseq.itp, hseq_rows: s.hseq.rows, team: s.hseq.team, others: s.hseq.others, filename: name.value.trim() };
    const r = await ask('/api/reports/daily', { method: 'POST', headers: { 'X-Tool-Table': '1', 'X-Lang': lang, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    if (!r.ok) throw new Error((await r.json().catch(() => null))?.detail || `HTTP ${r.status}`);
    const file = /filename\*=UTF-8''([^;]+)/i.exec(r.headers.get('Content-Disposition') || ''), a = document.createElement('a');
    a.download = file ? decodeURIComponent(file[1]) : 'daily.xlsx';
    a.href = URL.createObjectURL(await r.blob());
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
    toast(_t('已產出日報：{0}', a.download));
  } catch (e) { toast(_t('產出失敗：') + e.message, true); }
  busy.value = false;
}
/** Not the Esc of somebody who is filling in a box: it would throw all of it away. */
const esc = () => { if (!document.activeElement?.closest('input, textarea, select')) props.end(); };
</script>

<template>
  <Dialog :title="_t('日報 Daily Progress Report')" :label="_t('日報')" icon="file" card="dr-card" stay @close="esc">
    <div class="dr-body">
      <div class="dr-range">
        <span class="field-label">{{ _t('範圍') }}</span>
        <select v-model="range.scope" class="select" :aria-label="_t('範圍')"><option v-for="[v, text] in choices" :key="v" :value="v">{{ text }}</option></select>
        <span class="field-label">{{ _t('期間') }}</span>
        <TextBox v-model="range.start" type="date" :aria-label="_t('開始日')" :disabled="range.all" /><span>~</span><TextBox v-model="range.end" type="date" :aria-label="_t('結束日')" :disabled="range.all" />
        <label class="dr-check"><input v-model="range.all" type="checkbox"><span>{{ _t('不限日期') }}</span></label>
        <Btn class="btn-sm" icon="refresh" @click="load">{{ _t('重新帶入') }}</Btn>
        <span class="hint">{{ _t('期間內的子任務、照片與工時會帶進日報；帶入後每一格都可以修改。') }}</span>
      </div>
      <p v-if="error" class="kb-readonly">{{ error }}</p>
      <p v-else-if="!S" class="hint">{{ _t('讀取中…') }}</p>
      <template v-else>
        <p class="hint dr-note">{{ _t('照公司日報範本原樣輸出：系統有的資料都已帶入，沒有的留空，可以在這裡補或產出後在 Excel 補。業主、專案編號、地點、環安衛經理、風險勾選與職稱會記在這個專案，下次自動帶入。') }}</p>
        <details class="dr-block" open><summary>{{ _t('表頭') }}</summary>
          <div class="dr-grid"><Field v-for="[k, label, type] in HEADER" :key="k" :label="label"><TextBox class="input-sm" :type="type" :model-value="S.header[k] ?? ''" @update:model-value="v => set(S.header, k, v)" /></Field></div>
        </details>
        <details class="dr-block"><summary>{{ _t('潛在之風險評估 Risk Assessment') }}</summary>
          <div class="dr-risks"><label v-for="(label, i) in S.risk_labels" :key="i" class="dr-check"><input type="checkbox" :checked="!!S.risks[i]" @change="set(S.risks, i, $event.target.checked)"><span>{{ label }}</span></label></div>
        </details>
        <details class="dr-block" open><summary>{{ _t('施工工項 Construction items') }}</summary>
          <div class="dr-sections"><div v-for="[k, label] in SECTIONS" :key="k" class="dr-sec"><h4>{{ label }}<small class="hint">{{ _t('（範本 5 列，超過會自動加列）') }}</small></h4>
            <DailyRows v-model="S.sections[k]" :cols="WORK" :add="_t('新增一列')" :blank="{ name: '', date: day || '', author: S.header.author || '', done: false }" /></div></div>
        </details>
        <details class="dr-block" open><summary>{{ _t('現場進度與備註') }}</summary>
          <div class="dr-grid"><Field v-for="[k, label, type] in PROGRESS" :key="k" :label="label"><TextBox class="input-sm" :type="type" v-bind="type === 'number' ? { min: 0, max: 100 } : {}" :model-value="S.progress[k] ?? ''" @update:model-value="v => set(S.progress, k, v)" /></Field></div>
          <Field :label="_t('備註 Note')"><TextArea rows="4" :model-value="S.note || ''" @update:model-value="v => { S.note = v; }" /></Field>
        </details>
        <details class="dr-block" open><summary>{{ _t('現場照片 Onsite Picture（{0} 張）', S.photos.length) }}</summary><p class="hint">{{ _t('範本 3 張，超過會自動往下加。') }}</p><DailyPhotos v-model="S.photos" /></details>
        <details class="dr-block"><summary>HSEQ</summary>
          <Field :label="_t('7天ITP點預測')"><TextBox class="input-sm" :model-value="S.hseq.itp ?? ''" @update:model-value="v => { S.hseq.itp = v; }" /></Field>
          <div class="dr-hseq"><div v-for="(g, i) in hseq" :key="i" class="dr-hgroup">
            <div class="dr-hrow dr-head"><span>{{ g.title }}</span><span>{{ _t('日報當天') }}</span><span>{{ _t('累計') }}</span><span>{{ _t('備註') }}</span></div>
            <div v-for="x in g.rows" :key="x.row" class="dr-hrow"><span class="dr-hlabel">{{ x.label }}</span><TextBox v-for="k in [0, 1, 2]" :key="k" class="input-sm" :model-value="S.hseq.rows[x.row][k] ?? ''" @update:model-value="v => set(S.hseq.rows[x.row], k, v)" /></div>
          </div></div>
          <h4>{{ _t('現場 IT/SCADA 團隊（工時紀錄帶入）') }}</h4><DailyRows v-model="S.hseq.team" :cols="PEOPLE" :add="_t('新增人員')" :blank="someone" />
          <h4>{{ _t('其他包商 Other Contractors') }}</h4><DailyRows v-model="S.hseq.others" :cols="PEOPLE" :add="_t('新增包商')" :blank="someone" />
        </details>
      </template>
    </div>
    <template #foot>
      <label class="dr-fname"><span>{{ _t('檔名') }}</span><TextBox v-model="name" :aria-label="_t('檔名')" :placeholder="_t('檔名（不含 .xlsx）')" /><span class="hint">.xlsx</span></label><span class="spacer" />
      <Btn kind="ghost" @click="end">{{ _t('關閉視窗') }}</Btn>
      <Btn kind="primary" :icon="busy ? 'refresh' : 'download'" :disabled="!S || busy" @click="make">{{ busy ? _t('產出中…') : _t('產出 Excel') }}</Btn>
    </template>
  </Dialog>
</template>
