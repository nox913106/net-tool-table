<script setup>
/* An item that is open: its last comment, its links, and a box for what the meeting decided, kept as a comment on it. */
import { nextTick, onBeforeUnmount, ref, watch } from 'vue';
import { _t, _tc, api, toast } from '../../tt.js';
import Btn from '../../parts/Btn.vue';
import TextBox from '../../parts/TextBox.vue';
import { theWeek } from './week.js';

const props = defineProps({ i: Object });
const { board, reload, typing } = theWeek();

const text = ref(''), busy = ref(false), all = ref(null), box = ref(null);
watch(text, v => { typing.value = !!v; }, { flush: 'sync' });          // the page is not read again under someone's typing
onBeforeUnmount(() => { typing.value = false; });

async function save() {
  const v = text.value.trim(), focus = () => box.value?.$el.focus({ preventScroll: true });
  if (!v) { focus(); return; }
  busy.value = true;
  try {
    await api(`/api/tasks/${props.i.card}/comments`, { method: 'POST', body: { body: _t('會議結論') + _tc('sep', '：') + v, parent_id: props.i.sub } });
    toast(_t('已存成留言'));
    text.value = '';
    await reload();
  } catch (e) { toast(e.message, true); }
  busy.value = false;
  await nextTick();
  const at = document.activeElement;
  if (at === document.body || all.value?.contains(at)) focus();        // a box that is off has no focus; what was clicked meanwhile keeps it
}
const key = e => { if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); save(); } };
</script>

<template>
  <div ref="all" class="wk-more">
    <p v-if="i.note"><b>{{ _t('最新留言') + _tc('sep', '：') }}</b>{{ i.note.body }}<small>{{ `　${[i.note.by, i.note.day].filter(Boolean).join(' ')}` }}</small></p>
    <p v-else class="hint">{{ _t('還沒有留言') }}</p>
    <p v-if="i.links.length"><template v-for="l in i.links" :key="l.url"><a :href="l.url" target="_blank" rel="noopener noreferrer">{{ l.key }}</a>{{ '　' }}</template></p>
    <div class="wk-in">
      <template v-if="i.can_comment">
        <TextBox ref="box" v-model="text" type="text" maxlength="2000" :placeholder="_t('輸入會議結論，存成這個項目的留言')" :aria-label="_t('會議結論')" :disabled="busy" @keydown="key" />
        <Btn kind="primary" :disabled="busy" @click="save">{{ _t('存成留言') }}</Btn>
      </template>
      <span v-else class="hint">{{ i.history ? _t('已移到歷史區，只能檢視') : '' }}</span>
      <Btn icon="external" @click="board.openTaskWindow(i.card, i.sub)">{{ _t('開啟任務') }}</Btn>
    </div>
  </div>
</template>
