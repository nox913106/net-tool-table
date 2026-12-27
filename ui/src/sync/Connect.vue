<script setup>
/* The server and the account this copy is to be linked with: with a password, or approved in a browser (a Microsoft account, or any way to sign in there; no password is typed here). */
import { onBeforeUnmount, onMounted, ref } from 'vue';
import { _t, api } from '../tt.js';
import Btn from '../parts/Btn.vue';
import Field from '../parts/Field.vue';
import TextBox from '../parts/TextBox.vue';

const props = defineProps({ st: Object, onLinked: Function }), { st } = props;      // onLinked: also when this is gone by then (the state is read by itself, and may say it first)
const sending = defineModel('sending', { type: Boolean });
const server = ref(st.server || ''), user = ref(st.user?.username || ''), password = ref(''), verify = ref(st.verify !== false);
const known = st.was_linked, error = ref('');
const form = ref(null), box = n => form.value.querySelectorAll('.input')[n];
onMounted(() => box(server.value ? (user.value ? 2 : 1) : 0).focus());

async function link() {
  sending.value = true;
  error.value = '';
  try {
    props.onLinked(await api('/api/sync/client/connect', { method: 'POST', body: { server: server.value, username: user.value, password: password.value, verify: verify.value } }));
  } catch (ex) { error.value = ex.message; }
  sending.value = false;
}

const asked = ref(null), waiting = ref(false);               // { url, code } to be approved there; until then the button waits
let timer = null;
onBeforeUnmount(() => clearInterval(timer));
function stop() {
  clearInterval(timer);
  waiting.value = false;
}
async function browser() {
  error.value = '';
  if (!server.value.trim()) { error.value = _t('請輸入伺服器網址'); box(0).focus(); return; }
  waiting.value = true;
  try {
    const r = await api('/api/sync/client/connect/start', { method: 'POST', body: { server: server.value, verify: verify.value } });
    if (!form.value) return;                                 // closed meanwhile
    asked.value = r;
    window.open(r.url, '_blank', 'noopener');
    const until = Date.now() + (r.expires_in || 600) * 1000;
    clearInterval(timer);
    timer = setInterval(async () => {
      if (Date.now() > until) { stop(); return; }
      try {
        const s = await api('/api/sync/client/connect/poll', { method: 'POST' });
        if (s.pending || !waiting.value) return;
        stop();
        props.onLinked(s);
      } catch (ex) { stop(); error.value = ex.message; asked.value = null; }
    }, 2000);
  } catch (ex) { error.value = ex.message; waiting.value = false; }
}
</script>

<template>
  <form id="sync-connect" ref="form" class="sync-form" @submit.prevent="sending || link()">
    <p class="hint">{{ _t('連線後，這台電腦的看板會和伺服器雙向同步：有連線時即時同步；離線時照常使用，恢復連線後自動送出。看得到哪些卡片依帳號在伺服器上的權限而定。') }}</p>
    <p v-if="!known" class="hint">{{ _t('這台電腦上已有的卡片會歸到這個帳號，並上傳到伺服器。') }}</p>
    <!-- not translated: an address --><Field :label="_t('伺服器網址')"><TextBox v-model="server" type="url" placeholder="https://tools.corp.local" autocomplete="url" /></Field>
    <div class="form-row">
      <Field :label="_t('帳號')"><TextBox v-model="user" type="text" :placeholder="_t('AD 帳號')" autocomplete="username" /></Field>
      <Field :label="_t('密碼')"><TextBox v-model="password" type="password" :placeholder="_t('密碼')" autocomplete="current-password" /></Field>
    </div>
    <label class="sync-check"><input v-model="verify" type="checkbox"><span>{{ _t('驗證伺服器憑證（伺服器用自簽憑證時才取消）') }}</span></label>
    <p class="sync-err" :hidden="!error">{{ error }}</p>
    <div class="sync-alt">
      <div class="login-or"><span>{{ _t('或') }}</span></div>
      <Btn icon="globe" :disabled="waiting" @click="browser">{{ _t('改用瀏覽器登入（Microsoft 帳號）') }}</Btn>
      <div class="sync-browser" :hidden="!asked">
        <template v-if="asked">
          <p>{{ _t('在開啟的頁面登入（可用 Microsoft 帳號），確認代碼後按「允許連結」：') }}</p>
          <div class="sync-code mono">{{ asked.code }}</div>
          <Btn kind="primary" icon="external" :href="asked.url" target="_blank" rel="noopener">{{ _t('開啟核准頁面') }}</Btn>
          <p class="hint">{{ _t('等待核准…（10 分鐘內有效）') }}</p>
        </template>
      </div>
    </div>
  </form>
</template>
