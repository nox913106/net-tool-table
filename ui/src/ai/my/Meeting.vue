<script setup>
/* The minutes of one meeting. */
import { computed, onMounted, ref, shallowRef } from 'vue';
import { _t, api, Icon } from '../../tt.js';
import Btn from '../../parts/Btn.vue';
import Md from '../Md.vue';
import Records from './Records.vue';
import Sent from './Sent.vue';

const props = defineProps({ id: Number });
const m = shallowRef(null), error = ref('');
onMounted(async () => { try { m.value = await api(`/api/aipm-my/meetings/${props.id}`); } catch (e) { error.value = e.message; } });
const n = computed(() => m.value.minutes);
const parts = computed(() => [[_t('討論重點'), n.value.points], [_t('決議'), n.value.decisions?.map(d => d.text)],
  [_t('待辦'), n.value.actions?.map(a => [a.title, a.owner && _t('負責 {0}', a.owner), a.due && _t('{0} 前', a.due)].filter(Boolean).join(' · '))], [_t('未決問題'), n.value.open_questions]].filter(([, l]) => l?.length));
</script>

<template>
  <p v-if="error" class="ai-err">{{ error }}</p>
  <section v-if="m" class="ai-card my-meeting">
    <div class="aipm-row"><Btn class="btn-sm" kind="ghost" icon="chevron-left" href="#/aipm/meetings">{{ _t('所有會議') }}</Btn><span class="spacer" /><small class="hint">{{ n.model || '' }}</small></div>
    <h2><Icon name="users" />{{ n.title }}</h2>
    <p class="hint">{{ m.held_on }}{{ n.attendees?.length ? ' · ' + _t('出席：{0}', n.attendees.join(_t('、'))) : '' }}</p>
    <Md v-if="n.summary" :text="n.summary" />
    <div v-for="[title, list] in parts" :key="title" class="my-sec"><h4>{{ title }}</h4><ul><li v-for="(x, i) in list" :key="i">{{ x }}</li></ul></div>
    <Sent v-if="n.sent?.length" :list="n.sent" />
    <Records v-if="n.records?.length && m.mine" :list="n.records" :to="`meetings/${id}`" />
    <details class="my-raw"><summary>{{ _t('原始內容') }}</summary><pre class="aipm-pre">{{ m.raw || '' }}</pre></details>
  </section>
</template>
