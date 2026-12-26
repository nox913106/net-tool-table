<script setup>
/* 兼任 or 代理主管 of a department: who, since and until when. */
import { ref } from 'vue';
import { _t, Avatar } from '../../tt.js';
import HelpTip from '../../parts/HelpTip.vue';
import IconBtn from '../../parts/IconBtn.vue';
import TextBox from '../../parts/TextBox.vue';
import OrgPick from './OrgPick.vue';
import { useChart } from './chart.js';

const props = defineProps({ u: Object, role: String, title: String, tip: String });
const chart = useChart();
const from = ref(''), to = ref('');
async function add(p) {
  const dates = { date_from: from.value || null, date_to: to.value || null };
  if (await chart.addMember(props.u.id, p.id, props.role, dates)) from.value = to.value = '';       // not for the next one too
}
const period = m => (m.date_from || m.date_to ? `${m.date_from || '…'} ~ ${m.date_to || '…'}${m.now ? '' : _t('（不在期間內）')}` : _t('一直有效'));
</script>

<template>
  <div class="org-block">
    <h4>{{ title }}<HelpTip :text="tip" /></h4>
    <div v-for="m in chart.members(u.id, role)" :key="m.user_id" class="org-mrow" :class="{ later: !m.now }">
      <Avatar :of="{ username: chart.person(m.user_id)?.username, name: chart.nameOf(m.user_id) }" :size="22" /><span>{{ chart.nameOf(m.user_id) }}</span>
      <small class="hint">{{ period(m) }}</small><IconBtn class="danger" icon="x" :aria-label="_t('移除')" @click="chart.dropMember(u.id, m.user_id, role)" />
    </div>
    <div class="org-addrow">
      <OrgPick :label="_t('＋ 加入（輸入姓名）')" @pick="add" />
      <span class="org-dates" :title="_t('期間（選填）')"><TextBox v-model="from" class="input-sm" type="date" :aria-label="_t('開始日')" /><span>~</span><TextBox v-model="to" class="input-sm" type="date" :aria-label="_t('結束日')" /></span>
    </div>
  </div>
</template>
