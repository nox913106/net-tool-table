<script setup>
defineProps({ on: Boolean });
defineEmits(['set']);
</script>

<!-- An on/off switch. It shows what `on` says: when a change is refused, `on` goes back and so does the switch. -->
<template>
  <label class="switch"><input type="checkbox" :checked="on" @change="$emit('set', $event.target.checked)"><span class="track" /><slot /></label>
</template>
