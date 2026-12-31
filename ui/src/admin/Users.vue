<script setup>
/* 後台「帳號管理」 (/admin#users): the list, adding an account, reading AD again. One account: UserRow.vue.
   With AD also AD 人員名冊, to enable people who never signed in: Roster.vue. */
import { computed, onBeforeUnmount, reactive, ref, watch } from 'vue';
import { _t, api, esc, toast } from '../tt.js';
import Btn from '../parts/Btn.vue';
import DirSync from '../parts/DirSync.vue';
import PersonSearch from '../parts/PersonSearch.vue';
import Segmented from '../parts/Segmented.vue';
import { useLive } from './live.js';
import Roster from './Roster.vue';
import UserRow from './UserRow.vue';

defineProps({ confirmDialog: Function });
const view = ref('accounts'), roster = ref(null), opened = ref(false);
watch(view, v => {                                // read when it is first looked at, and again each time: accounts may have changed
  if (v !== 'roster') return;
  if (opened.value) roster.value.load(); else opened.value = true;
});

const data = ref(null), error = ref(''), q = ref(''), adding = ref('');

/* Guests come first: they wait for a level. The order is made anew when the filter changes; when the list is read again,
   the accounts on the screen stay where they are (one would move away from under the mouse, or while its 上級 is typed). */
const order = ref([]), list = ref(null);
function arrange(keep) {
  const w = q.value.trim().toLowerCase(), first = u => u.role === 'guest' && !!u.active;
  const ids = data.value.users.filter(u => !w || [u.username, u.display_name, u.department].some(v => (v || '').toLowerCase().includes(w)))
    .sort((a, b) => first(b) - first(a)).map(u => u.id);
  if (!keep) { order.value = ids; return; }
  const added = ids.filter(id => !order.value.includes(id)), used = list.value?.matches(':hover, :focus-within');       // a new one on top would push another account under the mouse
  order.value = used ? [...order.value, ...added] : [...added, ...order.value];
}
watch(q, () => arrange());
const byId = computed(() => new Map(data.value.users.map(u => [u.id, u])));
const rows = computed(() => order.value.map(id => byId.value.get(id)).filter(Boolean));

let here = true, turn = 0;                        // turn: only the last question's answer counts, an earlier one may miss a change
onBeforeUnmount(() => { here = false; turn++; });
async function load() {
  const my = ++turn;
  try {
    const got = await api('/api/users');
    if (my !== turn) return;
    data.value = got;
    arrange(true);
  } catch (e) {
    if (my !== turn) return;
    if (data.value) toast(e.message, true); else error.value = e.message;
  }
}
load();
useLive(['users', 'org', '_dirsync'], load);
useLive(['users', 'roster', '_roster'], () => { if (view.value === 'roster') roster.value?.load(); });

/* Changes on their way to the server, by account. A row shows its account with these applied; a refused one is taken out,
   and the row shows what is really set. Those of one account go one after another, so that a second department is added to
   the first. Kept here and not in the row: filtering may take the row away meanwhile. */
const waiting = reactive({}), lines = {};
const shown = u => (waiting[u.id] || []).reduce((x, change) => ({ ...x, ...change(x) }), u);
function save(id, change) {
  (waiting[id] ||= []).push(change.shown);
  lines[id] = (lines[id] || Promise.resolve()).then(async () => {
    try {
      const got = await api(`/api/users/${id}`, { method: 'PUT', body: change.body(byId.value.get(id)) });
      const u = byId.value.get(id);
      Object.assign(u, change.shown(u), got);     // the answer has no 上級 by name
      if (change.said) toast(change.said(u));
      if (here) load();                           // the numbers above, and 上級 and 下級 of the others
    } catch (e) { toast(e.message, true); }
    waiting[id].shift();
  });
}

async function add() {
  const typed = adding.value, name = typed.trim().replace(/^@/, '');
  if (!name) return;
  try {
    await api('/api/users', { method: 'POST', body: { username: name } });
    toast(_t('已加入 {0}', name));
    if (adding.value === typed) adding.value = '';
    load();
  } catch (e) { toast(e.message, true); }
}

