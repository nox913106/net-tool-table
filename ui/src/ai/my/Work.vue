<script setup>
/* The work of today. One of them opens 賈維斯 of its project. */
import { inject } from 'vue';
import { _t, Icon } from '../../tt.js';
import { STATUS } from '../words.js';

const { my } = inject('my');
const facts = x => [x.project, STATUS[x.status] || x.status, x.due ? _t('到期 {0}', x.due.slice(5)) : '', x.blocked ? '⛔ ' + x.blocked : ''].filter(Boolean).join(' · ');
const open = x => window.TTAIPM?.open(x.card, { target: { card: x.card, sub: x.sub } });
</script>

<template>
  <aside class="my-side">
    <h3><Icon name="calendar" />{{ _t('今天的工作（{0}）', my.work.length) }}</h3>
    <div v-if="my.work.length" class="my-works"><button v-for="x in my.work.slice(0, 40)" :key="`${x.card}:${x.sub}`" type="button" class="my-work" :class="x.blocked ? 'blocked' : { late: x.late }" @click="open(x)"><b>{{ x.title }}</b><small class="hint">{{ facts(x) }}</small></button></div>
    <p v-else class="hint">{{ _t('目前沒有進行中的工作。') }}</p>
    <p class="hint">{{ _t('點一項開啟該專案的賈維斯。卡住、逾期的排在前面。') }}</p>
  </aside>
</template>
