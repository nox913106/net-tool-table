<script setup>
/* 帳號管理 → AD 人員名冊: everybody in AD, to give somebody a level before they ever signed in, and many at once.
   They are no accounts until then (app/roster.py). `enabled`: accounts were made. */
import { computed, onBeforeUnmount, reactive, ref, watch } from 'vue';
import { _t, api, Avatar, toast } from '../tt.js';
import AdPassword from '../parts/AdPassword.vue';
import Btn from '../parts/Btn.vue';
import Choice from '../parts/Choice.vue';
import Dialog from '../parts/Dialog.vue';
import SearchBox from '../parts/SearchBox.vue';
import Segmented from '../parts/Segmented.vue';
import RosterRead from './RosterRead.vue';

const props = defineProps({ me: String, roles: Array, confirmDialog: Function });
const emit = defineEmits(['enabled']);
const PAGE = 200;                                 // as many rows at a time: a company may have thousands of people
const got = ref(null), error = ref(''), busy = ref(''), ask = ref(false), read = ref(null), refused = ref([]);
const q = ref(''), dept = ref('*'), show = ref('open'), shown = ref(PAGE), role = ref('user'), ticked = reactive(new Set());

let here = true, turn = 0;                        // turn: a reading that began before the last answer does not count
onBeforeUnmount(() => { here = false; });
/** The list as it is now. Whoever cannot be enabled any more is no longer ticked. */
function take(x) {
  turn++;
  got.value = x;
  const can = new Set(x.people.filter(open).map(p => p.username));
  for (const n of [...ticked]) if (!can.has(n)) ticked.delete(n);
  if (!depts.value.some(([v]) => v === dept.value)) dept.value = '*';
}
async function call(what, path, opts, then) {
  if (busy.value) return;
  busy.value = what;
  try { await then(await api('/api/roster' + path, opts)); } catch (e) { toast(e.message, true); }
  busy.value = '';
}
async function load() {
  const my = ++turn;
  try { const x = await api('/api/roster'); if (here && my === turn) take(x); } catch (e) { if (got.value) toast(e.message, true); else error.value = e.message; }
}
load();
defineExpose({ load });

// ---- reading AD
const start = () => { if (got.value.service) readNow({}); else ask.value = true; };
const readNow = body => call('read', '/read', { method: 'POST', body }, x => { if (here) read.value = x; });
const save = skip => call('save', '/save', { method: 'POST', body: { token: read.value.token, skip } }, x => {
  read.value = null;
  take(x);
  toast(_t('名冊已更新：{0} 人，新增 {1} 人', x.saved.count, x.saved.added));
});
async function clear() {
  if (await props.confirmDialog(_t('清空 AD 人員名冊？'), _t('名冊裡的姓名、信箱與部門會從系統移除，已經開通的帳號不受影響。之後可以再讀取一次。'), _t('清空')))
    call('clear', '', { method: 'DELETE' }, x => { ticked.clear(); take(x); toast(_t('名冊已清空')); });
}
const text = computed(() => {
  const s = got.value.saved;
  if (!s) return '';
  return (s.by ? _t('{0} 由 {1} 讀取，共 {2} 人。', s.at, s.by, s.count) : _t('{0} 自動讀取，共 {1} 人。', s.at, s.count))
    + (got.value.auto ? _t('每天自動更新一次。') : got.value.service ? _t('「AD 驗證」的自動更新已關閉，有新進人員時請再讀取一次。') : _t('沒有設定 AD 服務帳號，所以不會自動更新，有新進人員時請再讀取一次。'))
    + (s.more ? _t('AD 的人員太多，沒有全部讀到。') : '') + (s.error ? _t('（最近一次自動更新失敗：{0}）', s.error) : '');
});

