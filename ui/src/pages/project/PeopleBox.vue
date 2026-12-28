<script setup>
/* The PMs of a project (with the days they stand in for somebody) and its members. Every change is saved at once. What each may do: app/pm.py. */
import { computed, nextTick, ref } from 'vue';
import { _t, Avatar, nameOf, toast } from '../../tt.js';
import DateBox from '../../editor/DateBox.vue';
import Btn from '../../parts/Btn.vue';
import Dialog from '../../parts/Dialog.vue';
import IconBtn from '../../parts/IconBtn.vue';
import PersonSearch from '../../parts/PersonSearch.vue';

const props = defineProps({ card: Object, board: Object });
const emit = defineEmits(['close']);
const me = props.board.meInfo.user?.id;
const pms = computed(() => props.card.pms || []), members = computed(() => props.card.members || []);
/** A project from before there were PMs, to its creator: why they cannot name one (app/pm.py waits), and who can */
const WAITS = { ask: _t('這個專案在有 PM 功能之前就建立了，裡面有你看不到的卡片：要先由看板總管理者（RW）在「專案總覽」確認，才能設定 PM。'),
  no: _t('看板總管理者確認過，這個專案先不設 PM。要指定 PM，請找看板總管理者（RW）。') };
const waits = computed(() => (pms.value.length ? '' : WAITS[props.card.pm_wait] || ''));
const when = p => (p.from || p.until ? `${p.from?.replace(/-/g, '/') || _t('即日起')} – ${p.until?.replace(/-/g, '/') || _t('沒有期限')}` : '');
const today = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); };
const off = p => (p.active ? '' : p.from && p.from > today() ? _t('還沒開始') : _t('已到期'));

// ------------------------------------------------------------------ saving: one thing at a time
const busy = ref(false), dates = {}, find = { pm: ref(null), member: ref(null) };
async function change(what, said) {
  if (busy.value) return null;
  busy.value = true;
  try {
    const card = await props.board.projectPerson(props.card.id, what);
    if (said) toast(said);
    return { card };
  } catch (e) { toast(e.message, true); return null; } finally { busy.value = false; }
}
async function add(role, p) {
  if ((role === 'pm' ? pms : members).value.some(x => x.username === p.username)) { toast(role === 'pm' ? _t('{0} 已經是 PM', nameOf(p)) : _t('{0} 已經是成員', nameOf(p))); return; }
  await change({ put: { username: p.username, role } }, role === 'pm' ? _t('{0} 現在是這個專案的 PM', nameOf(p)) : _t('已邀請 {0}，並通知對方選擇要放進來的卡片', nameOf(p)));
  await nextTick();
  find[role].value?.focus();
}
async function period(p, field, v) {
  const to = { from_on: p.from || null, until_on: p.until || null, [field]: v || null };
  if (!await change({ put: { username: p.username, role: 'pm', ...to } }, _t('已更新期間'))) dates[p.id + field]?.reset((field === 'from_on' ? p.from : p.until) || '');
}
async function drop(role, p) {
  const mine = p.id === me;
  if (!await props.board.askBox(role === 'pm' ? (mine ? _t('不再擔任這個專案的 PM？') : _t('取消 {0} 的 PM？', nameOf(p))) + '\n' + (mine ? _t('你會看不到專案裡別人的卡片，也不能再調整它們的時程。') : _t('對方會看不到專案裡別人的卡片，也不能再調整它們的時程。'))
    : (mine ? _t('離開這個專案？') : _t('把 {0} 移出專案成員？', nameOf(p))) + '\n' + _t('已經放進專案的卡片會留在專案裡。'), mine && role === 'member' ? _t('離開專案') : _t('移除'))) return;
  const done = await change({ out: { id: p.id, role } }, role === 'pm' ? _t('已取消 {0} 的 PM', nameOf(p)) : mine ? _t('你已離開這個專案') : _t('已移除 {0}', nameOf(p)));
  if (!done) return;
  if (!done.card) { emit('close'); location.hash = '#/projects'; return; }           // it is out of my sight now
  await nextTick();
  find[role].value?.focus();
}
async function again(p) {
  busy.value = true;
  try { await props.board.askMember(props.card.id, p.id); toast(_t('已再次通知 {0}', nameOf(p))); } catch (e) { toast(e.message, true); }
  busy.value = false;
}
</script>

