<script setup>
import { _t } from '../tt.js';

defineProps({ text: String });
</script>

<!-- The round ! that explains something when the mouse is over it (the bubble itself is drawn by common.js). -->
<template>
  <button class="help-tip" type="button" :aria-label="_t('這是什麼？') + ' ' + text" :data-tip="text">!</button>
</template>
