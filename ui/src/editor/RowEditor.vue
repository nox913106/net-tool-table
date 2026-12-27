<script setup>
/* Under the open row: its fields, its comments, a line for a new one, ＋ 新增 X 的下層子任務, and where the rest is. */
import { computed, ref } from 'vue';
import { _t, Avatar, Icon, nameOf, toast, utcLocalShort } from '../tt.js';
import Rich from '../parts/Rich.vue';
import { useEditor } from './card.js';
import CommentEdit from './CommentEdit.vue';
import LinkBtn from './LinkBtn.vue';
import RichBox from './RichBox.vue';
import SubFields from './SubFields.vue';
import { rest } from './threads.js';
import Thumbs from './Thumbs.vue';

const props = defineProps({ c: Object, depth: Number });
const ed = useEditor(), { kit, t, isHist } = ed, th = ed.threads.value, { drafts } = th;
const id = props.c.id, line = `cmt:${id}`, below = `add:${id}`;
const people = computed(() => [t.value.owner, ...(t.value.assignees || []), ...(t.value.mentions || [])].filter(Boolean));
const name = computed(() => th.nameOf(props.c));
const canAdd = computed(() => !isHist() && (t.value.can_edit !== false || props.c.task.can_edit));
const edit = r => th.edits.set(r.id, { orig: r.body || '', text: r.body || '', fresh: true });

// ---- Enter sends (not while the IME is composing), Shift+Enter starts a new line
const box = ref(null);
let sending = false;
const type = v => { if (v.trim()) drafts.set(line, v); else drafts.delete(line); };
async function lineKey(e) {
  if (kit.ime(e)) return;
  // the text box keeps Esc from the column: the row closes as from its other boxes, the text stays
  if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); th.closeRow(); return; }
  if (e.key !== 'Enter' || e.shiftKey) return;
  e.preventDefault(); e.stopPropagation();
  const body = box.value.text().trim();
  if (!body || sending) return;
  sending = true;
  try {
    await th.post('comments', { body, parent_id: id });
    const left = rest(drafts.get(line) || '', body);
    type(left);
    box.value?.set(left);
    await th.refreshNow();
  } catch (err) { toast(err.message, true); }
  sending = false;
}

// ---- the box stays for the next one
let adding = false;
async function addKey(e) {
  if (kit.ime(e)) return;
  if (e.key === 'Escape' && e.target.value) { e.preventDefault(); e.stopPropagation(); drafts.delete(below); return; }
  const v = e.target.value.trim();
  if (e.key !== 'Enter' || !v) return;
  e.preventDefault(); e.stopPropagation();
  if (adding) return;
  adding = true;
  if (await th.add(v, id)) { const left = rest(drafts.get(below) || '', v); if (left) drafts.set(below, left); else drafts.delete(below); }
  adding = false;
}
</script>

<template>
  <div class="kb-ed-tedit" :style="{ '--d': depth }" role="group" :aria-label="_t('{0} 的內容', name)">
    <SubFields :c="c" />
    <div v-if="c.replies?.length" class="kb-ed-tcmts">
      <template v-for="r in c.replies" :key="r.id">
        <div v-if="th.edits.has(r.id)" class="kb-ed-tcmt is-edit"><CommentEdit :c="r" /></div>
        <div v-else class="kb-ed-tcmt">
          <Avatar v-if="kit.meInfo.people" :of="r.author" :size="20" />
          <div class="kb-ed-tcmt-main">
            <div class="kb-ed-tcmt-head">
              <strong v-if="kit.meInfo.people">{{ nameOf(r.author) }}</strong><small>{{ utcLocalShort(r.created_at) + (r.edited_at ? _t('（已編輯）') : '') }}</small><span class="spacer" />
              <LinkBtn v-if="r.can_edit_body && !isHist()" icon="edit" :name="_t('編輯')" @click="edit(r)" />
              <button v-if="r.can_delete && !isHist()" class="kb-comment-del" type="button" :title="_t('刪除留言')" :aria-label="_t('刪除留言')" @click="th.remove(r, false)"><Icon name="trash" /></button>
            </div>
            <Rich v-if="r.body" class="kb-comment-body" :text="r.body" :names="people" />
            <Thumbs v-if="r.images?.length" :list="r.images" />
          </div>
        </div>
      </template>
    </div>
    <div v-if="!isHist()" class="kb-ed-tcbox" :data-k="line">
      <RichBox ref="box" class="input kb-ed-tcin" rows="1" :aria-label="_t('留言給 {0}', name)" :placeholder="kit.meInfo.people ? _t('留言，按 Enter 送出（@ 提到同事）') : _t('留言，按 Enter 送出')" :text="drafts.get(line) || ''" @type="type" @keydown="lineKey" />
    </div>
    <input v-if="canAdd" class="input input-sm kb-ed-tadd" maxlength="200" :data-k="below" :aria-label="_t('新增 {0} 的下層子任務', name)" :placeholder="_t('＋ 新增 {0} 的下層子任務，按 Enter', name)"
      :value="drafts.get(below) || ''" @input="drafts.set(below, $event.target.value)" @keydown="addKey">
    <div class="kb-ed-tfoot">
      <span class="kb-ed-hint">{{ _t('說明・附件・排程・提醒在任務視窗') }}</span><span class="spacer" />
      <button class="kb-link-btn kb-ed-tgo" type="button" :data-k="'go:' + c.id" @click="th.inWindow(c)">{{ _t('在任務視窗開啟 →') }}</button>
    </div>
  </div>
</template>
