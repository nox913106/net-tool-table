<script setup>
/* The menu on the left; on a phone a bar at the top. */
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { _t, cycleTheme, Icon, themePref } from '../../tt.js';
import IconBtn from '../../parts/IconBtn.vue';
import LangBtn from '../../parts/LangBtn.vue';
import Tile from '../../parts/Tile.vue';
import UserMenu from '../../parts/UserMenu.vue';

const props = defineProps({ settings: Object, me: Object, groups: Array, at: String });

const THEME = { auto: ['monitor', _t('跟隨系統')], light: ['sun', _t('淺色')], dark: ['moon', _t('深色')] };
const changed = ref(0), theme = computed(() => (changed.value, THEME[themePref(props.settings)]));
const look = () => { changed.value++; };
onMounted(() => document.addEventListener('tt:theme', look));
onBeforeUnmount(() => document.removeEventListener('tt:theme', look));

const docs = ref(false);            // the description of the interfaces (Swagger UI): shown when this server serves it
fetch('/docs', { method: 'HEAD', credentials: 'same-origin', redirect: 'manual' }).then(r => { docs.value = r.ok; }).catch(() => {});
</script>

<template>
  <aside id="rail" class="rail">
    <a class="rail-brand" href="#content">
      <span id="rail-mark"><Tile :icon="settings.favicon" :name="settings.site_title || 'T'" :size="34" /></span>
      <span class="rail-brand-text"><strong id="rail-title">{{ settings.site_title || 'IPMS' }}</strong><small>{{ _t('管理後台') }}</small></span>
    </a>
    <nav id="rail-nav" class="rail-nav" :aria-label="_t('管理功能')">
      <template v-for="g in groups" :key="g.title">
        <div class="rail-group">{{ g.title }}</div>
        <a v-for="p in g.pages" :key="p.id" class="rail-item" :class="{ active: p.id === at }" :href="'#' + p.id" :data-panel="p.id"><span class="rail-icon"><Icon :name="p.icon" /></span><span>{{ p.label }}</span></a>
      </template>
    </nav>
    <div v-if="me.auth" id="rail-user" class="rail-user"><UserMenu :me="me" /></div>
    <div class="rail-foot">
      <a id="open-portal" class="btn btn-sm rail-open" href="/"><Icon name="arrow-left" /><span>{{ _t('返回入口') }}</span></a>
      <a v-if="docs" id="api-docs" class="icon-btn" href="/docs" target="_blank" rel="noopener" :title="_t('API 文件（Swagger UI）')" :aria-label="_t('API 文件（Swagger UI）')"><Icon name="file" /></a>
      <LangBtn class="icon-btn lang-btn" />
      <IconBtn id="theme-btn" :icon="theme[0]" :title="_t('主題：{0}', theme[1])" @click="cycleTheme(settings)" />
    </div>
  </aside>
</template>
