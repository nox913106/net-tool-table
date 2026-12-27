<script setup>
/* 匯出: the format of the report of some cards; while there is a period, also whether only what falls in it. */
import { onMounted, ref } from 'vue';
import { _t } from '../tt.js';
import Btn from '../parts/Btn.vue';
import Dialog from '../parts/Dialog.vue';
import Formats from './Formats.vue';

// period: what is said about the period (none without one); heading(only) → the title; send(only, format) → whether the file came
const props = defineProps({ period: Object, heading: Function, send: Function, FORMATS: Array, SCALES: Array, end: Function });
const only = ref(!!props.period?.n), busy = ref(false), formats = ref(null), go = ref(null);
onMounted(() => go.value.$el.focus());
async function make() {
  busy.value = true;
  if (await props.send(only.value, formats.value.value())) props.end();
  else busy.value = false;                       // what was chosen is still there
}
</script>

<template>
  <Dialog :title="heading(only)" :label="_t('匯出')" icon="download" card="kb-exp" stay refocus @close="end">
    <label v-if="period" class="kb-exp-range" :class="{ 'is-off': !period.n }">
      <input type="checkbox" :checked="only" :disabled="!period.n" @change="only = $event.target.checked">
      <span><strong>{{ period.title }}</strong><small v-if="period.mode" class="kb-exp-mode">{{ period.mode }}</small><small>{{ period.text }}</small><small v-if="period.left">{{ period.left }}</small></span>
    </label>
    <p v-if="period?.without && !only" class="hint kb-exp-modenote">{{ period.without }}</p>
    <Formats ref="formats" :formats="FORMATS" :scales="SCALES" :period="only" />
    <template #foot>
      <Btn kind="ghost" @click="end">{{ _t('取消') }}</Btn>
      <Btn ref="go" kind="primary" icon="download" :disabled="busy" @click="make">{{ _t('匯出') }}</Btn>
    </template>
  </Dialog>
</template>
