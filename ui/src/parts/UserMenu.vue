<script setup>
/* Who is signed in: the button with the picture, and the menu it opens. */
import { onBeforeUnmount, ref } from 'vue';
import { _t, api, Avatar, Icon, nameOf, roleText } from '../tt.js';
import ChangePassword from './ChangePassword.vue';

const props = defineProps({ me: Object });          // what /api/auth/me says
const { me } = props, u = me.user, at = location.pathname;
const depts = ['dept_admin', 'dept_viewer'].includes(u.role) && me.board?.depts?.length ? _t('管理部門：') + me.board.depts.join(_t('、')) : '';

const btn = ref(null), pop = ref(null), open = ref(false), place = ref(null), password = ref(false);
const outside = e => { if (!pop.value?.contains(e.target) && !btn.value.contains(e.target)) close(); };
function close() { open.value = false; place.value = null; document.removeEventListener('mousedown', outside); }
function press() {
  if (open.value) return close();
  open.value = true;
  document.addEventListener('mousedown', outside);
}
onBeforeUnmount(() => document.removeEventListener('mousedown', outside));
/** Below the button when it fits, otherwise above it (in the administration it is at the bottom of the screen); inside the window both ways. */
function put(x) {
  if (!x || place.value) return;
  const r = btn.value.getBoundingClientRect(), w = x.offsetWidth, h = x.offsetHeight, below = r.bottom + 8 + h <= innerHeight - 8;
  place.value = { top: `${Math.max(8, below ? r.bottom + 8 : r.top - 8 - h)}px`, left: `${Math.min(Math.max(8, r.right - w), innerWidth - w - 8)}px`, maxHeight: `${innerHeight - 16}px` };
}
const hold = x => { pop.value = x; put(x); };
async function leave() {
  close();
  try { await api('/api/auth/logout', { method: 'POST' }); } catch { /* the sign-in page all the same */ }
  location.href = '/login';
}
</script>

<template>
  <button ref="btn" class="user-btn" type="button" aria-haspopup="menu" :title="_t('{0}（{1}）', nameOf(u), roleText(u))" @click="press"><Avatar :of="u" :size="30" /><span class="user-btn-name">{{ nameOf(u) }}</span></button>
  <Teleport to="body">
    <div v-if="open" :ref="hold" class="user-pop" role="menu" :style="place">
      <div class="user-pop-head">
        <Avatar :of="u" :size="40" />
        <div><strong>{{ nameOf(u) }}</strong><small>{{ [u.username, u.department].filter(Boolean).join(' · ') }}</small><span class="role-badge" :class="'role-' + u.role">{{ roleText(u) }}</span><small v-if="depts">{{ depts }}</small></div>
      </div>
      <a v-if="me.is_admin && at !== '/admin'" class="menu-item" href="/admin"><Icon name="settings" /><span>{{ _t('管理後台') }}</span></a>
      <a v-if="at !== '/'" class="menu-item" href="/"><Icon name="home" /><span>{{ _t('回到入口') }}</span></a>
      <a class="menu-item" href="/dashboard"><Icon name="layout" /><span>{{ _t('公開進度看板') }}</span></a>
      <button v-if="u.source === 'local'" class="menu-item" type="button" @click="close(); password = true"><Icon name="edit" /><span>{{ _t('修改密碼') }}</span></button>
      <button class="menu-item" type="button" @click="leave"><Icon name="logout" /><span>{{ _t('登出') }}</span></button>
    </div>
  </Teleport>
  <ChangePassword v-if="password" @close="password = false" />
</template>
