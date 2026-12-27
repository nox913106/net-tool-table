<script setup>
/* An answer one goes on working with: ask further, or add what the AI did not know (the server builds the same request again from what one may see now, plus what was
   said), and hand it to 賈維斯, which makes changes of it that wait for the approval of the project's lead. */
import { nextTick, reactive, ref } from 'vue';
import { _t, api, Icon, toast } from '../tt.js';
import Btn from '../parts/Btn.vue';
import TextArea from '../parts/TextArea.vue';
import Answer from './Answer.vue';
import { textOf } from './answer.js';

const props = defineProps({ first: Object, about: Object, use: Function, hand: Function });     // about: what the server builds the request from; hand(text): to 賈維斯
const turns = reactive([{ q: '', r: props.first, cur: 0, error: '' }]);
const text = ref(''), box = ref(null), busy = ref(false), handing = ref(false), jarvis = !!window.TTAIPM;
const said = () => turns.filter(t => t.r).map(t => ({ q: t.q, a: textOf(t.r, t.cur) }));

async function ask() {
  const q = text.value.trim();
  if (!q || busy.value) return;
  const history = said();
  turns.push({ q, r: null, cur: 0, error: '' });
  const turn = turns.at(-1);
  busy.value = true;
  try {
    turn.r = (await api('/api/ai/followup', { method: 'POST', body: { ...props.about, history, question: q } })).result;
    text.value = '';
  } catch (e) { turn.error = e.message; }
  busy.value = false;
  await nextTick();
  box.value?.$el.focus();
}
async function pass() {
  const all = TTAI.forJarvis(said());
  if (!all) return;
  handing.value = true;
  try { await props.hand(all); } catch (e) { toast(e.message, true); }
  handing.value = false;
}
</script>

<template>
  <div class="ai-convo">
    <div class="ai-thread">
      <template v-for="(t, i) in turns" :key="i">
        <div v-if="t.q" class="ai-q"><b>{{ _t('你') }}</b><span>{{ t.q }}</span></div>
        <Answer v-if="t.r" v-model:cur="t.cur" :r="t.r" :use="use" />
        <p v-else-if="t.error" class="ai-err">{{ t.error }}</p>
        <div v-else class="ai-wait"><Icon name="sparkles" />{{ _t('AI 正在回覆…') }}</div>
      </template>
    </div>
    <div class="ai-follow">
      <TextArea ref="box" v-model="text" class="ai-follow-input" rows="2" :disabled="busy" :placeholder="_t('追問或補充，例如：「第 2 點已經做完了」、「供應商延到 12/20，請重排」、「這一步誰來做比較好？」（Ctrl+Enter 送出）')" @keydown.enter.ctrl.prevent="ask" @keydown.enter.meta.prevent="ask" />
      <div class="ai-follow-btns">
        <Btn v-if="jarvis" class="btn-sm" icon="sparkles" :disabled="handing" :title="_t('賈維斯依這段對話提出具體的變更（等負責人核准）與追問，不會自己改任何東西')" @click="pass">{{ _t('交給賈維斯變成專案行動') }}</Btn>
        <span class="spacer" /><Btn class="btn-sm" kind="primary" icon="send" :disabled="busy" @click="ask">{{ _t('追問／補充') }}</Btn>
      </div>
    </div>
  </div>
</template>
