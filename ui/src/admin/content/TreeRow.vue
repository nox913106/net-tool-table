<script setup>
import { computed } from 'vue';
import { _t, Icon, isProgram } from '../../tt.js';
import { isFolder } from '../site.js';
import Tile from '../../parts/Tile.vue';
import { useTree } from './tree.js';

const props = defineProps({ n: Object, depth: { type: Number, default: 0 } });
const tree = useTree();
const kids = computed(() => props.n.children || []), folder = computed(() => isFolder(props.n)), program = computed(() => isProgram(props.n.url));
const open = computed(() => !!tree.word || tree.opened.has(props.n.id));
const how = computed(() => (tree.drag.mark.at === props.n.id ? 'drop-' + tree.drag.mark.how : ''));
const limited = computed(() => { const v = props.n.visible_to; return v && [...(v.departments || []), ...(v.users || [])].join(_t('、')); });
</script>

<!-- An item of the tree, with what is in it below. -->
<template>
  <div v-if="!tree.found || tree.found.has(n.id)" class="anode">
    <div class="arow" :class="[how, { selected: tree.picked === n.id, inactive: !n.is_active, match: tree.word && tree.hits(n), dragging: tree.drag.moving === n.id }]"
      role="treeitem" draggable="true" tabindex="0" :data-id="n.id" :style="{ '--depth': depth }"
      @click="tree.pick(n.id)" @keydown.enter="tree.pick(n.id)" @dragstart="tree.drag.start($event, n)">
      <span class="agrip"><Icon name="grip" /></span>
      <span class="acaret" :class="{ 'no-kids': !kids.length, open }" @click.stop="tree.toggle(n.id)"><Icon v-if="kids.length" name="chevron-right" /></span>
      <Tile :icon="n.icon" :name="n.name" :color="n.color" :folder="folder" :size="26" />
      <span class="aname">{{ n.name }}</span>
      <span v-if="!n.is_active" class="atag" :title="_t('已停用：前台不會顯示')"><Icon name="eye-off" /></span>
      <span v-if="n.visible_to" class="atag atag-lock" :title="_t('限定可見：{0}', limited)"><Icon name="lock" /></span>
      <span v-if="folder" class="acount">{{ kids.length || '' }}</span>
      <span v-else class="akind" :class="{ 'is-program': program }" :title="program ? _t('本機程式') : ''"><Icon :name="program ? 'play' : 'link'" /></span>
    </div>
    <template v-if="open"><TreeRow v-for="c in kids" :key="c.id" :n="c" :depth="depth + 1" /></template>
  </div>
</template>
