<script setup>
/* An administrator's own AD account, asked for when there is no service account: AD is read with it once. */
import { onMounted, ref } from 'vue';
import { _t } from '../tt.js';
import Btn from './Btn.vue';
import Dialog from './Dialog.vue';

const props = defineProps({ me: String, text: String });      // me: whose account it probably is
const emit = defineEmits(['answer', 'close']);
const who = ref(props.me || ''), password = ref(''), whoBox = ref(null), passwordBox = ref(null);
onMounted(() => (who.value ? passwordBox : whoBox).value.focus());
function answer() {
  if (!who.value.trim()) { whoBox.value.focus(); return; }
  if (!password.value) { passwordBox.value.focus(); return; }
  emit('answer', { username: who.value.trim(), password: password.value });
}
</script>

<template>
  <Dialog :title="_t('用你的 AD 帳號讀取')" @close="emit('close')">
    <p class="hint">{{ text }}</p>
    <label class="field"><span class="field-label">{{ _t('AD 帳號') }}</span>
      <input ref="whoBox" :value="who" @input="who = $event.target.value" class="input" autocomplete="username" :placeholder="_t('AD 帳號')" @keydown.enter="answer"></label>
    <label class="field"><span class="field-label">{{ _t('密碼') }}</span>
      <input ref="passwordBox" :value="password" @input="password = $event.target.value" class="input" type="password" autocomplete="current-password" :placeholder="_t('密碼')" @keydown.enter="answer"></label>
    <template #foot>
      <Btn kind="ghost" @click="emit('close')">{{ _t('取消') }}</Btn>
      <Btn kind="primary" @click="answer">{{ _t('讀取') }}</Btn>
    </template>
  </Dialog>
</template>
