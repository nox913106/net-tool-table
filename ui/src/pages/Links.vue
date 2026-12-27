<script setup>
/* A list of links from all over the site: 我的最愛 (#/favorites), 最近使用 (#/recent), those with one icon (#/icon/<icon>). */
import { computed } from 'vue';
import { _t } from '../tt.js';
import Btn from '../parts/Btn.vue';
import Cards from './links/Cards.vue';
import Empty from './links/Empty.vue';
import { useSite } from './links/site.js';
import Top from './links/Top.vue';
import ViewToggle from './links/ViewToggle.vue';

const props = defineProps({ site: Object, what: String, icon: String });
const { site } = props, { turn } = useSite(site);
const PAGE = {
  favorites() {
    const nodes = site.favorites();
    return { nodes, title: _t('我的最愛'), top: { icon: 'star', color: '#f59e0b' }, meta: nodes.length ? _t('{0} 個項目 · 只存在這個瀏覽器', nodes.length) : _t('只存在這個瀏覽器'),
      empty: ['⭐', _t('還沒有最愛'), _t('在任何連結卡片上點 ☆，就會收進這裡。')] };
  },
  recent: () => ({ nodes: site.recent(), title: _t('最近使用'), top: { icon: 'history' }, meta: _t('只存在這個瀏覽器'), empty: ['🕘', _t('還沒有使用紀錄'), _t('開啟過的連結會出現在這裡。')] }),
  icon() {
    const nodes = site.withIcon(props.icon), label = site.iconLabel(props.icon);
    return { nodes, title: label || site.prettyIcon(props.icon), crumb: site.settings.quick_filters_title ? _t(site.settings.quick_filters_title) : _t('快速篩選'), top: { tile: { icon: props.icon, name: label || props.icon } },
      meta: _t('{0} 個連結', nodes.length), empty: ['🏷️', _t('沒有符合的連結')] };
  },
};
const x = computed(() => { void turn.value; return PAGE[props.what](); });
</script>

<template>
  <Top v-bind="x.top" :crumbs="[{ name: x.crumb || x.title }]" :title="x.title" :meta="x.meta">
    <template v-if="x.nodes.length" #default>
      <div v-if="what === 'recent'" class="tool-row"><Btn class="btn-sm" kind="ghost" @click="site.clearRecent()">{{ _t('清除紀錄') }}</Btn><ViewToggle /></div>
      <ViewToggle v-else />
    </template>
  </Top>
  <Cards v-if="x.nodes.length" :nodes="x.nodes" path />
  <Empty v-else :icon="x.empty[0]" :title="x.empty[1]" :text="x.empty[2]" />
</template>
