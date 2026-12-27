<script setup>
/* The password of a local administrator's account. */
import { onMounted, reactive, ref } from 'vue';
import { _t, api, toast } from '../tt.js';
import Btn from './Btn.vue';
import Dialog from './Dialog.vue';
import Field from './Field.vue';
import TextBox from './TextBox.vue';

const emit = defineEmits(['close']);
const form = reactive({ current: '', next: '', again: '' }), busy = ref(false), first = ref(null);
onMounted(() => first.value.$el.focus());
async function save() {
  if (form.next !== form.again) return toast(_t('兩次輸入的新密碼不一樣'), true);
  busy.value = true;
  try {
    await api('/api/auth/password', { method: 'POST', body: { current: form.current, new: form.next } });
    toast(_t('密碼已變更'));
    emit('close');
  } catch (e) { toast(e.message, true); busy.value = false; }
}
</script>

<template>
  <Dialog :title="_t('修改本機管理員密碼')" stay refocus @close="emit('close')">
    <Field :label="_t('目前的密碼')"><TextBox ref="first" v-model="form.current" type="password" autocomplete="current-password" /></Field>
    <Field :label="_t('新密碼')"><TextBox v-model="form.next" type="password" autocomplete="new-password" :placeholder="_t('至少 12 個字元')" /></Field>
    <Field :label="_t('再輸入一次')"><TextBox v-model="form.again" type="password" autocomplete="new-password" /></Field>
    <template #foot><Btn kind="ghost" @click="emit('close')">{{ _t('取消') }}</Btn><Btn kind="primary" :disabled="busy" @click="save">{{ _t('變更密碼') }}</Btn></template>
  </Dialog>
</template>
