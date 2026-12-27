<script setup>
/* 輪播: the pages in turn, each for so many seconds; by hand with the buttons, the arrow keys and the space bar. */
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { _t } from '../../tt.js';
import IconBtn from '../../parts/IconBtn.vue';

const props = defineProps({ page: Number, names: Array, seconds: Number, keys: Boolean });      // keys: not while a dialog is open
const emit = defineEmits(['turn']);
const paused = ref(false), now = ref(Date.now()), started = ref(now.value);
const left = computed(() => Math.max(0, props.seconds - (now.value - started.value) / 1000));
const says = computed(() => (paused.value ? _t('已暫停') : _t('{0} 秒後：{1}', Math.ceil(left.value), props.names[(props.page + 1) % props.names.length])));
const again = () => { started.value = now.value = Date.now(); };
watch(() => props.page, again);
const go = i => { again(); emit('turn', i); };
const step = d => go((props.page + d + props.names.length) % props.names.length);
const stop = () => { paused.value = !paused.value; again(); };
const timer = setInterval(() => {
  now.value = Date.now();
  if (!paused.value && now.value - started.value >= props.seconds * 1000) step(1);
}, 250);
function key(e) {
  if (!props.keys || e.target.closest('input, select, textarea')) return;
  if (e.key === 'ArrowRight') step(1);
  else if (e.key === 'ArrowLeft') step(-1);
  else if (e.key === ' ' && !e.target.closest('button, a, [role=button]')) { e.preventDefault(); stop(); }      // on one of those the space bar presses it
}
document.addEventListener('keydown', key);
onBeforeUnmount(() => { clearInterval(timer); document.removeEventListener('keydown', key); });
</script>

<template>
  <div id="dash-rotor" class="dash-rotor">
    <div class="dash-rotor-bar" :style="{ width: (paused ? 100 : 100 - left / seconds * 100) + '%' }"></div>
    <div class="dash-rotor-row">
      <IconBtn icon="chevron-left" :title="_t('上一個')" @click="step(-1)" />
      <IconBtn :icon="paused ? 'play' : 'pause'" :title="paused ? _t('繼續輪播') : _t('暫停')" @click="stop" />
      <IconBtn icon="chevron-right" :title="_t('下一個')" @click="step(1)" />
      <span class="dash-rotor-pages"><button v-for="(name, i) in names" :key="i" type="button" class="dash-rotor-dot" :class="{ on: i === page }" @click="go(i)">{{ name }}</button></span>
      <span class="dash-rotor-left">{{ says }}</span>
    </div>
  </div>
</template>
