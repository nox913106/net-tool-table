<script setup>
/* 「AI 建議」 for one card or item: what to do, in which steps, and which screenshots to keep. */
import { onBeforeUnmount, onMounted, ref, shallowRef } from 'vue';
import { _t, api, toast } from '../tt.js';
import Dialog from '../parts/Dialog.vue';
import Convo from './Convo.vue';

const { card, sub, onUse, end } = defineProps({ card: Number, sub: { type: Number, default: null }, title: { type: String, default: '' }, onUse: Function, end: Function });     // onUse(text): where 「加到說明」 puts it
const got = shallowRef(null), error = ref('');
let gone = false;
onBeforeUnmount(() => { gone = true; });
onMounted(async () => { try { got.value = (await api('/api/ai/task-suggest', { method: 'POST', body: { card_id: card, comment_id: sub } })).result; } catch (e) { error.value = e.message; } });
const use = onUse && (text => { onUse(text); toast(_t('已加到說明，記得儲存')); end(); });
async function hand(text) {
  await api(`/api/aipm/${card}/chat`, { method: 'POST', body: { text, card, sub, record: false } });
  if (gone) return;
  end();
  window.TTAIPM.open(card, { target: { card, sub } });
}
</script>

<template>
  <Dialog :title="_t('AI 建議：{0}', title)" icon="sparkles" card="ai-modal" wide cross @close="end">
    <p v-if="error" class="ai-err">{{ error }}</p>
    <p v-else-if="!got" class="hint">{{ _t('AI 正在整理建議內容、任務執行流程與紀錄所需截圖…') }}</p>
    <div v-else><Convo :first="got" :about="{ kind: 'task', task: { card_id: card, comment_id: sub } }" :use="use" :hand="hand" /><p class="hint">{{ _t('AI 的建議僅供參考，請確認後再採用。') }}</p></div>
  </Dialog>
</template>
