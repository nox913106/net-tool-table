<script setup>
/* One finished item: what is there and what is missing, and its summary. */
import { inject, ref } from 'vue';
import { _t, api, Icon, toast, utcLocalDay } from '../../tt.js';
import Btn from '../../parts/Btn.vue';
import TextArea from '../../parts/TextArea.vue';

const { c } = defineProps({ c: Object });
const { load } = inject('my');
const text = ref(''), box = ref(null), busy = ref('');                           // busy: what the server was asked for
const post = (what, body) => api(`/api/aipm-my/closures/${c.id}/${what}`, { method: 'POST', body });

async function draft() {
  const was = text.value;
  busy.value = 'draft';
  try {
    const r = await post('draft');
    text.value = text.value === was ? r.text : text.value.trimEnd() + '\n\n' + r.text;       // written meanwhile: kept, the draft below it
  } catch (e) { toast(e.message, true); }
  busy.value = '';
}
async function done(what, body, said) {
  busy.value = what;
  try { await post(what, body); toast(said); await load(); } catch (e) { toast(e.message, true); }
  busy.value = '';
}
function align() {
  if (text.value.trim().length < 4) { toast(_t('請寫一段結案摘要'), true); box.value.$el.focus(); return; }
  done('align', { summary: text.value.trim() }, _t('已完成結案對齊'));
}
function skip() {
  if (text.value.trim() && !confirm(_t('略過後，已經寫的摘要不會保留。確定嗎？'))) return;
  done('skip', undefined, _t('已略過 {0} 項', 1));
}
</script>

<template>
  <div class="my-close">
    <div class="aipm-it-head"><b>{{ c.title }}</b><small class="hint">{{ c.card_title !== c.title ? c.card_title + ' · ' : '' }}{{ _t('完成於 {0}', utcLocalDay(c.closed_at)) }}</small></div>
    <ul class="my-checks"><li v-for="(x, i) in c.checks" :key="i" :class="x.ok ? 'ok' : 'no'"><Icon :name="x.ok ? 'check' : 'x'" />{{ x.text }}</li></ul>
    <TextArea ref="box" v-model="text" rows="4" :placeholder="_t('做了什麼、結果、是否達到完成條件、留下哪些紀錄、遺留事項')" />
    <div class="aipm-row">
      <Btn class="btn-sm" icon="sparkles" :disabled="busy === 'draft'" @click="draft">{{ _t('賈維斯幫我寫') }}</Btn><span class="spacer" />
      <button type="button" class="btn btn-sm" :title="_t('這一項不需要結案摘要')" :disabled="busy === 'skip'" @click="skip">{{ _t('略過') }}</button>
      <Btn class="btn-sm" kind="primary" icon="check" :disabled="busy === 'align'" @click="align">{{ _t('完成對齊') }}</Btn>
    </div>
  </div>
</template>