const guests = computed(() => data.value.users.filter(u => u.role === 'guest' && u.active).length);
const root = computed(() => data.value.users.find(u => u.role === 'superadmin')?.username || 'localadmin');
const LEVELS = [
  [_t('看板總管理者（RW）'), '—', _t('所有卡片'), _t('所有卡片')],
  [_t('看板總管理者（RO）'), '—', _t('所有部門的卡片'), _t('只有自己的卡片；其他卡片可留言')],
  [_t('部門看板管理者（RW）'), '—', _t('管理部門的卡片 ＋ 自己的'), _t('管理部門的卡片（只能指派該部門的人）＋ 自己的')],
  [_t('部門看板管理者（RO）'), '—', _t('管理部門的卡片 ＋ 自己的'), _t('只有自己的卡片；其他卡片可留言')],
  ['PM', '—', _t('範圍內（指定的部門或全公司）的所有卡片 ＋ 自己的'), _t('自己的卡片；別人的卡片只能調整日期、里程碑、前置任務和優先順序，以及歸到哪個專案，負責人會收到通知')],
  [_t('使用者'), '—', _t('自己建立、被指派、被 @ 的卡片'), _t('同左；自己建立的卡片可以指派給任何人（交接）')],
  [_t('訪客（未開通）'), '—', _t('只有入口的公用連結'), _t('無')],
  [_t('＋ 系統管理（使用者以上任何等級都可另外賦予）'), _t('全部設定與查詢'), _t('不增加：依原本的等級'), _t('不增加：依原本的等級')],
  [_t('＋ 上級（任何權限都適用）'), '—', _t('另外加上所有下級（多層）的卡片'), _t('依「外觀與設定 → 上級對下級卡片的權限」：可編輯（增刪修、指派給下級）／檢視＋留言')],
];
</script>

<template>
  <p v-if="error" class="hint">{{ error }}</p>
  <template v-if="data">
    <Segmented v-if="data.ldap" v-model="view" class="users-views" :options="[['accounts', _t('帳號')], ['roster', _t('AD 人員名冊')]]" />
    <div v-if="data.ldap && opened" v-show="view === 'roster'"><Roster ref="roster" :me="data.dirsync?.me" :roles="data.roles" :confirm-dialog="confirmDialog" @enabled="load()" /></div>
    <div v-show="view === 'accounts'">
      <div class="users-tools">
        <input class="input" :value="q" @input="q = $event.target.value" :placeholder="_t('篩選帳號、姓名或部門…')">
        <div class="users-summary">
          <span class="badge">{{ _t('{0} 個帳號', data.users.length) }}</span>
          <span class="badge" :class="{ 'badge-alert': !data.ad_admins }">{{ _t('{0} 位 AD 系統管理', data.ad_admins) }}</span>
          <span v-if="guests" class="badge badge-warn" :title="_t('AD 帳號第一次登入時是「訪客」：只能看入口連結。把權限改成「使用者」或以上即可開通')">{{ _t('{0} 位訪客待開通', guests) }}</span>
        </div>
      </div>
      <DirSync v-if="data.dirsync" :info="data.dirsync" @read="load()" />
      <div class="users-add">
        <template v-if="data.directory">
          <PersonSearch v-model="adding" at :placeholder="_t('輸入 @ 搜尋 AD 帳號，預先加入（還沒登入過的人）')" />
          <Btn icon="plus" @click="add">{{ _t('加入') }}</Btn>
        </template>
        <p v-else-if="data.ldap" class="hint">{{ _t('AD 帳號第一次登入後會出現在這裡。還沒登入過的人，可以先從上面的「AD 人員名冊」開通。') }}</p>
        <p v-else class="hint">{{ _t('尚未設定 AD 連線：請在 /etc/tool-table/tool-table.env 填入 TOOL_TABLE_LDAP_* 設定後重新啟動服務。') }}</p>
      </div>
      <div ref="list" class="users-list panel">
        <div class="users-row users-head">
          <span v-for="t in [_t('帳號'), _t('部門'), _t('上級'), _t('卡片'), _t('最後登入'), _t('權限'), _t('啟用')]" :key="t">{{ t }}</span>
        </div>
        <UserRow v-for="u in rows" :key="u.id" :user="shown(u)" :roles="data.roles" :departments="data.departments" @save="save(u.id, $event)" />
      </div>
      <table class="role-table">
        <thead><tr><th v-for="t in [_t('權限'), _t('後台'), _t('看板：看得到'), _t('看板：可編輯 / 刪除 / 指派')]" :key="t">{{ t }}</th></tr></thead>
        <tbody><tr v-for="r in LEVELS" :key="r[0]"><td v-for="(c, i) in r" :key="i">{{ c }}</td></tr></tbody>
      </table>
      <!-- eslint-disable-next-line vue/no-v-html -- our own text; the account name in it is escaped -->
      <p class="hint" v-html="_t('卡片屬於「建立者」與「負責人」所在的部門（AD 的 department）。部門看板管理者預設管理自己的部門，可以在上面勾選其他部門。<br>「PM」看得到你指定的部門或全公司，但不是任何人的上級，也不能修改別人卡片的內容；只負責幾個專案的人維持「使用者」，在專案頁的「PM 與成員」指定就好。<br>「系統管理」是附加在等級上的身分：只能操作後台的設定與查詢，看板上看得到、能改什麼仍依原本的等級（例如「使用者＋系統管理」在看板上只看得到自己的卡片）；訪客不能被賦予。至少要保留一位 AD 帳號有系統管理。本機最高管理員（{0}）只在緊急時使用，密碼可在右上角選單修改，或在伺服器執行 <code>tool-table.sh reset-admin</code>。', esc(root))" />
    </div>
  </template>
</template>
