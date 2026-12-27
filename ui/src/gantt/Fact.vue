<script setup>
import HelpTip from '../parts/HelpTip.vue';

defineProps({ name: String, tip: String });
</script>

<!-- A row of the panel: what it is, and the value or its box. -->
<template>
  <div class="gs-f"><span>{{ name }}<HelpTip v-if="tip" :text="tip" /></span><slot /></div>
</template>
