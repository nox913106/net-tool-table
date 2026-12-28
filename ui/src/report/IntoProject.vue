<script setup>
/* 歸到專案…: many cards into a project at once: which project (or a new one, or none), which of the cards, then what was done, to take back or go on from. */
import { computed, nextTick, onMounted, reactive, ref } from 'vue';
import { _t, toast } from '../tt.js';
import Btn from '../parts/Btn.vue';
import Dialog from '../parts/Dialog.vue';
import SearchBox from '../parts/SearchBox.vue';
import TextBox from '../parts/TextBox.vue';

// cards: as the board had them; tag: they were found by it; projects(): those that can be chosen, now; save(null, card) → a new card;
// assign([{ id, project_id, was? }]) → { moved, skipped }; done(): something was moved and the dialog is left
const props = defineProps({ cards: Array, tag: String, projects: Function, save: Function, assign: Function, done: Function, end: Function });
const NEW = 'new', NONE = 'none';
const WHY = { gone: _t('已經不在看板上'), history: _t('歷史案件，已鎖定'), readonly: _t('你只能檢視，不能修改'), project: _t('這是專案卡'), same: _t('已經在這裡'), changed: _t('別人剛改過所屬專案') };

// ------------------------------------------------------------------ to where
const all = ref(props.projects().sort((a, b) => (a.rank ?? 1e9) - (b.rank ?? 1e9) || a.title.localeCompare(b.title, 'zh-Hant')));
const alike = props.tag && all.value.find(p => p.title.trim().toLowerCase() === props.tag.toLowerCase());
const to = ref(alike ? alike.id : null), name = ref(props.tag || ''), q = ref('');
const found = computed(() => { const x = q.value.trim().toLowerCase(); return x ? all.value.filter(p => p.title.toLowerCase().includes(x) || p.id === to.value) : all.value; });
const title = id => all.value.find(p => p.id === id)?.title;
const target = computed(() => (to.value === NONE ? null : to.value));                 // as it is kept: null = in none
const newName = ref(null);
async function choose(v) {
  to.value = v;
  if (v !== NEW) return;
  await nextTick();
  newName.value?.querySelector('input').focus();
}

// ------------------------------------------------------------------ which cards
const off = reactive(new Set());
/** Why a card stays where it is, or null */
const stays = c => ((c.kind || 'ops') === 'project' ? 'project' : c.can_edit === false ? 'readonly' : to.value != null && to.value !== NEW && (c.project_id || null) === target.value ? 'same' : null);
const rows = computed(() => props.cards.map(c => ({ c, why: stays(c), now: c.project_id ? title(c.project_id) || _t('其他專案') : '' })).sort((a, b) => !!a.why - !!b.why));
const free = computed(() => rows.value.filter(r => !r.why).map(r => r.c));
const going = computed(() => free.value.filter(c => !off.has(c.id)));
const others = computed(() => (to.value === NONE ? 0 : going.value.filter(c => c.project_id).length));         // leave another project
const tick = (id, on) => { if (on) off.delete(id); else off.add(id); };
const tickAll = on => free.value.forEach(c => tick(c.id, on));

// ------------------------------------------------------------------ done, and taken back
const busy = ref(false), made = ref(null);          // made: { moved, skipped, to, title, back }
const ready = computed(() => going.value.length && to.value != null && (to.value !== NEW || name.value.trim()));
const go = ref(null), after = ref(null);
async function run() {
  if (!ready.value || busy.value) return;
  const ids = going.value.map(c => c.id);          // now: a project that is made changes the list of them
  busy.value = true;
  try {
    let fresh = false;
    if (to.value === NEW) {
      const p = await props.save(null, { title: name.value.trim(), kind: 'project', status: 'ongoing' });
      all.value = [...all.value, p];
      to.value = p.id;                             // it is there, whatever comes next
      fresh = true;
    }
    const r = await props.assign(ids.map(id => ({ id, project_id: target.value })));
    made.value = { ...r, to: target.value, title: title(target.value), fresh, back: false };
    await nextTick();
    after.value?.$el.focus();
  } catch (e) { toast(e.message, true); }
  busy.value = false;
}
async function undo() {
  busy.value = true;
  try {
    const m = made.value, r = await props.assign(m.moved.map(x => ({ id: x.id, project_id: x.was, was: m.to })));
    made.value = { ...m, moved: r.moved, skipped: r.skipped, back: true };
  } catch (e) { toast(e.message, true); }
  busy.value = false;
}
const said = computed(() => {
  const m = made.value, n = m.moved.length;
  return m.back ? _t('已復原：{0} 張卡片回到原本的專案設定', n) : m.to ? _t('已把 {0} 張卡片歸到「{1}」', n, m.title) : _t('已把 {0} 張卡片移出專案', n);
});
const left = computed(() => made.value.skipped.map(x => ({ id: x.id, title: props.cards.find(c => c.id === x.id)?.title, why: WHY[x.why] })));
function close() {
  if (busy.value) return;
  if (made.value) props.done();
  props.end();
}
function open() {
  const id = made.value.to;
  close();
  location.hash = `#/project/${id}`;
}
onMounted(() => { if (to.value != null) go.value.$el.focus(); });
</script>

