<script setup>
/* What 賈維斯 would record: tick, change the item or the text, and press 記錄到項目. Recorded as my own comments. */
import { computed, reactive, ref } from 'vue';
import { _t, api, Icon, toast } from '../../tt.js';
import Btn from '../../parts/Btn.vue';
import Record from './Record.vue';

const props = defineProps({ list: Array, to: String, pictures: Number });         // to: what they belong to, "messages/12" or "meetings/5"
const answer = ref(null), busy = ref(false);
const records = computed(() => answer.value || props.list);
const edits = reactive(props.list.map(r => ({ on: true, ref: r.ref, note: r.note })));

async function go() {
  const open = records.value.map((r, i) => (r.done ? null : i)).filter(i => i != null), pick = open.filter(i => edits[i].on);
  if (!pick.length) { toast(_t('請勾選要記錄的項目'), true); return; }
  busy.value = true;
  try {
    answer.value = (await api(`/api/aipm-my/${props.to}/record`, { method: 'POST', body: { pick, edits: Object.fromEntries(open.map(i => [i, { ref: edits[i].ref, note: edits[i].note }])) } })).records;
    toast(_t('已記錄 {0} 項', pick.length));
  } catch (e) { toast(e.message, true); }
  busy.value = false;
}
</script>

<template>
  <div class="my-records">
    <h4><Icon name="edit" />{{ _t('要記到這些項目') }}</h4>
    <p class="hint">{{ _t('會用你的名義記成各項目的留言') + (pictures ? _t('，附上這次的 {0} 張截圖', pictures) : '') + _t('。可以改項目或文字。') }}</p>
    <template v-for="(r, i) in records" :key="i">
      <div v-if="r.done" class="my-rec done"><span class="aipm-st st-applied">{{ _t('已記錄') }}</span><b>{{ r.title }}</b><small class="hint">{{ r.note }}</small></div>
      <Record v-else v-model:on="edits[i].on" v-model:to="edits[i].ref" v-model:note="edits[i].note" :r="r" />
    </template>
    <div v-if="records.some(r => !r.done)" class="aipm-row"><span class="spacer" /><Btn class="btn-sm" kind="primary" icon="check" :disabled="busy" @click="go">{{ _t('記錄到項目') }}</Btn></div>
  </div>
</template>
