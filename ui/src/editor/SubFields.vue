<script setup>
/* The fields of the open row, each saving on its own. What the person may not change is text (can_update: status and the timer; can_plan: the
   dates, also the project's PM; can_edit: the rest; can_assign: 負責). The task window has the same fields (window/Facts.vue); both save through subtaskSaver of board-subtask.js. */
import { computed, nextTick, reactive, ref, onBeforeUnmount } from 'vue';
import { _t, api, Avatar, Icon, nameOf, popupOpen, toast, utcLocalFull } from '../tt.js';
import { split, useEditor } from './card.js';
import Clock from './Clock.vue';
import DateBox from './DateBox.vue';
import PersonBox from './PersonBox.vue';
import SubErrors from './SubErrors.vue';
import SubField from './SubField.vue';
import TimeForm from './TimeForm.vue';

const props = defineProps({ c: Object });
const ed = useEditor(), { kit, task, t } = ed, th = ed.threads.value, { saver } = th;
const { CLOSED, STATUS } = kit;
const id = props.c.id, s = computed(() => props.c.task), people = !!kit.meInfo.people;
const view = f => th.view(props.c, f);
const fails = computed(() => (ed.turn.value, saver.failed(id)));
const bad = f => fails.value.some(([k, x]) => k === f && x.kind !== 'conflict');
const put = (body, shown) => saver.put(props.c, body, shown);

// ---- 狀態
const key = computed(() => view('status') || 'new'), st = computed(() => STATUS[key.value] || STATUS.new);
function setStatus(e) {
  const v = e.target.value, above = [t.value.status, ...th.upward(props.c).slice(1).map(x => x.task?.status)];
  const no = () => { e.target.value = key.value; }, st = k => k.task.status;
  if (kit.canceledAbove(above, v) || !kit.confirmClosing(v, s.value.title, kit.openBelow(th.kidsOf, id, st))) { no(); return; }
  kit.choosing(v, key.value, s.value.title, kit.alongBelow(th.kidsOf, id, st, v), more => put({ status: v, ...more }, { status: v }), { item: true, no });
}

// ---- 負責: 指派 / 改派 opens a box that closes when it is left
const picking = ref(false), who = ref(null), search = ref(null);
const person = computed(() => view('assignee'));
let leftT = null;
const toButton = async () => { await nextTick(); who.value?.querySelector('button')?.focus(); };
async function pickStart() { picking.value = true; await nextTick(); search.value?.focus(); }
function pickEnd() { clearTimeout(leftT); picking.value = false; toButton(); }
function choose(p) { put({ assignee: p.username }, { assignee: { username: p.username, name: nameOf(p), department: p.department } }); pickEnd(); }
function unassign() { put({ assignee: '' }, { assignee: null }); toButton(); }
function pickLeft() { clearTimeout(leftT); leftT = setTimeout(() => { if (document.activeElement !== search.value?.el) picking.value = false; }, 200); }    // not at once: what is being pressed would move
function pickKey(e) { if (e.key === 'Escape' && !kit.ime(e)) { e.preventDefault(); e.stopPropagation(); pickEnd(); } }
onBeforeUnmount(() => clearTimeout(leftT));

// ---- what is typed and not saved yet; it stays when the row is drawn again or closed
const { drafts } = th;
const typed = f => drafts.get(`${f}:${id}`), keep = (f, v) => drafts.set(`${f}:${id}`, v), forget = f => drafts.delete(`${f}:${id}`);

// ---- 預估（小時）
const hours = m => (m ? String(+(m / 60).toFixed(2)) : '');
const estimate = computed(() => view('estimate_minutes'));
function setEstimate(e) {
  forget('est');
  const h = parseFloat(e.target.value), v = Number.isFinite(h) && h > 0 ? Math.round(h * 60) : null;
  if (v !== (estimate.value || null)) put({ estimate_minutes: v });
}
/** Esc: the saved value is back before the row closes, so that leaving the box sends nothing */
function estimateBack(e) { if (kit.ime(e)) return; forget('est'); e.target.value = hours(estimate.value); }