// ---- the list
/** Can be given a level: no account yet, or one that waits for a level. */
const open = p => !p.state && (!p.account || (p.account.role === 'guest' && p.account.active));
const ROLE = Object.fromEntries(props.roles.map(r => [r.key, r.label]));
const levels = props.roles.filter(r => r.key !== 'guest').map(r => [r.key, r.label]).reverse();            // the lowest first
const state = p => (p.state === 'off' ? _t('AD 已停用') : p.state ? _t('AD 找不到') : !p.account ? _t('尚未開通') : !p.account.role ? _t('本機帳號')
  : !p.account.active ? _t('帳號已停用') : p.account.role === 'guest' ? _t('訪客，待開通') : ROLE[p.account.role] || p.account.role);
const name = p => p.display_name || p.username;
const nameOfLogin = computed(() => new Map(got.value.people.map(p => [p.username, name(p)])));
const opens = computed(() => got.value.people.filter(open));
const depts = computed(() => [['*', _t('所有部門')], ...[...new Set(got.value.people.map(p => p.department || ''))].map(d => [d, d || _t('（沒有部門）')])]);
const found = computed(() => {
  const w = q.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const from = show.value === 'all' ? got.value.people : show.value === 'ticked' ? opens.value.filter(p => ticked.has(p.username)) : opens.value;
  return from.filter(p => (dept.value === '*' || (p.department || '') === dept.value)
    && w.every(x => [p.username, p.display_name, p.email, p.department].some(v => (v || '').toLowerCase().includes(x))));
});
watch([q, dept, show], () => { shown.value = PAGE; });
const VIEWS = computed(() => [['open', _t('可開通 {0}', opens.value.length)], ['ticked', _t('已勾選 {0}', ticked.size)], ['all', _t('全部 {0}', got.value.people.length)]]);

const tickable = computed(() => found.value.filter(open));
const every = computed(() => tickable.value.length > 0 && tickable.value.every(p => ticked.has(p.username)));
const tick = (p, on) => (on ? ticked.add(p.username) : ticked.delete(p.username));
const tickAll = on => tickable.value.forEach(p => tick(p, on));

async function enable() {
  const names = [...ticked], label = ROLE[role.value];
  const who = names.slice(0, 5).map(n => nameOfLogin.value.get(n)).join(_t('、')) + (names.length > 5 ? _t(' 等') : '');
  if (!(await props.confirmDialog(_t('開通 {0} 人為「{1}」？', names.length, label), _t('{0}。對方用 AD 帳號登入就有這個權限，不會另外收到通知。', who), _t('開通'), false))) return;
  call('enable', '/enable', { method: 'POST', body: { usernames: names, role: role.value } }, x => {
    ticked.clear();
    if (show.value === 'ticked') show.value = 'open';
    take(x);
    if (x.done.length) { toast(_t('已開通 {0} 人：{1}', x.done.length, label)); emit('enabled'); }
    refused.value = x.skipped;
  });
}
</script>

