<script setup>
/* The fields of the item in one line, each saving on its own: 負責, 開始 and 到期 with the time of day, 優先, 工時 / 預估. What the person may not change is text
   (can_assign: 負責; can_plan: dates and priority, also the project's PM; can_edit: the rest). The open row of the card editor has the same fields (editor/SubFields.vue); both save through subtaskSaver. */
import { computed, nextTick, onBeforeUnmount, reactive, ref } from 'vue';
import { split } from '../editor/card.js';
import DateBox from '../editor/DateBox.vue';
import PersonBox from '../editor/PersonBox.vue';
import SubErrors from '../editor/SubErrors.vue';
import SubField from '../editor/SubField.vue';
import { _t, Avatar, Icon, nameOf, popupOpen, utcLocalFull } from '../tt.js';
import { useNav } from './nav.js';

const props = defineProps({ c: Object });
const nav = useNav(), { kit, people, drafts, saver } = nav;
const id = props.c.id, s = computed(() => props.c.task);
const view = f => nav.view(props.c, f);
const fails = computed(() => (nav.turn.value, saver.failed(id)));
const bad = f => fails.value.some(([k, x]) => k === f && x.kind !== 'conflict');
const put = (body, shown) => nav.put(props.c, body, shown);

// ---- what is typed and not saved yet
const typed = f => drafts.get(`${f}:${id}`), forget = f => drafts.delete(`${f}:${id}`);
const keep = (f, v, saved) => { if (v === saved) forget(f); else drafts.set(`${f}:${id}`, v); };
/** Esc puts the saved value back and stays; where nothing was typed it closes the window */
function undo(e, f, saved, back = () => { e.target.value = saved; }) {
  if (kit.ime(e)) return;
  if (e.target.value !== saved || e.target.validity?.badInput) { e.preventDefault(); e.stopPropagation(); }
  forget(f);
  back();
}

// ---- 負責: 指派 / 改派 opens a box that closes when it is left
const picking = ref(false), who = ref(null), search = ref(null), person = computed(() => view('assignee'));
let leftT = null;
const toButton = async () => { await nextTick(); who.value?.querySelector('button')?.focus(); };
async function pickStart() { picking.value = true; await nextTick(); search.value?.focus(); }
function pickEnd() { clearTimeout(leftT); picking.value = false; toButton(); }
function choose(p) { put({ assignee: p.username }, { assignee: { username: p.username, name: nameOf(p), department: p.department } }); pickEnd(); }
function unassign() { put({ assignee: '' }, { assignee: null }); toButton(); }
function pickLeft() { clearTimeout(leftT); leftT = setTimeout(() => { if (document.activeElement !== search.value?.el) picking.value = false; }, 200); }    // not at once: what is being pressed would move
function pickKey(e) { if (e.key === 'Escape' && !kit.ime(e)) { e.preventDefault(); e.stopPropagation(); pickEnd(); } }
onBeforeUnmount(() => clearTimeout(leftT));

// ---- 開始 / 到期: of an item with lower ones, what those span (worked out by the server); a milestone has no start. Without a time: by the end of the day
const derived = computed(() => nav.kidsOf(id).length > 0);
const dates = [['start_at', _t('開始')], ['due_at', _t('到期')]], boxes = reactive({}), early = reactive({});       // early: a time typed before its date
const saved = f => split(view(f)), dayOf = f => typed(f) ?? saved(f)[0], timeOf = f => typed(`${f}-t`) ?? early[f] ?? saved(f)[1].slice(0, 5);
function setDate(f, day, time) {
  forget(f); forget(`${f}-t`); delete early[f];
  const v = day ? day + (time ? `T${time}` : '') : null;
  if (v !== (view(f) || null)) put({ [f]: v });
}
/** The time is used when its box is left, or with Enter. Without a date it waits there for one: not saved, and nothing the window would ask about. */
function setTime(f, e) {
  const time = e.target.value, day = dayOf(f);
  if (time === saved(f)[1].slice(0, 5)) return;
  if (day) setDate(f, day, time); else { early[f] = time; forget(`${f}-t`); }
}
const active = () => document.activeElement, late = computed(() => nav.lateOf(props.c));

// ---- 優先, 預估（小時）
const priority = computed(() => view('priority') || 'normal');
const hours = m => (m ? String(+(m / 60).toFixed(2)) : ''), estimate = computed(() => hours(view('estimate_minutes')));
function setEstimate(e) {
  forget('est');
  const h = parseFloat(e.target.value), v = Number.isFinite(h) && h > 0 ? Math.round(h * 60) : null;
  if (v !== (view('estimate_minutes') || null)) put({ estimate_minutes: v });
}

