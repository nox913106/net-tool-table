<script setup>
/* What the page shows: the scope of the work, everything or in turn, one department. */
import { computed, inject } from 'vue';
import { _t, Icon } from '../../tt.js';

const props = defineProps({ known: Object });      // the last answer of the server: its scopes and departments
const emit = defineEmits(['mode']);
const { view, lockDept, setScope } = inject('wall');
const mode = computed(() => (view.rotate ? 'rotate' : view.dept ? 'dept' : 'all'));
const scopes = computed(() => props.known.scopes || [{ key: 'all' }, { key: 'ops' }]);
const locked = d => mode.value === 'dept' && d.department === view.dept;
const MODES = [['all', 'grid', _t('總覽'), _t('所有部門')], ['rotate', 'play', _t('輪播'), _t('總覽與各部門輪流顯示（大老闆模式）')]];
</script>

<template>
  <select class="input dash-scope-sel" :class="{ 'is-locked': view.scope !== 'all' }" :aria-label="_t('工作範圍')" :title="_t('全部工作、一般維運，或一個專案')"
          :value="scopes.some(o => o.key === view.scope) ? view.scope : 'all'" @change="setScope($event.target.value)">
    <option v-for="o in scopes" :key="o.key" :value="o.key">{{ o.key === 'all' ? _t('全部工作') : o.key === 'ops' ? _t('一般維運') : _t('專案：{0}', o.label) }}</option>
  </select>
  <div class="segmented dash-seg" role="group">
    <button v-for="[m, icon, text, title] in MODES" :key="m" type="button" :aria-pressed="mode === m" :title="title" @click="emit('mode', m)"><Icon :name="icon" /><span>{{ text }}</span></button>
  </div>
  <select class="input dash-dept-sel" :class="{ 'is-locked': mode === 'dept' }" :aria-label="_t('鎖定部門')" :title="_t('只顯示一個部門（部門主管模式）')"
          :value="known.departments.some(locked) ? view.dept : ''" @change="$event.target.value ? lockDept($event.target.value) : emit('mode', 'all')">
    <option value="">{{ mode === 'dept' ? _t('解除鎖定') : _t('鎖定部門…') }}</option>
    <option v-for="d in known.departments" :key="d.department" :value="d.department">{{ (locked(d) ? '🔒 ' : '') + d.label }}</option>
  </select>
</template>
