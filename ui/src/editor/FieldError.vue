<script setup>
/* Under a field: why it was not saved. Changed by somebody else meanwhile: whose value to keep; no answer: 重試. */
import { computed } from 'vue';
import { _t, Icon } from '../tt.js';
import { useEditor } from './card.js';

const props = defineProps({ keys: Array, drop: Boolean });       // drop: the field has no box to press Esc in, so the message offers it
const ed = useEditor(), { kit, saver, t } = ed;
const found = computed(() => ed.refused(props.keys));
const key = computed(() => found.value[0]), why = computed(() => found.value[1]);
const theirs = computed(() => {
  const k = why.value.err.detail?.field;
  return _t('「{0}」剛被別人改成 {1}', kit.FIELD_NAMES[k] || k || '', kit.showVal(k, why.value.err.detail?.current?.[k], t.value));
});
function forget() { const k = key.value; saver.drop(k); ed.revert(k); }
</script>

<template>
  <div class="kb-ed-err-slot">
    <div v-if="found && why.kind === 'conflict'" class="kb-ed-conflict" role="alert">
      <span>{{ theirs }}</span><span class="spacer" />
      <button class="btn btn-sm" type="button" @click="saver.retry(key, true)">{{ _t('用我的') }}</button>
      <button class="btn btn-sm" type="button" @click="ed.theirs(key)">{{ _t('用對方的') }}</button>
    </div>
    <div v-else-if="found" class="kb-ed-err" role="alert">
      <template v-if="why.kind === 'net'">
        <span>{{ _t('⚠ 沒有存到（連不上伺服器），你的修改還在') }}</span>
        <button class="kb-link-btn" type="button" @click="saver.retry(key)"><Icon name="refresh" /><span>{{ _t('重試') }}</span></button>
      </template>
      <span v-else>{{ why.err.message }}</span>
      <button v-if="drop" class="kb-link-btn" type="button" @click="forget">{{ _t('放棄這次修改') }}</button>
    </div>
  </div>
</template>