/** a refused value: Esc puts the saved one back; the next Esc closes the window */
function escape(e) {
  if (kit.ime(e) || e.defaultPrevented || !fails.value.length || popupOpen(e.key)) return;
  e.preventDefault(); e.stopPropagation();
  fails.value.forEach(([k]) => saver.drop(id, k));
}
</script>

<template>
  <div class="kb-sf is-facts" @keydown.esc="escape">
    <div class="kb-sf-grid" :style="{ '--cols': people ? 5 : 4 }">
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
      <SubField v-for="[f, name] in dates" :key="f" :name="name" :of="f" :bad="bad(f)" :class="{ 'is-late': f === 'due_at' && late }">
        <span v-if="derived" class="kb-sf-ro is-mono"><span>{{ view(f) ? kit.fmt(view(f)) : '—' }}</span><small class="kb-sf-hint">{{ _t('由下層推算') }}</small></span>
        <span v-else-if="f === 'start_at' && view('milestone')" class="kb-sf-ro is-mono"><span>—</span><small class="kb-sf-hint">{{ _t('里程碑') }}</small></span>
        <div v-else-if="s.can_plan" class="kb-sf-dt">
          <DateBox :ref="x => { boxes[f] = x; }" class="input input-sm kb-sf-in kb-sf-date" :data-k="f + ':' + id" :aria-label="name" :model-value="dayOf(f)" @update:model-value="v => keep(f, v, saved(f)[0])" @done="v => setDate(f, v, timeOf(f))"
            @keydown.esc="undo($event, f, saved(f)[0], () => boxes[f].reset(saved(f)[0]))" />
          <input class="input input-sm kb-sf-in kb-sf-clock-in" type="time" :data-k="f + '-t:' + id" :aria-label="name + ' ' + _t('時間')" :title="_t('時間（選填；不填＝當天結束前）')" :value="timeOf(f)" @input="keep(f + '-t', $event.target.value, saved(f)[1].slice(0, 5))"
            @change="$event.target === active() || setTime(f, $event)" @blur="setTime(f, $event)" @keydown.enter.prevent="setTime(f, $event)" @keydown.esc="undo($event, f + '-t', saved(f)[1].slice(0, 5))">
        </div>
        <span v-else class="kb-sf-ro is-mono">{{ view(f) ? kit.fmt(view(f), true) : '—' }}</span>
      </SubField>
      <SubField :name="_t('優先')" of="priority" :bad="bad('priority')">
        <select v-if="s.can_plan" class="select input-sm kb-sf-in" :aria-label="_t('優先')" :data-k="'priority:' + id" :value="priority" @change="put({ priority: $event.target.value })"><option v-for="[v, name] in kit.PRIORITIES" :key="v" :value="v">{{ name }}</option></select>
        <span v-else class="kb-sf-ro" :class="{ 'is-high': priority === 'high' }">{{ (kit.PRIORITIES.find(p => p[0] === priority) || kit.PRIORITIES[1])[1] }}</span>
      </SubField>
      <SubField :name="_t('工時 / 預估')" of="estimate_minutes" :bad="bad('estimate_minutes')">
        <div class="kb-sf-te">
          <span class="kb-sf-ro is-mono" :class="{ 'is-over': s.estimate_minutes && s.spent_minutes > s.estimate_minutes }">{{ kit.fmtMin(s.spent_minutes || 0) }} /</span>
          <template v-if="s.can_edit">
            <input class="input input-sm kb-sf-in kb-sf-num" type="number" min="0" max="1000" step="0.5" placeholder="—" inputmode="decimal" :aria-label="_t('預估（小時）')" :data-k="'est:' + id" :value="typed('est') ?? estimate"
              @input="keep('est', $event.target.value, estimate)" @change="setEstimate" @keydown.esc="undo($event, 'est', estimate)"><span class="kb-sf-ro is-mono" aria-hidden="true">h</span>
          </template>
          <span v-else class="kb-sf-ro is-mono">{{ view('estimate_minutes') ? kit.fmtMin(view('estimate_minutes')) : '—' }}</span>
        </div>
      </SubField>
    </div>
    <p v-if="nav.statusOf(c) === 'complete' && s.completed_at" class="kb-sf-hint">{{ _t('完成於 {0}', utcLocalFull(s.completed_at)) }}</p>
    <SubErrors :c="c" :fails="fails" />
  </div>
</template>
