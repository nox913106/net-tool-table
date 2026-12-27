<script setup>
/* The sign-in page: what the system is on the left, the card on the right. Also 後台登入 (sent here by /admin) and the first password of the local account.
   login.html shows the same at once, before the scripts are there; what was typed into that comes along (typed). */
import { computed, nextTick, onMounted, ref, shallowRef } from 'vue';
import { _t, _tc, api } from '../tt.js';
import LangBtn from '../parts/LangBtn.vue';
import Tile from '../parts/Tile.vue';
import NewPassword from './NewPassword.vue';
import { readSite, site } from './site.js';

const props = defineProps({ typed: Object });     // { username, password, at: the box with the focus, sent: pressed already }
const asked = new URLSearchParams(location.search);
const next = (() => {                             // same-origin paths only (no //host, /\host, javascript:)
  let n = asked.get('next') || '/';
  if (!n.includes('#')) n += location.hash;       // opened with a link such as /#/card/12: the server sends here without that part, the browser keeps it
  try {
    const u = new URL(n, location.origin);
    return /^\/(?![/\\])/.test(n) && u.origin === location.origin ? u.pathname + u.search + u.hash : '/';
  } catch { return '/'; }
})();
const go = () => location.replace(next);
const admin = /^\/admin(\.html)?(?=[/?#]|$)/.test(next);        // sent here by /admin: 後台登入

const status = shallowRef(null);                  // what the server says about its accounts; null: not known (yet)
const method = ref('ad');
const error = ref(asked.get('error') || '');      // from the Microsoft sign-in
const busy = ref(false), ready = ref(false), waiting = ref(props.typed.sent);
const renew = ref(null);                          // the password has to be changed first; its value: the one just used, or '' to ask for it
// The boxes keep what is in them to themselves: a password that the browser filled in shows itself to a script only when the person does something.
const user = ref(null), pass = ref(null), name = ref(props.typed.username);

const st = computed(() => status.value || {});
const local = computed(() => admin && method.value === 'local');
/** AD: "@<domain>" is added to a bare account name by itself; not for a local account, nor when one was typed */
const bare = v => method.value === 'ad' && v && !/[@\\]/.test(v) && v.toLowerCase() !== (st.value.local_admin || '').toLowerCase();
const suffix = computed(() => (st.value.upn_suffix && method.value === 'ad' && (!name.value.trim() || bare(name.value.trim())) ? '@' + st.value.upn_suffix : ''));      // shown empty too, as a hint
const about = computed(() => (local.value ? _t('本機帳號是緊急帳號，AD 無法使用時才用。')
  : !status.value || st.value.ldap ? _t('請使用公司 AD 帳號與密碼（與電腦登入相同）')
    : st.value.entra ? _t('請用公司的 Microsoft 帳號登入')
      : _t('尚未設定 AD 連線，目前只能用本機管理員帳號登入')));
/** The small print below; <code> marks what is typed as it is: the text in pieces, every second one is code. */
const hint = computed(() => {
  const s = st.value;
  const text = !status.value ? ''
    : local.value ? _t('本機帳號的密碼可在右上角選單修改，忘記時在伺服器執行 <code>tool-table.sh reset-admin</code>。')
      : admin && s.ldap ? ''                      // 後台登入 with AD: the warning above says enough
        : s.ldap && s.upn_suffix ? _t('密碼就是 AD 帳號密碼，變更請依公司 AD 密碼流程。只要輸入帳號，<code>@{0}</code> 會自動帶入；沒有使用權限請聯絡系統管理員。')
          : s.ldap ? _t('密碼就是 AD 帳號密碼，變更請依公司 AD 密碼流程（也可以輸入 <code>網域\\帳號</code> 或 <code>帳號@網域</code>）。沒有使用權限請聯絡系統管理員。')
            : s.entra ? _t('用公司的 Microsoft 帳號登入；本機管理員帳號只在緊急時使用。')
              : _t('尚未設定 AD 連線，目前只能用本機管理員帳號 <code>{0}</code> 登入。');
  return text ? text.split(/<\/?code>/).map(t => t.replace('{0}', s.ldap ? s.upn_suffix : s.local_admin || '')) : [];
});
const siteName = computed(() => site.value.site_title || 'IPMS');
const foot = computed(() => (site.value.site_title === undefined ? '' : [siteName.value, site.value.version ? `v${site.value.version}` : '', _t('© {0} RallyTech 版權所有', new Date().getFullYear())].filter(Boolean).join(' · ')));
const POINTS = [[_t('待辦看板'), _t('與多層子任務')], [_t('專案甘特圖'), _t('、里程碑與基準線')], [_tc('intro', 'AD 帳號'), _t('與組織架構')], [_t('賈維斯'), _t(' AI 專案經理')]];
const FLOW = [_t('建立卡片'), _t('拆解子任務'), _t('指派負責人'), _t('甘特排程'), _t('追蹤進度'), _t('結案報告')];

async function signIn() {
  if (!ready.value) { waiting.value = true; return; }        // signed in as soon as it is
  error.value = '';
  const typed = user.value.value.trim(), password = pass.value.value;
  if (!typed || !password) { error.value = _t('請輸入帳號與密碼'); return; }
  busy.value = true;
  try {
    const r = await api('/api/auth/login', { method: 'POST', body: { username: st.value.upn_suffix && bare(typed) ? `${typed}@${st.value.upn_suffix}` : typed, password } });
    if (r.user?.must_change_password) renew.value = password;
    else go();
  } catch (e) {
    error.value = e.message;
    busy.value = false;
    pass.value.select();
  }
}
async function choose(m) { method.value = m; await nextTick(); user.value.focus(); }

onMounted(async () => {
  user.value.value = props.typed.username;
  pass.value.value = props.typed.password;
  if (props.typed.at) { const box = props.typed.at === 'password' ? pass.value : user.value; box.focus(); box.setSelectionRange(box.value.length, box.value.length); }
  await readSite();
  if (site.value.site_title) document.title = admin ? _t('後台登入 · {0}', siteName.value) : _t('登入 · {0}', siteName.value);
  try {
    const s = await api('/api/auth/status');
    if (!s.auth) { go(); return; }
    try {                                          // already signed in (a link from the progress board): straight on
      const m = await api('/api/auth/me');
      if (m.user && !asked.get('change')) { go(); return; }
      if (m.user?.must_change_password && asked.get('change') === '1') { renew.value = ''; return; }
    } catch { /* not signed in */ }
    status.value = s;
    if (admin && !s.ldap) method.value = 'local';  // no AD: only the local account
  } catch { /* the server says nothing: the form as it is */ }
  ready.value = true;
  if (waiting.value) signIn();
  else if (![user.value, pass.value].includes(document.activeElement)) user.value.focus();      // not away from the password being typed
});
</script>

<template>
  <main class="landing">
    <div class="landing-in">
      <section id="intro" class="intro">
        <img class="intro-logo" src="/assets/app/rallytech-logo.png" :alt="_t('RallyTech 雷力科技股份有限公司')" width="360" height="109">
        <div class="intro-brand"><span id="login-mark"><Tile v-if="site.site_title !== undefined" :icon="site.favicon || ''" :name="siteName" :size="36" /></span><span id="intro-sub" class="intro-sub">{{ site.site_subtitle || 'Infra Project Management System' }}</span></div>
        <h1 id="login-title">{{ siteName }}</h1>
        <p id="intro-lead" class="lead">{{ _t('基礎建設專案的規劃、派工、追蹤與結案，一站完成。') }}</p>
        <ul id="intro-points" class="points"><li v-for="[b, rest] in POINTS" :key="b"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.2 4.2L19 7" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" /></svg><span><b>{{ b }}</b>{{ rest }}</span></li></ul>
        <ol id="intro-flow" class="flow" :aria-label="_t('工作流程')"><li v-for="(s, i) in FLOW" :key="s"><span class="n">{{ i + 1 }}</span>{{ s }}</li></ol>
      </section>
      <NewPassword v-if="renew !== null" :current="renew" @done="go" />
      <!-- post: the browser must never put the password in the address -->
      <form v-else id="login-form" class="login-card glass" method="post" autocomplete="on" novalidate @submit.prevent="signIn">
        <h2 id="login-head"><span id="login-head-text">{{ admin ? _t('後台登入') : _t('登入') }}</span><span v-if="admin" id="login-tag" class="login-tag">{{ _t('管理員') }}</span></h2>
        <div id="login-seg" class="login-seg" role="radiogroup" :aria-label="_t('登入方式')" :hidden="!admin || (status && !status.ldap)">
          <label v-for="[m, text] in [['ad', _t('AD 帳號')], ['local', _t('本機帳號')]]" :key="m"><input type="radio" name="method" :value="m" :checked="method === m" @change="choose(m)"><span>{{ text }}</span></label>
        </div>
        <p id="login-sub" class="login-sub">{{ about }}</p>
        <template v-if="st.entra && !admin">
          <a class="btn login-btn login-ms" :href="'/api/auth/entra/start?next=' + encodeURIComponent(next)"><span class="ms-logo" aria-hidden="true"><i></i><i></i><i></i><i></i></span><span>{{ st.entra_label || _t('以 Microsoft 帳號登入') }}</span></a>
          <div class="login-or"><span>{{ st.ldap ? _t('或用 AD 帳號密碼') : _t('或用本機帳號') }}</span></div>
        </template>
        <label class="field">
          <span class="field-label">{{ _t('帳號') }}</span>
          <span class="login-user" :class="{ 'has-suffix': suffix }">
            <input id="username" ref="user" class="input" name="username" autocomplete="username" autocapitalize="off" spellcheck="false" required @input="name = $event.target.value">
            <span v-if="suffix" id="login-suffix" class="login-suffix">{{ suffix }}</span>
          </span>
        </label>
        <label class="field"><span class="field-label">{{ _t('密碼') }}</span><input id="password" ref="pass" class="input" name="password" type="password" autocomplete="current-password" required></label>
        <p v-if="error" id="login-error" class="login-error" role="alert">{{ error }}</p>
        <button id="login-btn" class="btn btn-primary login-btn" type="submit" :disabled="busy || (waiting && !ready)">{{ busy ? _t('登入中…') : admin ? _t('登入後台') : _t('登入') }}</button>
        <p v-if="admin" id="login-warn" class="login-warn">{{ _t('管理員專用（系統管理）。如果你不是管理員，請離開此頁。') }}</p>
        <p id="login-hint" class="login-hint" :hidden="!hint.length"><template v-for="(t, i) in hint" :key="i"><code v-if="i % 2">{{ t }}</code><template v-else>{{ t }}</template></template></p>
        <a v-if="site.site_title !== undefined && !admin && site.public_dashboard !== false" id="login-dash" class="login-dash" href="/dashboard">{{ _t('不用登入：查看公開進度看板 →') }}</a>
        <LangBtn v-if="site.site_title !== undefined" class="btn btn-ghost btn-sm login-lang" />
      </form>
    </div>
  </main>
  <footer id="login-footer" class="login-footer" :title="site.commit ? `commit ${site.commit}` : null">{{ foot }}</footer>
</template>
