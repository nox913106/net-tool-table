<script setup>
/* The box for a new comment: Ctrl+Enter or 送出. parent: the item or the comment it belongs to; none: on the card. */
import RichBox from '../editor/RichBox.vue';
import { _t, popupOpen } from '../tt.js';
import { useBox, useNav } from './nav.js';

const props = defineProps({ k: String, parent: Number, hint: String });
const nav = useNav(), { kit, drafts, sending } = nav, box = useBox(props.k);
const send = () => nav.send(props.k, props.parent);
function key(e) {
  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); e.stopPropagation(); send(); }
  // the text box keeps Esc from the window: close it from here (what is typed is asked about first)
  else if (e.key === 'Escape' && !kit.ime(e) && nav.onTop() && !popupOpen(e.key)) { e.preventDefault(); e.stopPropagation(); nav.requestClose(); }
}
</script>

<template>
  <div class="kb-nav-composer">
    <RichBox ref="box" class="textarea kb-nav-cin" rows="2" :data-k="k" :aria-label="_t('留言')" :placeholder="hint + (nav.people ? _t('（@ 提到同事，Ctrl+Enter 送出）') : _t('（Ctrl+Enter 送出）'))" :text="drafts.get(k)" @type="v => nav.keep(k, v)" @keydown="key" />
    <button class="btn kb-nav-send" type="button" :data-k="k + ':send'" :disabled="sending.has(k)" @click="send">{{ _t('送出') }}</button>
  </div>
</template>
