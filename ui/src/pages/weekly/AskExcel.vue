<script setup>
/* The Excel file: of the one shown, or of all. */
import { onMounted, ref } from 'vue';
import { _t } from '../../tt.js';
import Btn from '../../parts/Btn.vue';
import Dialog from '../../parts/Dialog.vue';
import { theWeek } from './week.js';

const props = defineProps({ d: Object, g: Object, by: String });    // as they were when it was opened
const emit = defineEmits(['close']);
const { kit } = theWeek();

const one = ref(null);
onMounted(() => one.value.$el.focus({ preventScroll: true }));
function get(all) {
  emit('close');
  kit.excel(props.d, all ? null : props.g, all, props.by);
}
</script>

<template>
  <Dialog :title="_t('下載 Excel')" icon="download" box="wk-modal" card="wk-ask" refocus @close="emit('close')">
    <p class="wk-p">{{ _t('第一頁是這一週的異動、新建、下週預計、規劃中與暫緩，第二頁是同樣項目的工作報告。') }}</p>
    <template #foot>
      <Btn kind="ghost" @click="emit('close')">{{ _t('取消') }}</Btn>
      <Btn icon="download" @click="get(true)">{{ by === 'people' ? _t('全部 {0} 人', d.people.length) : _t('全部 {0} 個專案', d.projects.length) }}</Btn>
      <Btn ref="one" kind="primary" icon="download" @click="get(false)">{{ _t('只有{0}', g.name) }}</Btn>
    </template>
  </Dialog>
</template>
