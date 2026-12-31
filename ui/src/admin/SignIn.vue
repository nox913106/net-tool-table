<script setup>
/* 登入安全: how long somebody stays signed in, and when wrong passwords lock an account. */
import { reactive, watch } from 'vue';
import { _t, api, toast } from '../tt.js';
import { follow } from '../draft.js';
import Btn from '../parts/Btn.vue';
import Field from '../parts/Field.vue';
import TextBox from '../parts/TextBox.vue';
import SysCard from './parts/SysCard.vue';

const props = defineProps({ now: Object });
const KEYS = ['session_hours', 'session_max_days', 'lock_attempts', 'lock_minutes', 'ip_attempts'];
const shown = s => Object.fromEntries(KEYS.map(k => [k, s[k]]));
const f = reactive(shown(props.now)), draft = follow(f, shown(props.now));
watch(() => props.now, s => draft.take(shown(s)));
async function save() {
  const sent = { ...f };
  try {
    draft.saved(sent, shown(await api('/api/system/security', { method: 'PUT', body: Object.fromEntries(KEYS.map(k => [k, Number(sent[k])])) })));
    toast(_t('已儲存'));
  } catch (e) { toast(e.message, true); }
}
</script>

<template>
  <SysCard icon="lock" :title="_t('登入安全')" :intro="_t('工作階段與密碼錯誤鎖定。本機管理員的密碼請從右上角帳號選單修改。')">
    <div class="sys-form">
      <Field :label="_t('閒置多久自動登出（小時）')"><TextBox v-model="f.session_hours" type="number" min="0.25" step="0.25" /></Field>
      <Field :label="_t('最長登入天數')"><TextBox v-model="f.session_max_days" type="number" min="0.1" step="0.5" /></Field>
      <Field :label="_t('同一帳號連續錯幾次就鎖定')"><TextBox v-model="f.lock_attempts" type="number" min="3" /></Field>
      <Field :label="_t('鎖定 / 計算時間（分鐘）')"><TextBox v-model="f.lock_minutes" type="number" min="1" /></Field>
      <Field :label="_t('同一來源 IP 最多錯幾次')"><TextBox v-model="f.ip_attempts" type="number" min="5" /></Field>
    </div>
    <div class="sys-actions"><Btn kind="primary" icon="check" @click="save">{{ _t('儲存') }}</Btn></div>
  </SysCard>
</template>
