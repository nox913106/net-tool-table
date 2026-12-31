<script setup>
/* 後台「稽核紀錄」 (/admin#audit) */
import { computed, reactive, ref, shallowRef } from 'vue';
import { _t, api, toast } from '../tt.js';
import Btn from '../parts/Btn.vue';
import Field from '../parts/Field.vue';
import Switch from '../parts/Switch.vue';
import TextBox from '../parts/TextBox.vue';
import Card from './parts/Card.vue';
import { useLive } from './live.js';
import Table from './parts/Table.vue';

const today = new Date();
const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const ago = n => { const d = new Date(today); d.setDate(d.getDate() - n); return iso(d); };
const none = () => ({ date_from: ago(6), date_to: iso(today), action: '', actor: '', target: '', q: '', failed: false });

const f = reactive(none());                       // the conditions as they are on the page: they count when they are sent
const query = ref('');                            // as they were sent: also for the CSV file
const r = shallowRef(null), error = ref('');
const lists = shallowRef(null), keep = ref('');   // what can be chosen; how long the rows are kept
let page = 1, turn = 0, sent = null;

function run(to = page) {
  page = to;
  sent = { ...f, target: f.target.trim(), q: f.q.trim(), page };
  query.value = new URLSearchParams(Object.entries(sent).filter(([, v]) => v !== '' && v !== false)).toString();
  return ask();
}
/** With the conditions as they were sent last, whatever has been typed in them since. */
async function ask() {
  const my = ++turn, asked = sent;
  try {
    const got = await api('/api/system/audit?' + query.value);
    if (my !== turn) return;                      // asked for something else meanwhile
    r.value = got;
    error.value = '';
    if (!lists.value || String(keep.value) === String(lists.value.keep)) keep.value = got.keep;
    lists.value = got;
    for (const k of ['date_from', 'date_to']) if (f[k] === asked[k]) f[k] = got.filters[k];    // else: chosen while this was read
  } catch (e) { if (my === turn) error.value = e.message; }
}
run();
useLive(['audit', '_audit'], () => { if (page === 1) ask(); });          // on a later page the rows would move away from under the reader

function days(from, to) {
  f.date_from = from;
  f.date_to = to;
  run(1);
}
function clear() {
  Object.assign(f, none());
  run(1);
}
async function saveKeep() {
  try {
    const got = await api('/api/system/audit/retention', { method: 'PUT', body: { days: Number(keep.value) } });
    toast(_t('稽核紀錄保存天數已改為 {0} 天。', got.keep));
    run();
  } catch (e) { toast(e.message, true); }
}

const QUICK = [[_t('今天'), 0, 0], [_t('昨天'), 1, 1], [_t('近 7 天'), 6, 0], [_t('近 30 天'), 29, 0], [_t('本月'), today.getDate() - 1, 0]];
const WEEK = [_t('日'), _t('一'), _t('二'), _t('三'), _t('四'), _t('五'), _t('六')];
const perDay = computed(() => {
  const all = [];
  for (const x of r.value.rows) {
    const d = x.at.slice(0, 10);
    if (all.at(-1)?.d !== d) all.push({ d, title: _t('{0}（{1}）', d, WEEK[new Date(d + 'T00:00').getDay()]), rows: [] });
    all.at(-1).rows.push(x);
  }
  return all;
});
const title = computed(() => {
  const { date_from: a, date_to: b } = r.value.filters;
  return a === b ? _t('{0}：共 {1} 筆', a, r.value.total) : _t('{0} ～ {1}：共 {2} 筆', a, b, r.value.total);
});
</script>

