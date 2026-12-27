<script setup>
/* A folder or link in the menu, with what is in it. Dropping a link on it and opening a program: the script of the portal listens for these on the whole document
   (data-drop-folder, data-node, data-launch). */
import { computed, inject } from 'vue';
import { Icon, isProgram } from '../tt.js';
import Tile from '../parts/Tile.vue';

const props = defineProps({ n: Object, depth: Number, links: Boolean });       // links: not only the folders
const side = inject('side'), { site } = side, s = site.settings;

const folder = computed(() => site.isFolder(props.n));
const kids = computed(() => (folder.value ? (props.n.children || []).filter(c => props.links || site.isFolder(c)) : []));
const open = computed(() => side.open.has(props.n.id));
const count = computed(() => folder.value && s.sidebar_show_counts !== false && props.n.children?.length);
const icon = computed(() => { const { n } = props; return { icon: n.icon, name: n.name, color: site.colorOf(n), folder: folder.value, size: 24 }; });
const to = computed(() => {
  const { n } = props;
  if (folder.value) return { href: `#/f/${n.id}`, 'data-id': n.id, 'data-drop-folder': n.id };
  const program = isProgram(n.url);
  return { href: program ? '#' : n.url, rel: 'noopener', target: !program && site.newTabFor(n) ? '_blank' : null, 'data-node': n.id, 'data-launch': program ? n.id : null, 'data-drop-folder': site.parent(n)?.id };
});
</script>

<template>
  <div class="tree-node" :class="{ open }">
    <a class="tree-row" :class="{ 'is-link': !folder, active: folder && side.folder === n.id }" v-bind="to" role="treeitem" :title="n.name" :aria-expanded="kids.length ? open : null" :style="{ '--depth': depth }" :data-key="'n' + n.id">
      <span v-if="kids.length" class="tree-caret" @click.prevent.stop="side.fold(n.id)"><Icon name="chevron-right" /></span><span v-else class="tree-caret no-kids" />
      <Tile v-if="s.sidebar_show_icons !== false" v-bind="icon" /><span v-else class="rail-only"><Tile v-bind="icon" /></span>
      <span class="tree-label">{{ n.name }}</span><span v-if="count" class="tree-count">{{ count }}</span>
    </a>
    <div v-if="kids.length" class="tree-children" role="group"><TreeNode v-for="c in kids" :key="c.id" :n="c" :depth="depth + 1" :links="links" /></div>
  </div>
</template>
