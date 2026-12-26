<script setup>
import { reactive, shallowRef, watch } from 'vue';
import { _t, api, toast } from '../../tt.js';
import Btn from '../../parts/Btn.vue';

const props = defineProps({ board: Object, cards: Array, read: Function });
const list = shallowRef([]), busy = reactive(new Set());

let turn = 0;
watch(() => props.cards, async () => {             // the board has been read again
  const my = ++turn, got = await api('/api/tasks/projects/suspected').catch(() => []);
  if (my !== turn) return;
  list.value = got;
  busy.clear();
}, { immediate: true });

async function turnInto(x) {
  busy.add(x.id);
  try {
    await props.board.save(x.id, { kind: 'project' });
    toast(_t('「{0}」已轉為專案', x.title));
    await props.board.projectAnalysis(true);
    props.read();
  } catch (e) {
    toast(e.message, true);
    busy.delete(x.id);
  }
}
</script>

<!-- Everyday cards that look like projects. -->
<template>
  <section v-if="list.length" class="pj-sus">
    <h3>{{ _t('看起來像專案的一般卡片（{0}）', list.length) }}</h3>
    <p class="hint">{{ _t('有基準線、前置任務、三層以上子任務或很多子任務。轉為專案後，會有自己的專案頁，在看板上以專案卡出現。') }}</p>
    <div v-for="x in list" :key="x.id" class="pj-sus-row">
      <b>{{ x.title }}</b><span class="hint">{{ x.why.join(_t('、')) }}</span>
      <Btn class="btn-sm" :disabled="busy.has(x.id)" @click="turnInto(x)">{{ _t('轉為專案') }}</Btn>
    </div>
  </section>
</template>
