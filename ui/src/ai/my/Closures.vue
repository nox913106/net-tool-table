<script setup>
/* 結案對齊: what was finished lately waits for a summary, or is skipped. */
import { computed, inject, ref } from 'vue';
import { _t, api, Icon, toast } from '../../tt.js';
import Closure from './Closure.vue';

const { my, load } = inject('my');
const list = computed(() => my.value.closures), n = computed(() => my.value.closures_total), others = computed(() => my.value.closures_others), mine = computed(() => n.value - others.value);
const busy = ref(false);

async function skip(count, withOthers) {
  if (!confirm(_t('略過 {0} 項結案對齊？項目本身不會改變，也不會留下摘要。', count) + (withOthers ? '\n' + _t('其中 {0} 項由其他同事負責，他們的清單也會一起清掉。', others.value) : ''))) return;
  busy.value = true;
  try {
    const r = await api('/api/aipm-my/closures/skip', { method: 'POST', body: { last: Math.max(...list.value.map(c => c.id)), others: withOthers } });
    toast(_t('已略過 {0} 項', r.skipped));
    await load();
  } catch (e) { toast(e.message, true); }
  busy.value = false;
}
</script>

<template>
  <section class="ai-card">
    <template v-if="!list.length"><h2><Icon name="check" />{{ _t('結案對齊') }}</h2><p class="hint">{{ _t('沒有等你對齊的結案。項目完成後，賈維斯會請負責的人在這裡確認完成條件與紀錄，並留下結案摘要；沒對齊的會被標記，但不會擋住結案。') }}</p></template>
    <template v-else>
      <h2><Icon name="check" />{{ _t('結案對齊（{0}）', n) }}</h2>
      <p class="hint">{{ _t('確認完成條件與紀錄，寫一段結案摘要（可以請賈維斯先寫草稿）。摘要會用你的名義記成該項目的留言。不需要摘要的可以略過。') }}{{ n > list.length ? ' ' + _t('先列出最新的 {0} 項。', list.length) : '' }}</p>
      <div class="aipm-row my-skip">
        <button v-if="others && mine" type="button" class="btn btn-sm" :disabled="busy" @click="skip(mine, false)">{{ _t('略過我負責的 {0} 項', mine) }}</button>
        <button type="button" class="btn btn-sm" :disabled="busy" @click="skip(n, others > 0)">{{ _t('全部略過（{0}）', n) }}</button>
      </div>
      <Closure v-for="c in list" :key="c.id" :c="c" />
    </template>
  </section>
</template>
