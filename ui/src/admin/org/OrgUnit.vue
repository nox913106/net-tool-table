<script setup>
import { computed } from 'vue';
import { _t } from '../../tt.js';
import IconBtn from '../../parts/IconBtn.vue';
import OrgPerson from './OrgPerson.vue';
import { useChart } from './chart.js';

const props = defineProps({ u: Object, depth: Number });
const chart = useChart();
const head = computed(() => chart.person(props.u.head_id)), kids = computed(() => chart.kids(props.u.id)), people = computed(() => chart.people(props.u.id));
const known = role => chart.members(props.u.id, role).filter(m => chart.person(m.user_id));
const acting = computed(() => known('acting')), also = computed(() => known('concurrent'));
const shut = computed(() => chart.shut(props.u.id)), holds = computed(() => kids.value.length || people.value.length || chart.members(props.u.id, 'concurrent').length);
const sel = computed(() => chart.picked?.kind === 'unit' && chart.picked.id === props.u.id);
const mark = computed(() => (chart.drag.mark.at === props.u.id ? 'org-drop-' + chart.drag.mark.how : ''));
const zone = chart.drag.onUnit(() => props.u);
</script>

<!-- A department with its people and the departments below it. -->
<template>
  <div class="org-node">
    <div class="org-row" :class="[mark, { sel, hit: chart.has(u.name) }]" draggable="true" role="treeitem" :aria-expanded="!shut" :style="{ '--d': depth }" v-on="zone"
      @dragstart.self="chart.drag.start($event, { kind: 'unit', id: u.id })" @click="chart.choose('unit', u.id)">
      <button class="org-toggle" type="button" :aria-label="shut ? _t('展開') : _t('收合')" @click.stop="chart.toggle(u.id)">{{ !holds ? '·' : shut ? '▸' : '▾' }}</button>
      <span class="org-uname">{{ u.name }}</span>
      <small class="org-count" :title="_t('含下層部門的人數')">{{ chart.count(u.id) }}</small>
      <span class="org-head-slot" :class="{ vacant: !head?.active }" :title="_t('主管：把人拖到這裡設為主管')">
        <OrgPerson v-if="head" :p="head" lead />
        <span v-else class="org-vacant">{{ _t('主管出缺') }}</span>
        <small v-if="head && !head.active" class="org-tag offline">{{ _t('出缺') }}</small>
      </span>
      <span v-for="m in acting" :key="m.user_id" class="org-acting" :class="{ later: !m.now }">
        <small>{{ _t('代理') }}</small><OrgPerson :p="chart.person(m.user_id)" role="acting" :member="m" :from="u.id" />
      </span>
      <IconBtn class="org-add" icon="plus" :title="_t('新增下層部門')" @click.stop="chart.under = u.id" />
    </div>
    <template v-if="!shut">
      <div v-if="people.length || also.length" class="org-people" :style="{ '--d': depth }">
        <OrgPerson v-for="p in people" :key="p.id" :p="p" />
        <OrgPerson v-for="m in also" :key="'also' + m.user_id" :p="chart.person(m.user_id)" role="concurrent" :member="m" :from="u.id" />
      </div>
      <div v-if="kids.length" class="org-kids">
        <template v-for="k in kids" :key="k.id"><OrgUnit v-if="chart.visible(k.id)" :u="k" :depth="depth + 1" /></template>
      </div>
    </template>
  </div>
</template>
