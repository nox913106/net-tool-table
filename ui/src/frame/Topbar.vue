<script setup>
/* The bar at the top. The time and the addresses are kept up to date by clock.js, the sync button by sync.js. */
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { _t, cycleTheme, Icon, installApp, onInstallable, themePref, togglePerf } from '../tt.js';
import IconBtn from '../parts/IconBtn.vue';
import LangBtn from '../parts/LangBtn.vue';
import Tile from '../parts/Tile.vue';
import UserMenu from '../parts/UserMenu.vue';

// menu: { phone, folded, open, press }; bell: { n, title }, null without the board; find: opens the search; ring: the bell was pressed
const props = defineProps({ settings: Object, me: Object, menu: Object, bell: Object, find: Function, ring: Function });
const s = props.settings, title = s.site_title || 'IPMS', mod = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl';

const menuTitle = computed(() => (props.menu.phone ? _t('開啟選單') : _t('{0}側邊欄（Ctrl+B）', props.menu.folded ? _t('展開') : _t('收合'))));
const menuIcon = computed(() => (props.menu.phone ? 'menu' : props.menu.folded ? 'sidebar-open' : 'sidebar'));

const root = document.documentElement, pref = ref(themePref(s)), low = ref(root.dataset.perf === 'low'), installable = ref(false);
const look = () => { pref.value = themePref(s); low.value = root.dataset.perf === 'low'; };
const THEME = { auto: ['monitor', _t('跟隨系統')], light: ['sun', _t('淺色')], dark: ['moon', _t('深色')] };
onMounted(() => {
  document.addEventListener('tt:theme', look);
  document.addEventListener('tt:perf', look);
  onInstallable(ok => { installable.value = ok; });
});
onBeforeUnmount(() => { document.removeEventListener('tt:theme', look); document.removeEventListener('tt:perf', look); });
</script>

<template>
  <IconBtn id="menu-btn" class="menu-btn" :icon="menuIcon" :title="menuTitle" :aria-label="_t('開啟選單')" :aria-expanded="menu.phone ? menu.open : !menu.folded" @click="menu.press" />
  <a id="brand" class="brand" href="#/" :aria-label="_t('首頁')">
    <span id="brand-mark" class="brand-mark"><Tile :icon="s.favicon || ''" :name="s.site_title || 'T'" :size="36" /></span>
    <span class="brand-text"><strong id="brand-title">{{ title }}</strong><small id="brand-subtitle" :hidden="!s.site_subtitle">{{ _t(s.site_subtitle || '') }}</small></span>
  </a>
  <button id="search-trigger" class="search-trigger" type="button" @click="find">
    <span class="search-trigger-icon"><Icon name="search" /></span><span id="search-trigger-text" class="search-trigger-text">{{ s.search_placeholder ? _t(s.search_placeholder) : _t('搜尋…') }}</span>
    <span class="search-trigger-keys"><kbd id="mod-key">{{ mod }}</kbd><kbd>K</kbd></span>
  </button>
  <div class="topbar-right">
    <div id="netinfo" class="netinfo" hidden />
    <div id="clock" class="clock" hidden :title="_t('時間')" />
    <button v-if="bell" id="bell-btn" class="icon-btn bell-btn" :class="{ 'has-alerts': bell.n }" type="button" :title="bell.title" @click="ring($event.currentTarget)"><Icon name="bell" /><span class="bell-badge" :hidden="!bell.n">{{ bell.n }}</span></button>
    <IconBtn v-if="installable" id="install-btn" icon="download" :title="_t('安裝為應用程式（獨立視窗開啟）')" @click="installApp()" />
    <IconBtn id="perf-btn" :icon="low ? 'zap-off' : 'zap'" :title="low ? _t('省資源模式（點擊恢復動畫效果）') : _t('一般模式（點擊切換省資源模式）')" @click="togglePerf()" />
    <LangBtn class="icon-btn lang-btn" />
    <IconBtn id="theme-btn" :icon="THEME[pref][0]" :title="_t('主題：{0}（點擊切換）', THEME[pref][1])" @click="cycleTheme(s)" />
    <IconBtn v-if="s.show_admin_button && me.is_admin" id="admin-btn" icon="settings" href="/admin" :title="_t('管理後台')" />
    <div v-if="me.auth" id="user-menu" class="user-menu"><UserMenu :me="me" /></div>
  </div>
</template>
