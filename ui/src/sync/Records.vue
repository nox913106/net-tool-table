<script setup>
/* What both sides changed at the same time: one of the two is chosen here; below it, what is settled, and what the server refused. */
import { computed } from 'vue';
import { _t, utcLocalShort } from '../tt.js';
import Conflict from './Conflict.vue';
import { pastText } from './texts.js';

const props = defineProps({ rows: Array });                  // null: not read yet
defineEmits(['settled', 'card']);
const isOpen = r => r.kind === 'conflict' && r.status === 'open';
const open = computed(() => props.rows?.filter(isOpen)), past = computed(() => props.rows?.filter(r => !isOpen(r)).slice(0, 40));
</script>

<template>
  <div class="sync-log">
    <p v-if="!rows" class="hint">{{ _t('讀取中…') }}</p>
    <template v-else>
      <h4>{{ open.length ? _t('衝突：{0} 筆等你選擇', open.length) : _t('衝突') }}</h4>
      <p v-if="!open.length" class="hint">{{ _t('沒有衝突。兩邊改了同一個欄位時，會先套用時間較晚的修改，兩個版本都留在這裡讓你選。') }}</p>
      <Conflict v-for="r in open" :key="r.id" :r="r" @settled="$emit('settled')" @card="$emit('card', r.card_id)" />
      <details v-if="past.length" class="sync-past">
        <summary>{{ _t('同步紀錄（{0}）', past.length) }}</summary>
        <div v-for="r in past" :key="r.id" class="sync-past-row"><span class="hint">{{ utcLocalShort(r.at) }}</span><span>{{ _t('{0}：{1}', r.card || r.what, pastText(r)) }}</span></div>
      </details>
    </template>
  </div>
</template>
