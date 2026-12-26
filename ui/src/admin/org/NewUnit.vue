<script setup>
import { onMounted, ref } from 'vue';
import { _t } from '../../tt.js';
import Btn from '../../parts/Btn.vue';
import Dialog from '../../parts/Dialog.vue';
import TextBox from '../../parts/TextBox.vue';
import { useChart } from './chart.js';

const props = defineProps({ under: Number });     // the department it goes into; null: at the top
const emit = defineEmits(['close']);
const chart = useChart();
const name = ref(''), box = ref(null), busy = ref(false);
onMounted(() => box.value.$el.focus());
async function add() {
  if (busy.value) return;
  if (!name.value.trim()) { box.value.$el.focus(); return; }
  busy.value = true;
  const got = await chart.addUnit(name.value.trim(), props.under);
  busy.value = false;
  if (!got) return;                               // refused: it stays open, to be corrected
  if (props.under) chart.open(props.under);
  chart.picked = { kind: 'unit', id: got.created };
  emit('close');
}
</script>

<template>
  <Dialog :title="under ? _t('在「{0}」底下新增部門', chart.unit(under)?.name) : _t('新增最上層部門')" @close="emit('close')">
    <TextBox ref="box" v-model="name" maxlength="60" :placeholder="_t('部門名稱')" @keydown.enter="$event.isComposing || add()" />
    <template #foot><Btn kind="primary" @click="add">{{ _t('新增') }}</Btn></template>
  </Dialog>
</template>
