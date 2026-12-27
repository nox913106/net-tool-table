<script setup>
import { _t } from '../tt.js';
import HelpTip from '../parts/HelpTip.vue';
import { useEditor } from './card.js';
import FieldError from './FieldError.vue';

const props = defineProps({ row: Object, label: String, tip: String });    // row: useRow()
const { kit, invalid } = useEditor(), { box, open, allowed, keys } = props.row;

function key(e) {
  if (e.key !== 'Escape' || kit.ime(e) || !open.value || e.defaultPrevented) return;
  e.preventDefault(); e.stopPropagation();
  props.row.escape();
}
</script>

<!-- The frame of a row of 屬性. Slots: text (closed), form (open). -->
<template>
  <div ref="box" class="kb-ed-prop kb-ed-errable" :class="{ 'is-open': open, 'is-invalid': invalid(keys) }" @keydown="key">
    <span class="kb-ed-pl"><span>{{ label }}</span><HelpTip v-if="tip" :text="kit.TIPS[tip]" /></span>
    <div v-if="open" class="kb-ed-pe"><slot name="form" /></div>
    <button v-else-if="allowed" class="kb-ed-pv" type="button" :title="_t('點一下編輯')" @click="row.openIt()"><slot name="text" /></button>
    <span v-else class="kb-ed-pv"><slot name="text" /></span>
    <FieldError :keys="keys" />
  </div>
</template>
