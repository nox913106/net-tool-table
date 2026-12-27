<script setup>
import { inject } from 'vue';
import { _t } from '../../tt.js';

defineProps({ id: Number, name: String });
const { openPerson } = inject('wall');
</script>

<!-- A person: a press opens the summary (not of 未指派, which is nobody) -->
<template>
  <button v-if="id != null" type="button" class="dash-linkish" :title="_t('{0} 的摘要', name)" @click="openPerson(id)">{{ name }}</button><span v-else :title="name">{{ name }}</span>
</template>
