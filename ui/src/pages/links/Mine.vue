<script setup>
import { _t, svg } from '../../tt.js';
import AddButtons from './AddButtons.vue';
import Cards from './Cards.vue';
import Part from './Part.vue';
import { theSite } from './site.js';

defineProps({ nodes: Array });
const { site } = theSite();
const hint = _t('{0}<span>這裡只有你看得到：放自己常用的連結，{1}。也可以把網址直接拖進來。</span>', svg('star'), site.me.auth === false ? _t('會同步到伺服器上你的個人區') : _t('單機版連線後也會同步過去'));
</script>

<!-- 個人區: what only I see. -->
<template>
  <Part class="section-personal" icon="user" :title="_t('個人區')">
    <template #action><div class="section-actions"><AddButtons /></div></template>
    <Cards v-if="nodes.length" :nodes="nodes" grid />
    <!-- eslint-disable-next-line vue/no-v-html -- an icon and a translated text -->
    <div v-else class="hint-card" v-html="hint" />
  </Part>
</template>
