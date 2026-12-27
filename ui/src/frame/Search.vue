<script setup>
/* The search over the page (Ctrl+K): links and folders at once, the cards of the board a moment later (the server looks for them). */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue';
import { _t, Icon, isProgram } from '../tt.js';
import CardHit from '../parts/CardHit.vue';
import Tile from '../parts/Tile.vue';

// go(what, inNewTab): opens it (portal.js); hold: gets { again }, for Ctrl+K while it is open
const props = defineProps({ site: Object, go: Function, hold: Function, closed: Function, end: Function });
const { site } = props;

const q = ref(''), sel = ref(0), links = shallowRef([]), cards = shallowRef([]);        // [{ label, items: [{ key, n, … }] }]
const words = computed(() => q.value.trim());
const groups = computed(() => [...links.value, ...cards.value]);
const all = computed(() => groups.value.flatMap(g => g.items));
const at = computed(() => new Map(all.value.map((it, i) => [it.key, i])));

function row(n) {
  const folder = site.isFolder(n), program = !folder && isProgram(n.url), path = site.pathOf(n).map(p => p.name).join(' › ');
  return { key: 'n' + n.id, n, folder, color: site.colorOf(n), kind: folder ? 'folder' : program ? 'play' : 'external', sub: [path, !folder && (program ? _t('本機程式') : site.hostOf(n.url))].filter(Boolean).join('  ·  ') };
}
function find() {
  const seen = new Set(), once = l => l.filter(n => !seen.has(n.id) && seen.add(n.id)).map(row);
  const found = words.value ? [[_t('結果'), site.search(q.value).slice(0, 40)]]
    : [[_t('最近使用'), site.recent(6)], [_t('我的最愛'), site.favorites().slice(0, 6)], [_t('分類'), site.tree.filter(site.isFolder).slice(0, 8)]];
  links.value = found.map(([label, l]) => ({ label, items: once(l) })).filter(g => g.items.length);
  cards.value = [];
  sel.value = 0;
  findCards();
}
let timer = null, turn = 0;
function findCards() {
  const mine = ++turn;
  clearTimeout(timer);
  if (!words.value || !site.boardOn) return;
  timer = setTimeout(async () => {
    const list = await site.board.searchCards(words.value, 12).catch(() => []);
    if (mine === turn && list.length) cards.value = [{ label: _t('看板卡片'), items: list.map(r => ({ key: 'c' + r.id, n: { kind: 'task', id: r.id }, card: r })) }];
  }, 120);
}
function typed(e) { q.value = e.target.value; find(); }

const box = ref(null), input = ref(null), list = ref(null), from = document.activeElement;       // from: gets the focus back
async function select(i, follow) {
  sel.value = i;
  if (!follow) return;                             // pointed at with the mouse: it is in view
  await nextTick();
  list.value?.querySelector('.selected')?.scrollIntoView({ block: 'nearest' });
}
function choose(it, newTab) { close(); props.go(it.n, newTab); }
function key(e) {
  if (e.isComposing || e.keyCode === 229) return;       // of the input method, not ours
  const n = all.value.length;
  if (e.key === 'Escape') { e.stopPropagation(); close(); }       // not also the dialog below it
  else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { if (n) select((sel.value + (e.key === 'ArrowDown' ? 1 : -1) + n) % n, true); }
  else if (e.key !== 'Enter') return;
  else if (n && !e.shiftKey) choose(all.value[sel.value], e.ctrlKey || e.metaKey);
  else if (words.value) { const to = words.value; close(); location.hash = `#/search/${encodeURIComponent(to)}`; }
  e.preventDefault();
}
function close() {
  if (box.value.contains(document.activeElement) && from?.isConnected) from.focus({ preventScroll: true });
  props.closed();
  props.end();
}
function again() { q.value = ''; find(); input.value.focus(); }
props.hold({ again });
find();
onMounted(() => { document.body.classList.add('modal-open'); input.value.focus(); });
onBeforeUnmount(() => { turn++; clearTimeout(timer); box.value.hidden = true; if (!document.querySelector('.modal:not([hidden])')) document.body.classList.remove('modal-open'); });
</script>

<template>
  <div id="palette" ref="box" class="modal palette" @mousedown.self.prevent="close">
    <div class="modal-card palette-card" role="dialog" aria-modal="true" :aria-label="_t('搜尋')" @keydown="key">
      <div class="palette-input"><span class="palette-input-icon"><Icon name="search" /></span><input id="palette-input" ref="input" type="text" autocomplete="off" spellcheck="false" :placeholder="site.settings.search_placeholder ? _t(site.settings.search_placeholder) : _t('搜尋…')" :value="q" @input="typed"><kbd>Esc</kbd></div>
      <div id="palette-results" ref="list" class="palette-results" role="listbox" @mousedown.prevent>
        <template v-for="g in groups" :key="g.label">
          <div class="palette-group">{{ g.label }}</div>
          <template v-for="it in g.items" :key="it.key">
            <CardHit v-if="it.card" class="palette-item" :class="{ selected: at.get(it.key) === sel }" role="option" :aria-selected="at.get(it.key) === sel" :r="it.card" :board="site.board" @mousemove="select(at.get(it.key))" @click="choose(it)"><span class="palette-item-kind"><Icon name="kanban" /></span></CardHit>
            <div v-else class="palette-item" :class="{ selected: at.get(it.key) === sel }" role="option" :aria-selected="at.get(it.key) === sel" @mousemove="select(at.get(it.key))" @click="choose(it, $event.ctrlKey || $event.metaKey)">
              <Tile :icon="it.n.icon" :name="it.n.name" :color="it.color" :folder="it.folder" :size="32" />
              <div class="palette-item-text"><div class="palette-item-title">{{ it.n.name }}</div><div class="palette-item-sub">{{ it.sub }}</div></div>
              <span class="palette-item-kind"><Icon :name="it.kind" /></span>
            </div>
          </template>
        </template>
        <div v-if="!all.length" class="palette-empty">{{ words ? _t('找不到「{0}」', words) : _t('輸入關鍵字開始搜尋') }}</div>
      </div>
      <div class="palette-foot"><span><kbd>↑</kbd><kbd>↓</kbd> {{ _t('選擇') }}</span> <span><kbd>↵</kbd> {{ _t('開啟') }}</span> <span><kbd>Shift</kbd><kbd>↵</kbd> {{ _t('全部結果') }}</span></div>
    </div>
  </div>
</template>
