<script setup>
/* 專案進度: how far each project is, and what comes next in it. */
import { computed, inject } from 'vue';
import { _t } from '../../tt.js';
import Go from './Go.vue';
import Panel from './Panel.vue';
import { deptName } from './words.js';

const props = defineProps({ of: Object });
const { view, data, deptOf, lockDept, setScope } = inject('wall');
const list = computed(() => (props.of ? data.value.projects.filter(p => p.depts.includes(props.of.department)) : data.value.projects));
const mine = p => view.scope === `project:${p.id}`;
const md = iso => { const [, m, d] = iso.split('-'); return `${+m}/${+d}`; };
</script>

<template>
  <Panel class="dash-proj" icon="flag" :title="_t('專案進度')">
    <template v-if="data.project_mode === 'anon'" #extra><span class="muted">{{ _t('專案名稱已隱藏') }}</span></template>
    <div v-if="list.length" class="dash-projects">
      <div v-for="p in list" :key="p.id" class="dash-project" :class="{ 'is-late': p.slip > 0, 'is-pick': mine(p) }">
        <div class="dash-project-head">
          <button type="button" class="dash-linkish dash-project-name" :title="mine(p) ? _t('回到全部工作') : _t('只看這個專案的工作')" @click="setScope(mine(p) ? 'all' : `project:${p.id}`)">{{ p.label }}</button>
          <Go :to="`/#/project/${p.id}`" :title="_t('開啟專案頁')" />
          <span class="dash-chip" :class="p.slip > 0 ? 'bad' : 'good'">{{ p.slip > 0 ? _t('落後 {0} 天', p.slip) : p.slip === null ? _t('未設基準線') : _t('準時') }}</span>
          <span v-if="p.problems" class="dash-chip warn">{{ _t('{0} 項問題', p.problems) }}</span>
        </div>
        <div class="dash-progress"><i :style="{ width: p.pct + '%' }"></i><span>{{ p.pct }}%</span></div>
        <div class="dash-project-meta">
          <span v-if="p.next_due">{{ _t('下個里程碑 {0}', md(p.next_due)) + (p.next ? ` · ${p.next}` : '') }}</span>
          <span v-if="p.due">{{ _t('預計完成 {0}', md(p.due)) }}</span>
          <span>{{ _t('{0} 項未完成', p.open) }}</span>
          <span v-if="!of" class="dash-project-depts"><template v-for="(d, i) in p.depts" :key="d">{{ i ? _t('、') : '' }}<button v-if="deptOf(d)" type="button" class="dash-linkish" @click="lockDept(d)">{{ deptOf(d).label }}</button><template v-else>{{ deptName(d) }}</template></template></span>
        </div>
      </div>
    </div>
    <div v-else class="dash-empty">{{ of ? _t('這個部門沒有進行中的專案') : _t('沒有進行中的專案') }}</div>
  </Panel>
</template>
