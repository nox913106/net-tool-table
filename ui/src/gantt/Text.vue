<script setup>
/* 說明: stored with its button. What is typed and not stored yet is kept (g.drafts): it is there again when the item is. */
import { computed, nextTick, ref, watch } from 'vue';
import { _t } from '../tt.js';
import Btn from '../parts/Btn.vue';
import Rich from '../parts/Rich.vue';
import RichBox from '../editor/RichBox.vue';

const props = defineProps({ g: Object, x: Object, edit: Boolean });
const { g } = props, { key } = props.x, box = ref(null);
const stored = ref(undefined), was = ref(null), may = ref(false);         // the text (undefined: being read, null: cannot be read); as the server has it
const draft = ref(g.drafts.get(key) ?? null);
const canEdit = computed(() => props.edit && may.value);
function show(text, able, raw) {
  const other = stored.value !== undefined && text !== stored.value;
  stored.value = text; may.value = able; was.value = raw;
  if (other && draft.value === null) nextTick(() => box.value?.set(text));                              // changed by somebody else
}
let turn = 0;
watch(() => props.x, x => {
  const mine = ++turn;
  if (x.kind === 't') show(x.card?.description || '', x.card?.can_edit_body !== false, x.card?.description);
  else g.textOf(x, (...now) => { if (mine === turn) show(...now); });
}, { immediate: true });
function type(v) {
  draft.value = v === stored.value ? null : v;
  if (draft.value === null) g.drafts.delete(key); else g.drafts.set(key, v);
}
async function save() {
  const v = draft.value;
  if (await g.saveText(props.x, v, was.value) && draft.value === v) { stored.value = v; draft.value = null; g.drafts.delete(key); }
  await g.refresh();
}
</script>

<template>
  <div class="gs-descbox">
    <p v-if="stored === undefined" class="hint">{{ _t('讀取中…') }}</p>
    <p v-else-if="stored === null" class="hint">{{ _t('無法讀取資料') }}</p>
    <template v-else-if="canEdit">
      <RichBox ref="box" class="textarea gs-desc-in" rows="4" people :text="draft ?? stored" :placeholder="_t('細節、步驟、注意事項…（輸入 @ 提到同事）')" @type="type" />
      <div class="gs-actions-inline"><Btn class="btn-sm" kind="primary" icon="check" :hidden="draft === null" @click="save">{{ _t('儲存說明') }}</Btn></div>
    </template>
    <Rich v-else-if="stored" class="gs-desc" :text="stored" :names="[]" />
    <p v-else class="hint">{{ _t('沒有說明') }}</p>
  </div>
</template>
