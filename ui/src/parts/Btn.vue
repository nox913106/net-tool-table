<script setup>
import { Icon } from '../tt.js';

defineProps({ icon: String, href: String, kind: String });   // kind: primary | ghost
</script>

<!-- A button, or a link that looks like one when it has an href. -->
<template>
  <a v-if="href" class="btn" :class="kind && 'btn-' + kind" :href="href"><Icon v-if="icon" :name="icon" /><slot /></a>
  <button v-else type="button" class="btn" :class="kind && 'btn-' + kind"><Icon v-if="icon" :name="icon" /><slot /></button>
</template>