<template>
  <Card :title="_t('保存期限')">
    <div class="adm-inline"><span>{{ _t('稽核紀錄保存') }}</span><TextBox v-model="keep" type="number" style="width:7em" :min="lists?.keep_min" :max="lists?.keep_max" /><span>{{ _t('天') }}</span><Btn @click="saveKeep">{{ _t('儲存') }}</Btn></div>
    <span class="hint">{{ r && _t('至少 {0} 天、最多 {1} 天。每天清除超過期限的紀錄（清除本身也會記一筆），目前最早一筆是 {2}。需要更久請定期「匯出 CSV」或靠備份保存；還原備份不會刪掉比備份新的稽核紀錄。', r.keep_min, r.keep_max, r.earliest || '—') }}</span>
  </Card>
  <Card :title="_t('稽核紀錄查詢')">
    <p class="hint">{{ _t('以天為單位查詢（起訖日期都包含，最多 366 天），可再依動作、操作者、對象、內容篩選。稽核紀錄不會隨卡片或帳號刪除，也不能在畫面上修改或刪除；匯出 CSV 本身也會記錄一筆。') }}</p>
    <div class="sys-form adm-filter">
      <Field :label="_t('起日')"><TextBox v-model="f.date_from" type="date" /></Field>
      <Field :label="_t('迄日')"><TextBox v-model="f.date_to" type="date" /></Field>
      <Field :label="_t('動作')"><select v-model="f.action" class="select">
        <template v-if="lists"><option value="">{{ _t('（全部）') }}</option><option v-for="a in lists.actions" :key="a.code" :value="a.code">{{ a.label }}</option></template>
      </select></Field>
      <Field :label="_t('操作者')"><select v-model="f.actor" class="select">
        <template v-if="lists"><option value="">{{ _t('（全部）') }}</option><option v-for="a in lists.actors" :key="a.id" :value="a.id">{{ a.name }}</option><option value="-">{{ _t('未登入／系統') }}</option></template>
      </select></Field>
      <Field :label="_t('對象（包含）')"><TextBox v-model="f.target" :placeholder="_t('帳號、備份名稱、卡片編號…')" @keydown.enter="run(1)" /></Field>
      <Field :label="_t('內容（包含）')"><TextBox v-model="f.q" :placeholder="_t('關鍵字')" @keydown.enter="run(1)" /></Field>
    </div>
    <div class="sys-actions adm-actions-left">
      <Btn kind="primary" icon="search" @click="run(1)">{{ _t('查詢') }}</Btn>
      <Btn icon="download" :href="'/api/system/audit.csv?' + query">{{ _t('匯出 CSV') }}</Btn>
      <Btn kind="ghost" @click="clear">{{ _t('清除條件') }}</Btn>
      <Switch :on="f.failed" @set="f.failed = $event"><span>{{ _t('只看失敗') }}</span></Switch>
      <span class="hint adm-quick">{{ _t('快速區間：') }}<template v-for="([l, a, b], i) in QUICK" :key="l">{{ i ? ' · ' : '' }}<a href="#audit" @click.prevent="days(ago(a), ago(b))">{{ l }}</a></template></span>
    </div>
  </Card>
  <section class="panel settings-card">
    <p v-if="error" class="hint">{{ error }}</p>
    <template v-else-if="r">
      <div class="adm-card-head"><h3 class="settings-card-title">{{ title }}</h3><span class="spacer" /></div>
      <p v-if="r.per_day.length > 1" class="hint adm-quick">{{ _t('每天筆數：') }}<template v-for="([d, n], i) in r.per_day" :key="d">{{ i ? _t('、') : '' }}<a href="#audit" @click.prevent="days(d, d)">{{ _t('{0}（{1}）', d.slice(5), n) }}</a></template></p>
      <Table class="audit" :heads="[_t('時間'), _t('動作'), _t('操作者'), _t('對象'), _t('內容'), _t('來源 IP')]">
        <template v-for="g in perDay" :key="g.d">
          <tr class="grp"><td colspan="6">{{ g.title }}</td></tr>
          <tr v-for="(x, i) in g.rows" :key="i" :class="{ 'lv-row-fail': !x.ok }">
            <td class="nowrap">{{ x.at.slice(11, 19) }}</td><td class="nowrap">{{ x.label }}</td><td>{{ x.actor || '—' }}</td><td>{{ x.target }}</td><td>{{ x.detail }}</td><td class="mono-sm">{{ x.ip }}</td>
          </tr>
        </template>
        <tr v-if="!r.rows.length"><td colspan="6" class="hint">{{ _t('這個條件沒有稽核紀錄。') }}</td></tr>
      </Table>
      <div v-if="r.pages > 1" class="sys-actions adm-actions-left">
        <Btn v-if="r.page > 1" class="btn-sm" @click="run(r.page - 1)">{{ _t('← 較新') }}</Btn>
        <span class="hint">{{ _t('第 {0} / {1} 頁', r.page, r.pages) }}</span>
        <Btn v-if="r.page < r.pages" class="btn-sm" @click="run(r.page + 1)">{{ _t('較舊 →') }}</Btn>
      </div>
    </template>
  </section>
</template>
