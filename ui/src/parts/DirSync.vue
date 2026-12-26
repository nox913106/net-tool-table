<script setup>
/* 「立即從 AD 更新」 and when that last ran. AD / Entra is only read, never written.
   `read`: the accounts have been read again, and may have changed. */
import { computed, nextTick, ref, watch } from 'vue';
import { _t, api, toast } from '../tt.js';
import Btn from './Btn.vue';
import Dialog from './Dialog.vue';

const props = defineProps({ info: Object });
const emit = defineEmits(['read']);
const last = ref(null), busy = ref(''), ask = ref(false), who = ref(''), password = ref('');
const whoBox = ref(null), passwordBox = ref(null);
watch(() => props.info.last, l => { last.value = l; }, { immediate: true });

const usable = computed(() => props.info.available || props.info.with_password);
const every = computed(() => {
  const m = props.info.every_minutes;
  return !m ? _t('自動更新已關閉（可在「AD 驗證」設定間隔）') : m < 60 ? _t('每 {0} 分鐘自動從 AD 更新', m) : m < 1440 ? _t('每 {0} 小時自動從 AD 更新', m / 60) : _t('每天自動從 AD 更新');
});
const text = computed(() => {
  const l = last.value;
  if (busy.value === 'opening') return _t('正在從 AD 讀取最新資料…');
  if (!props.info.available) {
    return props.info.with_password
      ? _t('沒有設定 AD 服務帳號，所以不會自動更新：按左邊按鈕輸入你的 AD 帳號密碼，用你的權限讀取一次（密碼不保存）。') + (l ? _t('上次 {0}：檢查 {1} 人，變動 {2} 人', l.at, l.checked, l.changed) : '')
      : _t('沒有設定 AD 服務帳號：姓名、部門與上級只在本人登入時更新。');
  }
  return every.value + (l ? _t('；上次 {0}：檢查 {1} 人，變動 {2} 人', l.at, l.checked, l.changed) + (l.missing ? _t('，AD 找不到 {0} 人', l.missing) : '') + (l.error ? _t('（{0}）', l.error) : '') : _t('（還沒執行過）'));
});
const said = r => _t('已從 AD 更新：檢查 {0} 人，變動 {1} 人', r.checked, r.changed);

async function run(body) {
  busy.value = 'now';
  try {
    const r = await api('/api/users/refresh', { method: 'POST', body });
    last.value = r;
    toast(r.error || said(r), !!r.error);
    emit('read');
  } catch (e) { toast(e.message, true); }        // said even when another page is open by now, as it was asked for here
  busy.value = '';
}
async function start() {
  if (props.info.available) { run(); return; }
  who.value = props.info.me || '';
  password.value = '';
  ask.value = true;
  await nextTick();
  (who.value ? passwordBox : whoBox).value.focus();
}
function answer() {
  if (!who.value.trim()) { whoBox.value.focus(); return; }
  if (!password.value) { passwordBox.value.focus(); return; }
  ask.value = false;
  run({ username: who.value.trim(), password: password.value });
  password.value = '';
}

// opening the page: AD is read first when the last time is longer ago than a few minutes (service account only)
if (props.info.available && (props.info.age == null || props.info.age > (props.info.open_minutes || 15) * 60)) {
  busy.value = 'opening';
  api('/api/users/refresh-if-stale', { method: 'POST' }).then(r => {
    if (!r || r.skipped) return;
    last.value = r;
    if (r.changed) { toast(said(r)); emit('read'); }
  }).catch(() => {}).finally(() => { busy.value = ''; });
}
</script>

<template>
  <div class="dirsync-bar">
    <Btn class="btn-sm" icon="refresh" :disabled="!usable || !!busy" @click="start"
      :title="usable ? _t('重新讀取所有 AD／Entra 帳號的姓名、信箱、部門與上級（只讀取，不寫回 AD）') : _t('需要先在「AD 驗證」設定服務帳號（或 Microsoft Entra 目錄查詢）')">
      {{ busy === 'now' ? _t('更新中…') : _t('立即從 AD 更新') }}</Btn>
    <span class="hint" :title="(last?.details || []).join('\n')">{{ text }}</span>
    <Dialog v-if="ask" :title="_t('用你的 AD 帳號讀取')" @close="ask = false">
      <p class="hint">{{ _t('沒有設定 AD 服務帳號：用你的 AD 帳號密碼查詢所有帳號一次（一般 AD 帳號就能讀取）。密碼只用這一次，不保存、不記錄；要自動定期更新，請在「AD 驗證」設定唯讀服務帳號。') }}</p>
      <label class="field"><span class="field-label">{{ _t('AD 帳號') }}</span>
        <input ref="whoBox" :value="who" @input="who = $event.target.value" class="input" autocomplete="username" :placeholder="_t('AD 帳號')" @keydown.enter="answer"></label>
      <label class="field"><span class="field-label">{{ _t('密碼') }}</span>
        <input ref="passwordBox" :value="password" @input="password = $event.target.value" class="input" type="password" autocomplete="current-password" :placeholder="_t('密碼')" @keydown.enter="answer"></label>
      <template #foot>
        <Btn kind="ghost" @click="ask = false">{{ _t('取消') }}</Btn>
        <Btn kind="primary" @click="answer">{{ _t('讀取') }}</Btn>
      </template>
    </Dialog>
  </div>
</template>
