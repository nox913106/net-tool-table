<script setup>
/* The card on top of the first column: status, kind, name, a bar of the states of all subtasks, done of all, how many are late, from – to. */
import { computed } from 'vue';
import { _t, lang } from '../tt.js';
import { useNav } from './nav.js';

const nav = useNav(), { t, kit, items } = nav, { STATUS } = kit;
const st = computed(() => STATUS[t.value.status] || STATUS.new), sum = computed(() => nav.roll(null));
const bar = computed(() => ['complete', 'ongoing', 'pending', 'onhold', 'new', 'planning'].map(key => ({ key, n: items.value.items.filter(c => nav.statusOf(c) === key).length })).filter(x => x.n));
const days = f => items.value.items.map(c => nav.view(c, f)).filter(Boolean).sort();
const from = computed(() => days('start_at')[0] || t.value.start_at), to = computed(() => days('due_at').at(-1) || t.value.due_at);
</script>

<template>
  <button class="kb-nav-chead" type="button" data-k="card" :title="_t('整張卡片')" @click="nav.go(null)">
    <span class="kb-nav-chead-top"><span class="kb-nav-stchip" :style="{ '--c': st.color }">{{ lang === 'en' ? st.label : st.zh }}</span><span class="kb-nav-kind">{{ kit.isProject(t) ? _t('主卡・專案') : _t('主卡・維運') }}</span></span>
    <span class="kb-nav-chead-t">{{ t.title }}</span>
    <span v-if="sum.total" class="kb-nav-stbar" aria-hidden="true"><span v-for="x in bar" :key="x.key" :style="{ flex: String(x.n), '--c': STATUS[x.key].color }" /></span>
    <span class="kb-nav-stat"><span>{{ sum.done }}/{{ sum.total }}</span><span v-if="sum.late" class="is-late">{{ _t('逾期 {0}', sum.late) }}</span><span v-if="from || to">{{ nav.short(from) || '—' }} → {{ nav.short(to) || '—' }}</span></span>
  </button>
</template>
