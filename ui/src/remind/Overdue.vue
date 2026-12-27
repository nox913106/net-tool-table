<script setup>
/* 過期未結案提醒: once a day, the cards that are past their day and still open. */
import { computed, nextTick, onMounted, reactive, ref, watch } from 'vue';
import { _t, Icon, toast } from '../tt.js';
import Btn from '../parts/Btn.vue';
import Dialog from '../parts/Dialog.vue';
import useBells from './bells.js';

const props = defineProps({ kit: Object, ids: Array, end: Function });          // ids: the cards it was opened for; one that gets late meanwhile waits for tomorrow
const { kit } = props, turn = useBells(kit), busy = reactive(new Set()), ok = ref(null);
const rows = computed(() => { void turn.value; return kit.overdueOpen().filter(t => props.ids.includes(t.id)).map(t => ({ t, late: kit.timing(t).dueText, due: kit.fmt(t.due_at, true), status: kit.STATUS[t.status]?.zh || '' })); });
const focusOk = () => ok.value?.$el.focus();
onMounted(focusOk);
watch(() => rows.value.length, async n => {
  if (!n) { props.end(); toast(_t('過期的卡片都結案了 🎉')); return; }
  await nextTick();
  if (document.activeElement === document.body) focusOk();                     // the button that was pressed left with its row
});

async function done(t) {
  if (busy.has(t.id)) return;
  busy.add(t.id);
  try { await kit.complete(t); } catch (e) { toast(e.message, true); }
  busy.delete(t.id);
}
function open(t) { props.end(); kit.openEditor(t); }
</script>

<template>
  <Dialog :title="_t('過期未結案提醒')" icon="bell" role="alertdialog" box="kb-close kb-od" card="kb-close-card kb-od-card" stay still @close="end">
    <template #head><span class="badge badge-alert">{{ rows.length }}</span></template>
    <p class="kb-close-q">{{ _t('這些卡片已經過了到期日，還沒結案：') }}</p>
    <div class="kb-od-list">
      <div v-for="{ t, late, due, status } in rows" :key="t.id" class="kb-od-row">
        <div class="kb-od-text">
          <strong><span v-if="t.priority === 'high'" class="kb-flag"><Icon name="flag" /></span>{{ t.title }}</strong>
          <span class="kb-od-meta"><span class="kb-chip due-overdue"><Icon name="clock" /><span>{{ late }}</span></span><span>{{ _t("到期 {0} · {1}", due, status) }}</span></span>
        </div>
        <div class="kb-od-actions"><Btn class="btn-sm" icon="edit" :disabled="busy.has(t.id)" @click="open(t)">{{ _t('開啟') }}</Btn><Btn class="btn-sm" kind="primary" icon="check" :disabled="busy.has(t.id)" @click="done(t)">{{ _t('結案') }}</Btn></div>
      </div>
    </div>
    <p class="hint">{{ _t("每天 {0} 會再提醒一次，直到結案為止。若要延後，請在卡片裡改到期日。", kit.remindTime) }}</p>
    <template #foot><Btn kind="ghost" icon="kanban" href="/#/board" @click="end">{{ _t('開啟看板') }}</Btn><span class="spacer" /><Btn ref="ok" kind="primary" @click="end">{{ _t('知道了') }}</Btn></template>
  </Dialog>
</template>
