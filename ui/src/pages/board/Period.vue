<script setup>
/* 時段 in the toolbar: opens the choices; while there is a period it says which, with an ✕ that takes it away. */
import { ref } from 'vue';
import { _t, Icon } from '../../tt.js';
import PeriodChoices from './PeriodChoices.vue';

const props = defineProps({ period: Object });
const { button, clear, kit, range } = props.period;
const tool = ref(null), open = ref(false);
function close(focus) {
  open.value = false;
  if (focus) button.value?.focus();
}
function none() { open.value = false; clear(); }
</script>

<template>
  <span ref="tool" class="kb-rg-tool" :class="{ 'is-on': range }">
    <button ref="button" class="btn kb-rg-btn" :class="{ 'is-on': range }" type="button" aria-haspopup="dialog" :aria-expanded="open"
            :title="range ? _t('時段 {0}{1}：點一下修改', kit.rangeText(range), range.open ? _t('（只看未完成）') : '') : _t('依日期範圍找工作：開始、到期、實際開始、完成或里程碑落在這段時間的卡片與子任務')"
            @click="open ? close(true) : open = true"><Icon name="calendar" /><span>{{ _t('時段') }}</span><span v-if="range" class="kb-rg-btn-range">{{ kit.rangeText(range) }}</span></button>
    <button v-if="range" class="kb-rg-x" type="button" :title="_t('清除時段')" :aria-label="_t('清除時段')" @click="none"><Icon name="x" /></button>
    <PeriodChoices v-if="open" :period="period" :tool="tool" @close="close" />
  </span>
</template>
