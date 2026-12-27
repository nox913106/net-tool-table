<script setup>
defineProps({ name: String, count: [String, Number] });
</script>

<!-- A part of the detail pane with its heading and, behind it, how many. -->
<template>
  <section class="kb-nav-sec"><div class="kb-nav-h2row"><h2 class="kb-nav-h2">{{ name }}</h2><span v-if="count != null" class="kb-nav-n">{{ count }}</span></div><slot /></section>
</template>
