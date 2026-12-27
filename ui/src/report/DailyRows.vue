<script setup>
/* The rows of a part of the 日報 (work, people …): each can be changed or taken away, and more added. */
import { nextTick, ref } from 'vue';
import { _t, Icon } from '../tt.js';
import IconBtn from '../parts/IconBtn.vue';
import TextBox from '../parts/TextBox.vue';

const rows = defineModel({ type: Array });
const props = defineProps({ cols: Array, add: String, blank: Object });          // cols: [[key, name, width, type], …]; blank: a new row
const ids = new WeakMap(), box = ref(null), columns = { '--cols': props.cols.map(c => c[2] || '1fr').join(' ') + ' 28px' };
let n = 0;
const idOf = r => { if (!ids.has(r)) ids.set(r, ++n); return ids.get(r); };
const set = (r, key, v) => { r[key] = v; };
async function more() {
  rows.value.push({ ...props.blank });
  await nextTick();
  [...box.value.querySelectorAll('.dr-row')].at(-1).querySelector('input').focus();
}
</script>

<template>
  <div ref="box" class="dr-rows">
    <div class="dr-row dr-head" :style="columns"><span v-for="c in cols" :key="c[0]">{{ c[1] }}</span><span /></div>
    <div v-for="(r, i) in rows" :key="idOf(r)" class="dr-row" :style="columns">
      <template v-for="[key, , , type] in cols" :key="key">
        <span v-if="type === 'check'" class="dr-cbcell"><input type="checkbox" :checked="!!r[key]" :aria-label="key" @change="set(r, key, $event.target.checked)"></span>
        <TextBox v-else class="input-sm" :type="type" :model-value="r[key] ?? ''" @update:model-value="v => set(r, key, v)" />
      </template>
      <IconBtn icon="x" :aria-label="_t('刪除這一列')" @click="rows.splice(i, 1)" />
    </div>
    <button class="kb-link-btn" type="button" @click="more"><Icon name="plus" />{{ add }}</button>
  </div>
</template>
