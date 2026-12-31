<script setup>
/* 後台「AD 驗證」 (/admin#auth): signing in with AD, with Microsoft Entra ID, and how long and how often. AD and Entra are only read. */
import { ref, shallowRef } from 'vue';
import { api } from '../tt.js';
import Entra from './Entra.vue';
import { reader, useLive } from './live.js';
import Ldap from './Ldap.vue';
import SignIn from './SignIn.vue';

const L = shallowRef(null), E = shallowRef(null), S = shallowRef(null), error = ref('');
(async () => {
  try {
    L.value = await api('/api/system/ldap');
    E.value = await api('/api/system/entra').catch(() => null);
    S.value = await api('/api/system/security');
  } catch (e) { error.value = e.message; }
})();
for (const [to, name] of [[L, 'ldap'], [E, 'entra'], [S, 'security']]) useLive('_sys_' + name, reader('/api/system/' + name, got => { to.value = got; }));
</script>

<template>
  <div class="sys-grid">
    <Ldap v-if="L" :now="L" />
    <Entra v-if="E" :now="E" />
    <SignIn v-if="S" :now="S" />
    <p v-if="error" class="hint">{{ error }}</p>
  </div>
</template>
