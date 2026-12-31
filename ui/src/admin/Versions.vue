<script setup>
/* 後台「版本紀錄」 (/admin#versions): this version, what can be upgraded to, the upgrade while it runs, and all versions. */
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue';
import { _t, api, toast } from '../tt.js';
import Btn from '../parts/Btn.vue';
import { useLive } from './live.js';
import Card from './parts/Card.vue';
import Table from './parts/Table.vue';
import VersionType from './parts/VersionType.vue';

const props = defineProps({ confirmDialog: Function });
const V = shallowRef(null), error = ref('');
const cur = computed(() => `v${V.value.current.version}`);

// the upgrade, as the server last said; asked again every three seconds while it runs
const st = shallowRef({}), restarting = ref(false), open = ref(false);
const running = computed(() => !!(st.value.pending || st.value.state === 'running'));
const message = computed(() => {
  const s = st.value;
  return restarting.value ? _t('服務重新啟動中…') : s.pending ? _t('已送出升級要求，等待主機開始…') : s.state === 'running' ? _t('升級中（{0} 開始）…', s.at)
    : s.state === 'done' ? _t('上次升級：{0} 完成，v{1} → v{2}', s.at, s.from, s.to) : s.state === 'error' ? _t('上次升級失敗（{0}），請看下方記錄', s.at) : '';
});
watch(() => (running.value ? 'running' : st.value.state), now => { open.value = now === 'running' || now === 'error'; });      // from then on it is up to the reader

let timer = null, turn = 0, gone = false;
function stop() {
  clearTimeout(timer);
  turn++;                                         // an answer still on its way does not count
}
onBeforeUnmount(() => { gone = true; stop(); });
function watchUpgrade() {
  stop();
  const my = turn, was = V.value.current.version;
  let left = 400;                                 // twenty minutes
  const ask = async () => {
    let s = null;
    try { s = await api('/api/system/upgrade/status'); } catch { /* the service starts again */ }
    if (my !== turn) return;
    restarting.value = !s;
    if (s) {
      st.value = s;
      if (!running.value) {
        if (s.running_version !== was || s.state === 'done') {
          toast(_t('升級完成，重新載入…'));
          timer = setTimeout(() => location.reload(), 1500);
        }
        return;
      }
    }
    if (--left > 0) timer = setTimeout(ask, 3000);
  };
  timer = setTimeout(ask, 3000);
}

async function load(refresh) {
  stop();
  const my = turn;
  V.value = null;
  error.value = '';
  try {
    const got = await api('/api/system/versions' + (refresh ? '?refresh=1' : ''));
    if (my !== turn) return;
    V.value = got;
    restarting.value = false;
    st.value = got.status || {};
    if (running.value) watchUpgrade();
  } catch (e) { if (my === turn) error.value = e.message; }
}
load();

// started by somebody else, or on the host: it is shown here too, and at its end this page is loaded again
useLive('upgrade', async () => {
  if (!V.value || running.value) return;
  const my = turn;
  let s;
  try { s = await api('/api/system/upgrade/status'); } catch { return; }
  if (my !== turn) return;
  st.value = s;
  if (running.value || s.running_version !== V.value.current.version) watchUpgrade();
});

async function upgrade() {
  if (!(await props.confirmDialog(_t('升級到 GitHub 上的最新版？'), _t('會先自動備份，再更新程式並重新啟動服務，約需 1–5 分鐘，期間網頁會短暫無法使用。請確認目前沒有人正在編輯。'), _t('升級'), false))) return;
  const my = turn;
  try {
    await api('/api/system/upgrade', { method: 'POST' });
    toast(_t('已開始升級：會先備份，再更新程式並重新啟動服務；這一頁會自動更新。'));
    if (gone) return;                             // another page is open: it must not be loaded again at the end
    if (my !== turn) { load(); return; }          // 重新檢查 meanwhile: what it read may be from before the upgrade
    st.value = { pending: true, log: '' };
    watchUpgrade();
  } catch (e) { toast(e.message, true); }
}

