<script setup>
/* 搜尋: a subtask by its number or name. ↑ ↓ choose, Enter goes there, Esc empties the box. */
import { computed, ref } from 'vue';
import { _t } from '../tt.js';
import { useNav } from './nav.js';

const nav = useNav(), { kit, items } = nav;
const q = ref(''), at = ref(0), here = ref(false), box = ref(null);
const found = computed(() => {
  const v = q.value.trim().toLowerCase();
  if (!v) return [];
  const all = items.value.items.map(c => ({ c, code: nav.codeOf(c).toLowerCase(), title: nav.titleOf(c).toLowerCase() })), exact = all.filter(x => x.code === v);
  return [...exact, ...all.filter(x => !exact.includes(x) && (x.code.startsWith(v) || x.title.includes(v)))].slice(0, 8).map(x => x.c);
});
const on = computed(() => here.value && !!q.value.trim()), hit = computed(() => Math.max(0, Math.min(at.value, found.value.length - 1)));
function clear() { q.value = ''; at.value = 0; }
function pick(c) { clear(); box.value.blur(); nav.go(c.id, { key: true }); }
function key(e) {
  if (kit.ime(e)) return;
  if (e.key === 'Escape') { if (q.value) { e.preventDefault(); e.stopPropagation(); clear(); } return; }
  if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && on.value) {
    e.preventDefault(); e.stopPropagation();
    const n = found.value.length;
    if (n) at.value = (hit.value + (e.key === 'ArrowDown' ? 1 : -1) + n) % n;
  } else if (e.key === 'Enter') {
    e.preventDefault(); e.stopPropagation();
    if (found.value.length) pick(found.value[hit.value]);
  }
}
nav.search = { clear, focus() { box.value.focus(); box.value.select(); } };
</script>

<template>
  <div class="kb-nav-search" :class="{ 'is-open': on }">
    <label class="kb-nav-q"><span class="kb-nav-q-l">{{ _t('搜尋') }}</span>
      <input ref="box" class="kb-nav-q-in" type="text" autocomplete="off" :placeholder="_t('編號或名稱，例如 A1')" :aria-label="_t('搜尋子任務')" role="combobox" :aria-expanded="on" aria-controls="kb-nav-hits" aria-autocomplete="list"
        :aria-activedescendant="on && found.length ? 'kb-nav-hit-' + hit : null" :value="q" @input="q = $event.target.value; at = 0" @focus="here = true" @blur="here = false" @keydown="key"><kbd>/</kbd></label>
    <div id="kb-nav-hits" class="kb-nav-hits" role="listbox" :aria-label="_t('搜尋結果')" :hidden="!on">
      <div v-for="(c, i) in found" :id="'kb-nav-hit-' + i" :key="c.id" class="kb-nav-hit" :class="{ 'is-on': i === hit }" role="option" :aria-selected="i === hit" :style="{ '--c': nav.colorOf(nav.statusOf(c)) }" @mousedown.prevent="pick(c)">
        <span class="kb-nav-dot" aria-hidden="true" /><span class="kb-nav-code">{{ nav.codeOf(c) }}</span><span class="kb-nav-rtitle">{{ nav.titleOf(c) }}</span>
      </div>
      <div v-if="on && !found.length" class="kb-nav-nohit">{{ _t('找不到「{0}」', q.trim()) }}</div>
    </div>
  </div>
</template>
