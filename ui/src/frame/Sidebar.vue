<script setup>
/* The menu at the left: the pages, the folders (public ones, and one's own), the quick filters. What it shows comes from portal.js (sideProps), again whenever something has changed;
   folding it, and opening it on a phone, are classes of the whole page, set there as well. */
import { computed, nextTick, provide, ref, watch } from 'vue';
import { _t, Icon } from '../tt.js';
import keepFocus from '../focus.js';
import Tile from '../parts/Tile.vue';
import TreeNode from './TreeNode.vue';

const props = defineProps({
  items: Array,                                    // { href, icon, label, count, badge, alert: { n, title } }: badge names the red number
  at: String,                                      // the one of them that is open
  hash: String,                                    // the address
  folders: Array, mine: Array,                     // mine: null when one cannot have any
  open: Object,                                    // Set of the ids that are unfolded
  folder: Number,                                  // the one that is open
  filters: Array,
  site: Object,                                    // linkKit in portal.js
  fold: Function, add: Function,
});
const s = props.site.settings;
provide('side', props);
const shown = computed(() => (s.sidebar_show_links ? props.folders : props.folders.filter(props.site.isFolder)));

const box = ref(null);
keepFocus(box);
/** The open folder comes into view; not when others change something. */
watch(() => props.folder, async () => { await nextTick(); box.value.querySelector('.tree-row.active')?.scrollIntoView({ block: 'nearest' }); }, { immediate: true });
</script>

<template>
  <div ref="box" class="vue-page">
    <nav id="nav-main" class="nav">
      <a v-for="it in items" :key="it.href" class="nav-item" :class="{ active: it.href === at }" :href="it.href" :title="it.label" :data-route="it.href" :data-key="it.href">
        <span class="nav-icon"><Icon :name="it.icon" /></span><span class="nav-label">{{ it.label }}</span>
        <span v-if="it.count" class="badge">{{ it.count }}</span>
        <span v-if="it.badge" class="badge badge-alert" v-bind="{ [`data-${it.badge}-badge`]: '' }" :title="it.alert?.title" :hidden="!it.alert?.n">{{ it.alert?.n }}</span>
      </a>
    </nav>
    <section id="tree-section" class="nav-section" :hidden="!shown.length">
      <div id="tree-title" class="nav-title">{{ mine ? _t('公用區') : _t('分類') }}</div>
      <div id="tree" class="tree" role="tree"><TreeNode v-for="n in shown" :key="n.id" :n="n" :depth="0" :links="!!s.sidebar_show_links" /></div>
    </section>
    <section v-if="mine" id="personal-section" class="nav-section">
      <div class="nav-title nav-title-row"><span>{{ _t('個人區') }}</span><button id="personal-add" class="nav-add" type="button" :title="_t('新增個人連結或資料夾')" @click="add"><Icon name="plus" /></button></div>
      <div id="tree-personal" class="tree" role="tree"><TreeNode v-for="n in mine" :key="n.id" :n="n" :depth="0" links /><p v-if="!mine.length" class="nav-empty">{{ _t('只有你看得到的連結，按 ＋ 新增') }}</p></div>
    </section>
    <section id="filters-section" class="nav-section" :hidden="!filters.length">
      <div id="filters-title" class="nav-title">{{ s.quick_filters_title ? _t(s.quick_filters_title) : _t('快速篩選') }}</div>
      <div id="filters" class="filter-list">
        <a v-for="f in filters" :key="f.icon" class="chip filter-chip" :class="{ active: hash === `#/icon/${encodeURIComponent(f.icon)}` }" :href="`#/icon/${encodeURIComponent(f.icon)}`" :data-icon="f.icon" :data-key="'icon' + f.icon"><Tile :icon="f.icon" :name="f.label" :size="18" />{{ f.label }}</a>
      </div>
    </section>
  </div>
</template>