// ---- 開始 / 到期: of an item with lower ones, what those span (worked out by the server). The time of day is kept.
const derived = computed(() => th.kidsOf(id).length > 0);
const dates = [['start_at', _t('開始')], ['due_at', _t('到期')]];
const boxes = reactive({});
function setDate(f, d) {
  forget(f);
  const was = view(f), v = d ? d + (was?.includes('T') ? was.slice(10) : '') : null;
  if (v !== (was || null)) put({ [f]: v });
}
function dateBack(f, e) { if (kit.ime(e)) return; forget(f); boxes[f]?.reset(split(view(f))[0]); }
const late = computed(() => kit.timing({ status: key.value, due_at: view('due_at') }).due === 'overdue');

// ---- 工時: ▶ / ■; the button stays off until the items were read after the answer: a second press would start or stop it twice
const spent = computed(() => s.value.spent_minutes || 0), planned = computed(() => s.value.estimate_minutes || 0);
const over = computed(() => planned.value && spent.value > planned.value);
const running = computed(() => s.value.my_timer);
const others = computed(() => (s.value.entries || []).filter(e => e.running && e.id !== running.value?.id));
const canTime = computed(() => s.value.can_update && (running.value || !CLOSED.has(s.value.status)));
const timerOff = computed(() => kit.timerOff(th.timing.value, id, th.fetchedAt.value));
async function timer() {
  const stop = !!running.value;
  th.timing.value = { cid: id, at: 0 };
  const mine = th.timing.value;
  try {
    const r = await api(`/api/tasks/${task.value.id}/comments/${id}/timer`, { method: 'POST', body: { action: stop ? 'stop' : 'start', work_date: kit.isoDay(kit.now()) } }), e = r?.entry;
    if (stop && e) {                                  // ask what the time was for
      const n = e.minutes || 0;
      th.prompt.value = { cid: id, entry: e, h: String(Math.floor(n / 60)), m: String(n % 60), day: e.work_date || kit.isoDay(kit.now()), note: e.note || '', fresh: true };
    }
  } catch (e) { toast(e.message, true); }
  mine.at = Date.now();
  await th.refreshNow();
  if (th.timing.value === mine) th.timing.value = null;
}

const allText = computed(() => !s.value.can_update && !s.value.can_plan && !(people && s.value.can_assign));
/** a refused value: Esc puts the saved one back; the next Esc closes the row */
function escape(e) {
  if (kit.ime(e) || e.defaultPrevented || !fails.value.length || popupOpen(e.key)) return;
  e.preventDefault(); e.stopPropagation();
  fails.value.forEach(([k]) => saver.drop(id, k));
}
</script>

