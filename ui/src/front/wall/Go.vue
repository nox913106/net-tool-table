<script setup>
import { inject } from 'vue';
import { Icon } from '../../tt.js';

defineProps({ to: String, title: String });
const { appUrl } = inject('wall');
</script>

<!-- ↗ the same thing in the board or on its page -->
<template><a class="dash-go" :href="appUrl(to)" :title="title" :aria-label="title"><Icon name="external" /></a></template>
