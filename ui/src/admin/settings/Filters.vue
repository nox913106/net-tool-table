<script setup>
import { ref } from 'vue';
import { _t } from '../../tt.js';
import Btn from '../../parts/Btn.vue';
import IconBtn from '../../parts/IconBtn.vue';
import TextBox from '../../parts/TextBox.vue';
import IconPicker from '../parts/IconPicker.vue';
import Tile from '../../parts/Tile.vue';

const list = defineModel({ type: Array });
const picking = ref(null);                        // the place in the list its icon is chosen for; list.length: a new one
const change = (i, now) => { list.value = list.value.map((f, k) => (k === i ? { ...f, ...now } : f)); };
function choose(icon) {
  if (!icon) return;                              // a filter is an icon: without one there is nothing to look for
  if (picking.value < list.value.length) change(picking.value, { icon }); else list.value = [...list.value, { icon, label: '' }];
}
</script>

<!-- The buttons of the quick filter: an icon and what it is called. -->
<template>
  <div class="filters-editor">
    <div v-for="(f, i) in list" :key="i" class="filter-row">
      <Btn class="btn-sm filter-icon-btn" @click="picking = i"><Tile :icon="f.icon" :name="f.label" :size="22" /><span>{{ f.icon || _t('選擇圖示') }}</span></Btn>
      <TextBox :model-value="f.label || ''" :placeholder="_t('顯示名稱')" @update:model-value="label => change(i, { label })" />
      <IconBtn class="danger" icon="trash" :title="_t('移除')" @click="list = list.filter((x, k) => k !== i)" />
    </div>
    <Btn class="btn-sm" icon="plus" @click="picking = list.length">{{ _t('新增篩選') }}</Btn>
    <IconPicker v-if="picking !== null" :icon="list[picking]?.icon || ''" @choose="choose" @close="picking = null" />
  </div>
</template>
