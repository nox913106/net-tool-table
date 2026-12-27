<script setup>
/* What a column belongs to, on top of it: an item, or (c: null) the card. Number, name, done of all, how many are late, due. */
import { computed } from 'vue';
import { _t } from '../tt.js';
import { useNav } from './nav.js';

const props = defineProps({ c: Object, on: Boolean });
const nav = useNav(), { t } = nav;
const sum = computed(() => nav.roll(props.c?.id ?? null)), due = computed(() => (props.c ? nav.view(props.c, 'due_at') : t.value.due_at)), code = computed(() => nav.codeOf(props.c));
</script>

<template>
  <button class="kb-nav-nhead" :class="{ 'is-on': on }" type="button" :data-k="'head:' + (c ? c.id : 'card')" @click="nav.go(c ? c.id : null)">
    <span class="kb-nav-nhead-t"><span v-if="code" class="kb-nav-code">{{ code }}</span><b>{{ c ? nav.titleOf(c) : t.title }}</b></span>
    <span class="kb-nav-stat"><span>{{ sum.done }}/{{ sum.total }}</span><span v-if="sum.late" class="is-late">{{ _t('逾期 {0}', sum.late) }}</span><span v-if="due">{{ _t('到期 {0}', nav.short(due)) }}</span></span>
  </button>
</template>
