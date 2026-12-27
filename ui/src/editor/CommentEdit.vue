<script setup>
/* A comment being changed, in its place. edit: { orig, text } in threads.edits, so that it is still there when the row was closed meanwhile. */
import { onMounted, ref } from 'vue';
import { _t, api, toast } from '../tt.js';
import { useEditor } from './card.js';
import RichBox from './RichBox.vue';

const props = defineProps({ c: Object });
const ed = useEditor(), { kit, task } = ed, th = ed.threads.value;
const edit = th.edits.get(props.c.id), box = ref(null), busy = ref(false);

const cancel = () => th.edits.delete(props.c.id);
async function save() {
  if (busy.value) return;
  busy.value = true;
  try {
    await api(`/api/tasks/${task.value.id}/comments/${props.c.id}`, { method: 'PUT', body: { body: box.value.text(), if_match: { body: edit.orig } } });
    cancel();
    await th.reloadAll();
  } catch (e) { toast(e.status === 409 ? _t('這則留言剛被別人修改，請重新開啟後再改') : e.message, true); }
  busy.value = false;
}
function key(e) {
  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); e.stopPropagation(); save(); }
  if (e.key === 'Escape' && !kit.ime(e)) { e.preventDefault(); e.stopPropagation(); cancel(); }
}
onMounted(() => { if (edit.fresh) { edit.fresh = false; box.value.focus(); } });
defineExpose({ focus: () => box.value?.focus() });
</script>

<template>
  <div class="kb-reply-new">
    <RichBox ref="box" class="textarea kb-reply-input" rows="3" :aria-label="_t('修改留言')" :text="edit.text" @type="v => edit.text = v" @keydown="key" />
    <div class="kb-comment-btns">
      <button class="btn btn-sm btn-primary" type="button" :disabled="busy" @click="save">{{ _t('儲存') }}</button>
      <button class="btn btn-sm btn-ghost" type="button" @click="cancel">{{ _t('取消') }}</button>
    </div>
  </div>
</template>
