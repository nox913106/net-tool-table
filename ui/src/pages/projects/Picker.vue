<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue';
import { _t } from '../../tt.js';
import Btn from '../../parts/Btn.vue';
import SearchBox from '../../parts/SearchBox.vue';

const props = defineProps({ all: Array, chosen: Set });          // chosen: ids, or null = all
const emit = defineEmits(['choose']);
const find = defineModel('find', { type: String });

const box = ref(null), button = ref(null), search = ref(null), open = ref(false);
const n = computed(() => props.all.filter(on).length);
const rows = computed(() => {
  const k = find.value.trim().toLowerCase();
  return props.all.filter(p => !k || p.title.toLowerCase().includes(k));
});
function on(p) { return !props.chosen || props.chosen.has(p.id); }

function toggle() {
  open.value = !open.value;
  if (open.value) nextTick(() => search.value?.$el.focus({ preventScroll: true }));
}
function choose(ids) {
  open.value = false;
  emit('choose', ids);
}
/** All of them ticked, or none: that is all of them. */
async function tick(p, e) {
  const ids = new Set(props.chosen || props.all.map(x => x.id)), at = e.target;
  if (at.checked) ids.add(p.id); else ids.delete(p.id);
  emit('choose', ids.size === props.all.length || !ids.size ? null : [...ids]);
  await nextTick();
  at.checked = on(p);                              // the last one unticked: it is ticked again with all the others
}
function esc(e) {
  if (!open.value) return;
  e.stopPropagation();
  if (e.target.type === 'search') find.value = '';  // as the browser does it in a search box
  open.value = false;
  button.value.$el.focus();
}
const beside = e => { if (open.value && !box.value.contains(e.target)) open.value = false; };
onMounted(() => document.addEventListener('pointerdown', beside, true));
onBeforeUnmount(() => document.removeEventListener('pointerdown', beside, true));
</script>

<!-- 「顯示：全部專案」: tick the projects to look at; search when there are many. It stays open while ticking. -->
<template>
  <div ref="box" class="pj-pick" @keydown.esc="esc">
    <Btn ref="button" class="btn-sm pj-pick-btn" icon="filter" aria-haspopup="true" :aria-expanded="open" @click="toggle">
      <span>{{ chosen ? _t('顯示：{0} / {1} 個專案', n, all.length) : _t('顯示：全部專案（{0}）', all.length) }}</span><span class="pj-pick-caret">▾</span>
    </Btn>
    <div v-if="open" class="pj-pick-pop">
      <div class="pj-pick-top">
        <SearchBox ref="search" v-model="find" class="input-sm" :label="_t('搜尋專案')" :placeholder="_t('搜尋專案')" />
        <Btn class="btn-sm" @click="choose(null)">{{ _t('全部') }}</Btn>
      </div>
      <div class="pj-pick-list">
        <label v-for="p in rows" :key="p.id" class="pj-pick-row">
          <input type="checkbox" :checked="on(p)" @change="tick(p, $event)">
          <span class="pj-pick-t">{{ p.title }}</span><small class="hint">{{ p.rank ? `#${p.rank}` : '' }}</small>
          <button class="pj-pick-only" type="button" :title="_t('只顯示這個專案')" @click.prevent="choose([p.id])">{{ _t('只看這個') }}</button>
        </label>
        <p v-if="!rows.length" class="hint">{{ _t('找不到符合的專案') }}</p>
      </div>
      <p class="hint">{{ _t('勾選要看的專案；記在你的帳號，換電腦也一樣。') }}</p>
    </div>
    <button v-if="chosen" class="kb-link-btn" type="button" @click="choose(null)">{{ _t('顯示全部') }}</button>
  </div>
</template>