<template>
  <div class="kb-sf is-compact" :class="{ 'is-ro': allText }" @keydown.esc="escape">
    <div class="kb-sf-grid">
      <SubField :name="_t('狀態')" of="status" :bad="bad('status')">
        <select v-if="s.can_update" class="select input-sm kb-sf-in" :aria-label="_t('子任務狀態')" :data-k="'status:' + id" :value="key" @change="setStatus"><option v-for="x in kit.SUB_STATUSES" :key="x.key" :value="x.key">{{ kit.stName(x) }}</option></select>
        <span v-else class="kb-sf-ro kb-sf-st" :style="{ '--c': st.color }"><span class="kb-sf-dot" aria-hidden="true" /><span>{{ kit.stName(st) }}</span></span>
      </SubField>
      <SubField v-if="people" :name="_t('負責')" of="assignee" :bad="bad('assignee')">
        <div ref="who" class="kb-sf-who">
          <PersonBox v-if="picking && s.can_assign" ref="search" class="input input-sm kb-sf-in" :data-k="'pick:' + id" :placeholder="_t('輸入姓名或帳號…')" :aria-label="_t('指派負責人')" @choose="choose" @keydown="pickKey" @blur="pickLeft" />
          <template v-else>
            <span v-if="person" class="kb-sf-person"><Avatar :of="person" :size="18" /><span>{{ nameOf(person) }}</span></span>
            <span v-else class="kb-sf-ro is-muted">{{ _t('未指派') }}</span>
            <button v-if="s.can_assign && person" class="kb-person-x" type="button" :data-k="'unassign:' + id" :aria-label="_t('取消指派')" :title="_t('取消指派')" @click="unassign"><Icon name="x" /></button>
            <button v-if="s.can_assign" class="kb-link-btn kb-sf-pick" type="button" :data-k="'assign:' + id" @click="pickStart">{{ person ? _t('改派') : _t('指派') }}</button>
          </template>
        </div>
      </SubField>
      <SubField :name="s.can_edit ? _t('預估（小時）') : _t('預估')" of="estimate_minutes" :bad="bad('estimate_minutes')">
        <input v-if="s.can_edit" class="input input-sm kb-sf-in kb-sf-num" type="number" min="0" max="1000" step="0.5" placeholder="—" inputmode="decimal" :aria-label="_t('預估（小時）')" :data-k="'est:' + id"
          :value="typed('est') ?? hours(estimate)" @input="keep('est', $event.target.value)" @change="setEstimate" @keydown.esc="estimateBack">
        <span v-else class="kb-sf-ro is-mono">{{ estimate ? kit.fmtMin(estimate) : '—' }}</span>
      </SubField>
      <SubField v-for="[f, name] in dates" :key="f" :name="name" :of="f" :bad="bad(f)" :class="{ 'is-late': f === 'due_at' && late }">
        <span v-if="derived" class="kb-sf-ro is-mono"><span>{{ view(f) ? kit.fmt(view(f)) : '—' }}</span><small class="kb-sf-hint">{{ _t('由下層推算') }}</small></span>
        <DateBox v-else-if="s.can_plan" :ref="x => { boxes[f] = x; }" class="input input-sm kb-sf-in kb-sf-date" :data-k="f + ':' + id" :aria-label="name" :title="view(f)?.includes('T') ? _t('時間 {0}（時間在任務視窗修改）', view(f).slice(11, 16)) : ''"
          :model-value="typed(f) ?? split(view(f))[0]" @update:model-value="v => keep(f, v)" @done="v => setDate(f, v)" @keydown.esc="dateBack(f, $event)" />
        <span v-else class="kb-sf-ro is-mono">{{ view(f) ? kit.fmt(view(f), true) : '—' }}</span>
      </SubField>
      <SubField :name="_t('工時')">
        <div class="kb-sf-time">
          <span class="kb-sf-ro is-mono" :class="{ 'is-over': over }">{{ kit.fmtMin(spent) + (planned ? ` / ${kit.fmtMin(planned)}` : '') }}</span>
          <Clock v-if="running" :elapsed="running.elapsed" :at="th.fetchedAt.value" />
          <button v-if="canTime" class="btn btn-sm kb-sf-timer" :class="{ 'is-on': running }" type="button" :data-k="'timer:' + id" :disabled="timerOff" :title="running ? _t('停止計時並記下這段工時') : _t('開始計時（再按一次停止，工時自動記錄）')" @click="timer">{{ running ? _t('■ 停止') : _t('▶ 計時') }}</button>
        </div>
        <small v-if="others.length" class="kb-sf-hint">{{ _t('{0} 計時中', others.map(e => nameOf(e.user || {}) || _t('有人')).join(kit.SEP)) }}</small>
      </SubField>
    </div>
    <p v-if="key === 'complete' && s.completed_at" class="kb-sf-hint">{{ _t('完成於 {0}', utcLocalFull(s.completed_at)) }}</p>
    <SubErrors :c="c" :fails="fails" />
    <TimeForm v-if="th.prompt.value?.cid === id" />
  </div>
</template>
