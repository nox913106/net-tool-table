<script setup>
/* The subtasks below an item (of: null: of the card), with a box to add one. */
import { computed } from 'vue';
import AddBox from './AddBox.vue';
import KidRow from './KidRow.vue';
import { useNav } from './nav.js';
import Section from './Section.vue';

const props = defineProps({ of: Number, name: String });
const nav = useNav();
const list = computed(() => nav.kidsOf(props.of ?? null)), sum = computed(() => nav.roll(props.of ?? null));
</script>

<template>
  <Section class="kb-nav-kids" :name="name" :count="list.length ? `${sum.done}/${sum.total}` : '0'">
    <div v-if="list.length" class="kb-nav-kidlist"><KidRow v-for="k in list" :key="k.id" :c="k" /></div>
    <label v-if="nav.canAdd(of ?? null)" class="kb-nav-addrow"><span aria-hidden="true">+</span><AddBox :parent="of" /></label>
  </Section>
</template>
