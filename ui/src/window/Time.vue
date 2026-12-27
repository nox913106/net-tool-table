<script setup>
/* 工時 beside the item: spent of planned, with the lower ones, ▶ / ■ with the running clock, ＋ 記錄, and what was logged. */
import { computed } from 'vue';
import Clock from '../editor/Clock.vue';
import HelpTip from '../parts/HelpTip.vue';
import { _t, Icon, nameOf } from '../tt.js';
import { useNav } from './nav.js';
import TimeBar from './TimeBar.vue';
import TimeForm from './TimeForm.vue';

const props = defineProps({ c: Object });
const nav = useNav(), { kit, timeOpen, timing, fetchedAt } = nav;
const id = props.c.id, s = computed(() => props.c.task), spent = computed(() => s.value.spent_minutes || 0), planned = computed(() => nav.view(props.c, 'estimate_minutes') || 0);
const all = computed(() => nav.treeMinutes(props.c)), running = computed(() => s.value.my_timer), entries = computed(() => s.value.entries || []);
const others = computed(() => entries.value.filter(e => e.running && e.id !== running.value?.id));
const can = computed(() => s.value.can_update && !nav.hist() && (running.value || !nav.isClosed(nav.statusOf(props.c))));
const off = computed(() => kit.timerOff(timing.value, id, fetchedAt.value));       // a second press would start or stop it twice
const mayChange = e => e.can_delete && !e.running && !nav.hist();
const form = computed(() => nav.formOf(id));
</script>

<template>
  <section class="kb-nav-sbox kb-nav-time">
    <div class="kb-nav-time-head"><h2 class="kb-nav-h2">{{ _t('工時') }}</h2><HelpTip :text="kit.TIPS.timelog" /><span class="kb-nav-mono" :class="{ 'is-over': planned && spent > planned }">{{ kit.fmtMin(spent) }} / {{ planned ? kit.fmtMin(planned) : '—' }}</span></div>
    <TimeBar :spent="spent" :planned="planned" />
    <p v-if="all > spent" class="kb-nav-hint">{{ _t('含下層 {0}', kit.fmtMin(all)) }}</p>
    <div v-if="running" class="kb-nav-running"><span>{{ _t('計時中') }}</span><Clock :elapsed="running.elapsed" :at="fetchedAt" /></div>
    <p v-if="others.length" class="kb-nav-hint">{{ _t('{0} 計時中', others.map(e => nameOf(e.user || {}) || _t('有人')).join(kit.SEP)) }}</p>
    <div v-if="can" class="kb-nav-btns is-split">
      <button class="btn btn-sm kb-nav-timer" :class="{ 'is-on': running }" type="button" :data-k="'timer:' + id" :disabled="off" :title="running ? _t('停止計時並記下這段工時') : _t('開始計時（再按一次停止，工時自動記錄）')" @click="nav.timer(c)">{{ running ? _t('■ 停止計時') : _t('▶ 計時') }}</button>
      <button class="btn btn-sm btn-ghost kb-nav-addtime" type="button" :data-k="'addtime:' + id" :aria-expanded="timeOpen === id" @click="nav.logTime(id)">{{ _t('＋ 記錄') }}</button>
    </div>
    <TimeForm v-if="form" :key="form.is + form.entry?.id" :c="c" :form="form" />
    <div v-if="entries.length" class="kb-nav-logs">
      <div v-for="e in entries" :key="e.id" class="kb-nav-log">
        <span class="kb-nav-mono">{{ nav.short(e.work_date) }}</span><b class="kb-nav-mono">{{ e.running ? _t('計時中…') : kit.fmtMin(e.minutes) }}</b>
        <span class="kb-nav-lognote" :class="{ 'is-empty': !e.note }">{{ e.note || (e.running ? '' : _t('（沒有說明）')) }}</span><span v-if="nav.people && e.user" class="kb-nav-logwho">{{ nameOf(e.user) }}</span>
        <template v-if="mayChange(e)">
          <button class="kb-comment-del" type="button" :data-k="'te:' + e.id" :title="_t('修改')" :aria-label="_t('修改')" @click="nav.editEntry(c, e)"><Icon name="edit" /></button>
          <button class="kb-comment-del" type="button" :data-k="'tx:' + e.id" :title="_t('刪除')" :aria-label="_t('刪除')" @click="nav.removeEntry(c, e)"><Icon name="trash" /></button>
        </template>
      </div>
    </div>
    <p v-else class="kb-nav-hint">{{ _t('還沒有工時紀錄') }}</p>
  </section>
</template>
