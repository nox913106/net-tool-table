<script setup>
/* A small window under a button of the list. It stays there when the page is scrolled or the list is drawn again; a click elsewhere or Esc closes it. */
import { onBeforeUnmount, onMounted, onUpdated, ref } from 'vue';
import { _t, popupOpen } from '../../../tt.js';
import Btn from '../../../parts/Btn.vue';

const props = defineProps({ at: Function, name: String, title: String, ime: Function });       // at(): the button (another element once its line was drawn anew); title: of what
const emit = defineEmits(['close']);                             // close(true): the focus goes back to the button
const box = ref(null), where = ref({});

function place() {
  const b = props.at();
  if (!b || !box.value) return;
  const r = b.getBoundingClientRect(), w = Math.min(320, innerWidth - 16), h = box.value.offsetHeight, below = r.bottom + 4;
  const next = { width: `${w}px`, left: `${Math.max(8, Math.min(r.left, innerWidth - w - 8))}px`,
    top: `${below + h > innerHeight - 8 && r.top - h - 4 > 8 ? r.top - h - 4 : Math.max(8, Math.min(below, innerHeight - h - 8))}px` };
  if (Object.keys(next).some(k => next[k] !== where.value[k])) where.value = next;
}
const size = new ResizeObserver(place);
const beside = e => { if (!box.value.contains(e.target) && !props.at()?.contains(e.target) && !e.target.closest?.('.mention-pop')) emit('close', false); };
function escape(e) {
  if (props.ime(e) || popupOpen(e.key)) return;                  // the list of names closes first
  e.preventDefault(); e.stopPropagation();
  emit('close', true);
}
onMounted(() => {
  place();
  size.observe(box.value);
  addEventListener('resize', place);
  addEventListener('scroll', place, true);
  document.addEventListener('mousedown', beside, true);
});
onUpdated(place);
onBeforeUnmount(() => {
  size.disconnect();
  removeEventListener('resize', place);
  removeEventListener('scroll', place, true);
  document.removeEventListener('mousedown', beside, true);
});
defineExpose({ place });
</script>

<template>
  <Teleport to="body">
    <div ref="box" class="tg-pop" role="dialog" :aria-label="name" :style="where" @keydown.esc="escape">
      <div class="tg-pop-head"><b>{{ name }}</b><span class="hint">{{ title }}</span></div>
      <slot />
      <div class="tg-pop-foot"><Btn class="btn-sm" kind="primary" @click="$emit('close', true)">{{ _t('完成') }}</Btn></div>
    </div>
  </Teleport>
</template>
