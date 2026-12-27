<script setup>
/* One lower item in the detail pane: number, status, name, who, due, ›. */
import { computed } from 'vue';
import { Avatar, lang } from '../tt.js';
import { useNav } from './nav.js';

const props = defineProps({ c: Object });
const nav = useNav(), { STATUS } = nav.kit;
const key = computed(() => nav.statusOf(props.c)), st = computed(() => STATUS[key.value] || STATUS.new);
const who = computed(() => (nav.people ? nav.view(props.c, 'assignee') : null));
</script>

<template>
  <button class="kb-nav-kid" :class="{ 'is-closed': nav.isClosed(key) }" type="button" :style="{ '--c': st.color }" :data-k="'kid:' + c.id" @click="nav.go(c.id)">
    <span class="kb-nav-code">{{ nav.codeOf(c) }}</span><span class="kb-nav-kst">{{ lang === 'en' ? st.label : st.zh }}</span><span class="kb-nav-rtitle">{{ nav.titleOf(c) }}</span>
    <template v-if="nav.people"><Avatar v-if="who" :of="who" :size="18" /><span v-else class="kb-nav-nobody" aria-hidden="true" /></template>
    <span class="kb-nav-kdue" :class="{ 'is-late': nav.lateOf(c) }">{{ nav.short(nav.view(c, 'due_at')) }}</span><span class="kb-nav-more" aria-hidden="true">›</span>
  </button>
</template>
