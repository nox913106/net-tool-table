<script setup>
import { _t } from '../../tt.js';
import Field from '../../parts/Field.vue';
import Segmented from '../../parts/Segmented.vue';
import Toggle from '../../parts/Toggle.vue';
import ValueBox from '../../parts/ValueBox.vue';
import ColorPick from '../parts/ColorPick.vue';
import IconField from '../parts/IconField.vue';
import Filters from './Filters.vue';
import TagColors from './TagColors.vue';
import Windows from './Windows.vue';

defineProps({ f: Object, word: Function, name: String });     // word(text): as it is shown to this reader; name: of the site, for the initials when it has no icon
const value = defineModel({ type: null });
const whole = v => parseInt(v, 10) || 1, hours = v => parseFloat(v) || 1;
const LISTS = { windows: Windows, tagcolors: TagColors, filters: Filters };
</script>

<!-- One setting, with the control for what it is (SETTINGS_GROUPS in admin.js). -->
<template>
  <template v-if="f.type === 'switch'">
    <div v-if="f.hint" class="switch-note"><Toggle v-model="value" :label="f.label" /><span class="hint">{{ f.hint }}</span></div>
    <Toggle v-else v-model="value" :label="f.label" />
  </template>
  <Field v-else-if="f.type === 'text'" :label="f.label" :hint="f.hint"><ValueBox v-model="value" :show="word" :placeholder="f.placeholder || ''" /></Field>
  <Field v-else-if="f.type === 'number'" :label="f.label" :hint="f.hint"><ValueBox v-model="value" type="number" min="1" :read="whole" /></Field>
  <Field v-else-if="f.type === 'hours'" :label="f.label" :hint="f.hint"><ValueBox v-model="value" type="number" min="0.5" max="200" step="0.5" :read="hours" /></Field>
  <div v-else class="field" :class="{ 'span-all': f.type in LISTS }">
    <span class="field-label">{{ f.label }}</span>
    <Segmented v-if="f.type === 'seg'" :model-value="value === 'flip' ? 'hud' : value" :options="f.options" @update:model-value="v => { value = v; }" /><!-- flip: the older name of hud -->
    <ColorPick v-else-if="f.type === 'accent'" :model-value="value === '#6366f1' ? '' : value" :none="_t('主題預設（深色：戰術綠 #10B981，淺色：墨綠 #2B4C3F）')" @update:model-value="v => { value = v; }" /><!-- the older default, counts as none -->
    <IconField v-else-if="f.type === 'icon'" v-model="value" :name="name || 'T'" />
    <component :is="LISTS[f.type]" v-else v-model="value" />
    <span v-if="f.hint" class="hint">{{ f.hint }}</span>
  </div>
</template>
