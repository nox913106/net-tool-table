<script setup>
import { computed } from 'vue';
import { _t, Avatar } from '../../tt.js';
import { useChart } from './chart.js';

/* role: '' in the own department (or none), 'concurrent' (兼任), 'acting' (代理); member: that entry, with its dates; from: its department */
const props = defineProps({ p: Object, role: { type: String, default: '' }, lead: Boolean, member: Object, from: Number });
const chart = useChart();
const sel = computed(() => chart.picked?.kind === 'person' && chart.picked.id === props.p.id);
const dates = computed(() => props.member && (props.member.date_from || props.member.date_to) ? `${props.member.date_from || '…'}~${props.member.date_to || '…'}` : '');
/** The department in AD has another name now, and the chart has none of that name. */
const inAd = computed(() => {
  const { p } = props, unit = p.unit_id && chart.unit(p.unit_id)?.name;
  return !props.role && p.unit_source === 'ad' && unit && p.ad_department && p.ad_department !== unit ? p.ad_department : '';
});
const title = computed(() => {
  const { p } = props;
  return [p.name, p.username, p.manager_id ? _t('上級：{0}', chart.nameOf(p.manager_id)) : _t('沒有上級'), p.ad_department ? _t('AD 部門：{0}', p.ad_department) : ''].filter(Boolean).join('\n');
});
const start = e => { if (props.role !== 'acting') chart.drag.start(e, { kind: 'person', id: props.p.id, as: props.role, from: props.from }); };
</script>

<!-- A person in the chart: can be dragged, except as 代理; a click shows them on the right. -->
<template>
  <button type="button" class="org-person" :class="{ sel, hit: chart.hits(p), 'is-off': !p.active }" :draggable="role !== 'acting'" :title="title"
    @dragstart.stop="start" @click.stop="chart.choose('person', p.id)">
    <Avatar :of="{ username: p.username, name: p.name }" :size="22" /><span class="org-pname">{{ p.name }}</span>
    <small v-if="lead" class="org-tag head">{{ _t('主管') }}</small>
    <small v-if="role === 'concurrent'" class="org-tag con">{{ _t('兼任') }}</small>
    <small v-if="dates" class="org-tag when" :class="{ off: !member.now }" :title="member.now ? '' : _t('不在期間內')">{{ dates }}</small>
    <small v-if="inAd" class="org-tag manual" :title="_t('AD 上的部門已改為「{0}」，組織架構沒有同名的部門：請把他拖到正確的部門，或把部門改名', inAd)">{{ _t('AD：{0}', inAd) }}</small>
    <small v-if="!role && p.manager_source === 'manual'" class="org-tag manual" :title="_t('上級是在「帳號管理」手動指定的，不依組織架構')">{{ _t('例外') }}</small>
    <small v-if="!p.active" class="org-tag offline">{{ _t('停用') }}</small>
  </button>
</template>
