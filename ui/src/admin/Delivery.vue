<script setup>
/* 後台「發送與通知」 (/admin#delivery): Microsoft Teams channels, what each gets, and when the system or its host is worth an alert. */
import { reactive, ref, shallowRef } from 'vue';
import { _t, api, toast } from '../tt.js';
import { follow, same, settle } from '../draft.js';
import Btn from '../parts/Btn.vue';
import Choice from '../parts/Choice.vue';
import Field from '../parts/Field.vue';
import TextBox from '../parts/TextBox.vue';
import Toggle from '../parts/Toggle.vue';
import { useLive } from './live.js';
import TeamsChannel from './TeamsChannel.vue';
import SysCard from './parts/SysCard.vue';

const TM = shallowRef(null), error = ref('');
const f = reactive({}), channels = ref([]), projects = shallowRef([]);
let made = 0;
/** A channel in the form. The address is never shown again: url is only what is typed now, and stays empty for "as it is". */
const row = c => ({ key: ++made, id: c.id || '', name: c.name || '', url: '', url_set: !!c.url_set, url_host: c.url_host || '', enabled: c.enabled !== false, events: c.events || [], scope: c.scope || 'projects', projects: c.projects || [] });
const NUMBERS = ['quiet_seconds', 'repeat_hours', 'disk_warn', 'disk_fail', 'mem_warn', 'mem_fail', 'load_warn', 'load_fail', 'temp_warn', 'temp_fail', 'cert_warn', 'cert_fail', 'backup_hours'];
const shown = t => ({ ...Object.fromEntries([...NUMBERS, 'lang', 'site_url', 'health_times'].map(k => [k, t[k]])), health_only_abnormal: !!t.health_only_abnormal });
let draft = null, stored = [], reads = 0, saving = 0, missed = false;        // stored: the channels as the server had them last; missed: read while this form was being saved
/** The channels as they are stored now. One that was changed or added here, and is not saved yet, stays as it is. */
function takeChannels(now) {
  const bare = ({ key, ...c }) => c, by = (list, id) => list.find(x => x.id === id);
  channels.value = channels.value.filter(c => {
    const was = c.id && by(stored, c.id), is = by(now, c.id);
    if (!was || !same(bare(c), bare(row(was)))) return true;
    if (is) Object.assign(c, row(is), { key: c.key });
    return !!is;
  }).concat(now.filter(x => !by(stored, x.id)).map(row));
}
async function load() {
  const my = ++reads, got = await api('/api/system/teams');
  if (my !== reads) return;
  if (saving) { missed = true; return; }
  if (draft) { draft.take(shown(got)); takeChannels(got.channels); } else {
    draft = follow(Object.assign(f, shown(got)), shown(got));
    channels.value = got.channels.map(row);
  }
  stored = got.channels;
  TM.value = got;
}
useLive('_sys_teams', () => { load().catch(() => {}); });
(async () => {
  try { await load(); } catch (e) { error.value = e.message; return; }
  check();
  api('/api/tasks').then(list => { projects.value = (list || []).filter(t => t.kind === 'project').map(t => ({ id: t.id, title: t.title })); }).catch(() => {});
})();

const form = ({ key, url_set, url_host, ...c }) => ({ ...c, url: c.url.trim() || null });
async function save() {
  const sent = channels.value.map(c => ({ c, was: JSON.parse(JSON.stringify(c)) })), fields = { ...f };
  saving++;
  try {
    TM.value = await api('/api/system/teams', { method: 'PUT', body: { ...f, ...Object.fromEntries(NUMBERS.map(k => [k, Number(f[k])])), site_url: f.site_url.trim(), health_times: f.health_times.trim(), channels: sent.map(x => form(x.was)) } });
    const kept = TM.value.channels;               // in the order they were sent; there is a limit
    sent.forEach(({ c, was }, i) => { if (kept[i]) settle(c, was, { ...row(kept[i]), key: c.key }); });
    channels.value = channels.value.filter(c => { const i = sent.findIndex(x => x.c === c); return i < 0 || i < kept.length; });
    stored = kept;
    draft.saved(fields, shown(TM.value));
    toast(_t('Teams 設定已儲存'));
  } catch (e) { toast(e.message, true); }
  if (--saving || !missed) return;
  missed = false;
  load().catch(() => {});
}

