<script setup>
/* 我的賈維斯 (#/aipm): everybody's own secretary (app/aipm_my.py). 對話: what happened is told, and recorded on the right items with one press. 會議: notes made into minutes.
   結案對齊: a summary of what was finished. Right: the work of today. */
import { onBeforeUnmount, onMounted, provide, ref, shallowRef } from 'vue';
import { _t, api, Icon } from '../tt.js';
import Closures from '../ai/my/Closures.vue';
import Meeting from '../ai/my/Meeting.vue';
import Meetings from '../ai/my/Meetings.vue';
import Talk from '../ai/my/Talk.vue';
import Work from '../ai/my/Work.vue';
import PageHead from '../parts/PageHead.vue';

const { badge } = defineProps({ tab: String, id: Number, badge: Function });      // id: a meeting; badge(): counts again for the side menu
const my = shallowRef(null), error = ref('');
let gone = false;
onBeforeUnmount(() => { gone = true; });

async function load() {
  try {
    const r = await api('/api/aipm-my');
    if (gone) return;
    my.value = r;
    error.value = '';
    if (r.enabled) badge();
  } catch (e) { error.value = e.message; }
}
onMounted(load);
provide('my', { my, load, left: () => gone });
const tabs = [['chat', _t('對話')], ['meetings', _t('會議')], ['closures', _t('結案對齊')]];
</script>

<template>
  <PageHead icon="message" :title="_t('我的賈維斯')" :desc="_t('你的工作秘書兼專案經理：跟它說發生了什麼、貼截圖、貼會議筆記，它幫你記到對的項目、追蹤、提醒，也記得之前說過與決定過的事。')" />
  <p v-if="error" class="ai-err">{{ error }}</p>
  <p v-if="!my && !error" class="hint">{{ _t('載入中…') }}</p>
  <div v-else-if="my && !my.enabled" class="empty">
    <div class="empty-icon"><Icon name="sparkles" /></div><h3>{{ _t('賈維斯尚未啟用') }}</h3>
    <p>{{ _t('請系統管理員到後台「AI 接入點」啟用 AI 與賈維斯。') }}</p>
  </div>
  <template v-else-if="my">
    <div class="pj-tabs" role="tablist"><a v-for="[k, name] in tabs" :key="k" class="pj-tab my-tab" :href="`#/aipm/${k}`" role="tab" :aria-selected="k === tab">{{ name }}<span v-if="k === 'closures' && my.closures_total" class="hist-n">{{ my.closures_total }}</span></a></div>
    <div class="my-grid">
      <div class="my-main">
        <template v-if="tab === 'meetings'"><Meeting v-if="id" :id="id" /><Meetings v-else /></template>
        <Closures v-else-if="tab === 'closures'" />
        <Talk v-else />
      </div>
      <Work />
    </div>
  </template>
</template>
