<script setup>
/* What is waiting in a project: the questions of 賈維斯, suggested changes, what to follow up, what the system found, and what was dealt with. */
import { computed, inject } from 'vue';
import { _t } from '../tt.js';
import Proposal from './Proposal.vue';
import Questions from './Questions.vue';
import Section from './Section.vue';
import Track from './Track.vue';
import { DONE } from './words.js';

const { st } = inject('jarvis');
const pending = kind => st.value.items.filter(i => i.status === 'pending' && i.kind === kind);
const questions = computed(() => pending('question')), changes = computed(() => pending('proposal')), tracks = computed(() => pending('tracking'));
const made = computed(() => (st.value.can_approve ? st.value.items.filter(i => i.kind === 'proposal' && ['applied', 'auto'].includes(i.status) && i.undo) : []));
const done = computed(() => st.value.items.filter(i => i.status !== 'pending'));
const counts = computed(() => { const c = st.value.counts || {}; return [[_t('項目'), c.items], [_t('完成'), _t('{0}（{1}）', c.done ?? 0, (c.pct ?? 0) + '%')], [_t('逾期'), c.overdue], [_t('卡住'), c.blocked]]; });
</script>

<template>
  <section class="aipm-board">
    <div class="ai-chips aipm-chips"><span v-for="[k, v] in counts" :key="k" class="ai-chip"><small>{{ k }}</small><b>{{ v ?? 0 }}</b></span></div>
    <Section icon="message" :title="_t('賈維斯的問題')" :n="questions.length">
      <Questions v-if="questions.length" :list="questions" /><p v-else class="hint">{{ _t('目前沒有問題。') }}</p>
    </Section>
    <Section icon="edit" :title="_t('建議的變更（待核准）')" :n="changes.length">
      <p class="hint aipm-rule">{{ st.can_approve ? _t('你是這個專案的核准人：按「核准採用」才會變更。') : _t('只有專案負責人或看板管理人可以核准（{0}）。', st.approvers.join(_t('、')) || '—') }}</p>
      <Proposal v-for="i in changes" :key="i.id" :i="i" /><p v-if="!changes.length" class="hint">{{ _t('目前沒有待核准的變更。') }}</p>
    </Section>
    <Section v-if="made.length" icon="check" :title="_t('已核准的變更（可復原）')" :n="made.length" :open="false"><Proposal v-for="i in made.slice(0, 12)" :key="i.id" :i="i" /></Section>
    <Section icon="flag" :title="_t('待追蹤事項')" :n="tracks.length">
      <Track v-for="i in tracks" :key="i.id" :i="i" /><p v-if="!tracks.length" class="hint">{{ _t('目前沒有要追蹤的事。') }}</p>
    </Section>
    <Section icon="zap" :title="_t('系統偵測到的狀況')" :n="st.signals.length" :open="st.signals.some(s => s.severity === 'high')">
      <ul v-if="st.signals.length" class="aipm-sig"><li v-for="(s, n) in st.signals.slice(0, 40)" :key="n" :class="'sev-' + s.severity"><code>{{ s.code }}</code><span>{{ _t('{0}：{1}', s.title, s.text) }}</span></li></ul>
      <p v-else class="hint">{{ _t('沒有偵測到問題。') }}</p>
    </Section>
    <Section v-if="done.length" icon="clock" :title="_t('已處理')" :n="done.length" :open="false">
      <ul class="aipm-done"><li v-for="i in done.slice(0, 30)" :key="i.id"><span class="aipm-st" :class="'st-' + i.status">{{ DONE[i.status] || i.status }}</span><span>{{ i.title }}</span><small v-if="i.answer" class="hint"> → {{ i.answer }}</small><small v-if="i.done_by_name" class="hint"> · {{ i.done_by_name }}</small></li></ul>
    </Section>
  </section>
</template>
