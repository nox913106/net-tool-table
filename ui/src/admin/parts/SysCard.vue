<script setup>
import { Icon } from '../../tt.js';

defineProps({ icon: String, title: String, intro: String });         // intro may hold <b> and <br>: only our own texts, never what a server says
</script>

<!-- A box of the settings: a title, what it is about, and the form. -->
<template>
  <section class="panel settings-card sys-card">
    <h3 class="settings-card-title"><Icon :name="icon" />{{ title }}</h3>
    <p v-if="intro" class="hint sys-intro" v-html="intro" />
    <slot />
  </section>
</template>
