<script setup>
/* 提醒與附件 of the item. */
import { computed, watch } from 'vue';
import Thumbs from '../editor/Thumbs.vue';
import HelpTip from '../parts/HelpTip.vue';
import { _t, Icon, store } from '../tt.js';
import { useNav } from './nav.js';
import SideBox from './SideBox.vue';

const props = defineProps({ c: Object });
const nav = useNav(), { kit, uploads, remindOpen: open } = nav;
const s = computed(() => props.c.task), remind = computed(() => nav.view(props.c, 'remind')), due = computed(() => nav.view(props.c, 'due_at'));
const text = computed(() => (remind.value == null ? _t('不提醒') : (kit.REMINDS.find(r => r[0] === String(remind.value)) || ['', String(remind.value)])[1]));
const when = computed(() => {
  if (!due.value) return _t('沒有到期日就不會提醒');
  const at = kit.remindMoment({ due_at: due.value, remind: remind.value });
  return _t('到期：{0}{1} · {2}', kit.fmt(due.value, true), due.value.includes('T') ? '' : _t('（當天結束前）'), at ? _t('提醒：') + kit.fmtMoment(at) : _t('不提醒'));
});
const files = computed(() => { const mine = props.c.images || []; return [...mine, ...(uploads.get(props.c.id) || []).filter(x => !mine.some(y => y.id && y.id === x.id))]; });
const canFiles = computed(() => !!props.c.can_edit_body && !nav.hist());
const add = () => kit.pickFiles(list => nav.addFiles(props.c, list)), remove = f => nav.removeFile(props.c.id, f);
watch(open, v => store.set('kb-nav-remind-open', v));
</script>

<template>
  <SideBox id="kb-nav-remindbox" v-model:open="open" :name="_t('提醒與附件')" :state="text + kit.DOT + _t('附件 {0}', files.length)">
    <div class="kb-nav-remind">
      <label class="kb-nav-field"><span class="kb-sf-l">{{ _t('提醒') }}<HelpTip :text="kit.TIPS.remind" /></span>
        <select v-if="s.can_edit && !nav.hist()" class="select input-sm" :aria-label="_t('提醒')" :data-k="'remind:' + c.id" :disabled="!due" :value="remind == null ? '' : String(remind)"
          @change="nav.put(c, { remind: $event.target.value === '' ? null : Number($event.target.value) })"><option v-for="[v, name] in kit.REMINDS" :key="v" :value="v">{{ name }}</option></select>
        <span v-else class="kb-sf-ro">{{ text }}</span></label>
      <p class="kb-nav-hint">{{ when }}</p>
      <div class="kb-nav-field"><span class="kb-sf-l">{{ _t('附件') }}</span><Thumbs v-if="files.length" :key="canFiles" :list="files" :remove="canFiles ? remove : undefined" /><span v-else class="kb-nav-hint">{{ _t('沒有附件') }}</span></div>
      <div v-if="canFiles" class="kb-nav-btns is-start"><button class="btn btn-sm" type="button" :data-k="'addfile:' + c.id" @click="add"><Icon name="paperclip" />{{ _t('＋ 附加檔案') }}</button><span class="kb-nav-hint">{{ _t('也可以貼上（Ctrl+V）或拖進來；加入後立即儲存') }}</span></div>
    </div>
  </SideBox>
</template>
