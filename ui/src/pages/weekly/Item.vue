<script setup>
/* One item: a line, and below it, when it is open, what More.vue shows. */
import { computed } from 'vue';
import { _t, _tc } from '../../tt.js';
import More from './More.vue';
import { S, theWeek } from './week.js';

const props = defineProps({ of: String, sec: String, g: Object, sub: Boolean });   // of: its key in data.items; sub: in an unfolded line, under its theme
const { data, kit } = theWeek();

const i = computed(() => data.value.items[props.of]);
const id = computed(() => props.sec + ':' + props.of);
const on = computed(() => S.open === id.value);

const where = computed(() => props.sub ? '' : [S.by === 'people' && i.value.project && !i.value.is_project ? i.value.project_title : '', i.value.trail].filter(Boolean).join(' › '));
const names = computed(() => S.by === 'projects' ? i.value.people.map(p => data.value.people.find(x => x.id === p)?.name).filter(Boolean).join(_t('、'))
  : props.g.id != null && i.value.lead !== props.g.id ? _tc('role', '協作') : '');
const small = computed(() => [where.value, names.value].filter(Boolean).join('　'));

const what = computed(() => {
  const x = i.value;
  if (props.sec === 'next') return [x.next_text];
  if (props.sec === 'new' || props.sec === 'plan') return [kit.madeText(x), ...(x.subs ? [kit.subsText(x)] : [])];
  return x.changed ? kit.did(x) : x.new ? [kit.madeText(x)] : x.brief.length ? [] : [_t('本週沒有異動')];
});
const warn = computed(() => props.sec === 'hot' || (props.sec !== 'next' && i.value.hot.length) ? i.value.brief : []);
</script>

<template>
  <button class="wk-row" :class="{ 'is-sub': sub }" type="button" :aria-expanded="on" @click="S.open = on ? null : id">
    <span class="wk-t"><b>{{ i.title }}</b><span v-if="i.added && (sec === 'hot' || sec === 'changed')" class="wk-new">{{ _t('新') }}</span><small v-if="small">{{ small }}</small></span>
    <span class="wk-c"><span v-for="(t, n) in what" :key="n">{{ t }}</span><span v-for="(t, n) in warn" :key="'w' + n" class="wk-late">{{ t }}</span></span>
    <span class="wk-s"><span class="wk-st" :style="{ '--c': kit.color(i.status) }">{{ i.status_text }}</span><small v-if="i.now">{{ _t('現在：{0}', i.now) }}</small></span>
    <span class="wk-d" :class="{ 'wk-late': i.late, 'wk-nil': !i.late && sec !== 'next' && !i.due_text }">{{ sec === 'next' || sec === 'plan' ? i.span : i.due_text || '—' }}</span>
  </button>
  <More v-if="on" :i="i" />
</template>
