<script setup>
/* 週期工作到期: is this one done? Then it is closed, and the next one is made. */
import { computed, onMounted, ref } from 'vue';
import { _t, Icon, toast } from '../tt.js';
import Btn from '../parts/Btn.vue';
import Dialog from '../parts/Dialog.vue';
import Rich from '../parts/Rich.vue';

// next: when it would be due again; waiting: how many more questions there are; hold: takes what closes this, for a card that is closed elsewhere
const props = defineProps({ kit: Object, card: Object, next: String, waiting: Number, hold: Function, closed: Function, end: Function });
const { kit, card } = props, busy = ref(false), yes = ref(null);
const due = computed(() => { const x = kit.timing(card); return { kind: x.due || 'later', text: x.dueText || kit.fmt(card.due_at) }; });
onMounted(() => yes.value.$el.focus());

let ended = false;                                 // an answer can come after it was put off
function close() {
  if (ended) return;
  ended = true;
  props.closed();
  props.end();
}
props.hold(close);
const later = minutes => { kit.snooze(card, minutes); close(); };
async function done() {
  if (!kit.confirmClosing('complete', card.title, kit.openSubs(card))) return;
  busy.value = true;
  try { await kit.complete(card, true); close(); } catch (e) { toast(e.message, true); busy.value = false; }
}
</script>

<template>
  <Dialog :title="_t('週期工作到期')" icon="repeat" role="alertdialog" box="kb-close" card="kb-close-card" stay still @close="later(60)">
    <div class="kb-close-title"><span v-if="card.priority === 'high'" class="kb-flag"><Icon name="flag" /></span><strong>{{ card.title }}</strong></div>
    <Rich v-if="card.description" class="kb-close-desc" :text="card.description" :names="[card.owner, ...(card.assignees || []), ...(card.mentions || [])]" />
    <div class="kb-chips"><span class="kb-chip" :class="'due-' + due.kind"><Icon name="clock" /><span>{{ due.text }}</span></span><span class="kb-chip repeat"><Icon name="repeat" /><span>{{ kit.repeatText(card.repeat, card.repeat_every, card.due_at) }}</span></span></div>
    <p class="kb-close-q">{{ _t('這一次完成了嗎？') }}</p>
    <p class="hint">{{ _t("結案後這張會移到「Complete」，並自動複製一張到「週期工作」，到期日 {0}。", kit.fmt(next, true)) }}</p>
    <p v-if="waiting > 0" class="hint">{{ _t("還有 {0} 張週期工作等你確認。", waiting) }}</p>
    <template #foot>
      <Btn kind="ghost" icon="clock" :disabled="busy" @click="later(60); toast(_t('1 小時後會再問一次'))">{{ _t('1 小時後再問') }}</Btn><span class="spacer" />
      <Btn icon="edit" :disabled="busy" @click="later(10); kit.openEditor(card)">{{ _t('開啟卡片') }}</Btn>
      <Btn ref="yes" kind="primary" icon="check" :disabled="busy" @click="done">{{ busy ? _t('處理中…') : _t('結案並排下一次') }}</Btn>
    </template>
  </Dialog>
</template>
