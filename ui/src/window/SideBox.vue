<script setup>
/* A box beside the item that opens and closes; closed or not, it says how things stand. */
import HelpTip from '../parts/HelpTip.vue';

defineProps({ id: String, name: String, state: String, look: String, tip: String });
const open = defineModel('open', { type: Boolean });
</script>

<template>
  <section class="kb-nav-sbox" :class="id">
    <div class="kb-nav-shead">
      <button class="kb-nav-stoggle" type="button" :aria-expanded="open" :data-k="'toggle:' + id" @click="open = !open">
        <span class="kb-nav-chev" aria-hidden="true">{{ open ? '▾' : '▸' }}</span><span class="kb-nav-sname">{{ name }}</span><span v-if="state" class="kb-nav-sstate" :class="look">{{ state }}</span>
      </button><HelpTip v-if="tip" :text="tip" />
    </div>
    <div v-if="open" class="kb-nav-sbody"><slot /></div>
  </section>
</template>
