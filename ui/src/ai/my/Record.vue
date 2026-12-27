<script setup>
/* One thing to record: whether, on which item, and in what words. */
import { computed, inject } from 'vue';
import { _t } from '../../tt.js';
import TextArea from '../../parts/TextArea.vue';
import { indent } from '../words.js';

const props = defineProps({ r: Object });
const on = defineModel('on', { type: Boolean }), to = defineModel('to', { type: String }), note = defineModel('note', { type: String });
const { my } = inject('my');
const items = computed(() => [...(my.value.targets.some(t => t.ref === props.r.ref) ? [] : [{ ref: props.r.ref, text: props.r.title }]),          // not on the list any more
  ...my.value.targets.map(t => ({ ref: t.ref, text: indent(t.level, t.title) + (t.level === 1 && t.project && t.project !== t.title ? ' · ' + t.project : '') }))]);
</script>

<template>
  <div class="my-rec">
    <label class="my-rec-head"><input v-model="on" type="checkbox"><span>{{ _t('記到') }}</span></label>
    <select v-model="to" class="select"><option v-for="x in items" :key="x.ref" :value="x.ref">{{ x.text }}</option></select>
    <TextArea v-model="note" rows="2" />
  </div>
</template>
