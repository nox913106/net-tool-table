<script setup>
/* One question I may answer: with an option (again: not picked any more) or in my own words. */
import { computed, ref, watch } from 'vue';
import { _t } from '../tt.js';
import Btn from '../parts/Btn.vue';
import TextBox from '../parts/TextBox.vue';

const props = defineProps({ q: Object, busy: Boolean });
const emit = defineEmits(['skip']);
const answer = defineModel({ type: String });
const own = ref(''), options = computed(() => props.q.options || []);
function write(v) { own.value = v; answer.value = v; }
function pick(o) { const on = answer.value === o; own.value = ''; answer.value = on ? '' : o; }
watch(answer, v => { if (v == null) own.value = ''; });               // it was sent
</script>

<template>
  <div class="aipm-item q" :class="{ 'is-filled': answer?.trim() }">
    <div class="aipm-it-head"><code v-if="q.code">{{ q.code }}</code><b>{{ q.title }}</b><span class="aipm-q-ok">{{ _t('已填') }}</span></div>
    <p v-if="q.detail" class="hint">{{ _t('為什麼問：') + q.detail }}</p>
    <small v-if="q.assignee" class="hint">{{ _t('請 {0} 回答', q.assignee) }}</small>
    <div v-if="options.length" class="aipm-opts"><button v-for="o in options" :key="o" type="button" class="btn btn-sm aipm-opt" :disabled="busy" :aria-pressed="answer === o" @click="pick(o)">{{ o }}</button></div>
    <div class="aipm-row">
      <TextBox :model-value="own" maxlength="2000" :placeholder="options.length ? _t('或自己寫回答…') : _t('寫下回答…')" @update:model-value="write" @keydown.enter.prevent />
      <Btn class="btn-sm" kind="ghost" :title="_t('不回答這題（賈維斯不會再問）')" :disabled="busy" @click="emit('skip')">{{ _t('略過') }}</Btn>
    </div>
  </div>
</template>
