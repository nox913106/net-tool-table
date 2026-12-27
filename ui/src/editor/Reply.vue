<script setup>
/* The answer to a comment, below it. reply: { mention, text } in threads.replies. */
import { onMounted, ref } from 'vue';
import { _t, nameOf, toast } from '../tt.js';
import { useEditor } from './card.js';
import RichBox from './RichBox.vue';

const props = defineProps({ root: Object, reply: Object });
const ed = useEditor(), { kit } = ed, th = ed.threads.value;
const box = ref(null), busy = ref(false);

const cancel = () => th.replies.delete(props.root.id);
async function send() {
  const body = box.value.text();
  if (!body.trim() || busy.value) return;
  busy.value = true;
  try { await th.post('comments', { body, parent_id: props.root.id }); cancel(); await th.reloadAll(); }
  catch (e) { toast(e.message, true); }
  busy.value = false;
}
function key(e) {
  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); e.stopPropagation(); send(); }
  if (e.key === 'Escape' && !kit.ime(e)) { e.preventDefault(); e.stopPropagation(); cancel(); }
}
onMounted(() => box.value.focus(true));
</script>

<template>
  <div class="kb-reply-new">
    <!-- eslint-disable-next-line vue/no-mutating-props -->
    <RichBox ref="box" class="textarea kb-reply-input" rows="2" :aria-label="_t('回覆')" :placeholder="_t('回覆 {0}…（Ctrl+Enter 送出，Esc 取消）', nameOf(root.author))" :text="reply.text" @type="v => reply.text = v" @keydown="key" />
    <div class="kb-comment-btns">
      <button class="btn btn-sm btn-primary" type="button" :disabled="busy" @click="send">{{ _t('回覆') }}</button>
      <button class="btn btn-sm btn-ghost" type="button" @click="cancel">{{ _t('取消') }}</button>
    </div>
  </div>
</template>
