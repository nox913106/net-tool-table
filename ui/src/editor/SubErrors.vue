<script setup>
/* Why fields of a subtask were not saved, and what can be done about it. fails: subtaskSaver.failed(id) */
import { _t, Icon } from '../tt.js';
import { useEditor } from './card.js';

const props = defineProps({ c: Object, fails: Array });
const ed = useEditor(), { kit } = ed, th = ed.threads.value, { saver } = th;
const names = kit.SUB_NAMES;
function theirs(key, { detail }) {
  const f = detail?.field || key;
  return _t('「{0}」剛被別人改成 {1}', names[f] || f, kit.subValue(f, detail?.current?.[f]));
}
const again = (key, mine) => saver.retry(props.c.id, key, mine), drop = key => saver.drop(props.c.id, key);
function takeTheirs(key) { drop(key); th.refreshNow(); }
</script>

<template>
  <template v-for="[key, { err, kind }] in fails" :key="key">
    <div v-if="kind === 'conflict'" class="kb-ed-conflict" role="alert">
      <span>{{ theirs(key, err) }}</span><span class="spacer" />
      <button class="btn btn-sm" type="button" @click="again(key, true)">{{ _t('用我的') }}</button>
      <button class="btn btn-sm" type="button" @click="takeTheirs(key)">{{ _t('用對方的') }}</button>
    </div>
    <div v-else class="kb-ed-err" role="alert">
      <span>{{ kind === 'net' ? _t('⚠ 沒有存到（連不上伺服器），你的修改還在') : _t('{0}：{1}', names[key] || key, err.message) }}</span>
      <button v-if="kind === 'net'" class="kb-link-btn" type="button" @click="again(key, false)"><Icon name="refresh" /><span>{{ _t('重試') }}</span></button>
      <button class="kb-link-btn" type="button" @click="drop(key)">{{ _t('放棄這次修改') }}</button>
    </div>
  </template>
</template>