const state = shallowRef(null), LV = { ok: _t('正常'), warn: _t('注意'), fail: _t('告警') };        // state: { items } | { error }
let turn = 0;
async function check() {
  const my = ++turn, got = await api('/api/system/monitor').catch(e => ({ error: e.message }));
  if (my === turn) state.value = got;
}
async function report() {
  try { const r = await api('/api/system/teams/report', { method: 'POST' }); toast(_t('已排入 {0} 個頻道', r.queued)); } catch (e) { toast(e.message, true); }
}
const LANGS = [['site', _t('同網站預設語言')], ['zh-TW', '\u7e41\u9ad4\u4e2d\u6587'], ['en', 'English']];
const LIMITS = [['disk_warn', 'disk_fail', _t('磁碟使用率（%）')], ['mem_warn', 'mem_fail', _t('可用記憶體（%，低於）')], ['load_warn', 'load_fail', _t('CPU 負載（每核 5 分鐘平均）')],
  ['temp_warn', 'temp_fail', _t('溫度（°C）')], ['cert_warn', 'cert_fail', _t('HTTPS 憑證剩餘天數（低於）')]];
const intro = _t('在 Teams 頻道新增工作流程「收到 webhook 要求時張貼到頻道」（Post to a channel when a webhook request is received），把它產生的網址貼到下面。不需要 Entra ID 應用程式；網址等同密碼，加密保存。') + '<br>' +
  _t('卡片變更：同一張卡片一分鐘內的修改合成一則，列出「欄位：原本 → 現在」與修改的人（單機版同步上來的修改也算）。系統告警：異常時、持續異常時（定時提醒）與恢復時各通知一次。');
</script>

<template>
  <div class="sys-grid">
    <p v-if="error" class="hint">{{ error }}</p>
    <SysCard v-if="TM" icon="megaphone" :title="_t('Microsoft Teams 通知')" :intro="intro">
      <div class="span-all">
        <div class="tm-channels">
          <TeamsChannel v-for="c in channels" :key="c.key" :c="c" :projects="projects" @change="Object.assign(c, $event)" @remove="channels = channels.filter(x => x !== c)" />
          <Btn class="btn-sm" icon="plus" @click="channels.push(row({ events: ['changes', 'project', 'system'] }))">{{ _t('新增頻道') }}</Btn>
        </div>
      </div>
      <div class="sys-form">
        <Field :label="_t('訊息語言')"><Choice v-model="f.lang" :options="LANGS" /></Field>
        <Field :label="_t('網站網址（訊息裡的連結）')" :hint="_t('留空 = 依伺服器名稱與連接埠')"><TextBox v-model="f.site_url" :placeholder="TM.default_site_url" /></Field>
        <Field :label="_t('卡片靜止幾秒後送出變更')"><TextBox v-model="f.quiet_seconds" type="number" min="10" max="3600" /></Field>
        <Field :label="_t('狀態報告時間')" :hint="_t('多個時間用逗號分開')"><TextBox v-model="f.health_times" placeholder="08:30,17:30" /></Field>
        <div class="field"><Toggle v-model="f.health_only_abnormal" :label="_t('全部正常時不送報告')" /></div>
        <Field :label="_t('持續異常每隔幾小時提醒（0 = 不提醒）')"><TextBox v-model="f.repeat_hours" type="number" min="0" max="168" step="0.5" /></Field>
        <details class="sys-advanced span-all">
          <summary>{{ _t('告警門檻（注意 / 告警）') }}</summary>
          <div class="sys-form">
            <div v-for="[warn, fail, label] in LIMITS" :key="warn" class="field"><span class="field-label">{{ label }}</span><div class="sys-test-row"><TextBox v-model="f[warn]" type="number" step="any" /><TextBox v-model="f[fail]" type="number" step="any" /></div></div>
            <Field :label="_t('超過幾小時沒有成功的自動備份')"><TextBox v-model="f.backup_hours" type="number" min="1" /></Field>
          </div>
        </details>
      </div>
      <div class="sys-test">
        <span class="field-label">{{ _t('目前的系統狀態') }}</span>
        <div class="tm-status">
          <table v-if="state?.items" class="tm-table"><tbody><tr v-for="it in state.items" :key="it.key"><td><span class="tm-lv" :class="'lv-' + it.level">{{ LV[it.level] }}</span></td><td>{{ it.group }} / {{ it.name }}</td><td>{{ it.detail }}</td></tr></tbody></table>
          <p v-else class="hint">{{ state ? state.error : _t('讀取中…') }}</p>
        </div>
        <div class="sys-test-row"><Btn kind="ghost" icon="refresh" @click="check">{{ _t('重新檢查') }}</Btn><Btn icon="megaphone" @click="report">{{ _t('立即送出狀態報告') }}</Btn></div>
      </div>
      <p class="hint">{{ TM.last_result ? _t('最近一次傳送：{0}', TM.last_result) : '' }}</p>
      <div class="sys-actions"><Btn kind="primary" icon="check" @click="save">{{ _t('儲存 Teams 設定') }}</Btn></div>
    </SysCard>
  </div>
</template>
