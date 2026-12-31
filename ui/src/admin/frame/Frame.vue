<script setup>
/* What is around every page of the administration: the menu, the head of the page, and what is said on top of all of them. The page itself is put in #stage-body by admin.js. */
import { Icon, _t } from '../../tt.js';
import { useLive } from '../live.js';
import Rail from './Rail.vue';

const props = defineProps({
  settings: Object, me: Object,
  groups: Array,                    // the menu: [{ title, pages: [{ id, icon, label, desc }] }]
  page: Object, turn: Number,       // the page that is open; another turn each time one is opened: nothing of the page before is left then
  health: Object,                   // the last check: { at, bad: [{ name }] }, or null
  read: Object,                     // what admin.js keeps for all pages, to be read again: { nodes, icons, settings, _health_last, users }
});
for (const [topic, again] of Object.entries(props.read)) useLive(topic, () => { again().catch(() => {}); });
</script>

<template>
  <Rail :settings="settings" :me="me" :groups="groups" :at="page?.id" />
  <main id="stage" :key="turn" class="stage" :class="{ enter: page }">
    <template v-if="page">
      <a v-if="health?.bad.length" class="notice-bar health-bar" href="#status"><Icon name="zap" /><span>{{ _t('健康檢查有 {0} 個失敗項目（{1}）：{2}。', health.bad.length, health.at, health.bad.map(x => x.name).join(_t('、'))) }}</span><u>{{ _t('查看與修正方式') }}</u></a>
      <header class="stage-head"><div><h1>{{ page.label }}</h1><p>{{ page.desc }}</p></div><div id="stage-actions" class="stage-actions" /></header>
      <div id="stage-body" class="stage-body" />
    </template>
  </main>
  <Teleport v-if="me.auth && me.needs_ad_admin" to="body">
    <a class="notice-bar admin-notice" href="#users"><Icon name="lock" /><span>{{ _t('還沒有任何 AD 帳號是管理員。請到「帳號管理」至少指定一位 AD 管理員；本機管理員帳號只留作緊急使用。') }}</span></a>
  </Teleport>
</template>
