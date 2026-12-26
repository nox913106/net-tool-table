<script setup>
/* One line for many items alike; a click shows them, finished ones under their theme. */
import { computed } from 'vue';
import { _t, Icon } from '../../tt.js';
import Item from './Item.vue';
import { S, theWeek } from './week.js';

const props = defineProps({ f: Object, sec: String, g: Object });   // f: as weekly.js folds them
const { data, kit } = theWeek();

const id = computed(() => kit.gid(props.g) + '|' + props.f.id);
const on = computed(() => S.folds.has(id.value));
const place = computed(() => {
  const { why, project, card, keys } = props.f, title = data.value.items[keys[0]].project_title;
  return why ? '' : [S.by === 'people' && project && title !== card ? title : '', card].filter(Boolean).join(' › ');
});
/** [[theme or null, keys], …]; what is planned is not told by theme */
const parts = computed(() => {
  const { why, keys } = props.f, theme = k => data.value.items[k].theme;
  return why ? [[null, keys]] : [...new Set(keys.map(theme))].map(t => [t, keys.filter(k => theme(k) === t)]);
});
</script>

<template>
  <button class="wk-row wk-fold" type="button" :aria-expanded="on" @click="on ? S.folds.delete(id) : S.folds.add(id)">
    <span class="wk-t"><b>{{ kit.foldTitle(f) }}</b><small v-if="place">{{ place }}</small></span>
    <span class="wk-c"><span>{{ kit.gist(data, f) }}</span></span>
    <span class="wk-more-btn"><Icon :name="on ? 'chevron-down' : 'chevron-right'" /><span>{{ on ? _t('收合') : _t('展開') }}</span></span>
  </button>
  <div v-if="on" class="wk-folded">
    <template v-for="[t, keys] in parts" :key="t">
      <p v-if="!f.why && (parts.length > 1 || t)" class="wk-theme">{{ t || _t('其他') }}</p>
      <Item v-for="k in keys" :key="k" :of="k" :sec="sec" :g="g" :sub="!f.why" />
    </template>
  </div>
</template>
