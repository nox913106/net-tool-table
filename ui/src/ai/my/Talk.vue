<script setup>
/* The conversation with my 賈維斯. */
import { inject, nextTick, onMounted, ref, watch } from 'vue';
import { _t, api, Icon, lang, toast } from '../../tt.js';
import Btn from '../../parts/Btn.vue';
import Compose from '../Compose.vue';
import Md from '../Md.vue';
import { asSent, note, told } from './note.js';
import { when } from '../words.js';
import Records from './Records.vue';
import Sent from './Sent.vue';

const { my, load } = inject('my');
const list = ref(null), busy = ref(false);
const KIND = { daily: _t('每日對齊'), meeting: _t('會議紀錄'), closure: _t('結案對齊') };
const down = () => nextTick(() => { if (list.value) list.value.scrollTop = list.value.scrollHeight; });      // the newest is at the bottom
onMounted(down);
watch(() => my.value.messages.at(-1)?.id, down);

async function send() {
  const was = asSent(note), form = new FormData();
  form.append('text', was.text.trim());
  was.pics.forEach(p => form.append('files', p.file, p.file.name || 'screenshot.png'));
  busy.value = true;
  down();
  try {
    await api('/api/aipm-my/chat', { method: 'POST', form });
    told(note, was);
    await load();
  } catch (e) { toast(e.message, true); }
  busy.value = false;
}
</script>

<template>
  <section class="my-chat">
    <div ref="list" class="aipm-msgs my-msgs">
      <div v-if="!my.messages.length" class="aipm-intro">
        <h3><Icon name="sparkles" />{{ lang === 'en' && my.name === _t('本機') ? _t('嗨，我是你的賈維斯') : _t('{0}，我是你的賈維斯', my.name) }}</h3>
        <p>{{ _t('有什麼事直接跟我說：做了什麼、遇到什麼、下一步、需要誰幫忙，可以貼截圖。一段話裡有好幾件事也沒關係，我會分別記到對的項目，你按一下確認就好。') }}</p>
        <p>{{ _t('也可以問我：「上週跟廠商開會決定了什麼？」「這台交換器之前出過什麼問題？」我會從會議紀錄、留言與你說過的話裡找，並附上來源。') }}</p>
        <p class="hint">{{ _t('每天巡檢時間我會跟你對齊一次今天的工作。我建議的變更（日期、負責人、新增工作…）要專案負責人或看板管理人核准才會生效。') }}</p>
      </div>
      <template v-for="m in my.messages" :key="m.id">
        <div v-if="m.role === 'user'" class="aipm-msg me">
          <div class="aipm-bubble"><div v-if="m.text" class="aipm-text">{{ m.text }}</div><small v-if="m.uploads.length" class="hint">{{ _t('附 {0} 張截圖', m.uploads.length) }}</small></div>
          <small class="hint">{{ when(m.at) }}</small>
        </div>
        <div v-else class="aipm-msg ai" :class="{ daily: m.kind === 'daily' }">
          <div class="aipm-bubble">
            <span v-if="KIND[m.kind]" class="aipm-tag">{{ KIND[m.kind] }}</span>
            <Md :text="m.text" />
            <Btn v-if="m.kind === 'meeting' && m.payload?.meeting" class="btn-sm" icon="file" :href="`#/aipm/meetings/${m.payload.meeting}`">{{ _t('打開會議紀錄') }}</Btn>
            <Records v-if="m.payload?.records?.length" :list="m.payload.records" :to="`messages/${m.id}`" :pictures="m.payload.uploads?.length" />
            <Sent v-if="m.payload?.sent?.length" :list="m.payload.sent" />
            <small v-if="m.payload?.tracking?.length" class="hint">{{ _t('已加入追蹤：{0}', m.payload.tracking.join(_t('、'))) }}</small>
          </div>
          <small class="hint">{{ [when(m.at), m.payload?.model || '', m.payload?.images_seen ? _t('已看過截圖') : ''].filter(Boolean).join(' · ') }}</small>
        </div>
      </template>
      <div class="aipm-thinking" :hidden="!busy"><i><Icon name="sparkles" /></i><span>{{ _t('賈維斯正在思考…') }}</span></div>
    </div>
    <Compose :note="note" :busy="busy" :placeholder="_t('跟賈維斯說：例如「UPS 報價收到了，比預算高 8%，要等主管簽核；機房門禁卡今天發完了」或「上次跟廠商開會決定了什麼？」')"
             :blind="my.vision ? '' : _t('目前的 AI 服務看不到圖片（或不允許把圖片送到雲端）：截圖會在記錄時附上，賈維斯只依文字判斷。')" @send="send" />
  </section>
</template>
