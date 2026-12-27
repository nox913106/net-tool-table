<script setup>
/* For a guest: whom to ask for access. Over every page, until an administrator has given the account a level. */
import { _t, Icon } from '../tt.js';

const props = defineProps({ me: Object });
const who = props.me.contacts || [];
</script>

<template>
  <div id="guest-notice" class="guest-notice" role="status">
    <span class="guest-notice-icon"><Icon name="lock" /></span>
    <div class="guest-notice-text">
      <strong>{{ _t('你的帳號目前是「訪客」，尚未開通') }}</strong>
      <p>{{ _t('可以瀏覽入口的連結；待辦看板、專案、個人區等功能需要系統管理員把帳號開通為「使用者」或以上。請聯絡：') }}</p>
      <ul v-if="who.length" class="guest-contacts"><li v-for="(c, i) in who" :key="i"><b>{{ c.name }}</b><span v-if="c.department" class="muted">{{ _t('（{0}）', c.department) }}</span><span v-if="c.email" class="guest-mail">{{ c.email }}</span></li></ul>
      <p v-else class="muted">{{ _t('（尚未指定系統管理員，請洽資訊部門）') }}</p>
      <p class="muted">{{ _t('請提供你的帳號：{0}', me.user.username) }}</p>
    </div>
  </div>
</template>
