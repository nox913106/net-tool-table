<script setup>
/* The bar above the lists: which week, by person or project, and what to do with it. */
import { computed } from 'vue';
import { _t, store } from '../../tt.js';
import Btn from '../../parts/Btn.vue';
import { S, theWeek } from './week.js';

defineProps({ depts: Array, g: Object, mine: Object });             // g: who is shown; mine: whose mail it is
const emit = defineEmits(['week', 'mail', 'excel']);
const { data, kit } = theWeek();
const w = computed(() => data.value.week);

const tip = t => t ? { title: t, 'aria-label': t } : {};
function by(k) {
  S.by = k;
  S.cur = undefined;
  S.open = null;
  store.set('weekly-by', k);
}
function dept(e) { S.dept = e.target.value; S.open = null; }
function hot() { S.hot = !S.hot; S.open = null; }
</script>

<template>
  <span class="wk-grp">
    <Btn class="btn-sm btn-icon" icon="chevron-left" v-bind="tip(_t('上一週'))" @click="emit('week', -7)" />
    <span class="wk-week"><b>W{{ w.no }}</b><span>{{ kit.range(w.from, w.to) }}</span></span>
    <Btn class="btn-sm btn-icon" icon="chevron-right" v-bind="tip(_t('下一週'))" :disabled="w.current" @click="emit('week', 7)" />
  </span>
  <span class="wk-grp">
    <Btn class="btn-sm" :aria-pressed="S.by === 'people'" @click="by('people')"><span>{{ _t('依人員') }}</span></Btn>
    <Btn class="btn-sm" :aria-pressed="S.by === 'projects'" @click="by('projects')"><span>{{ _t('依專案') }}</span></Btn>
  </span>
  <select v-if="depts.length > 1" class="select wk-dept" :aria-label="_t('部門')" :value="S.dept" @change="dept">
    <option value="">{{ _t('所有部門') }}</option><option v-for="d in depts" :key="d" :value="d">{{ d }}</option>
  </select>
  <Btn class="btn-sm" :aria-pressed="S.hot" @click="hot"><span>{{ _t('只看要討論的') }}</span></Btn>
  <span class="spacer" />
  <span class="wk-grp">
    <template v-if="!S.meet">
      <Btn class="btn-sm" icon="send" v-bind="tip(mine ? '' : _t('這一週沒有與你有關的項目'))" :disabled="!mine" @click="emit('mail')"><span>{{ _t('寄出我的週報') }}</span></Btn>
      <Btn class="btn-sm" icon="download" :disabled="!g" @click="emit('excel')"><span>{{ _t('下載 Excel') }}</span></Btn>
    </template>
    <Btn class="btn-sm btn-primary" v-bind="tip(S.meet ? '' : _t('放大文字，隱藏寄信與下載，適合投影'))" @click="S.meet = !S.meet"><span>{{ S.meet ? _t('結束開會模式') : _t('開會模式') }}</span></Btn>
  </span>
</template>