// a commit; （本版） is this one's, others in brackets are words of the changelog
const THIS = '（\u672c\u7248）', word = c => /^[（(]/.test(c);
const commitOf = r => (word(r.commit) && r.version === cur.value && V.value.current.commit ? V.value.current.commit : r.commit);
</script>

<template>
  <p v-if="error || !V" class="hint">{{ error || _t('讀取中…') }}</p>
  <template v-else>
    <section class="panel settings-card">
      <h3 class="settings-card-title">{{ _t('目前版本：{0}', cur) }}<span v-if="V.current.commit" class="hint">{{ ' commit ' }}<code>{{ V.current.commit }}</code></span></h3>
      <p class="hint">{{ _t('版號 vX.Y.Z，從 11 月第一個 commit（v1.0.0）起，每個 commit 依類型進一版（只改文件、網站或 CI 的不計）：') }}</p>
      <ul class="hint adm-ul">
        <li><b>{{ _t('X 核心架構與大型功能') }}</b>{{ _t('：核心架構與大型功能的變動、新增、刪除，Y、Z 歸零。共 {0} 次。', V.counts.X) }}</li>
        <li><b>{{ _t('Y 功能') }}</b>{{ _t('：現有功能的變動、新增、刪除，Z 歸零。共 {0} 次。', V.counts.Y) }}</li>
        <li><b>{{ _t('Z 修正') }}</b>{{ _t('：現有功能的錯誤、漏洞、故障修正。共 {0} 次。', V.counts.Z) }}</li>
      </ul>
    </section>
    <section class="panel settings-card upgrade-card">
      <div class="adm-card-head">
        <h3 class="settings-card-title">{{ _t('升級') }}</h3><span class="spacer" />
        <Btn v-if="V.server" icon="rotate-ccw" @click="load(true)">{{ _t('重新檢查') }}</Btn>
        <Btn v-if="V.server && V.remote && !V.up_to_date && V.available" kind="primary" icon="download" :disabled="running" @click="upgrade">{{ _t('升級到最新版') }}</Btn>
      </div>
      <p v-if="!V.server" class="hint">{{ _t('單機版不在這裡升級：連線到伺服器後，會自動從伺服器下載與伺服器相同的版本。') }}</p>
      <p v-else-if="!V.remote && !V.waiting" class="hint">{{ _t('無法連線到 GitHub 檢查新版（主機需要能連到 github.com）。') }}</p>
      <p v-else-if="V.up_to_date"><span class="tm-lv lv-ok">{{ _t('已是最新版') }}</span>{{ ' ' }}<span class="hint">GitHub <code>{{ V.remote }}</code></span></p>
      <template v-else-if="V.remote">
        <p>{{ _t('GitHub 上有新版 ') }}<code>{{ V.remote }}</code>{{ V.new?.length ? _t('，共 {0} 個版本：', V.new.length) : _t('：') }}</p>
        <ul v-if="V.new?.length" class="upgrade-new"><li v-for="n in V.new" :key="n.version"><b>{{ n.version }}</b>{{ ' ' }}<VersionType :of="n.type" />{{ ' ' }}<span class="hint">{{ n.date }}</span><br>{{ n.text }}</li></ul>
        <p v-else class="hint">{{ V.new === null ? _t('（無法讀取新版的版本紀錄）') : _t('（這次的更新沒有新的版本號，例如只改文件）') }}</p>
        <p v-if="!V.available" class="notice-inline">{{ _t('主機尚未安裝升級服務，這次請在主機執行：') }}<code class="wrap">{{ V.cmd }}</code><br>{{ _t('升級到這一版以後，之後都可以直接按這裡的按鈕升級。') }}</p>
      </template>
      <p v-if="V.server && V.waiting" class="hint">{{ _t('GitHub 上有更新的變更，還在測試或沒有通過自動測試，通過後才能升級：') }}<code>{{ V.waiting }}</code></p>
      <div class="upgrade-progress" :hidden="!(st.pending || st.state)">
        <p class="up-msg">{{ message }}</p>
        <details class="sys-advanced" :open="open" @toggle="open = $event.target.open"><summary>{{ _t('升級記錄') }}</summary><pre class="upgrade-log">{{ st.log }}</pre></details>
      </div>
      <p class="hint">{{ _t('按鈕與主機指令 tool-table.sh upgrade 做的事完全相同：升級前自動備份 → 更新到最新一個通過自動測試的版本 → 安裝相依套件 → 重新啟動服務 → 健康檢查。只有系統管理員可以升級，每次升級都記錄在稽核紀錄。') }}</p>
    </section>
    <Card :title="_t('全部版本（{0}）', V.rows.length)">
      <Table class="versions" :heads="[_t('版本'), _t('日期'), 'commit', _t('類型'), _t('內容')]">
        <tr v-for="(r, i) in V.rows" :key="i" :class="{ current: r.version === cur, major: r.type === 'X' }">
          <td class="nowrap"><b>{{ r.version }}</b><span v-if="r.version === cur" class="tm-lv lv-ok">{{ _t('目前') }}</span></td>
          <td class="nowrap">{{ r.date }}</td>
          <td><a v-if="commitOf(r) && !word(commitOf(r))" :href="`https://github.com/${V.repo}/commit/${commitOf(r)}`" target="_blank" rel="noopener"><code>{{ commitOf(r) }}</code></a><template v-else>{{ commitOf(r) === THIS ? _t('（本版）') : commitOf(r) }}</template></td>
          <td class="nowrap"><VersionType :of="r.type" /></td><td>{{ r.text }}</td>
        </tr>
        <tr v-if="!V.rows.length"><td colspan="5" class="hint">{{ _t('找不到 CHANGELOG.md。') }}</td></tr>
      </Table>
    </Card>
  </template>
</template>
