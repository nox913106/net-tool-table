<script setup>
/* ＋ 新增: Enter adds a subtask below `parent` (null: on the card). col: the one at the end of a column. */
import { computed, nextTick, ref } from 'vue';
import { _t } from '../tt.js';
import { useNav } from './nav.js';

const props = defineProps({ parent: Number, col: Boolean });
const nav = useNav(), { kit, drafts } = nav;
const k = `add:${props.col ? 'col' : 'detail'}:${props.parent ?? 'card'}`, box = ref(null), busy = ref(false);
const label = computed(() => {
  const p = nav.item(props.parent);
  if (props.col) return p ? _t('＋ 新增 {0} 的子任務，按 Enter', nav.nameOf(p)) : _t('＋ 新增子任務，按 Enter');
  return p ? _t('新增 {0} 的下層子任務，按 Enter', nav.nameOf(p)) : _t('新增子任務，按 Enter');
});
async function key(e) {
  if (kit.ime(e)) return;
  if (e.key === 'Escape' && e.target.value) { e.preventDefault(); e.stopPropagation(); drafts.delete(k); return; }
  const title = e.target.value.trim();
  if (e.key !== 'Enter' || !title) return;
  e.preventDefault(); e.stopPropagation();
  busy.value = true;
  await nav.add(props.parent, title, k);
  busy.value = false;
  await nextTick();
  if (box.value) nav.focusOn(k, { late: true });
}
</script>

<template>
  <input ref="box" class="kb-nav-addin" maxlength="200" :placeholder="label" :aria-label="label" :data-k="k" :disabled="busy" :value="drafts.get(k) || ''" @input="nav.keep(k, $event.target.value)" @keydown="key">
</template>
