<script setup>
/* 改狀態…: one status for the selected cards: which one, whether what is below goes along, which of the cards. */
import { computed, nextTick, reactive, ref } from 'vue';
import { _t, Icon, toast } from '../tt.js';
import Btn from '../parts/Btn.vue';
import Dialog from '../parts/Dialog.vue';

// cards: as the board had them; put(ids, status, below) → { changed, skipped, subtasks, created }; done(): it was done and the dialog is left
const props = defineProps({ cards: Array, kit: Object, put: Function, done: Function, end: Function });
const { kit } = props, CHOICES = kit.STATUSES.filter(s => !['recurring', 'overdue'].includes(s.key));       // those two come from the dates
const WHY = { gone: _t('已經不在看板上'), history: _t('歷史案件，已鎖定'), readonly: _t('你只能檢視，不能修改'), same: _t('已經是這個狀態') };
const nameOf = k => kit.stName(kit.STATUSES.find(s => s.key === k) || kit.STATUSES[0]);

const to = ref(null), below = ref(true), off = reactive(new Set());
const closing = computed(() => kit.CLOSED.has(to.value)), takes = computed(() => kit.TAKES.has(to.value));
/** how many below a card would change with it */
const along = c => (closing.value ? kit.openSubs(c) : kit.alongSubs(c, to.value));
const stays = c => (c.history ? 'history' : c.can_edit === false ? 'readonly' : c.status === to.value && !(below.value && takes.value && along(c)) ? 'same' : null);
const rows = computed(() => props.cards.map(c => ({ c, why: stays(c) })).sort((a, b) => !!a.why - !!b.why));
const free = computed(() => rows.value.filter(r => !r.why).map(r => r.c));
const going = computed(() => free.value.filter(c => !off.has(c.id)));
const subs = computed(() => going.value.reduce((n, c) => n + along(c), 0));
const maySubs = computed(() => (takes.value ? props.cards.filter(c => !['history', 'readonly'].includes(stays(c)) && !off.has(c.id)).reduce((n, c) => n + along(c), 0) : 0));      // also of cards that have this status already
const again = computed(() => (to.value === 'complete' ? going.value.filter(c => c.repeat).length : 0));
const follow = computed(() => !!to.value && !closing.value && !takes.value && going.value.some(kit.isSummary));
const tick = (id, on) => { if (on) off.delete(id); else off.add(id); };
const all = computed(() => free.value.every(c => !off.has(c.id)));
const tickAll = on => free.value.forEach(c => tick(c.id, on));

const busy = ref(false), made = ref(null), after = ref(null);          // made: what was done, shown when a card was left out
const said = r => _t('已把 {0} 張卡片改成「{1}」', r.changed.length, nameOf(to.value)) + (r.subtasks ? _t('，連同 {0} 個子任務', r.subtasks) : '') + (r.created.length ? _t('；已排入 {0} 張週期工作的下一次', r.created.length) : '');
async function run() {
  if (!going.value.length || busy.value) return;
  busy.value = true;
  try {
    const r = await props.put(going.value.map(c => c.id), to.value, takes.value && below.value);
    if (!r.skipped.length) { toast(said(r)); props.done(); props.end(); return; }
    made.value = r;
    await nextTick();
    after.value?.$el.focus();
  } catch (e) { toast(e.message, true); }
  busy.value = false;
}
const left = computed(() => made.value.skipped.map(x => ({ id: x.id, title: props.cards.find(c => c.id === x.id)?.title, why: WHY[x.why] })));
function close() {
  if (busy.value) return;
  if (made.value) props.done();
  props.end();
}
</script>

<template>
  <Dialog :title="_t('把 {0} 張卡片改狀態', cards.length)" :label="_t('改狀態')" icon="edit" card="kb-exp kb-into" stay still @close="close">
    <template v-if="!made">
      <fieldset :disabled="busy">
        <legend>{{ _t('改成哪個狀態') }}</legend>
        <div class="kb-into-list kb-to">
          <label v-for="s in CHOICES" :key="s.key" class="kb-into-p" :style="{ '--st': s.color }"><input v-model="to" type="radio" name="kb-to" :value="s.key"><i class="kb-dot" /><span>{{ kit.stName(s) }}</span></label>
        </div>
        <label v-if="maySubs" class="kb-into-p kb-to-below"><input v-model="below" type="checkbox"><span>{{ to === 'onhold' ? _t('沒完成的子任務也一起暫緩（{0} 個）', maySubs) : _t('沒完成的子任務也一起改成規劃中（{0} 個）', maySubs) }}</span></label>
        <p v-if="closing && subs" class="kb-into-pm" role="note"><Icon name="alert" /><span>{{ _t('底下 {0} 個沒結案的子任務會一起改成「{1}」。', subs, nameOf(to)) }}</span></p>
        <p v-if="again" class="hint">{{ _t('其中 {0} 張是週期工作，完成後會自動排入下一次。', again) }}</p>
        <p v-if="follow" class="hint">{{ _t('有子任務的卡片，之後子任務有變動時，狀態會再依子任務自動更新。') }}</p>
      </fieldset>
      <fieldset class="kb-into-cards" :disabled="busy">
        <legend>{{ _t('卡片') }}</legend>
        <div class="kb-into-head"><span>{{ to ? _t('會改 {0} 張', going.length) : _t('先選狀態') }}</span><button v-if="free.length > 1" type="button" class="btn btn-sm btn-ghost" @click="tickAll(!all)">{{ all ? _t('全不選') : _t('全選') }}</button></div>
        <ul class="kb-into-rows">
          <li v-for="{ c, why } in rows" :key="c.id" :class="{ 'is-off': why }">
            <label><input type="checkbox" :checked="!why && !off.has(c.id)" :disabled="!!why" @change="tick(c.id, $event.target.checked)"><span>{{ c.title }}</span><small>{{ why ? WHY[why] : nameOf(c.status) }}</small></label>
          </li>
        </ul>
      </fieldset>
    </template>
    <div v-else class="kb-into-made" role="status">
      <p v-if="made.changed.length"><strong>{{ said(made) }}</strong></p>
      <p>{{ _t('{0} 張沒有改：', left.length) }}</p>
      <ul class="kb-into-left"><li v-for="x in left" :key="x.id"><span>{{ x.title }}</span><small>{{ x.why }}</small></li></ul>
    </div>
    <template #foot>
      <template v-if="!made">
        <Btn kind="ghost" @click="close">{{ _t('取消') }}</Btn>
        <Btn kind="primary" :disabled="busy || !to || !going.length" @click="run">{{ to ? _t('改成「{0}」', nameOf(to)) : _t('改狀態') }}</Btn>
      </template>
      <Btn v-else ref="after" kind="primary" @click="close">{{ _t('完成') }}</Btn>
    </template>
  </Dialog>
</template>
