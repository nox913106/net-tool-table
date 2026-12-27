<script setup>
/* The photos for the 日報: which of them, in what order, and their words. */
import { ref } from 'vue';
import { _t } from '../tt.js';
import keepFocus from '../focus.js';
import TextBox from '../parts/TextBox.vue';

const photos = defineModel({ type: Array }), box = ref(null);
keepFocus(box);
const set = (p, key, v) => { p[key] = v; };
function move(i, by) { photos.value.splice(i + by, 0, photos.value.splice(i, 1)[0]); }
</script>

<template>
  <div ref="box" class="dr-photos">
    <div v-for="(p, i) in photos" :key="p.id" class="dr-photo" :class="{ off: p.include === false }">
      <img :src="p.url" :alt="p.caption || ''" loading="lazy">
      <div class="dr-photo-tools">
        <label class="dr-check"><input type="checkbox" :checked="p.include !== false" :aria-label="_t('放進日報')" @change="set(p, 'include', $event.target.checked)"><span>{{ _t('放進日報') }}</span></label>
        <button class="icon-btn" type="button" :data-key="'up' + p.id" :aria-label="_t('往前')" :disabled="i === 0" @click="move(i, -1)">▲</button>
        <button class="icon-btn" type="button" :data-key="'down' + p.id" :aria-label="_t('往後')" :disabled="i === photos.length - 1" @click="move(i, 1)">▼</button>
      </div>
      <TextBox class="input-sm" :placeholder="_t('照片說明')" :aria-label="_t('照片說明')" :model-value="p.caption ?? ''" @update:model-value="v => set(p, 'caption', v)" />
    </div>
    <p v-if="!photos.length" class="hint">{{ _t('期間內這些卡片與留言沒有圖片。在卡片或留言貼上截圖後，按「重新帶入」。') }}</p>
  </div>
</template>
