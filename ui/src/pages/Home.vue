<script setup>
/* 首頁 (#/): the name of the site and the parts chosen in the administration (首頁版面), then my own area. */
import { computed } from 'vue';
import { _t, Icon, svg } from '../tt.js';
import Btn from '../parts/Btn.vue';
import Tile from '../parts/Tile.vue';
import BoardPart from './links/BoardPart.vue';
import Cards from './links/Cards.vue';
import Empty from './links/Empty.vue';
import Mine from './links/Mine.vue';
import Part from './links/Part.vue';
import Quick from './links/Quick.vue';
import { useSite } from './links/site.js';

const props = defineProps({ site: Object });
const { site } = props, { turn } = useSite(site), s = site.settings;
const starred = _t('{0}<span>在任何連結卡片上點 <b>☆</b>，就會出現在這裡。</span>', svg('star'));

const hour = new Date().getHours();
const hello = hour < 5 ? _t('夜深了') : hour < 11 ? _t('早安') : hour < 14 ? _t('午安') : hour < 18 ? _t('午後愉快') : _t('晚安');

/** What each part shows; null: nothing to show, so it is left out. */
const WHAT = {
  message: sec => s.home_message && { title: _t(sec.title || ''), text: s.home_message },
  quick_links: sec => site.quickLinks.length && { title: _t(sec.title || '') || (s.quick_links_title ? _t(s.quick_links_title) : _t('快速連結')), sign: s.quick_links_icon, groups: site.quickLinks },
  favorites: sec => s.enable_favorites !== false && { title: _t(sec.title || '') || _t('我的最愛'), nodes: site.favorites().slice(0, sec.limit || 12) },
  recent(sec) { const nodes = s.enable_recent === false ? [] : site.recent(sec.limit || 8); return nodes.length && { title: _t(sec.title || '') || _t('最近使用'), nodes }; },
  board: sec => site.boardOn && { title: _t(sec.title || '') || _t('待辦看板'), hideClosed: !!sec.hide_closed },
  roots(sec) { const nodes = site.publicRoots(); return nodes.length && { title: _t(sec.title || '') || (site.personalOn() ? _t('公用區') : _t('所有分類')), nodes, compact: sec.style === 'compact' }; },
  folder(sec) {
    const n = site.node(sec.node_id);
    return n && { title: _t(sec.title || '') || n.name, id: n.id, tile: { icon: n.icon, name: n.name, color: site.colorOf(n), folder: true, size: 26 }, nodes: (n.children || []).slice(0, sec.limit || 999), compact: sec.style === 'compact' };
  },
};
const parts = computed(() => {
  void turn.value;
  return (Array.isArray(s.home_sections) ? s.home_sections : []).map((sec, i) => { const x = Object.hasOwn(WHAT, sec.type) && WHAT[sec.type](sec); return x && { ...x, type: sec.type, key: i }; }).filter(Boolean);
});
const mine = computed(() => { void turn.value; return site.personalOn() && site.personalRoots(); });
const nothing = computed(() => { void turn.value; return !site.tree.length && !site.personalOn(); });
</script>

<template>
  <div class="hero">
    <div class="hero-text">
      <p class="hero-kicker">{{ hello }}</p>
      <h1 class="hero-title">{{ s.site_title || 'IPMS' }}</h1>
      <p v-if="s.site_subtitle" class="hero-sub">{{ s.site_subtitle }}</p>
    </div>
  </div>
  <template v-if="nothing">
    <Empty v-if="site.me.is_admin" icon="🧭" :title="_t('還沒有任何項目')" :text="_t('到管理後台建立資料夾與連結，或匯入一份 JSON 範本。')"><Btn href="/admin" kind="primary" icon="settings">{{ _t('前往管理後台') }}</Btn></Empty>
    <Empty v-else icon="🧭" :title="_t('還沒有任何連結')" :text="_t('管理員還沒有在入口加入連結。')" />
  </template>
  <template v-else>
    <template v-for="x in parts" :key="x.key">
      <section v-if="x.type === 'message'" class="section">
        <div class="callout glass"><span class="callout-icon"><Icon name="megaphone" /></span><div class="callout-body"><strong v-if="x.title">{{ x.title }}</strong><p>{{ x.text }}</p></div></div>
      </section>
      <Part v-else-if="x.type === 'quick_links'" class="section-quick" icon="zap" :sign="x.sign" :title="x.title"><Quick :groups="x.groups" /></Part>
      <Part v-else-if="x.type === 'favorites'" icon="star" :title="x.title">
        <template #action><a v-if="x.nodes.length" class="section-link" href="#/favorites">{{ _t('全部') }}<Icon name="chevron-right" /></a></template>
        <Cards v-if="x.nodes.length" :nodes="x.nodes" grid compact />
        <!-- eslint-disable-next-line vue/no-v-html -- an icon and a translated text -->
        <div v-else class="hint-card" v-html="starred" />
      </Part>
      <Part v-else-if="x.type === 'recent'" icon="history" :title="x.title">
        <template #action><a class="section-link" href="#/recent">{{ _t('全部') }}<Icon name="chevron-right" /></a></template>
        <Cards :nodes="x.nodes" grid compact />
      </Part>
      <BoardPart v-else-if="x.type === 'board'" :title="x.title" :hide-closed="x.hideClosed" />
      <Part v-else-if="x.type === 'roots'" icon="layout" :title="x.title"><Cards :nodes="x.nodes" grid :compact="x.compact" /></Part>
      <Part v-else :data-drop-folder="x.id" :title="x.title">
        <template #icon><Tile v-bind="x.tile" /></template>
        <template #action><a class="section-link" :href="`#/f/${x.id}`">{{ _t('開啟') }}<Icon name="chevron-right" /></a></template>
        <Cards v-if="x.nodes.length" :nodes="x.nodes" grid :compact="x.compact" /><p v-else class="hint">{{ _t('這個資料夾目前沒有項目') }}</p>
      </Part>
    </template>
    <Mine v-if="mine" :nodes="mine" />
  </template>
</template>
