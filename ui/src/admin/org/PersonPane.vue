<script setup>
/* The person who was chosen: department, 上級, and what they lead. */
import { computed } from 'vue';
import { _t, Avatar } from '../../tt.js';
import Btn from '../../parts/Btn.vue';
import { useChart } from './chart.js';

const props = defineProps({ p: Object });
const chart = useChart();
const choices = computed(() => [...chart.said.units].sort((a, b) => a.path.localeCompare(b.path)));
const lines = computed(() => {
  const { p } = props, mine = role => chart.said.members.filter(m => m.user_id === p.id && m.role === role), list = names => names.join(_t('、'));
  const why = { manual: _t('（例外：在帳號管理手動指定）'), org: _t('（依組織架構）') }[p.manager_source] || (p.manager_source ? _t('（依 AD）') : '');
  const dates = m => (m.date_from || m.date_to ? _t('（{0}~{1}）', m.date_from || '…', m.date_to || '…') : '');
  return [
    [_t('上級'), p.manager_id ? chart.nameOf(p.manager_id) + why : _t('沒有上級')],
    [_t('主管'), list(chart.said.units.filter(u => u.head_id === p.id).map(u => u.name))],
    [_t('兼任'), list(mine('concurrent').map(m => chart.unit(m.unit_id)?.name))],
    [_t('代理主管'), list(mine('acting').map(m => chart.unit(m.unit_id)?.name + dates(m)))],
    [_t('AD 部門'), p.ad_department],
  ].filter(x => x[1]);
});
async function place(e) {
  const box = e.target;
  await chart.place(props.p.id, box.value ? +box.value : null);
  box.value = props.p.unit_id ?? '';              // when it was refused: where they still are
}
</script>

<template>
  <h3 class="org-pane-h"><Avatar :of="{ username: p.username, name: p.name }" :size="28" /><span>{{ p.name }}</span><small v-if="!p.active" class="org-tag offline">{{ _t('停用') }}</small></h3>
  <p class="hint">{{ p.username }}</p>
  <label class="field"><span class="field-label">{{ _t('部門') }}</span>
    <select class="select" :aria-label="_t('部門')" :value="p.unit_id ?? ''" @change="place">
      <option value="">{{ _t('（未分配）') }}</option>
      <option v-for="u in choices" :key="u.id" :value="u.id">{{ u.path }}</option>
    </select></label>
  <div v-for="[k, v] in lines" :key="k" class="org-kv"><span class="hint">{{ k }}</span><span>{{ v }}</span></div>
  <p v-if="chart.home(p) == null" class="hint">{{ _t('還沒放進組織架構：上級與部門依 AD。') }}</p>
  <div class="org-pane-foot">
    <Btn v-if="p.manager_source === 'manual'" class="btn-sm" @click="chart.follow(p)">{{ _t('上級改回依組織架構') }}</Btn>
    <Btn v-if="p.unit_id" class="btn-sm" @click="chart.place(p.id, null)">{{ _t('移到未分配') }}</Btn>
  </div>
</template>
