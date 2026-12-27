<script setup>
/* Time spent on the item: ＋ 記錄, an entry being changed, or (ask) what the time was for, after ■. What is typed belongs to this entry
   and stays when another item is looked at meanwhile. */
import { computed, onMounted, ref } from 'vue';
import { _t, api, toast } from '../tt.js';
import { useNav } from './nav.js';

const props = defineProps({ c: Object, form: Object });           // form: see formOf() of nav.js
const nav = useNav(), { kit, drafts, flash } = nav;
const { form } = props, { entry } = form, ask = form.is === 'ask', id = props.c.id, name = nav.nameOf(props.c), busy = ref(false);
const minutes = entry ? entry.minutes || 0 : 60;
const first = { th: String(Math.floor(minutes / 60)), tm: String(minutes % 60), td: entry?.work_date || kit.isoDay(kit.now()), tn: entry?.note || '' };
const of = p => `${p}:${id}${entry ? `:${entry.id}` : ''}`, now = p => drafts.get(of(p)) ?? first[p];
const boxes = computed(() => Object.fromEntries(Object.keys(first).map(p => [p, { value: now(p), 'data-k': `${p}:${id}`, onInput: e => drafts.set(of(p), e.target.value) }])));

function end(saved) { Object.keys(first).forEach(p => drafts.delete(of(p))); nav.endTime(form, saved); }
async function save() {
  const n = (parseInt(now('th'), 10) || 0) * 60 + (parseInt(now('tm'), 10) || 0), url = `/api/tasks/${nav.id}/comments/${id}/time`;
  if (n < 1) { toast(_t('請輸入工時'), true); return; }
  if (busy.value) return;
  busy.value = true;
  try {
    await api(entry ? `${url}/${entry.id}` : url, { method: entry ? 'PUT' : 'POST', body: { minutes: n, note: now('tn'), work_date: now('td') || null } });
    end(true);
    flash(entry && !ask ? _t('已儲存：{0}', `${name} ${_t('工時')}`) : _t('已記錄工時：{0}', name));
    await nav.refreshNow();
  } catch (e) { toast(e.message, true); }
  busy.value = false;
}
function key(e) { if (e.key === 'Escape' && !kit.ime(e)) { e.preventDefault(); e.stopPropagation(); end(false); } }
function enter(e) { if (!kit.ime(e)) { e.preventDefault(); e.stopPropagation(); save(); } }
// the note is what is missing; once, not each time the item is shown again
onMounted(() => { if (ask && !nav.asked.has(entry)) { nav.asked.add(entry); nav.focusOn(`tn:${id}`, { late: true }); } });
</script>

<template>
  <div class="kb-time-form kb-nav-editing" :class="{ 'is-edit': entry }" role="group" :aria-label="_t('工時')" @keydown="key">
    <div v-if="entry" class="kb-time-form-head">{{ ask ? _t('計時已停止：{0}。這段時間做了什麼？', kit.fmtMin(entry.minutes)) : _t('修改這筆工時') }}</div>
    <input v-bind="boxes.th" class="input input-sm" type="number" min="0" max="24" step="1" :aria-label="_t('小時')"><span>{{ _t('小時') }}</span>
    <input v-bind="boxes.tm" class="input input-sm" type="number" min="0" max="59" step="5" :aria-label="_t('分鐘')"><span>{{ _t('分') }}</span>
    <input v-bind="boxes.td" class="input input-sm" type="date" :aria-label="_t('日期')">
    <input v-bind="boxes.tn" class="input input-sm kb-time-note-in" maxlength="200" :aria-label="_t('做了什麼')" :placeholder="entry ? _t('這段時間做了什麼？例如：編寫腳本、測試、與廠商確認') : _t('做了什麼（選填）')" @keydown.enter="enter">
    <button class="btn btn-sm btn-ghost" type="button" @click="end(false)">{{ ask ? _t('略過') : _t('取消') }}</button>
    <button class="btn btn-sm btn-primary" type="button" :disabled="busy" @click="save">{{ entry ? _t('儲存') : _t('記錄') }}</button>
  </div>
</template>
