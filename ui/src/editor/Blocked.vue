<script setup>
/* The bar 卡住 under the head: why, since when, and changing it. */
import { computed, nextTick, ref } from 'vue';
import { _t, api, toast } from '../tt.js';
import { useEditor } from './card.js';

const ed = useEditor(), { kit, task, t, canEdit } = ed;
const editing = ref(false), reason = ref(''), busy = ref(false), box = ref(null);
const blocked = computed(() => t.value.blocked || null);
const open = computed(() => !kit.CLOSED.has(t.value.status));
const mayFlag = computed(() => !!task.value && canEdit() && open.value);
const said = computed(() => { const b = blocked.value; return kit.blockedText(b.since, b.reason) + (b.by ? _t('（{0} 標記）', b.by) : ''); });

async function edit() {
  reason.value = blocked.value?.reason || '';
  editing.value = true;
  await nextTick();
  setTimeout(() => box.value?.focus(), 20);              // the menu it was chosen in gives the focus back first
}
async function set(on) {
  if (busy.value) return;                                // Enter once more
  const why = reason.value.trim();
  if (on && !why) { toast(_t('請寫一下卡在哪裡'), true); box.value.focus(); return; }
  busy.value = true;
  try {
    const id = task.value.id;
    await api(`/api/tasks/${id}/blocked`, { method: 'POST', body: { blocked: on, reason: on ? why : '' } });
    ed.fresh((await kit.load(true)).find(x => x.id === id));
    toast(on ? _t('已標記卡住，已通知負責人與上級') : _t('已解除卡住'));
    editing.value = false;
    ed.threads.value?.reloadAll();
  } catch (e) { toast(e.message, true); }
  busy.value = false;
}
function key(e) {
  if (kit.ime(e)) return;
  if (e.key === 'Enter') { e.preventDefault(); set(true); }
  if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); editing.value = false; }
}
defineExpose({ edit });
</script>

<template>
  <div class="kb-ed-block" :hidden="!(editing && mayFlag) && !(blocked && open)">
    <div v-if="editing && mayFlag" class="kb-ed-bar is-block">
      <span class="kb-ed-bar-lead">⛔</span>
      <input ref="box" class="input input-sm" maxlength="300" :value="reason" :placeholder="_t('卡在哪裡、在等誰？例如：等總務回覆配電容量')" :aria-label="_t('卡住的原因')" @input="reason = $event.target.value" @keydown="key">
      <button class="btn btn-sm btn-danger" type="button" :disabled="busy" @click="set(true)">{{ blocked ? _t('更新原因') : _t('標記卡住') }}</button>
      <button class="btn btn-sm btn-ghost" type="button" @click="editing = false">{{ _t('取消') }}</button>
    </div>
    <div v-else-if="blocked && open" class="kb-ed-bar is-block" role="status">
      <span class="kb-ed-bar-text">{{ said }}</span>
      <template v-if="mayFlag">
        <button class="btn btn-sm btn-ghost" type="button" @click="edit">{{ _t('修改原因') }}</button>
        <button class="btn btn-sm" type="button" :disabled="busy" @click="set(false)">{{ _t('✅ 解除卡住') }}</button>
      </template>
    </div>
  </div>
</template>
