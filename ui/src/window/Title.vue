<script setup>
/* The name of the item; pressed, a box: Enter or leaving it saves, Esc puts it back. */
import { computed } from 'vue';
import { _t } from '../tt.js';
import { useNav } from './nav.js';

const props = defineProps({ c: Object });
const nav = useNav(), { kit, drafts, titleEditing } = nav;
const id = props.c.id, k = `title:${id}`, can = computed(() => !!props.c.task.can_edit && !nav.hist()), name = computed(() => nav.titleOf(props.c));
function key(e) {
  if ((e.key !== 'Enter' && e.key !== 'Escape') || kit.ime(e)) return;
  e.preventDefault(); e.stopPropagation();
  if (e.key === 'Enter') nav.commitTitle(); else nav.endTitle(true);
}
/** not when only the browser window is left; and not before what is being pressed was pressed: the line would move */
function left(e) {
  const box = e.target;
  kit.afterPress(() => { if (box.isConnected && titleEditing.value === id && document.hasFocus() && document.activeElement !== box) nav.commitTitle(false); });      // gone: Esc, and maybe opened again since
}
</script>

<template>
  <input v-if="can && titleEditing === id" class="input kb-nav-title-in" maxlength="200" :aria-label="_t('子任務名稱')" :data-k="k" :value="drafts.get(k) ?? name" @input="drafts.set(k, $event.target.value)" @keydown="key" @blur="left">
  <h1 v-else-if="can" class="kb-nav-title can-edit" tabindex="0" role="button" data-k="h1" :title="_t('點一下編輯')" @click="nav.editTitle(c)" @keydown.enter.prevent="nav.editTitle(c)" @keydown.space.prevent="nav.editTitle(c)">{{ name }}</h1>
  <h1 v-else class="kb-nav-title" tabindex="-1" data-k="h1">{{ name }}</h1>
</template>
