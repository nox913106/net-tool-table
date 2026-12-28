<script setup>
/* Who runs the project (PM) and how many take part, below its title; pressed, the dialog to change that. */
import { computed, ref } from 'vue';
import { _t, Icon, nameOf } from '../../tt.js';
import PeopleBox from './PeopleBox.vue';

const props = defineProps({ card: Object, board: Object });
const open = ref(false);
const now = computed(() => (props.card.pms || []).filter(p => p.active));
</script>

<template>
  <div class="pj-ppl-line">
    <span>{{ now.length ? `PM ${now.map(nameOf).join(_t('、'))}` : _t('還沒有 PM') }}<template v-if="card.members?.length">{{ _t(' · 成員 {0} 人', card.members.length) }}</template></span>
    <button class="pj-base-btn is-text" type="button" @click="open = true"><Icon name="users" />{{ _t('PM 與成員') }}</button>
    <PeopleBox v-if="open" :card="card" :board="board" @close="open = false" />
  </div>
</template>
