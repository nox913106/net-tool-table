<script setup>
/* A folder of links (#/f/<id>), of the site or of my own area. */
import { computed } from 'vue';
import { _t } from '../tt.js';
import AddButtons from './links/AddButtons.vue';
import Cards from './links/Cards.vue';
import Empty from './links/Empty.vue';
import Part from './links/Part.vue';
import { useSite } from './links/site.js';
import Top from './links/Top.vue';
import ViewToggle from './links/ViewToggle.vue';

const props = defineProps({ site: Object, id: Number });
const { site } = props, { turn } = useSite(site);
let last = null;                                   // the folder has just been deleted: the portal goes to the home page
const x = computed(() => {
  void turn.value;
  const n = last = site.node(props.id) || last, kids = n.children || [], folders = kids.filter(site.isFolder), links = kids.filter(k => !site.isFolder(k));
  return {
    n, kids, folders, links, crumbs: [...site.pathOf(n), n], tile: { icon: n.icon, name: n.name, color: site.colorOf(n), folder: true },
    desc: site.settings.show_descriptions !== false ? n.description : '',
    meta: [folders.length && _t('{0} 個資料夾', folders.length), links.length && _t('{0} 個連結', links.length)].filter(Boolean).join(' · ') || _t('空資料夾'),
  };
});
</script>

<template>
  <Top :crumbs="x.crumbs" :tile="x.tile" :title="x.n.name" :desc="x.desc" :meta="x.meta">
    <template v-if="x.n.personal || x.kids.length" #default>
      <div v-if="x.n.personal" class="section-actions"><div class="section-actions"><AddButtons :into="x.n.id" /></div><ViewToggle v-if="x.kids.length" /></div>
      <ViewToggle v-else />
    </template>
  </Top>
  <Empty v-if="!x.kids.length" icon="📂" :title="_t('這裡還是空的')" :text="x.n.personal ? _t('用右上角的按鈕新增連結或資料夾，或把網址拖進來。') : _t('到管理後台為這個資料夾新增項目。')" />
  <Part v-if="x.folders.length" icon="folder" :title="_t('資料夾')"><Cards :nodes="x.folders" /></Part>
  <Part v-if="x.links.length" icon="link" :title="_t('連結')"><Cards :nodes="x.links" /></Part>
</template>
