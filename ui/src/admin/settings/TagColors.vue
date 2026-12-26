<script setup>
import { computed, ref } from 'vue';
import { _t, api, tagHue } from '../../tt.js';
import Btn from '../../parts/Btn.vue';
import TextBox from '../../parts/TextBox.vue';

const colors = defineModel({ type: Object });     // { tag in small letters: colour }; the others get one by their name
const names = ref([]), counts = ref({}), fresh = ref('');
api('/api/tasks/tags').then(rows => {
  counts.value = Object.fromEntries(rows.map(r => [r.name.toLowerCase(), r.count]));
  names.value = [...rows.map(r => r.name), ...names.value];
}, () => {});                                     // without them: only those that have a colour

const all = computed(() => [...new Set([...names.value, ...Object.keys(colors.value)].map(n => n.toLowerCase()))]
  .map(n => ({ n, text: names.value.find(x => x.toLowerCase() === n) || n, color: colors.value[n], count: counts.value[n] })));
function set(n, color) {
  const now = { ...colors.value, [n]: color };
  if (!color) delete now[n];
  colors.value = now;
}
function add() {
  const n = fresh.value.trim().replace(/^[#＃]+/, '').trim();
  if (!n) return;
  if (!names.value.some(x => x.toLowerCase() === n.toLowerCase())) names.value.push(n);
  fresh.value = '';
}
</script>

<!-- Every tag in use, and those that have a colour already, each with its colour. -->
<template>
  <div class="tagc">
    <div class="tagc-list">
      <div v-for="t in all" :key="t.n" class="tagc-row">
        <span class="tagc-chip" :title="t.text"><span class="kb-tag" :class="{ custom: t.color }" :style="t.color ? { '--tag-c': t.color } : { '--tag-h': tagHue(t.text) }"><span class="kb-tag-hash">#</span><span>{{ t.text }}</span></span></span>
        <span class="hint">{{ t.count ? _t('{0} 張', t.count) : _t('尚未使用') }}</span>
        <input type="color" class="tagc-color" :value="t.color || '#6366f1'" :title="_t('選擇顏色')" @input="set(t.n, $event.target.value)">
        <Btn class="btn-sm tagc-auto" :class="{ on: !t.color }" kind="ghost" :title="_t('依名稱自動配色')" @click="set(t.n, '')">{{ _t('自動') }}</Btn>
      </div>
      <p v-if="!all.length" class="hint">{{ _t('還沒有卡片使用標籤。') }}</p>
    </div>
    <div class="tagc-add">
      <TextBox v-model="fresh" :placeholder="_t('新增標籤名稱，例如 資安')" maxlength="24" @keydown.enter.prevent="$event.isComposing || add()" />
      <Btn class="btn-sm" icon="plus" @click="add">{{ _t('加入') }}</Btn>
    </div>
  </div>
</template>