<template>
  <Dialog :title="_t('PM 與成員')" icon="users" card="pj-ppl" cross stay refocus @close="busy || emit('close')">
    <section aria-label="PM">
      <h4>PM</h4>
      <p class="hint">{{ _t('看得到專案裡的所有卡片，可以調整日期、里程碑、前置任務和優先順序，負責人會收到通知。說明、工時、狀態和刪除仍由負責人自己處理。這裡指定的 PM 看不到專案以外的卡片；也要看一般卡片的人，由管理員在「帳號管理」把權限設為「PM」。') }}</p>
      <p v-if="card.can_pm && pms.length" class="hint">{{ _t('只代理一段時間的話，填開始日和結束日；不填就一直有效。') }}</p>
      <ul v-if="pms.length" class="pj-ppl-list">
        <li v-for="p in pms" :key="p.id" :data-person="p.username">
          <Avatar :of="p" :size="28" /><span class="pj-ppl-name"><b>{{ nameOf(p) }}</b><small>{{ [p.department, card.can_pm ? '' : when(p)].filter(Boolean).join(' · ') }}</small></span>
          <span v-if="off(p)" class="badge">{{ off(p) }}</span>
          <span v-if="card.can_pm" class="pj-ppl-days">
            <label v-for="[f, v, text, label] in [['from_on', p.from, _t('開始'), _t('開始日（不填：即日起）')], ['until_on', p.until, _t('結束'), _t('結束日（不填：沒有期限）')]]" :key="f"><span>{{ text }}</span><!--
           --><DateBox :ref="x => { dates[p.id + f] = x; }" class="input input-sm" :model-value="v || ''" :disabled="busy" :title="label" :aria-label="nameOf(p) + ' ' + label" @done="d => period(p, f, d)" /></label>
          </span>
          <IconBtn v-if="card.can_pm || p.id === me" icon="x" :disabled="busy" :title="_t('移除')" :aria-label="_t('移除 {0}', nameOf(p))" @click="drop('pm', p)" />
        </li>
      </ul>
      <p v-else class="hint">{{ waits || _t('還沒有 PM。') }}</p>
      <PersonSearch v-if="card.can_pm" :ref="x => { find.pm.value = x; }" class="input-sm" :disabled="busy" :placeholder="_t('加入 PM：輸入姓名或帳號')" :aria-label="_t('加入 PM')" @pick="p => add('pm', p)" />
    </section>
    <section :aria-label="_t('成員')">
      <h4>{{ _t('成員') }}</h4>
      <p class="hint">{{ _t('看得到這張專案卡，可以把自己的卡片放進專案；PM 可以把工作指派給成員。加入時會通知對方和對方的上級，由他們選擇要放進來的卡片。') }}</p>
      <ul v-if="members.length" class="pj-ppl-list">
        <li v-for="p in members" :key="p.id" :data-person="p.username">
          <Avatar :of="p" :size="28" /><span class="pj-ppl-name"><b>{{ nameOf(p) }}</b><small>{{ p.department }}</small></span>
          <Btn v-if="card.can_member && p.id !== me" class="btn-sm" kind="ghost" :disabled="busy" :title="_t('再通知一次，請對方選擇要放進專案的卡片')" @click="again(p)">{{ _t('再次邀請') }}</Btn>
          <Btn v-if="p.id === me && !card.can_member" class="btn-sm" kind="ghost" :disabled="busy" @click="drop('member', p)">{{ _t('離開專案') }}</Btn>
          <IconBtn v-else-if="card.can_member" icon="x" :disabled="busy" :title="_t('移除')" :aria-label="_t('移除 {0}', nameOf(p))" @click="drop('member', p)" />
        </li>
      </ul>
      <p v-else class="hint">{{ _t('還沒有成員。') }}</p>
      <PersonSearch v-if="card.can_member" :ref="x => { find.member.value = x; }" class="input-sm" :disabled="busy" :placeholder="_t('邀請成員：輸入姓名或帳號')" :aria-label="_t('邀請成員')" @pick="p => add('member', p)" />
    </section>
    <template #foot><Btn kind="primary" :disabled="busy" @click="emit('close')">{{ _t('完成') }}</Btn></template>
  </Dialog>
</template>
