<script setup>
import { _t } from '../../tt.js';

const props = defineProps({ p: Object, span: Array, today: Number, day: Function });   // span: the first and the last day of the line
const of = n => `${(n / (props.span[1] - props.span[0]) * 100).toFixed(2)}%`;
const at = v => of((typeof v === 'number' ? v : props.day(v)) - props.span[0]);
const from = () => props.p.start || props.p.due;
const bar = to => ({ left: at(from()), width: of(Math.max(1, props.day(to) - props.day(from()) + 1)) });
</script>

<!-- One project on a line around today: how far it is, the dates first agreed on (thin), the next milestone, today. -->
<template>
  <div v-if="from()" class="pj-mg">
    <span class="pj-mg-b" :class="{ late: p.slip > 0 }" :style="bar(p.end || p.due)"><i :style="{ width: p.pct + '%' }" /></span>
    <span v-if="p.base_due" class="pj-mg-base" :style="bar(p.base_due)" />
    <span v-if="p.next" class="pj-mg-ms" :style="{ left: `calc(${at(p.next.due)} - 5px)` }" />
    <span class="pj-mg-today" :style="{ left: at(today) }" />
  </div>
  <span v-else class="hint">{{ _t('未排日期') }}</span>
</template>
