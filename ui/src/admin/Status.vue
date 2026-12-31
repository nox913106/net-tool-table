<script setup>
/* 後台「系統狀態」 (/admin#status) */
import { computed, ref, shallowRef } from 'vue';
import { _t, api, toast } from '../tt.js';
import Btn from '../parts/Btn.vue';
import { useLive } from './live.js';
import Card from './parts/Card.vue';
import Facts from './parts/Facts.vue';
import Level from './parts/Level.vue';

const props = defineProps({ healthBanner: Function });
const r = shallowRef(null), error = ref(''), busy = ref(false);

let turn = 0;
async function load() {
  const my = ++turn;
  try {
    const got = await api('/api/system/status');
    if (my !== turn) return;
    r.value = got;
    error.value = '';
  } catch (e) { if (my === turn && !r.value) error.value = e.message; throw e; }
}
load().catch(() => {});
useLive(['_health_last', 'backups', 'tls', 'upgrade'], () => { load().catch(() => {}); });

async function check() {
  busy.value = true;
  try {
    await api('/api/system/status/check', { method: 'POST' });
    await load();
    const n = r.value.counts;
    toast(_t('健康檢查完成：正常 {0}、注意 {1}、失敗 {2}。', n.ok, n.warn, n.fail), n.fail > 0);
    props.healthBanner();                         // the line on top of every page
  } catch (e) { toast(e.message, true); }
  busy.value = false;
}

const groups = computed(() => {
  const all = new Map();
  for (const it of r.value.items) all.set(it.group, [...(all.get(it.group) || []), it]);
  return [...all];
});
const counts = computed(() => ['ok', 'warn', 'fail'].map(k => [k, r.value.counts?.[k] || 0]).filter(([k, n]) => n || k === 'ok'));
</script>

<template>
  <Teleport to="#stage-actions">
    <Btn kind="primary" icon="refresh" :disabled="busy" @click="check">{{ busy ? _t('檢查中…') : _t('立即檢查') }}</Btn>
  </Teleport>
  <section class="panel settings-card">
    <p v-if="error || !r" class="hint">{{ error || _t('讀取中…') }}</p>
    <template v-else>
      <div class="adm-card-head">
        <h3 class="settings-card-title">{{ _t('健康檢查') }}</h3><span class="spacer" />
        <span class="hint">{{ _t('{0}（{1}）', r.at, r.manual ? _t('手動') : _t('自動')) }}</span>
        <Level v-for="[k, n] in counts" :key="k" :of="k" :count="n" />
      </div>
      <table class="adm-table health">
        <tbody>
          <template v-for="[name, items] in groups" :key="name">
            <tr class="grp"><td colspan="3">{{ name }}</td></tr>
            <tr v-for="(it, i) in items" :key="i" :class="'lv-row-' + it.level">
              <td class="lv"><Level :of="it.level" /></td>
              <td class="nm">{{ it.name }}</td>
              <td><span>{{ it.detail }}</span><small v-if="it.hint" class="adm-hint">→ {{ it.hint }}</small></td>
            </tr>
          </template>
        </tbody>
      </table>
      <p class="hint">{{ _t('每小時自動檢查一次；有失敗項目時後台每一頁上方都會提醒。硬體與服務告警另外依「發送與通知」的設定送到 Teams。') }}</p>
    </template>
  </section>
  <div class="sys-grid">
    <section v-if="!r" class="panel settings-card" />
    <Card v-else icon="history" :title="_t('最近的維護工作')">
      <table v-if="r.jobs?.length" class="adm-table jobs">
        <tbody>
          <tr v-for="(j, i) in r.jobs" :key="i">
            <td class="nowrap">{{ j.at }}</td><td><Level :of="j.ok === false ? 'fail' : 'ok'" /></td><td class="nowrap">{{ j.what }}</td><td class="mono-sm">{{ j.detail }}</td>
          </tr>
        </tbody>
      </table>
      <p v-else class="hint">{{ _t('還沒有維護紀錄') }}</p>
      <p class="hint">{{ _t('備份、憑證／連線埠套用與升級的結果；詳細內容在「備份還原」「HTTPS 憑證」「版本紀錄」。') }}</p>
    </Card>
    <section v-if="!r" class="panel settings-card" />
    <Card v-else icon="lock" :title="_t('安裝時決定的項目（唯讀）')">
      <Facts :rows="r.install || []" />
      <p class="hint">{{ _t('這些在安裝時決定，畫面上不能改；連線埠與名稱可在「HTTPS 憑證」變更。') }}</p>
    </Card>
  </div>
</template>