<template>
  <p v-if="error" class="hint">{{ error }}</p>
  <div v-if="got" class="roster">
    <div class="dirsync-bar">
      <Btn class="btn-sm" icon="download" :disabled="!!busy" @click="start">{{ busy === 'read' ? _t('讀取中…') : _t('讀取 AD 人員') }}</Btn>
      <span class="hint">{{ text }}</span>
      <button v-if="got.saved" type="button" class="kb-link-btn" :disabled="!!busy" @click="clear">{{ _t('清空名冊') }}</button>
    </div>
    <div v-if="!got.saved" class="panel roster-none">
      <p>{{ _t('把 AD 的人員讀進名冊，需要時直接挑人開通，不用等對方先登入。') }}</p>
      <p class="hint">{{ _t('名冊裡的人不是帳號：不會出現在看板的 @ 名單、組織架構或「訪客待開通」。還沒開通的人自己登入時，一樣是訪客。只讀取 AD，不會寫回。') }}</p>
    </div>
    <template v-else>
      <div class="users-tools">
        <SearchBox v-model="q" :placeholder="_t('搜尋姓名、帳號、信箱或部門…')" :label="_t('搜尋名冊')" />
        <Choice :key="depts.length" v-model="dept" class="roster-dept" :options="depts" :aria-label="_t('部門')" />
        <Segmented v-model="show" :options="VIEWS" />
      </div>
      <div class="roster-bar" :class="{ on: ticked.size }">
        <template v-if="ticked.size"><strong>{{ _t('已勾選 {0} 人', ticked.size) }}</strong>
          <button type="button" class="kb-link-btn" @click="ticked.clear()">{{ _t('取消勾選') }}</button></template>
        <span v-else class="hint">{{ _t('勾選要開通的人，再選權限。') }}</span>
        <label><span>{{ _t('權限') }}</span><Choice v-model="role" :options="levels" /></label>
        <Btn kind="primary" icon="check" :disabled="!ticked.size || !!busy || ticked.size > got.most" @click="enable">{{ busy === 'enable' ? _t('開通中…') : _t('開通') }}</Btn>
        <small v-if="ticked.size > got.most" class="hint">{{ _t('一次最多 {0} 人，請分批開通。', got.most) }}</small>
        <small v-else-if="['pm', 'dept_admin', 'dept_viewer'].includes(role)" class="hint">{{ _t('範圍先是各自的部門，開通後可以在「帳號」調整。') }}</small>
      </div>
      <div class="panel roster-list">
        <label class="roster-row roster-head">
          <input type="checkbox" :checked="every" :disabled="!tickable.length" :aria-label="_t('全選')" @change="tickAll($event.target.checked)">
          <span>{{ tickable.length ? _t('全選 {0} 人', tickable.length) : _t('姓名') }}</span><span>{{ _t('部門') }}</span><span>{{ _t('上級') }}</span><span>{{ _t('狀態') }}</span>
        </label>
        <label v-for="p in found.slice(0, shown)" :key="p.username" class="roster-row" :class="{ 'is-off': !open(p), on: ticked.has(p.username) }">
          <input type="checkbox" :checked="ticked.has(p.username)" :disabled="!open(p)" :aria-label="name(p)" @change="tick(p, $event.target.checked)">
          <span class="users-who"><Avatar :of="{ name: name(p), username: p.username }" :size="28" />
            <span><strong>{{ name(p) }}</strong><small>{{ p.username + (p.email ? ' · ' + p.email : '') }}</small></span></span>
          <span>{{ p.department || '—' }}</span>
          <span class="muted">{{ nameOfLogin.get(p.manager) || p.manager || '—' }}</span>
          <span><span class="badge" :class="{ 'badge-warn': p.account?.role === 'guest' && open(p) }">{{ state(p) }}</span></span>
        </label>
        <p v-if="!found.length" class="hint roster-nobody">{{ show === 'ticked' && !ticked.size ? _t('還沒有勾選任何人') : _t('沒有符合的人') }}</p>
        <button v-if="found.length > shown" type="button" class="kb-link-btn roster-more" @click="shown += PAGE">{{ _t('再顯示 {0} 人（還有 {1} 人）', Math.min(PAGE, found.length - shown), found.length - shown) }}</button>
      </div>
    </template>
    <AdPassword v-if="ask" :me="me" :text="_t('沒有設定 AD 服務帳號：用你的 AD 帳號密碼讀取所有人員一次（一般 AD 帳號就能讀取）。密碼只用這一次，不保存、不記錄。')" @answer="ask = false; readNow($event)" @close="ask = false" />
    <RosterRead v-if="read" :read="read" :busy="busy === 'save'" @save="save" @close="read = null" />
    <Dialog v-if="refused.length" :title="_t('{0} 人沒有開通', refused.length)" @close="refused = []">
      <ul class="roster-refused"><li v-for="x in refused" :key="x.username"><strong>{{ x.name }}</strong> {{ x.why }}</li></ul>
      <template #foot><Btn kind="primary" @click="refused = []">{{ _t('知道了') }}</Btn></template>
    </Dialog>
  </div>
</template>
