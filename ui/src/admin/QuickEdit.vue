<script setup>
import { onMounted, reactive, ref } from 'vue';
import { _t, api, toast } from '../tt.js';
import Btn from '../parts/Btn.vue';
import Dialog from '../parts/Dialog.vue';
import Field from '../parts/Field.vue';
import Switch from '../parts/Switch.vue';
import TextBox from '../parts/TextBox.vue';

const props = defineProps({ link: Object, given: Object, word: String, names: Array, onSaved: Function });       // given: { url, title } that was dropped; word: what a group is called here
const emit = defineEmits(['close']);
const l = props.link, form = reactive({ name: l?.name || props.given?.title || '', url: l?.url || props.given?.url || '', region: l?.region || '', sort: String(l?.sort_order ?? 0), active: l ? !!l.is_active : true });
const box = ref(null), busy = ref(false);
onMounted(() => box.value.$el.focus());

async function save() {
  const name = form.name.trim(), url = form.url.trim();
  if (!name || !url) { toast(_t('請填寫名稱與網址'), true); return; }
  busy.value = true;
  try {
    await api(l ? `/api/auth-links/${l.id}` : '/api/auth-links', { method: l ? 'PUT' : 'POST', body: { region: form.region.trim(), name, url, sort_order: parseInt(form.sort, 10) || 0, is_active: form.active } });
    emit('close');
    toast(_t('已儲存'));
    props.onSaved();                               // also when this was closed meanwhile
  } catch (e) { toast(e.message, true); }
  finally { busy.value = false; }
}
</script>

<template>
  <Dialog :title="l ? _t('編輯快速連結') : _t('新增快速連結')" cross @close="emit('close')">
    <div class="stack">
      <datalist id="ql-groups"><option v-for="n in names" :key="n" :value="n" /></datalist>
      <Field :label="_t('名稱')"><TextBox ref="box" v-model="form.name" /></Field>
      <Field :label="_t('網址')"><TextBox v-model="form.url" type="url" placeholder="https://" /></Field>
      <div class="form-row">
        <Field :label="word"><TextBox v-model="form.region" list="ql-groups" :placeholder="_t('選填')" /></Field>
        <Field :label="_t('排序')" :hint="_t('數字小的在前')"><TextBox v-model="form.sort" type="number" /></Field>
      </div>
      <Switch :on="form.active" @set="v => { form.active = v; }"><span>{{ _t('在首頁顯示') }}</span></Switch>
    </div>
    <template #foot><Btn kind="ghost" @click="emit('close')">{{ _t('取消') }}</Btn><Btn kind="primary" :disabled="busy" @click="save">{{ _t('儲存') }}</Btn></template>
  </Dialog>
</template>
