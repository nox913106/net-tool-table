<script setup>
/* One video of 後台「教學影片」: what is typed in it stays its own while files are uploaded or the list is read again. */
import { ref } from 'vue';
import { _t } from '../tt.js';
import IconBtn from '../parts/IconBtn.vue';
import SaveBox from '../parts/SaveBox.vue';

const props = defineProps({ it: Object, n: Number, count: Number, put: Function, move: Function });
defineEmits(['remove']);

const no = ref(null), who = ref(null);            // chosen and not stored yet
async function order() {
  const to = Math.min(props.count, Math.max(1, Math.round(Number(no.value)) || props.n + 1)) - 1;
  if (to !== props.n) await props.move(props.n, to);
  no.value = null;
}
async function audience(e) {
  who.value = e.target.value;
  await props.put(props.it, { audience: who.value });
  who.value = null;
}
const mb = n => (n / 1048576).toFixed(1);
const length = s => (s == null ? '' : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')} · `);
const WHO = [['all', _t('所有人')], ['admin', _t('只有系統管理員')], ['server', _t('所有人（單機版除外）')]];
</script>

<template>
  <div class="tut-a-row">
    <input class="input input-sm tut-a-no" type="number" min="1" :max="count" :value="no ?? n + 1" :aria-label="_t('順序')" @input="no = $event.target.value" @change="order">
    <div class="tut-a-text">
      <SaveBox :value="it.title" :save="title => put(it, { title })" maxlength="200" :aria-label="_t('標題')" :placeholder="_t('標題')" />
      <SaveBox :value="it.desc" :save="desc => put(it, { desc })" maxlength="1000" :aria-label="_t('說明（可不填）')" :placeholder="_t('說明（可不填）')" />
      <span class="hint">{{ `${length(it.seconds)}${mb(it.size)} MB · ${it.vtt ? _t('有字幕檔') : _t('沒有字幕檔')} · ${it.updated || ''}` }}</span>
      <span v-if="it.missing" class="tut-a-miss">{{ _t('檔案不見了，請重新上傳') }}</span>
    </div>
    <select class="input input-sm" :aria-label="_t('誰看得到')" :value="who ?? it.audience" @change="audience"><option v-for="[v, t] in WHO" :key="v" :value="v">{{ t }}</option></select>
    <div class="tut-a-btns">
      <IconBtn icon="play" :title="_t('觀看')" :href="'/#/tutorials/' + it.id" target="_blank" :aria-label="_t('觀看')" />
      <IconBtn icon="trash" class="danger" :title="_t('刪除')" :aria-label="_t('刪除')" @click="$emit('remove')" />
    </div>
  </div>
</template>
