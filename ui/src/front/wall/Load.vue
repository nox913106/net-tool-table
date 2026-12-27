<script setup>
/* 人員負載: hours of the estimates in each of the next six weeks. */
import { computed, inject } from 'vue';
import { _t } from '../../tt.js';
import Name from './Name.vue';
import Panel from './Panel.vue';
import { heat } from './heat.js';

const props = defineProps({ of: Object });
const { data, deptOf } = inject('wall');
const load = computed(() => data.value.load);
const rows = computed(() => load.value.people.filter(r => !props.of || r.dept === props.of.department));
const weeks = computed(() => Array.from({ length: 6 }, (_, i) => { const d = new Date(load.value.week0 + 'T00:00'); d.setDate(d.getDate() + i * 7); return i ? `${d.getMonth() + 1}/${d.getDate()}` : _t('本週'); }));
</script>

<template>
  <Panel class="dash-load" icon="users" :title="_t('人員負載（預估工時，依到期週）')">
    <template #extra><span class="dash-heat-key">{{ _t('上限 {0} 小時／週', load.limit) }}<i v-for="l in 4" :key="l" class="dash-heat" :class="'l' + l"></i></span></template>
    <div v-if="rows.length" class="dash-heat-wrap">
      <table class="dash-heat-table">
        <thead><tr><th>{{ _t('人員') }}</th><th v-for="(w, i) in weeks" :key="i">{{ w }}</th></tr></thead>
        <tbody>
          <tr v-for="r in rows" :key="r.id" :class="{ 'is-over': r.over }">
            <th><Name :id="r.id" :name="r.name" /><small v-if="!of">{{ deptOf(r.dept)?.label || r.dept }}</small></th>
            <td v-for="(h, i) in r.hours" :key="i" class="dash-heat" :class="heat(h, load.limit)" :title="_t('{0} 小時（上限 {1}）', h, load.limit)"><span v-if="h">{{ h % 1 ? h.toFixed(1) : h }}</span></td>
          </tr>
        </tbody>
      </table>
    </div>
    <div v-else class="dash-empty">{{ _t('未來 6 週沒有排定到期的工作') }}</div>
  </Panel>
</template>
