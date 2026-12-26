<script setup>
/* The cards of the settings, in as many columns as fit: each, in order, under the shortest one (a plain grid leaves tall gaps next to
   the long card 待辦看板). Vue draws each card once and only changes what is in it; which column it is in is up to layout(). */
import { onBeforeUnmount, onMounted, ref } from 'vue';
import { Icon } from '../../tt.js';

defineProps({ groups: Array });
const holder = ref(null);
const WIDTH = 420, GAP = 16;
let cards = [], columns = [];

function layout() {
  const n = Math.max(1, Math.floor((holder.value.clientWidth + GAP) / (WIDTH + GAP)));
  if (n === columns.length) return;
  cards.forEach(c => c.remove());
  columns.forEach(c => c.remove());
  columns = Array.from({ length: n }, () => Object.assign(document.createElement('div'), { className: 'settings-col' }));
  holder.value.append(...columns);
  for (const c of cards) columns.reduce((a, b) => (b.offsetHeight < a.offsetHeight ? b : a)).append(c);
}
const watcher = new ResizeObserver(layout);
onMounted(() => { cards = [...holder.value.children]; layout(); watcher.observe(holder.value); });
onBeforeUnmount(() => watcher.disconnect());
</script>

<template>
  <div ref="holder" class="settings-grid">
    <section v-for="g in groups" :key="g.title" class="panel settings-card">
      <h3 class="settings-card-title"><Icon :name="g.icon" />{{ g.title }}</h3>
      <div class="settings-fields"><slot v-for="f in g.fields" :key="f.key" :f="f" /></div>
    </section>
  </div>
</template>
