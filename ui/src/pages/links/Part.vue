<script setup>
import { Icon } from '../../tt.js';

defineProps({ icon: String, sign: String, title: String });      // icon: of common.js; sign: of the site's own (an emoji)
</script>

<!-- A part of a page: its name (slot `icon` for a picture before it), something to do on the right (slot `action`), and what is in it. -->
<template>
  <section class="section">
    <div class="section-head">
      <h2 class="section-title"><span v-if="$slots.icon" class="section-icon is-tile"><slot name="icon" /></span><span v-else class="section-icon"><template v-if="sign">{{ sign }}</template><Icon v-else :name="icon" /></span>{{ title }}</h2>
      <slot name="action" />
    </div>
    <slot />
  </section>
</template>
