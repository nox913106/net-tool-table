<script setup>
/* 警示: everything that is late or in trouble as a list, by type, of everyone or only mine. */
import { computed, nextTick, ref } from 'vue';
import { _t } from '../tt.js';
import keepFocus from '../focus.js';
import { TYPES, ZH } from './radar.js';

const props = defineProps({ problems: Array, type: String, mine: Boolean, me: Number });            // problems: null while they are being read
const emit = defineEmits(['open', 'type', 'mine']), list = ref(null);
keepFocus(list);
const whose = computed(() => (props.problems || []).filter(p => !props.mine || (props.me && p.who === props.me)));
const n = k => whose.value.filter(p => k === 'all' || p.type === k).length;
const chips = computed(() => [['all', _t('全部')], ...TYPES.filter(n).map(k => [k, ZH[k]])].map(([k, label]) => ({ k, label, n: n(k) })));
const rows = computed(() => {
  const seen = new Map();                          // an item can be there twice for the same reason, e.g. two items it waits for
  return whose.value.filter(p => props.type === 'all' || p.type === props.type).slice(0, 200).map(p => {
    const key = `${p.type} ${p.key}`, i = seen.get(key) || 0;
    seen.set(key, i + 1);
    return { p, key: `${key} ${i}`, about: [p.card_title, p.text, p.who_name].filter(Boolean).join(' · ') };
  });
});
const change = (what, v) => { emit(what, v); nextTick(() => list.value?.scrollTo(0, 0)); };
</script>

<template>
  <div class="radar-chips">
    <button v-for="c in chips" :key="c.k" type="button" class="radar-chip" :aria-pressed="String(type === c.k)" @click="change('type', c.k)">{{ c.label }}<b>{{ c.n }}</b></button>
    <label class="radar-mine"><input type="checkbox" :checked="mine" @change="change('mine', $event.target.checked)">{{ _t('只看我的') }}</label>
  </div>
  <div ref="list" class="radar-alerts">
    <button v-for="{ p, key, about } in rows" :key="key" type="button" class="radar-alert" :class="'t-' + p.type" :data-key="key" @click="emit('open', p)">
      <span class="radar-alert-k">{{ ZH[p.type] }}</span><span class="radar-alert-b"><b>{{ p.title }}</b><small>{{ about }}</small></span>
    </button>
    <p v-if="!rows.length" class="radar-empty">{{ problems ? _t('沒有警示') : _t('載入中…') }}</p>
  </div>
</template>
