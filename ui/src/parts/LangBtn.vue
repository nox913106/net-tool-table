<script setup>
import { says, short, switchLang } from '../lang.js';
</script>

<!-- The other language, in that language -->
<template><button type="button" :title="says" :aria-label="says" @click="switchLang">{{ short }}</button></template>
