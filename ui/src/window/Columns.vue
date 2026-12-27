<script setup>
/* The two columns: the items of the level above the parent (with that item, or the card, on top), and the parent's items with a box to add one.
   The overview of the card has the second one only. */
import { computed } from 'vue';
import { _t } from '../tt.js';
import AddBox from './AddBox.vue';
import CardHead from './CardHead.vue';
import NavRow from './NavRow.vue';
import { useNav } from './nav.js';
import NodeHead from './NodeHead.vue';

const nav = useNav(), { loaded, current, kidsOf } = nav;
const parent = computed(() => nav.parentOf(current.value)), grand = computed(() => nav.parentOf(parent.value));
const of = computed(() => parent.value || current.value);                // what the second column belongs to
const list = computed(() => kidsOf(of.value?.id ?? null));
</script>

<template>
  <div class="kb-nav-pane kb-nav-col1">
    <template v-if="loaded && current">
      <NodeHead v-if="grand" :c="grand" /><CardHead v-else />
      <div class="kb-nav-list" role="list" :aria-label="grand ? nav.nameOf(grand) : _t('主項')"><NavRow v-for="x in kidsOf(grand?.id ?? null)" :key="x.id" :c="x" :on="x.id === of.id" /></div>
    </template>
  </div>
  <div class="kb-nav-pane kb-nav-col2">
    <template v-if="loaded">
      <NodeHead :c="of" :on="!parent" />
      <div class="kb-nav-list" role="list"><NavRow v-for="x in list" :key="x.id" :c="x" :on="x.id === current?.id" /></div>
      <p v-if="!list.length" class="kb-nav-empty">{{ _t('還沒有子任務') }}</p>
      <AddBox v-if="nav.canAdd(of?.id ?? null)" :key="of?.id ?? 'card'" :parent="of?.id ?? null" col />
    </template>
  </div>
</template>
