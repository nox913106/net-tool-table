<script setup>
import { Icon } from '../tt.js';

defineProps({ icon: String, name: String });
</script>

<!-- A small action next to a comment. -->
<template>
  <button class="kb-link-btn" type="button" :title="name"><Icon :name="icon" /><span>{{ name }}</span></button>
</template>
