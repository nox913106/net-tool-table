<script setup>
/* 賈維斯, the AI project manager of one card or project (app/aipm.py): left the conversation, right what is waiting. 賈維斯 changes nothing by itself: a suggested change is
   made when the project's lead or a board administrator presses 核准採用. Opened by TTAIPM.open (aipm.js), over whatever is on screen. */
import { onBeforeUnmount, onMounted, provide, ref, shallowRef } from 'vue';
import { _t, api, Icon, popupOpen, toast, topModal } from '../tt.js';
import Btn from '../parts/Btn.vue';
import IconBtn from '../parts/IconBtn.vue';
import Chat from './Chat.vue';
import Waiting from './Waiting.vue';
import { when } from './words.js';

const props = defineProps({ cardId: Number, target: Object, closed: Function, end: Function });      // target: { card, sub }, what the note is about; closed(changed): once it is
const wrap = ref(null), st = shallowRef(null), error = ref(''), busy = ref(''), tab = ref('chat');
let changed = false, gone = false;

function close() {
  if (gone) return;
  gone = true;
  props.end();
  props.closed(changed);
}
function key(e) {
  if (e.key !== 'Escape' || e.isComposing || e.keyCode === 229 || topModal() !== wrap.value || popupOpen(e.key)) return;
  e.stopImmediatePropagation();
  close();
}
onMounted(async () => {
  document.addEventListener('keydown', key, true);
  wrap.value.shut = close;                          // another card's is opened: aipm.js closes this one
  try { st.value = await api(`/api/aipm/${props.cardId}`); } catch (e) { error.value = e.message; }
});
onBeforeUnmount(() => { gone = true; document.removeEventListener('keydown', key, true); });

/** Ask the server for something that ends in a new state of the project. One at a time: meanwhile no button can be pressed. → whether it was done */
async function run(call, wait = _t('賈維斯正在思考…')) {
  busy.value = wait;
  try {
    const r = await call();
    if (gone) { props.closed(true); return true; }          // closed meanwhile: the pages still have to show what was changed
    changed = true;
    st.value = r;
    if (r.warning) toast(r.warning, true);
    return true;
  } catch (e) {
    toast(e.message, true);
    return e;
  } finally { busy.value = ''; }
}
const item = (i, what) => run(() => api(`/api/aipm/items/${i.id}/${what}`, { method: 'POST' }));
const review = () => run(() => api(`/api/aipm/${st.value.root.id}/review`, { method: 'POST' }), _t('賈維斯正在檢視整個專案…'));
provide('jarvis', { st, busy, run, item });
const waiting = () => st.value.items.filter(i => i.status === 'pending').length;
</script>

<template>
  <div ref="wrap" class="modal aipm-wrap" @mousedown.self="close">
    <div class="aipm" role="dialog" aria-modal="true" :aria-label="_t('賈維斯')" :data-tab="tab">
      <div v-if="!st && !error" class="aipm-wait"><Icon name="sparkles" />{{ _t('賈維斯正在讀取專案…') }}</div>
      <template v-else>
        <div class="aipm-head">
          <div class="aipm-title">
            <span class="aipm-logo"><Icon name="sparkles" /></span>
            <div>
              <h2><b>{{ _t('賈維斯') }}</b><span v-if="st"> · {{ st.root.title }}</span></h2>
              <div v-if="st" class="aipm-sub">
                <span>{{ st.root.kind === 'project' ? _t('專案') : _t('卡片') }}</span>
                <span>{{ st.can_approve ? _t('你可以核准賈維斯的變更') : _t('變更由 {0} 核准', st.approvers.join(_t('、')) || _t('專案負責人或看板管理人')) }}</span>
                <span>{{ st.vision ? _t('可以看截圖') : _t('看不到截圖（只依文字）') }}</span>
                <span>{{ _t('每日巡檢 {0}', st.patrol) }}</span>
                <span v-if="st.run?.last_at">{{ _t('上次檢視 {0}', when(st.run.last_at)) }}</span>
                <span v-if="st.run?.last_error" class="aipm-bad">{{ _t('上次背景檢視失敗：{0}', st.run.last_error) }}</span>
              </div>
            </div>
          </div>
          <span class="spacer" />
          <Btn v-if="st?.enabled && !st.history" class="btn-sm" icon="sparkles" :disabled="!!busy" @click="review">{{ _t('請賈維斯檢視') }}</Btn>
          <IconBtn icon="x" :aria-label="_t('關閉視窗')" @click="close" />
        </div>
        <p v-if="error" class="ai-err aipm-pad">{{ error }}</p>
        <template v-else>
          <div class="aipm-tabs segmented" role="group">
            <button type="button" :aria-pressed="tab === 'chat'" @click="tab = 'chat'">{{ _t('對話') }}</button>
            <button type="button" :aria-pressed="tab === 'board'" @click="tab = 'board'">{{ _t('待處理') + (waiting() ? ` ${waiting()}` : '') }}</button>
          </div>
          <div class="aipm-body"><Chat :target="target" /><Waiting /></div>
        </template>
      </template>
    </div>
  </div>
</template>
