<script setup>
/* A comment of the card with its answers: 回覆, 編輯 (one's own), 設為子任務 (who may edit the card), 刪除. */
import { computed, ref } from 'vue';
import { _t, Avatar, Icon, nameOf, toast, utcLocalShort } from '../tt.js';
import Rich from '../parts/Rich.vue';
import { useEditor } from './card.js';
import CommentEdit from './CommentEdit.vue';
import LinkBtn from './LinkBtn.vue';
import Reply from './Reply.vue';
import Thumbs from './Thumbs.vue';

const props = defineProps({ c: Object, root: Object });          // root: the comment this one answers
const ed = useEditor(), { t, isHist } = ed, th = ed.threads.value;
const names = computed(() => [t.value.owner, ...(t.value.assignees || []), ...(t.value.mentions || [])].filter(Boolean));
const editing = computed(() => th.edits.has(props.c.id)), box = ref(null);

function answer() {
  const to = (props.root || props.c).id, mention = props.root ? props.c.author?.username || null : null, was = th.replies.get(to);
  if (was && was.text.trim() && was.text.trim() !== `@${was.mention}`) return;       // one is being written already
  th.replies.set(to, { mention, text: mention ? `@${mention} ` : '' });
}
function edit() {
  if (editing.value) box.value.focus();                    // pressed again: what is typed stays
  else th.edits.set(props.c.id, { orig: props.c.body || '', text: props.c.body || '', fresh: true });
}
async function toSubtask() { if (await th.put(props.c, { is_task: true })) toast(_t('已設為子任務（在「內容」分頁）')); }
</script>

<template>
  <div class="kb-comment" :class="{ 'is-reply': root }" :data-cid="c.id">
    <Avatar :of="c.author" :size="root ? 22 : 28" />
    <div class="kb-comment-main">
      <div class="kb-comment-head">
        <strong>{{ nameOf(c.author) }}</strong><small>{{ utcLocalShort(c.created_at) }}</small>
        <span class="kb-comment-actions">
          <LinkBtn v-if="!isHist()" icon="message" :name="_t('回覆')" @click="answer" />
          <LinkBtn v-if="c.can_edit_body" icon="edit" :name="_t('編輯')" @click="edit" />
          <LinkBtn v-if="!root && c.can_make_task && !c.task_parent_id" icon="check" :name="_t('設為子任務')" :title="_t('把這則留言變成這張卡片的子任務（可設定狀態、負責人、日期與工時）')" @click="toSubtask" />
          <button v-if="c.can_delete" class="kb-comment-del" type="button" :title="!root && c.replies?.length ? _t('刪除留言（連同回覆）') : _t('刪除留言')" :aria-label="_t('刪除留言')" @click="th.remove(c, !root)"><Icon name="trash" /></button>
        </span>
      </div>
      <CommentEdit v-if="editing" ref="box" :c="c" />
      <Rich v-else-if="c.body" class="kb-comment-body" :text="c.body" :names="names" />
      <small v-if="c.edited_at && !editing" class="kb-edited">{{ _t('（已編輯）') }}</small>
      <Thumbs v-if="c.images?.length" :list="c.images" />
      <div v-if="!root && c.replies.length" class="kb-replies"><Comment v-for="r in c.replies" :key="r.id" :c="r" :root="c" /></div>
      <Reply v-if="!root && th.replies.has(c.id)" :key="th.replies.get(c.id).mention" :root="c" :reply="th.replies.get(c.id)" />
    </div>
  </div>
</template>
