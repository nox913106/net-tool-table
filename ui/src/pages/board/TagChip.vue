<script setup>
import { _t, tagHue } from '../../tt.js';

defineProps({ tag: Object });                     // { name, on: the board shows only this one, color: chosen by the administration }
</script>

<!-- A tag; pressed, the board shows only its cards, or all of them again. -->
<template>
  <button type="button" class="kb-tag" :class="{ on: tag.on, custom: tag.color }" :style="tag.color ? { '--tag-c': tag.color } : { '--tag-h': tagHue(tag.name) }" :title="tag.on ? _t('取消篩選 #{0}', tag.name) : _t('只看標籤 #{0}', tag.name)">
    <span class="kb-tag-hash">#</span><span>{{ tag.name }}</span>
  </button>
</template>
