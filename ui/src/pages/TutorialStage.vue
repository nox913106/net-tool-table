<script setup>
/* One tutorial video: the player, its title and buttons. Made anew for each video that is chosen.
   In a standalone copy the video is on the server: one download, then it plays from the copy. */
import { onBeforeUnmount, ref, watch } from 'vue';
import { _t, api, store } from '../tt.js';
import Btn from '../parts/Btn.vue';

const props = defineProps({ item: Object, play: Boolean, first: Boolean, last: Boolean });
const emit = defineEmits(['go', 'here']);

const url = `/api/tutorials/${props.item.id}/`;
const state = ref(props.item.here ? 'ready' : 'offer');       // offer → loading → ready, or back to offer (failed says why)
const start = ref(props.play);
const broken = ref(false);
const failed = ref('');
const done = ref(null);                                      // bytes downloaded; null: the download has just been asked for
const video = ref(null);

// the subtitles as this person chose last (off at first); the player's own button changes them
watch(video, v => {
  const t = v?.textTracks[0];
  if (!t) return;
  t.mode = store.get('tut-cc', false) ? 'showing' : 'disabled';
  v.textTracks.addEventListener('change', () => { if (v.isConnected) store.set('tut-cc', t.mode === 'showing'); });
});

let here = true;
onBeforeUnmount(() => { here = false; });
async function download() {
  state.value = 'loading';
  done.value = null;
  try {
    let s = await api(url + 'fetch', { method: 'POST' });
    while (s.state === 'active') {
      await new Promise(r => setTimeout(r, 400));
      if (!here) return;
      s = await api(url + 'state');
      done.value = s.done || 0;
    }
    if (s.state !== 'done') throw new Error(s.error || _t('下載失敗'));
    emit('here');
    start.value = true;
    state.value = 'ready';
  } catch (e) {
    failed.value = _t('下載沒有完成：{0}', e.message);
    state.value = 'offer';
  }
}
if (props.play && !props.item.here) download();
</script>

<template>
  <div class="tut-video">
    <p v-if="broken" class="tut-msg">{{ _t('無法播放這支影片，請重新整理頁面再試一次。') }}</p>
    <video v-else-if="state === 'ready'" ref="video" controls playsinline preload="metadata" :src="`${url}video?v=${item.rev}`" :aria-label="item.title" :autoplay="start"
      @canplay.once="start && $event.target.play().catch(() => {})" @error="broken = true">
      <track v-if="item.vtt" kind="subtitles" srclang="zh-Hant" :label="_t('中文字幕')" :src="`${url}vtt?v=${item.rev}`">
    </video>
    <div v-else-if="state === 'loading'" class="tut-msg">
      <p>{{ done === null ? _t('正在從伺服器下載…') : _t('正在從伺服器下載… {0}%', Math.floor(100 * done / item.size)) }}</p>
      <progress :max="item.size" :value="done || 0" />
    </div>
    <div v-else class="tut-msg">
      <p v-if="failed">{{ failed }}</p>
      <Btn kind="primary" icon="play" @click="download">{{ failed ? _t('重試') : _t('播放（先從伺服器下載，{0} MB）', (item.size / 1048576).toFixed(1)) }}</Btn>
    </div>
  </div>
  <h2 class="tut-title">{{ item.title }}</h2>
  <p v-if="item.desc" class="tut-desc">{{ item.desc }}</p>
  <div class="tut-actions">
    <Btn icon="chevron-left" :disabled="first" @click="emit('go', -1)">{{ _t('上一支') }}</Btn>
    <Btn icon="chevron-right" :disabled="last" @click="emit('go', 1)">{{ _t('下一支') }}</Btn>
    <span class="tut-dl">
      <template v-if="state === 'ready'">
        <Btn kind="ghost" icon="download" :href="url + 'video?download=1'" download="">{{ _t('下載影片') }}</Btn>
        <Btn v-if="item.srt" kind="ghost" icon="download" :href="url + 'srt?download=1'" download="">{{ _t('下載字幕檔') }}</Btn>
      </template>
    </span>
  </div>
</template>
