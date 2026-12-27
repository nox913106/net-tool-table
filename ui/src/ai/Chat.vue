<script setup>
/* The conversation about one project, and the box to tell 賈維斯 more. */
import { computed, inject, nextTick, onMounted, ref, watch } from 'vue';
import { _t, api, Icon } from '../tt.js';
import Compose from './Compose.vue';
import Md from './Md.vue';
import { asSent, newNote, told } from './note.js';
import { indent, SEVERITY, SOURCE, when } from './words.js';

const props = defineProps({ target: Object });
const { st, busy, run } = inject('jarvis');
const list = ref(null), note = newNote();

/** The newest is at the bottom; a new one, and that 賈維斯 is thinking, are shown. */
const down = () => nextTick(() => { if (list.value) list.value.scrollTop = list.value.scrollHeight; });
onMounted(down);
watch(() => st.value.messages.at(-1)?.id, down);
watch(busy, on => { if (on) down(); });

// ---- what it is about: an item of the project; the project itself when that one is gone
const key = t => `${t.card}:${t.sub || ''}`;
const chosen = ref(props.target ? key(props.target) : '');
const item = computed(() => st.value.targets.find(t => key(t) === chosen.value) || st.value.targets[0]);
const record = ref(true);                                            // also a comment of that item

async function send() {
  const { card, sub, code } = item.value, was = asSent(note);
  const done = await run(async () => {
    const images = [];
    for (const p of was.pics) {
      if (p.up?.card !== card) {                                     // sent before, and 賈維斯 did not answer: not a second time
        const form = new FormData();
        form.append('file', p.file, p.file.name || 'screenshot.png');
        form.append('target', 'comment');
        p.up = { card, id: (await api(`/api/tasks/${card}/images`, { method: 'POST', form })).id };
      }
      images.push(p.up.id);
    }
    return api(`/api/aipm/${st.value.root.id}/chat`, { method: 'POST', body: { text: was.text.trim(), images, card, sub: sub || null, code: code || null, record: record.value } });
  }, was.pics.length ? _t('賈維斯正在看截圖、讀專案…') : _t('賈維斯正在讀專案…'));
  if (done === true) { told(note, was); record.value = true; } else if (done.detail?.recorded) record.value = false;      // it is a comment already: not twice when it is sent again
}
</script>

<template>
  <section class="aipm-chat">
    <div ref="list" class="aipm-msgs">
      <div v-if="!st.messages.length" class="aipm-intro">
        <h3><Icon name="sparkles" />{{ _t('我是賈維斯，這個專案的 AI 專案經理') }}</h3>
        <p>{{ _t('貼上截圖、用一兩句話說發生了什麼（完成了什麼、遇到什麼、下一步），選它屬於哪個項目。我會整理成紀錄、預估接下來的風險、問你需要補的資訊，並建議該補的工作與該留的截圖。') }}</p>
        <p class="hint">{{ _t('你專心做自己的專業，文件與追蹤交給我。我不會自己改任何東西：每一項變更都要專案負責人或看板管理人核准，已完成或取消的項目不會被變更。') }}</p>
      </div>
      <template v-for="m in st.messages" :key="m.id">
        <div v-if="m.role === 'user'" class="aipm-msg me">
          <div class="aipm-bubble">
            <div v-if="m.text" class="aipm-text">{{ m.text }}</div>
            <div v-if="m.images?.length" class="aipm-pics"><a v-for="p in m.images" :key="p.id" class="aipm-pic" :href="`/api/tasks/${p.task}/images/${p.id}`" target="_blank" rel="noopener"><img :src="`/api/tasks/${p.task}/images/${p.id}`" :alt="_t('截圖')" loading="lazy"></a></div>
          </div>
          <small class="hint">{{ m.who || '' }} · {{ when(m.at) }}</small>
        </div>
        <div v-else class="aipm-msg ai">
          <div class="aipm-bubble">
            <p v-if="m.payload?.understanding" class="aipm-und">{{ _t('我的理解：') + m.payload.understanding }}</p>
            <Md :text="m.text" />
            <div v-if="m.payload?.forecast?.length" class="aipm-fc">
              <h4><Icon name="zap" />{{ _t('預估與風險') }}</h4>
              <ul><li v-for="(f, i) in m.payload.forecast" :key="i" :class="'sev-' + f.severity"><b>{{ SEVERITY[f.severity] || '' }}</b><code v-if="f.code">{{ f.code }}</code><span>{{ f.text }}</span></li></ul>
            </div>
          </div>
          <small class="hint">{{ [SOURCE[m.source] || '', when(m.at), m.payload?.model || '', m.payload?.images_seen ? _t('已看過截圖') : ''].filter(Boolean).join(' · ') }}</small>
        </div>
      </template>
      <div class="aipm-thinking" :hidden="!busy"><i><Icon name="sparkles" /></i><span>{{ busy }}</span></div>
    </div>
    <Compose v-if="st.enabled && !st.history" :note="note" :busy="!!busy" :placeholder="_t('發生了什麼？例如：廠商報價已收到，比預算高 8%；測試環境部署失敗（可以直接貼上截圖）')"
             :blind="st.vision ? '' : _t('目前的 AI 服務看不到圖片（或不允許把圖片送到雲端）：截圖會留在留言，賈維斯只依文字判斷。')" @send="send">
      <template #top>
        <div class="aipm-row"><span class="ai-label">{{ _t('關於') }}</span>
          <select class="select aipm-target" :title="_t('這段說明屬於哪個項目')" :value="key(item)" @change="chosen = $event.target.value"><option v-for="t in st.targets" :key="key(t)" :value="key(t)">{{ indent(t.level, `${t.code} ${t.title}`) }}</option></select></div>
      </template>
      <template #extra><label class="aipm-check" :title="_t('文字與截圖會變成這個項目的一則留言，留下紀錄')"><input v-model="record" type="checkbox"><span>{{ _t('同時記錄為留言') }}</span></label></template>
    </Compose>
    <p v-else class="hint aipm-pad">{{ st.history ? _t('歷史區的專案只能查看。') : _t('賈維斯尚未啟用：請系統管理員到後台「AI 接入點」啟用 AI 與賈維斯。') }}</p>
  </section>
</template>
