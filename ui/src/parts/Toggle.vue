<script setup>
import Switch from './Switch.vue';

defineProps({ label: String });
const on = defineModel({ type: Boolean });
</script>

<!-- A switch of a form, with its text; stored with the rest of the form. -->
<template>
  <Switch :on="on" @set="on = $event"><span>{{ label }}</span></Switch>
</template>
