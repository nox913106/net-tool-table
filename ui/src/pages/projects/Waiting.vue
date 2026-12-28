<script setup>
/* The projects from before there were PMs: a board administrator says of which the creator becomes the PM (they then see cards they do not see today). */
import { computed, onBeforeUnmount, onMounted, reactive, ref, shallowRef } from 'vue';
import { _t, api, Icon, nameOf, toast } from '../../tt.js';
import Btn from '../../parts/Btn.vue';
import Dialog from '../../parts/Dialog.vue';

const props = defineProps({ board: Object });
const list = shallowRef([]), open = ref(false), off = reactive(new Set()), busy = ref(false), failed = ref('');
let gone = false;
async function read() {
  try {
    const got = await api('/api/tasks/projects/waiting');
    if (gone) return;
    list.value = got; failed.value = '';
  } catch (e) { failed.value = e.message; }        // a linked copy that does not reach the server: said when it is opened
}
onMounted(read);
onBeforeUnmount(() => { gone = true; });

const yes = computed(() => list.value.filter(x => x.able && !off.has(x.id)));
const more = computed(() => yes.value.reduce((n, x) => n + x.new, 0));
const tick = (id, on) => { if (on) off.delete(id); else off.add(id); };
async function show() { await read(); if (failed.value) toast(failed.value, true); else if (list.value.length) open.value = true; }
async function confirm() {
  busy.value = true;
  try {
    const ids = yes.value.map(x => x.id), r = await api('/api/tasks/projects/waiting', { method: 'POST', body: { yes: ids, no: list.value.filter(x => !ids.includes(x.id)).map(x => x.id) } });
    toast(_t('已確認：{0} 個專案的建立者成為 PM，{1} 個暫時沒有 PM', r.yes, r.no));
    open.value = false;
    await Promise.all([props.board.load(true).catch(() => {}), read()]);
  } catch (e) { toast(e.message, true); }
  busy.value = false;
}
</script>

<template>
  <div v-if="list.length" class="pj-wait" role="note">
    <Icon name="users" /><span>{{ _t('有 {0} 個原有的專案還沒有 PM，等你確認。', list.length) }}</span><Btn class="btn-sm" @click="show">{{ _t('檢視並確認…') }}</Btn>
    <Dialog v-if="open" :title="_t('確認原有專案的 PM')" icon="users" card="kb-exp kb-into pj-waitbox" stay refocus @close="busy || (open = false)">
      <p class="hint">{{ _t('勾選的專案，建立者會成為 PM：看得到專案裡的所有卡片，並可以調整時程。沒有勾選的先不設 PM，之後可以在專案頁的「PM 與成員」指定。') }}</p>
      <fieldset :disabled="busy">
        <ul class="kb-into-rows">
          <li v-for="x in list" :key="x.id" :class="{ 'is-off': !x.able }">
            <label><input type="checkbox" :checked="x.able && !off.has(x.id)" :disabled="!x.able" @change="tick(x.id, $event.target.checked)">
              <span>{{ x.title }}<small class="pj-wait-who">{{ x.owner ? _t('建立者 {0}', nameOf(x.owner)) + (x.owner.department ? ` · ${x.owner.department}` : '') : _t('沒有建立者') }}</small></span>
              <small>{{ !x.able ? _t('建立者的帳號已停用或不是公司帳號') : x.new ? _t('{0} 張卡片，其中 {1} 張建立者現在看不到', x.cards, x.new) : _t('{0} 張卡片，建立者都看得到', x.cards) }}</small></label>
          </li>
        </ul>
      </fieldset>
      <p v-if="more" class="kb-into-pm" role="note"><Icon name="user" /><span>{{ _t('確認後，這些 PM 會多看到共 {0} 張別人的卡片。', more) }}</span></p>
      <template #foot>
        <Btn kind="ghost" :disabled="busy" @click="open = false">{{ _t('稍後再說') }}</Btn>
        <Btn kind="primary" :disabled="busy" @click="confirm">{{ _t('確認') }}</Btn>
      </template>
    </Dialog>
  </div>
</template>
