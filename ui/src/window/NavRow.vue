<script setup>
/* One item in a column: status, number, name, who, how many below are done (or the due date), ›. */
import { computed } from 'vue';
import { _t, Avatar } from '../tt.js';
import { useNav } from './nav.js';

const props = defineProps({ c: Object, on: Boolean });
const nav = useNav(), { kit } = nav;
const has = computed(() => nav.kidsOf(props.c.id).length > 0), sum = computed(() => (has.value ? nav.roll(props.c.id) : null));
const key = computed(() => nav.statusOf(props.c)), code = computed(() => nav.codeOf(props.c)), title = computed(() => nav.titleOf(props.c));
const who = computed(() => (nav.people ? nav.view(props.c, 'assignee') : null));
</script>

<template>
  <button class="kb-nav-row" :class="{ 'is-on': on, 'is-closed': nav.isClosed(key) }" type="button" :style="{ '--c': nav.colorOf(key) }" :data-k="'row:' + c.id" :aria-current="on ? 'true' : null"
    :title="_t('{0}（{1}）', (code ? code + ' ' : '') + title, kit.stName(kit.STATUS[key] || kit.STATUS.new))" @click="nav.go(c.id)">
    <span class="kb-nav-dot" aria-hidden="true" /><span v-if="code" class="kb-nav-code">{{ code }}</span><span class="kb-nav-rtitle">{{ title }}</span><Avatar v-if="who" :of="who" :size="18" />
    <span class="kb-nav-meta" :class="{ 'is-late': nav.lateOf(c) || sum?.late }">{{ has ? `${sum.done}/${sum.total}` : nav.short(nav.view(c, 'due_at')) }}</span><span class="kb-nav-more" aria-hidden="true">{{ has ? '›' : '' }}</span>
  </button>
</template>
