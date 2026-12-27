<script setup>
/* The generated password of the local administrator must be replaced on the first sign-in. */
import { onMounted, ref } from 'vue';
import { _t, api } from '../tt.js';
import TextBox from '../parts/TextBox.vue';

const props = defineProps({ current: String });   // the one just used to sign in; '': it is asked for
const emit = defineEmits(['done']);
const was = ref(props.current), pw = ref(''), again = ref(''), error = ref(''), busy = ref(false), form = ref(null);
onMounted(() => form.value.querySelector('input').focus());
async function send() {
  error.value = '';
  if (pw.value !== again.value) { error.value = _t('兩次輸入的新密碼不一樣'); return; }
  busy.value = true;
  try {
    await api('/api/auth/password', { method: 'POST', body: { current: was.value, new: pw.value } });
    emit('done');
  } catch (e) { error.value = e.message; busy.value = false; }
}
</script>

<template>
  <form id="login-form" ref="form" class="login-card glass" method="post" autocomplete="on" novalidate @submit.prevent="send">
    <div class="login-brand"><div><h1>{{ _t('設定新密碼') }}</h1><p>{{ _t('這是安裝時產生的密碼，第一次登入請換成你自己的。') }}</p></div></div>
    <label v-if="!current" class="field"><span class="field-label">{{ _t('目前的密碼') }}</span><TextBox v-model="was" type="password" autocomplete="current-password" /></label>
    <label class="field"><span class="field-label">{{ _t('新密碼') }}</span><TextBox v-model="pw" type="password" autocomplete="new-password" :placeholder="_t('至少 12 個字元')" /></label>
    <label class="field"><span class="field-label">{{ _t('再輸入一次') }}</span><TextBox v-model="again" type="password" autocomplete="new-password" /></label>
    <p v-if="error" class="login-error">{{ error }}</p>
    <button class="btn btn-primary login-btn" type="submit" :disabled="busy">{{ _t('設定新密碼並繼續') }}</button>
  </form>
</template>
