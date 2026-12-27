<script setup>
/* A comment: who, when, its text and files; 回覆 (answer: on those of the card), 編輯, 刪除. While it is changed, a box in its place. */
import { computed, ref } from 'vue';
import RichBox from '../editor/RichBox.vue';
import Thumbs from '../editor/Thumbs.vue';
import Rich from '../parts/Rich.vue';
import { _t, Avatar, Icon, nameOf, utcLocalShort } from '../tt.js';
import { useBox, useNav } from './nav.js';

const props = defineProps({ r: Object, answer: Boolean });
const nav = useNav(), { kit, drafts, editCmt, replyOpen } = nav;
const id = props.r.id, k = `edit:${id}`, box = useBox(k), editing = computed(() => editCmt.value === id), busy = ref(false);
function type(v) { if (v === (props.r.body || '')) drafts.delete(k); else drafts.set(k, v); }
async function save() {
  if (busy.value) return;
  busy.value = true;
  await nav.saveComment(props.r);
  busy.value = false;
}
function key(e) {
  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); e.stopPropagation(); save(); }
  else if (e.key === 'Escape' && !kit.ime(e)) { e.preventDefault(); e.stopPropagation(); nav.endComment(props.r); }
}
function reply() {
  replyOpen.value = replyOpen.value === id ? null : id;
  nav.focusOn(replyOpen.value ? `reply:${id}` : `rp:${id}`);
}
</script>

<template>
  <div v-if="editing" class="kb-nav-cmt is-edit kb-nav-editing">
    <div class="kb-nav-cmt-main">
      <RichBox ref="box" class="textarea kb-nav-cin" rows="3" :data-k="k" :aria-label="_t('修改留言')" :text="drafts.get(k) ?? (r.body || '')" @type="type" @keydown="key" />
      <div class="kb-nav-btns">
        <button class="btn btn-sm btn-ghost" type="button" @click="nav.endComment(r)">{{ _t('取消') }}</button>
        <button class="btn btn-sm btn-primary" type="button" :disabled="busy" @click="save">{{ _t('儲存') }}</button>
      </div>
    </div>
  </div>
  <div v-else class="kb-nav-cmt" :data-cid="id">
    <Avatar v-if="nav.people" :of="r.author" :size="22" />
    <div class="kb-nav-cmt-main">
      <div class="kb-nav-cmt-head">
        <strong v-if="nav.people">{{ nameOf(r.author) }}</strong><small>{{ utcLocalShort(r.created_at) + (r.edited_at ? _t('（已編輯）') : '') }}</small><span class="spacer" />
        <button v-if="answer && !nav.hist()" class="kb-link-btn" type="button" :data-k="'rp:' + id" @click="reply"><Icon name="message" /><span>{{ _t('回覆') }}</span></button>
        <button v-if="r.can_edit_body && !nav.hist()" class="kb-link-btn" type="button" :data-k="'ed:' + id" @click="nav.editComment(r)"><Icon name="edit" /><span>{{ _t('編輯') }}</span></button>
        <button v-if="r.can_delete && !nav.hist()" class="kb-link-btn is-danger" type="button" :data-k="'del:' + id" :aria-label="_t('刪除留言')" @click="nav.removeComment(r)"><Icon name="trash" /><span>{{ _t('刪除') }}</span></button>
      </div>
      <Rich v-if="r.body" class="kb-nav-cmt-body" :text="r.body" :names="nav.names.value" />
      <Thumbs v-if="r.images?.length" :list="r.images" />
    </div>
  </div>
</template>
