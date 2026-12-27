<script setup>
/* The radar in the bottom-right corner of every page of the portal; made small, it is a square with the number of late items. */
import { computed, onBeforeUnmount, ref } from 'vue';
import { _t, store } from '../tt.js';
import Radar from './Radar.vue';
import { itemsOf, overdueCount } from './radar.js';

const props = defineProps({ board: Object });
defineOptions({ inheritAttrs: false });           // it stays as long as the page: end(), which every dialog gets, has no use here
const turn = ref(0), look = () => { turn.value++; };
document.addEventListener('tt:tasks', look);
onBeforeUnmount(() => document.removeEventListener('tt:tasks', look));
const items = computed(() => { void turn.value; return itemsOf(props.board.tasks); }), late = computed(() => overdueCount(items.value));

const open = ref(store.get('radar-open', !matchMedia('(max-width: 720px)').matches));
function set(v) { open.value = v; store.set('radar-open', v); }
</script>

<template>
  <div class="radar-float" :class="open ? 'is-open' : 'is-closed'" role="complementary" :aria-label="_t('任務雷達')">
    <div class="radar-panel"><Radar :board="board" :items="items" :turn="turn"><button class="radar-min" type="button" :title="_t('縮小')" :aria-label="_t('縮小任務雷達')" @click="set(false)">—</button></Radar></div>
    <button class="radar-mini" type="button" :title="late ? _t('展開任務雷達（{0} 項逾期）', late) : _t('展開任務雷達')" :aria-label="_t('展開任務雷達')" @click="set(true)">
      <span class="radar-mini-scope"><span class="radar-mini-sweep" /></span><span class="radar-mini-n" :hidden="!late">{{ late }}</span>
    </button>
  </div>
</template>