<template>
  <Dialog :title="tag ? _t('把標籤 #{0} 的卡片歸到專案', tag) : _t('把 {0} 張卡片歸到專案', cards.length)" :label="_t('歸到專案')" icon="folder" card="kb-exp kb-into" stay refocus @close="close">
    <template v-if="!made">
      <fieldset class="kb-into-to" :disabled="busy">
        <legend>{{ _t('要歸到哪個專案') }}</legend>
        <SearchBox v-if="all.length > 8" v-model="q" :label="_t('找專案')" :placeholder="_t('輸入專案名稱')" />
        <div class="kb-into-list">
          <label v-for="p in found" :key="p.id" class="kb-into-p"><input type="radio" name="kb-into" :checked="to === p.id" @change="choose(p.id)"><span>{{ p.title }}</span><small v-if="p.rank">#{{ p.rank }}</small></label>
          <p v-if="q.trim() && !found.length" class="hint">{{ _t('沒有符合的專案') }}</p>
          <label class="kb-into-p"><input type="radio" name="kb-into" :checked="to === NEW" @change="choose(NEW)"><span>{{ _t('＋ 建立新專案') }}</span></label>
          <div v-if="to === NEW" ref="newName" class="kb-into-new"><TextBox v-model="name" maxlength="200" :aria-label="_t('新專案的名稱')" :placeholder="_t('新專案的名稱')" /></div>
          <label class="kb-into-p"><input type="radio" name="kb-into" :checked="to === NONE" @change="choose(NONE)"><span>{{ _t('移出專案（不歸屬任何專案）') }}</span></label>
        </div>
      </fieldset>
      <fieldset class="kb-into-cards" :disabled="busy">
        <legend>{{ _t('卡片') }}</legend>
        <div class="kb-into-head"><span>{{ _t('會移動 {0} 張', going.length) }}<template v-if="others">{{ _t('，其中 {0} 張會離開原本的專案', others) }}</template></span><!--
       --><button v-if="free.length" type="button" class="btn btn-sm btn-ghost" @click="tickAll(going.length < free.length)">{{ going.length < free.length ? _t('全選') : _t('全不選') }}</button></div>
        <ul class="kb-into-rows">
          <li v-for="{ c, why, now } in rows" :key="c.id" :class="{ 'is-off': why }">
            <label><input type="checkbox" :checked="!why && !off.has(c.id)" :disabled="!!why" @change="tick(c.id, $event.target.checked)"><span>{{ c.title }}</span><small>{{ why ? WHY[why] : now ? _t('目前在「{0}」', now) : '' }}</small></label>
          </li>
        </ul>
        <p class="hint">{{ _t('卡片底下的子任務會一起算進專案，不用另外設定。標籤、負責人和日期都不會變。') }}</p>
      </fieldset>
    </template>
    <div v-else class="kb-into-made" role="status">
      <p><strong>{{ said }}</strong></p>
      <p v-if="made.back && made.fresh" class="hint">{{ _t('剛才建立的專案「{0}」還在，不需要的話可以刪除。', made.title) }}</p>
      <template v-if="left.length"><p>{{ _t('{0} 張沒有移動：', left.length) }}</p><ul class="kb-into-left"><li v-for="x in left" :key="x.id"><span>{{ x.title }}</span><small>{{ x.why }}</small></li></ul></template>
    </div>
    <template #foot>
      <template v-if="!made">
        <Btn kind="ghost" @click="close">{{ _t('取消') }}</Btn>
        <Btn ref="go" kind="primary" :disabled="busy || !ready" @click="run">{{ to === NONE ? _t('移出專案') : to === NEW ? _t('建立並歸到專案') : _t('歸到專案') }}</Btn>
      </template>
      <template v-else>
        <Btn v-if="!made.back && made.moved.length" kind="ghost" :disabled="busy" @click="undo">{{ _t('復原') }}</Btn>
        <Btn v-if="made.to && !made.back" @click="open">{{ _t('開啟專案頁') }}</Btn>
        <Btn ref="after" kind="primary" @click="close">{{ _t('完成') }}</Btn>
      </template>
    </template>
  </Dialog>
</template>
