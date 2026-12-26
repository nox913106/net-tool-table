<script setup>
/* 後台「系統資訊」 (/admin#sysinfo) */
import { computed, ref, shallowRef } from 'vue';
import { _t, api } from '../tt.js';
import Btn from '../parts/Btn.vue';
import Card from './parts/Card.vue';
import Facts from './parts/Facts.vue';
import Table from './parts/Table.vue';

const I = shallowRef(null), error = ref(''), busy = ref(false);
let turn = 0;
async function load() {
  const my = ++turn;
  busy.value = true;
  try {
    const got = await api('/api/system/sysinfo');
    if (my !== turn) return;
    I.value = got;
    error.value = '';
  } catch (e) { if (my === turn) error.value = e.message; }
  if (my === turn) busy.value = false;
}
load();

const disks = computed(() => (I.value.filesystems || []).filter(x => x.label));
const packages = computed(() => I.value.python_packages || []);
const direct = computed(() => packages.value.filter(p => p.direct)), other = computed(() => packages.value.filter(p => !p.direct));
const NOT_INSTALLED = '\u672a\u5b89\u88dd';       // 未安裝, as the server says it in every language
const stopped = s => s.ok === false && s.installed !== false && !String(s.state).includes(NOT_INSTALLED);
</script>

<template>
  <Teleport to="#stage-actions">
    <Btn kind="ghost" icon="refresh" @click="load">{{ _t('重新讀取') }}</Btn>
    <Btn icon="download" href="/api/system/sysinfo.json">{{ _t('下載 JSON') }}</Btn>
  </Teleport>
  <p v-if="error || !I" class="hint">{{ error || _t('讀取中…') }}</p>
  <template v-else>
    <p class="hint">{{ busy ? _t('讀取中…') : _t('讀取時間 {0}（{1} 秒）。讀不到的項目顯示「無法取得」；下載 JSON 可附在問題回報或資產盤點（會記錄在稽核紀錄）。', I.generated, I.elapsed) }}</p>
    <div class="sys-grid">
      <Card icon="monitor" :title="_t('硬體')"><Facts :rows="I.hardware || []" /></Card>
      <Card icon="settings" :title="_t('作業系統')"><Facts :rows="I.os || []" /></Card>
      <Card icon="app" :title="_t('執行環境與工具')"><Facts :rows="I.runtime || []" /></Card>
    </div>
    <Card v-if="disks.length" icon="database" :title="_t('檔案系統')">
      <Table :heads="[_t('用途'), _t('路徑'), _t('掛載點'), _t('裝置'), _t('格式'), _t('容量'), _t('可用'), _t('已用')]">
        <tr v-for="x in disks" :key="x.path" :class="{ 'lv-row-fail': x.used_pct >= 90, 'lv-row-warn': x.used_pct >= 80 && x.used_pct < 90 }">
          <td class="nowrap">{{ x.label }}</td><td class="mono-sm">{{ x.path }}</td><td class="mono-sm">{{ x.dup ? _t('（同上）') : x.mount }}</td><td class="mono-sm">{{ x.device }}</td>
          <td>{{ x.fstype }}</td><td class="nowrap">{{ x.total }}</td><td class="nowrap">{{ x.free }}</td><td class="nowrap">{{ x.used_pct }}%</td>
        </tr>
      </Table>
    </Card>
    <Card icon="zap" :title="_t('服務')">
      <Table v-if="I.services?.length" :heads="[_t('服務'), _t('狀態'), _t('開機啟動'), 'PID', _t('啟動時間'), _t('記憶體'), _t('重新啟動次數')]">
        <tr v-for="s in I.services" :key="s.unit" :class="{ 'lv-row-fail': stopped(s) }">
          <td class="mono-sm">{{ s.unit }}</td><td>{{ s.state }}</td><td>{{ s.enabled }}</td><td>{{ s.pid || '' }}</td><td class="nowrap">{{ s.since }}</td><td class="nowrap">{{ s.memory }}</td><td>{{ s.restarts || '' }}</td>
        </tr>
      </Table>
      <p v-else class="hint">{{ _t('不是以 systemd 執行（Windows 單機版、容器或開發模式），沒有服務資訊。') }}</p>
    </Card>
    <Card v-if="I.system_packages" icon="grid" :title="_t('系統套件（安裝腳本使用的；主機共 {0} 個套件，完整清單在下載的 JSON）', I.system_packages_total)">
      <Table :heads="[_t('套件'), _t('版本'), _t('說明')]">
        <tr v-for="p in I.system_packages" :key="p.name" :class="{ 'lv-row-warn': !p.installed }"><td class="mono-sm">{{ p.name }}</td><td class="mono-sm">{{ p.version }}</td><td class="hint">{{ p.summary }}</td></tr>
      </Table>
    </Card>
    <Card icon="list" :title="_t('Python 套件（{0}，其中直接相依 {1}）', packages.length, direct.length)">
      <Table :heads="[_t('套件'), _t('版本'), 'requirements.txt', _t('說明')]">
        <tr v-for="p in direct" :key="p.name" :class="{ 'lv-row-warn': p.mismatch }">
          <td class="nowrap">{{ p.name }}</td><td class="nowrap">{{ p.version }}</td><td class="nowrap">{{ p.mismatch && p.required ? _t('需要 {0}', p.required) : p.required }}</td><td class="hint">{{ p.summary }}</td>
        </tr>
      </Table>
      <details v-if="other.length" class="sys-advanced">
        <summary>{{ _t('其他 {0} 個（間接相依）', other.length) }}</summary>
        <Table :heads="[_t('套件'), _t('版本'), '', _t('說明')]">
          <tr v-for="p in other" :key="p.name" :class="{ 'lv-row-warn': p.mismatch }">
            <td class="nowrap">{{ p.name }}</td><td class="nowrap">{{ p.version }}</td><td class="nowrap">{{ p.mismatch && p.required ? _t('需要 {0}', p.required) : p.required }}</td><td class="hint">{{ p.summary }}</td>
          </tr>
        </Table>
      </details>
    </Card>
  </template>
</template>
