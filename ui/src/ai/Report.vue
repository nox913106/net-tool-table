<script setup>
/* One report: the numbers, the answer of the AI (one can ask further), and the lists it can be checked with. */
import { inject } from 'vue';
import { _t, api } from '../tt.js';
import Convo from './Convo.vue';
import { STATUS } from './words.js';

const props = defineProps({ r: Object, req: Object });
const left = inject('left');
const L = props.r.lists, c = L.counts;
const chips = [[_t('項目'), c.items], [_t('完成'), _t('{0}（{1}）', c.done, c.pct + '%')], [_t('逾期'), c.overdue], [_t('卡住'), c.blocked], [_t('本週完成'), c.done_week], [_t('本週未完成'), c.undone_week]];
const span = ([from, to]) => [from.slice(5), to.slice(5)];
const lists = [[_t('本週已完成（{0}～{1}）', ...span(L.week)), L.done_week], [_t('本週未完成'), L.undone_week], [_t('逾期'), L.overdue], [_t('卡住'), L.blocked], [_t('下週候選工作（{0}～{1}）', ...span(L.next_week)), L.candidates_next]];
const facts = x => ['', STATUS[x.status] || x.status, x.who, x.due && _t('到期 {0}', x.due.slice(5)), x.done_at && x.status === 'complete' && _t('完成 {0}', x.done_at.slice(5)), x.blocked && '⛔ ' + x.blocked].filter((s, i) => !i || s).join(' · ');

/** To the project's 賈維斯; to mine, which works out the project of each point, for a report on more than one. */
async function hand(text) {
  if (props.req.scope === 'project') {
    await api(`/api/aipm/${props.req.project_id}/chat`, { method: 'POST', body: { text, record: false } });
    if (!left()) window.TTAIPM.open(props.req.project_id);
  } else {
    const form = new FormData();
    form.append('text', text);
    await api('/api/aipm-my/chat', { method: 'POST', form });
    if (!left()) location.hash = '#/aipm';
  }
}
</script>

<template>
  <div>
    <h3 class="ai-title">{{ r.title }}</h3>
    <div class="ai-chips"><span v-for="[k, v] in chips" :key="k" class="ai-chip"><small>{{ k }}</small><b>{{ v }}</b></span></div>
    <p v-if="r.empty" class="hint">{{ _t('這個範圍沒有任何工作。') }}</p>
    <Convo v-else :first="r.result" :about="{ kind: 'report', report: req }" :hand="hand" />
    <p class="hint">{{ _t('下面的清單由系統直接計算（不是 AI 產生），可以用來核對 AI 的內容。') }}</p>
    <div class="ai-lists">
      <details v-for="[title, xs] in lists" :key="title" class="ai-list" :open="xs.length <= 12">
        <summary>{{ _t('{0}（{1}）', title, xs.length) }}</summary>
        <ul v-if="xs.length"><li v-for="(x, i) in xs.slice(0, 200)" :key="i"><code>{{ x.code }}</code>{{ ' ' }}<span>{{ x.title }}</span><small class="hint">{{ facts(x) }}</small></li></ul>
        <p v-else class="hint">{{ _t('無') }}</p>
      </details>
    </div>
  </div>
</template>
