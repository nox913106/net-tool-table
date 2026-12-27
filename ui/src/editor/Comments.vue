<script setup>
/* The tab 留言: the comments of the card, and the box for a new one with files. */
import { computed, ref, shallowRef } from 'vue';
import { _t, api, Icon, store, toast } from '../tt.js';
import { useEditor } from './card.js';
import Comment from './Comment.vue';
import RichBox from './RichBox.vue';
import { rest } from './threads.js';
import Thumbs from './Thumbs.vue';

const ed = useEditor(), { kit, task, isHist } = ed, th = ed.threads.value;
const newestFirst = ref(store.get('tt-comment-order') === 'desc');
const list = computed(() => (newestFirst.value ? [...th.cards.value].reverse() : th.cards.value));
function turnOrder() { newestFirst.value = !newestFirst.value; store.set('tt-comment-order', newestFirst.value ? 'desc' : 'asc'); }

const box = ref(null), files = shallowRef([]), busy = ref(false), uploading = computed(() => files.value.some(x => x.uploading));
const swap = (item, next) => { files.value = files.value.flatMap(x => (x === item ? next : x)); };
async function addFiles(list) {
  if (isHist()) return;
  for (const f of list) {
    const item = { ...kit.localItem(f), file: null, uploading: true };
    files.value = [...files.value, item];
    try { swap(item, { ...item, ...(await kit.uploadFile(task.value.id, f, 'comment')), uploading: false }); }
    catch (e) { toast(e.message, true); swap(item, []); }
  }
}
function removeFile(item) {
  swap(item, []);
  if (item.id) api(`/api/tasks/${task.value.id}/images/${item.id}`, { method: 'DELETE' }).catch(() => {});
}
async function send() {
  const body = box.value.text(), with_ = files.value;
  if ((!body.trim() && !with_.length) || busy.value || uploading.value) return;
  busy.value = true;
  try {
    await th.post('comments', { body, images: with_.map(x => x.id) });
    box.value?.set(rest(box.value.text(), body.trim()));
    with_.forEach(x => x.preview && URL.revokeObjectURL(x.preview));
    files.value = files.value.filter(x => !with_.includes(x));
    await th.reloadAll();
    if (newestFirst.value) ed.scrollTop();
  } catch (e) { toast(e.message, true); }
  busy.value = false;
}
function key(e) {
  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); e.stopPropagation(); send(); }
  // the text box keeps Esc from the window: close it from here (what is typed is asked about first)
  else if (e.key === 'Escape' && !kit.ime(e) && ed.onTop()) { e.preventDefault(); e.stopPropagation(); ed.requestClose(); }
}
th.composer = { addFiles, focus: () => box.value?.focus(), dirty: () => !!(box.value?.text().trim() || files.value.length) };
</script>

<template>
  <div class="kb-ed-cmts">
    <div class="kb-ed-cmthead"><h2 class="kb-ed-h">{{ _t('卡片留言') }}</h2><span class="spacer" />
      <button class="btn btn-sm btn-ghost kb-comment-order" type="button" :title="newestFirst ? _t('目前依留言時間遞減（新→舊），點一下改為遞增') : _t('目前依留言時間遞增（舊→新），點一下改為遞減')" @click="turnOrder"><Icon name="clock" />{{ newestFirst ? _t('最新在上') : _t('最舊在上') }}</button>
    </div>
    <div class="kb-comment-list">
      <Comment v-for="c in list" :key="c.id" :c="c" />
      <p v-if="th.loaded.value && !list.length" class="kb-ed-muted">{{ _t('還沒有留言') }}</p>
    </div>
    <div class="kb-comment-pending" :hidden="isHist()"><Thumbs v-if="files.length" :list="files" :remove="removeFile" /></div>
    <div class="kb-comment-new" :hidden="isHist()">
      <RichBox ref="box" class="textarea kb-comment-input" rows="2" :aria-label="_t('留言')" :placeholder="kit.meInfo.people ? _t('留言…（@ 提到同事，Ctrl+Enter 送出）') : _t('留言…（Ctrl+Enter 送出）')" @keydown="key" />
      <div class="kb-comment-btns">
        <button class="btn btn-sm kb-comment-attach" type="button" :title="_t('附加圖片或檔案（也可以貼上或拖曳）')" :aria-label="_t('附加檔案')" @click="kit.pickFiles(addFiles)"><Icon name="paperclip" /></button>
        <button class="btn btn-sm btn-primary" type="button" :disabled="busy || uploading" @click="send"><Icon name="message" />{{ _t('送出') }}</button>
      </div>
    </div>
    <p class="kb-ed-hint">{{ _t('子任務的留言留在各子任務裡，這裡只放整張卡片的討論。') }}</p>
  </div>
</template>
