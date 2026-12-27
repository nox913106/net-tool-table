<script setup>
/* A link, a program or a folder: as a tile, or as a row of a list. Which links were opened, starting a program, and dropping a link on a folder:
   the script of the portal listens for these on the whole document (data-node, data-launch, data-drop-folder). */
import { computed } from 'vue';
import { _t, Icon, isProgram, programPath } from '../../tt.js';
import Tile from '../../parts/Tile.vue';
import { theSite } from './site.js';

const props = defineProps({ n: Object, list: Boolean, path: Boolean });       // path: say where it is
const { site, turn } = theSite();

const x = computed(() => {
  void turn.value;
  const { n } = props, s = site.settings, folder = site.isFolder(n), program = !folder && isProgram(n.url), kids = n.children || [];
  const where = program ? programPath(n.url) : n.url, host = !folder && !program && site.hostOf(n.url), folders = kids.filter(site.isFolder).length, links = kids.length - folders;
  const more = [];                                 // the small line(s) under the name
  if (props.path) more.push(site.pathOf(n).map(p => p.name).join(' › '));
  else if (s.show_link_host !== false) more.push(program ? _t('本機程式 · {0}', where.split(/[\\/]/).pop()) : host);
  if (folder) more.push([folders && _t('{0} 個資料夾', folders), links && _t('{0} 個連結', links)].filter(Boolean).join(' · ') || _t('空資料夾'));
  return {
    folder, program, color: site.colorOf(n), more: more.filter(Boolean), desc: s.show_descriptions !== false && n.description,
    href: folder ? `#/f/${n.id}` : program ? '#' : n.url, target: !folder && !program && site.newTabFor(n) ? '_blank' : null,
    title: folder ? n.name : [n.name, n.description, program ? _t('本機程式：{0}', where) : where].filter(Boolean).join('\n'),
    inside: folder && !props.list ? kids.slice(0, 4).map(c => ({ id: c.id, icon: c.icon, name: c.name, color: site.colorOf(c), folder: site.isFolder(c) })) : [],
    star: !folder && s.enable_favorites !== false && { on: site.isFav(n.id) },
  };
});
</script>

<template>
  <a class="card" :class="[list ? 'card-row' : 'card-tile', x.folder ? 'is-folder' : 'is-link', { 'is-program': x.program }]" :href="x.href" :target="x.target" :rel="x.folder ? null : 'noopener'" :title="x.title"
    :data-drop-folder="x.folder ? n.id : null" :data-node="x.folder ? null : n.id" :data-launch="x.program ? n.id : null" :style="x.color ? { '--card-color': x.color } : null">
    <Tile :icon="n.icon" :name="n.name" :color="x.color" :folder="x.folder" :size="list ? 34 : 46" />
    <div class="card-body">
      <div class="card-title">{{ n.name }}</div>
      <div v-if="x.desc" class="card-desc">{{ x.desc }}</div>
      <div v-for="(line, i) in x.more" :key="i" class="card-meta">{{ line }}</div>
    </div>
    <div v-if="x.inside.length" class="card-preview"><Tile v-for="c in x.inside" :key="c.id" :icon="c.icon" :name="c.name" :color="c.color" :folder="c.folder" :size="22" /></div>
    <button v-if="n.personal" class="card-edit" type="button" :title="_t('編輯')" :aria-label="_t('編輯「{0}」', n.name)" @click.prevent.stop="site.edit({ node: n })"><Icon name="edit" /></button>
    <span class="card-go"><Icon :name="x.folder ? 'chevron-right' : x.program ? 'play' : 'external'" /></span>
    <button v-if="x.star" class="fav-btn" :class="{ on: x.star.on }" type="button" :data-id="n.id" :title="_t('加入 / 移除最愛')" :aria-label="_t('加入或移除最愛')" @click.prevent.stop="site.toggleFav(n.id)"><Icon name="star" /></button>
  </a>
</template>
