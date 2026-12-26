<script setup>
import { onMounted, ref } from 'vue';
import { _t, api, toast } from '../tt.js';
import Btn from '../parts/Btn.vue';
import Dialog from '../parts/Dialog.vue';
import Field from '../parts/Field.vue';
import TextBox from '../parts/TextBox.vue';

const props = defineProps({ name: String, site: Object });
const emit = defineEmits(['close']);
const text = ref(props.name), box = ref(null), busy = ref(false);
onMounted(() => box.value.$el.focus());

async function save() {
  const to = text.value.trim();
  if (!to || to === props.name) { emit('close'); return; }
  busy.value = true;
  try {
    await api(`/api/icons/${encodeURIComponent(props.name)}?new_name=${encodeURIComponent(to)}`, { method: 'PUT' });
    emit('close');
    await Promise.all([props.site.readIcons(), props.site.read()]);
    toast(_t('已重新命名'));
  } catch (e) { toast(e.message, true); }
  finally { busy.value = false; }
}
</script>

<template>
  <Dialog :title="_t('重新命名圖示')" cross @close="emit('close')">
    <Field :label="_t('新檔名（含副檔名）')" :hint="_t('使用這個圖示的項目會自動更新')"><TextBox ref="box" v-model="text" /></Field>
    <template #foot><Btn kind="ghost" @click="emit('close')">{{ _t('取消') }}</Btn><Btn kind="primary" :disabled="busy" @click="save">{{ _t('重新命名') }}</Btn></template>
  </Dialog>
</template>
