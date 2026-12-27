<script setup>
defineProps({ name: String, of: String, bad: Boolean });
</script>

<!-- A field of a subtask with its name above it; bad: its value was refused. -->
<template>
  <div class="kb-sf-f" :class="{ 'is-invalid': bad }" :data-f="of"><span class="kb-sf-l">{{ name }}</span><slot /></div>
</template>
