<script setup>
/* One line for many items alike; a click shows them, those of one card under their theme. */
import { computed } from 'vue';
import { _t, Icon } from '../../tt.js';
import Item from './Item.vue';
import { S, theWeek } from './week.js';

const props = defineProps({ f: Object, sec: String, g: Object });   // f: as weekly.js folds them
const { data, kit } = theWeek();

const id = computed(() => kit.gid(props.g) + '|' + props.f.id);
const on = computed(() => S.folds.has(id.value));
const place = computed(() => kit.foldPlace(data.value, props.f, S.by === 'people'));
const parts = computed(() => kit.foldParts(data.value, props.f));
</script>

<template>
  <button class="wk-row wk-fold" type="button" :aria-expanded="on" @click="on ? S.folds.delete(id) : S.folds.add(id)">
    <span class="wk-t"><b>{{ kit.foldTitle(f) }}</b><small v-if="place">{{ place }}</small></span>
    <span class="wk-c"><span>{{ kit.gist(data, f) }}</span></span>
    <span class="wk-more-btn"><Icon :name="on ? 'chevron-down' : 'chevron-right'" /><span>{{ on ? _t('收合') : _t('展開') }}</span></span>
  </button>
  <div v-if="on" class="wk-folded">
    <template v-for="[t, keys] in parts" :key="t">
      <p v-if="t" class="wk-theme">{{ t }}</p>
      <Item v-for="k in keys" :key="k" :of="k" :sec="sec" :g="g" :sub="t !== null" />
    </template>
  </div>
</template>
