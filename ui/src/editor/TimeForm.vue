<script setup>
/* After ■ 停止: what was the time for? What is filled in belongs to threads.prompt, so it is still there when the row was closed meanwhile. */
import { onMounted, ref } from 'vue';
import { _t, api, toast } from '../tt.js';
import { useEditor } from './card.js';

const ed = useEditor(), { kit, task } = ed, th = ed.threads.value;
const p = th.prompt.value, busy = ref(false), note = ref(null);

function shut() { th.prompt.value = null; th.focusOn(`timer:${p.cid}`); }
async function save() {
  const minutes = (parseInt(p.h, 10) || 0) * 60 + (parseInt(p.m, 10) || 0);
  if (minutes < 1) { toast(_t('請輸入工時'), true); return; }
  if (busy.value) return;
  busy.value = true;
  try {
    await api(`/api/tasks/${task.value.id}/comments/${p.cid}/time/${p.entry.id}`, { method: 'PUT', body: { minutes, note: p.note, work_date: p.day || null } });
    shut();
    await th.refreshNow();
  } catch (e) { toast(e.message, true); }
  busy.value = false;
}
function key(e) { if (e.key === 'Escape' && !kit.ime(e)) { e.preventDefault(); e.stopPropagation(); shut(); } }
function enter(e) { if (!kit.ime(e)) { e.preventDefault(); e.stopPropagation(); save(); } }
onMounted(() => { if (p.fresh) { p.fresh = false; note.value.focus(); } });
</script>

<template>
  <div class="kb-time-form is-edit" role="group" :aria-label="_t('工時')" @keydown="key">
    <div class="kb-time-form-head">{{ _t('計時已停止：{0}。這段時間做了什麼？', kit.fmtMin(p.entry.minutes)) }}</div>
    <input class="input input-sm" type="number" min="0" max="24" step="1" :aria-label="_t('小時')" :value="p.h" @input="p.h = $event.target.value"><span>{{ _t('小時') }}</span>
    <input class="input input-sm" type="number" min="0" max="59" step="5" :aria-label="_t('分鐘')" :value="p.m" @input="p.m = $event.target.value"><span>{{ _t('分') }}</span>
    <input class="input input-sm" type="date" :aria-label="_t('日期')" :value="p.day" @input="p.day = $event.target.value">
    <input ref="note" class="input input-sm kb-time-note-in" maxlength="200" :data-k="'note:' + p.cid" :aria-label="_t('做了什麼')" :placeholder="_t('這段時間做了什麼？例如：編寫腳本、測試、與廠商確認')" :value="p.note" @input="p.note = $event.target.value" @keydown.enter="enter">
    <button class="btn btn-sm btn-ghost" type="button" @click="shut">{{ _t('略過') }}</button>
    <button class="btn btn-sm btn-primary" type="button" :disabled="busy" @click="save">{{ _t('儲存') }}</button>
  </div>
</template>
