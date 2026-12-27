<script setup>
import { _t } from '../../tt.js';
import Btn from '../../parts/Btn.vue';
import { theSite } from './site.js';

defineProps({ into: Number });                     // a folder of mine; none: the top of my area
const { site } = theSite();
</script>

<!-- For my own area. -->
<template>
  <Btn class="btn-sm" icon="link" @click="site.edit({ parentId: into ?? null, type: 'link' })">{{ _t('新增連結') }}</Btn>
  <Btn class="btn-sm" icon="folder" @click="site.edit({ parentId: into ?? null, type: 'folder' })">{{ _t('新增資料夾') }}</Btn>
</template>
