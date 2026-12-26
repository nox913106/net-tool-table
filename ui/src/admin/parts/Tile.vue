<script setup>
import { ref } from 'vue';
import { Icon, iconUrl, initials, isIconFile } from '../../tt.js';

defineProps({ icon: String, name: String, color: String, folder: Boolean, size: { type: Number, default: 44 } });
const broken = ref('');                           // a picture that is not there
</script>

<!-- The icon of a folder or link, as TT.tile draws it: a picture of the library, an emoji, else a folder or the initials of its name. -->
<template>
  <span class="tile" :style="{ '--tile': size + 'px', '--tile-color': color || null }">
    <img v-if="isIconFile(icon) && broken !== icon" :src="iconUrl(icon)" alt="" loading="lazy" decoding="async" @error="broken = icon">
    <span v-else-if="icon && !isIconFile(icon)" class="emoji">{{ icon }}</span>
    <Icon v-else-if="folder" name="folder" />
    <span v-else class="initials">{{ initials(name) }}</span>
  </span>
</template>
