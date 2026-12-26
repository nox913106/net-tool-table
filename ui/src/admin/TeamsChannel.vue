<script setup>
/* One Teams channel. `change`: what was changed of it; it is stored with the rest of the page. */
import { _t } from '../tt.js';
import Btn from '../parts/Btn.vue';
import Choice from '../parts/Choice.vue';
import IconBtn from '../parts/IconBtn.vue';
import TextBox from '../parts/TextBox.vue';
import Steps from './parts/Steps.vue';
import { useTest } from './steps.js';

const props = defineProps({ c: Object, projects: Array });
defineEmits(['change', 'remove']);
const EVENTS = [['changes', _t('卡片與專案的變更')], ['project', _t('每日專案事件')], ['system', _t('系統與硬體告警')], ['health', _t('定時系統狀態報告')]];
const SCOPES = [['projects', _t('只有專案（含歸屬卡片）')], ['all', _t('所有卡片')], ['chosen', _t('指定的專案')]];
const flip = (list, x, on) => list.filter(y => y !== x).concat(on ? [x] : []);
const { steps, busy, test } = useTest();
const run = () => test('/api/system/teams/test', { id: props.c.id, url: props.c.url.trim() || null }, null);
</script>

<template>
  <div class="tm-channel">
    <div class="tm-row">
      <label class="tm-check"><input type="checkbox" :checked="c.enabled" @change="$emit('change', { enabled: $event.target.checked })"><span>{{ _t('啟用') }}</span></label>
      <TextBox :model-value="c.name" maxlength="60" :placeholder="_t('頻道名稱，例如 網管部 / 專案群組')" @update:model-value="$emit('change', { name: $event })" />
      <IconBtn icon="trash" :aria-label="_t('刪除這個頻道')" @click="$emit('remove')" />
    </div>
    <div class="tm-row">
      <TextBox :model-value="c.url" type="url" :placeholder="c.url_set ? _t('已設定：{0}（留空 = 不變）', c.url_host || 'Teams') : _t('https://…logic.azure.com/… 或 https://…/workflows/…')" @update:model-value="$emit('change', { url: $event })" />
      <Btn class="btn-sm" icon="zap" :disabled="busy" @click="run">{{ _t('測試') }}</Btn>
    </div>
    <div class="tm-row tm-events">
      <span class="field-label">{{ _t('傳送') }}</span>
      <label v-for="[k, text] in EVENTS" :key="k" class="tm-check"><input type="checkbox" :checked="c.events.includes(k)" @change="$emit('change', { events: flip(c.events, k, $event.target.checked) })"><span>{{ text }}</span></label>
    </div>
    <div class="tm-row"><span class="field-label">{{ _t('卡片變更的範圍') }}</span><Choice :model-value="c.scope" :options="SCOPES" @update:model-value="$emit('change', { scope: $event })" /></div>
    <div class="tm-projects" :hidden="c.scope !== 'chosen'">
      <label v-for="p in projects" :key="p.id" class="tm-check"><input type="checkbox" :checked="c.projects.includes(p.id)" @change="$emit('change', { projects: flip(c.projects, p.id, $event.target.checked) })"><span>{{ p.title }}</span></label>
      <span v-if="!projects.length" class="hint">{{ _t('還沒有專案') }}</span>
    </div>
    <Steps :steps="steps" />
  </div>
</template>
