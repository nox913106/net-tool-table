<script setup>
/* Types a name, picks one of the people in the chart: with a click, or with Enter the first one. */
import { computed, ref } from 'vue';
import { _t, Avatar } from '../../tt.js';
import { useChart } from './chart.js';

defineProps({ label: String });
const emit = defineEmits(['pick']);
const chart = useChart();
const text = ref(''), open = ref(false);
const list = computed(() => {
  if (!open.value) return [];
  const k = text.value.trim().toLowerCase();
  return chart.said.people.filter(p => p.active && (!k || `${p.name} ${p.username}`.toLowerCase().includes(k))).slice(0, 8);
});
function pick(p) {
  text.value = '';
  open.value = false;
  emit('pick', p);
}
function enter(e) {
  if (e.isComposing) return;                      // that Enter ends a word of an input method
  e.preventDefault();
  if (list.value.length) pick(list.value[0]);
}
const close = () => setTimeout(() => { open.value = false; }, 150);
</script>

<template>
  <div class="org-picker">
    <input class="input input-sm" :placeholder="label" :aria-label="label" :value="text" @input="text = $event.target.value; open = true" @focus="open = true" @blur="close" @keydown.enter="enter">
    <div class="org-pick" :hidden="!list.length">
      <button v-for="p in list" :key="p.id" type="button" class="org-pick-row" @mousedown.prevent @click="pick(p)">
        <Avatar :of="{ username: p.username, name: p.name }" :size="20" /><span>{{ p.name }}</span>
        <small class="hint">{{ p.unit_id ? chart.unit(p.unit_id)?.name || '' : _t('未分配') }}</small>
      </button>
    </div>
  </div>
</template>
