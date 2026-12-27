<script setup>
/* Where to put a link or a folder: "" the top of the public area, "me:" the top of mine, "<id>" a public folder, "me:<id>" one of mine.
   The folders as they were when the dialog was opened: one that somebody else deletes meanwhile is refused by the server. */
import { _t } from '../../tt.js';

const props = defineProps({ site: Object, open: Boolean, mine: Boolean, skip: Number });        // open: public folders can be chosen; mine: my own; skip: a folder that is not offered (and nothing in it)
const chosen = defineModel({ type: String });
function walk(nodes, prefix, depth = 1) {
  return nodes.filter(n => props.site.isFolder(n) && n.id !== props.skip).flatMap(n => [[prefix + n.id, '\u3000'.repeat(depth) + n.name], ...walk(n.children || [], prefix, depth + 1)]);
}
const both = props.open && props.mine;
const groups = [
  props.open && { name: _t('公用區'), options: [['', both ? _t('公用區（最上層）') : _t('（最上層）')], ...walk(props.site.publicRoots(), '')] },
  props.mine && { name: _t('個人區'), options: [['me:', _t('個人區（最上層）')], ...walk(props.site.personalRoots(), 'me:')] },
].filter(Boolean);
const all = groups.flatMap(g => g.options.map(o => o[0]));
if (!all.includes(chosen.value)) chosen.value = all[0];
</script>

<template>
  <select class="select" :value="chosen" @change="chosen = $event.target.value">
    <template v-for="g in groups" :key="g.name">
      <optgroup v-if="both" :label="g.name"><option v-for="[v, text] in g.options" :key="v" :value="v">{{ text }}</option></optgroup>
      <template v-else><option v-for="[v, text] in g.options" :key="v" :value="v">{{ text }}</option></template>
    </template>
  </select>
</template>
