<script setup>
/* Enter or a comma adds what is typed, Backspace in the empty box takes the last one away; every change saves the whole list. */
import { computed, onBeforeUnmount, ref } from 'vue';
import { _t, toast } from '../tt.js';
import { useEditor } from './card.js';
import Tag from './Tag.vue';

const props = defineProps({ row: Object }), { row } = props;
const { kit, commit } = useEditor();
const list = ref([...(row.draft().tags || [])]), text = ref(''), box = ref(null);
const free = computed(() => { const used = new Set(list.value.map(x => x.toLowerCase())); return kit.knownTags().filter(x => !used.has(x.toLowerCase())); });      // one taken away here is offered again

function send(next) {
  list.value = next;
  commit('tags', { tags: [...next] }, { match: row.match(['tags']), onOk: row.ok });
}
function add(raw) {
  const v = raw.trim().replace(/^[#＃]+/, '').replace(/\s+/g, ' ').trim();
  if (!v) return;
  if (v.length > 24) { toast(_t('標籤最多 24 個字'), true); return; }
  if (list.value.some(x => x.toLowerCase() === v.toLowerCase())) return;
  if (list.value.length >= 8) { toast(_t('一張卡片最多 8 個標籤'), true); return; }
  send([...list.value, v]);
}
function addTyped() { const v = text.value; text.value = ''; add(v); }
function remove(name) { send(list.value.filter(x => x !== name)); box.value.focus(); }
function offer(name) { add(name); box.value.focus(); }
function key(e) {
  if ((e.key === 'Enter' || e.key === ',' || e.key === '，') && !kit.ime(e)) { e.preventDefault(); e.stopPropagation(); addTyped(); }
  else if (e.key === 'Backspace' && !e.target.value && list.value.length) send(list.value.slice(0, -1));
}
function change() { if (kit.knownTags().includes(text.value)) addTyped(); }          // chosen from the list of the browser
row.onClose = () => { if (text.value.trim()) addTyped(); };                 // a word typed and not added yet
onBeforeUnmount(() => { row.onClose = null; });
</script>

<template>
  <div class="kb-tag-edit" @click.self="box.focus()">
    <Tag v-for="x in list" :key="x" :name="x" removable @remove="remove(x)" />
    <input ref="box" class="kb-tag-input" type="text" maxlength="24" :placeholder="_t('輸入標籤後按 Enter')" autocomplete="off" list="kb-tag-list" :aria-label="_t('新增標籤')" :value="text" @input="text = $event.target.value" @keydown="key" @change="change">
  </div>
  <div class="kb-tag-sugs">
    <template v-if="free.length"><span class="hint">{{ _t('常用：') }}</span><Tag v-for="x in free.slice(0, 8)" :key="x" :name="x" offer @click.prevent.stop="offer(x)" /></template>
  </div>
  <datalist id="kb-tag-list"><option v-for="x in free" :key="x" :value="x" /></datalist>
</template>
