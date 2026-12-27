<script setup>
/* The summary of one person, over the page. It goes with the numbers: new ones are shown in it too. */
import { computed, inject, onBeforeUnmount } from 'vue';
import { _t, Avatar } from '../../tt.js';
import Btn from '../../parts/Btn.vue';
import IconBtn from '../../parts/IconBtn.vue';
import DueBig from './DueBig.vue';
import Go from './Go.vue';
import { heat } from './heat.js';
import { LABEL } from './words.js';

const props = defineProps({ id: Number });
const emit = defineEmits(['close']);
const { data, accounts, appUrl, kind, lockDept } = inject('wall');
const dept = computed(() => data.value.departments.find(d => d.people.some(p => p.id === props.id)));
const p = computed(() => dept.value?.people.find(x => x.id === props.id));
const load = computed(() => data.value.load?.people.find(r => r.id === props.id));
const name = computed(() => p.value?.name || load.value?.name || '');
const rows = computed(() => data.value.statuses.map(s => [s, p.value?.counts[s] || 0]).filter(([, n]) => n));
const max = computed(() => Math.max(1, ...rows.value.map(([, n]) => n)));
const key = e => { if (e.key === 'Escape') emit('close'); };
document.addEventListener('keydown', key);
onBeforeUnmount(() => document.removeEventListener('keydown', key));
</script>

<template>
  <div v-if="p || load" class="modal dash-modal" @mousedown.self="emit('close')">
    <div class="dash-drawer glass" role="dialog" aria-modal="true" :aria-label="name">
      <header>
        <div class="dash-who"><Avatar :of="{ name, username: name }" :size="40" /><div><h2>{{ name }}</h2><button v-if="dept" type="button" class="dash-linkish" @click="emit('close'); lockDept(dept.department)">{{ dept.label }}</button></div></div>
        <IconBtn icon="x" :aria-label="_t('關閉面板')" @click="emit('close')" />
      </header>
      <div class="dash-drawer-sec"><h3>{{ data.unit === 'item' ? _t('工作項目') : _t('卡片') }}</h3>
        <div v-for="[s, n] in rows" :key="s" class="dash-drawer-row" :style="{ '--st': LABEL[s][1] }">
          <span>{{ LABEL[s][0] }}</span><span class="dash-bar" :style="{ '--w': n / max * 100 + '%' }"><i :style="{ flex: 1, background: LABEL[s][1] }"></i></span><b>{{ n }}</b><Go :to="`/#/board?user=${id}&status=${s}${kind}`" :title="_t('在看板開啟「{0}」', LABEL[s][0])" />
        </div>
        <div v-if="!rows.length" class="dash-empty">{{ _t('目前沒有卡片') }}</div>
      </div>
      <div v-if="p" class="dash-drawer-sec"><h3>{{ _t('到期') }}</h3><DueBig :due="p.due" /></div>
      <div v-if="load" class="dash-drawer-sec"><h3>{{ _t('預估工時（依到期週）') }}</h3>
        <div class="dash-drawer-weeks"><span v-for="(h, i) in load.hours" :key="i" class="dash-heat" :class="heat(h, data.load.limit)"><small>{{ i ? _t('第 {0} 週', i + 1) : _t('本週') }}</small>{{ h }}</span></div>
      </div>
      <footer><Btn icon="kanban" kind="primary" :href="appUrl(`/#/board?user=${id}${kind}`)">{{ _t('在看板查看他的卡片') }}</Btn><span class="hint">{{ accounts ? _t('需要登入，依看板權限顯示') : '' }}</span></footer>
    </div>
  </div>
</template>
