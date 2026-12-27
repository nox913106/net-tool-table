<script setup>
/* Approve a standalone copy's link to my account (opened from the copy; sign-in required). */
import { onMounted, ref, shallowRef } from 'vue';
import { _t, api, nameOf, whoAmI } from '../tt.js';
import Btn from '../parts/Btn.vue';
import { readSite } from './site.js';

const code = new URLSearchParams(location.search).get('code') || '';
const ask = shallowRef(null), who = ref('');      // which computer asks, and my name
const end = shallowRef(null);                     // [title, text]: dealt with
const busy = ref(false);
onMounted(async () => {
  await readSite();
  try {
    who.value = nameOf((await whoAmI()).user);
    const r = await api('/api/sync/link/request?code=' + encodeURIComponent(code));
    if (r.approved || r.denied) end.value = [_t('連結單機版'), _t('這個連結代碼已經處理過了')];
    else ask.value = r;
  } catch (e) { end.value = [_t('無法連結'), e.message]; }
});
async function send(allow) {
  busy.value = true;
  try {
    await api('/api/sync/link/approve', { method: 'POST', body: { code, allow } });
    end.value = allow ? [_t('已允許'), _t('回到單機版，幾秒內就會完成連線。這個分頁可以關閉。')] : [_t('已拒絕'), _t('這台電腦不會連結到你的帳號。')];
  } catch (e) { end.value = [_t('無法連結'), e.message]; }
}
</script>

<template>
  <main class="login-wrap">
    <div id="link-card" class="login-card glass">
      <div class="login-brand"><div><h1>{{ end ? end[0] : _t('連結單機版') }}</h1><p>{{ end ? end[1] : ask ? _t('有一台電腦要用你的帳號和伺服器同步。') : _t('載入中…') }}</p></div></div>
      <Btn v-if="end" class="login-btn" href="/">{{ _t('回到入口') }}</Btn>
      <template v-else-if="ask">
        <dl class="link-facts">
          <dt>{{ _t('電腦') }}</dt><dd>{{ ask.name || '—' }}</dd>
          <dt>{{ _t('來源 IP') }}</dt><dd>{{ ask.ip || '—' }}</dd>
          <dt>{{ _t('代碼') }}</dt><dd class="mono">{{ code }}</dd>
          <dt>{{ _t('帳號') }}</dt><dd>{{ who }}</dd>
        </dl>
        <p class="login-hint">{{ _t('請確認代碼和單機版上顯示的一樣。允許後，這台電腦的看板會以你的身分同步；不認得就按「拒絕」。') }}</p>
        <Btn class="login-btn" kind="primary" icon="check" :disabled="busy" @click="send(true)">{{ _t('允許連結') }}</Btn>
        <Btn kind="ghost" :disabled="busy" @click="send(false)">{{ _t('拒絕') }}</Btn>
      </template>
    </div>
  </main>
</template>
