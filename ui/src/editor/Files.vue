<script setup>
/* The tab 附件: the files of the card. On a new card they wait here until 建立. */
import { computed, watch } from 'vue';
import { _t, api, Icon, toast } from '../tt.js';
import { useEditor } from './card.js';

defineProps({ hot: Boolean });                 // files are being dragged over the window
const ed = useEditor(), { kit, task, t, canEdit, fileList: list } = ed;
const saved = () => [...(t.value.images || []), ...(t.value.files || [])].map(x => ({ ...x }));
const swap = (item, next) => { list.value = list.value.flatMap(x => (x === item ? next : x)); };

// changed elsewhere; not while files are on their way
watch(() => JSON.stringify([!!task.value, (t.value.images || []).map(x => x.id), (t.value.files || []).map(x => x.id)]),
  () => { if (task.value && !list.value.some(x => x.uploading || x.file)) list.value = saved(); });

/** the card on the board shows them too */
function store() {
  const all = list.value.filter(x => x.id && !x.uploading).map(({ id, name, url, kind, size }) => ({ id, name, url, kind, size }));
  const own = { images: all.filter(x => x.kind !== 'file'), files: all.filter(x => x.kind === 'file') }, card = task.value && kit.tasks.find(x => x.id === task.value.id);
  ed.set(own);
  if (card) { Object.assign(card, own); kit.changed(); }
}
async function add(files) {
  if (!canEdit()) return;
  for (const f of files) {
    const item = { ...kit.localItem(f), uploading: !!task.value };
    list.value = [...list.value, item];
    if (!task.value) continue;
    try { swap(item, { ...item, ...(await kit.uploadFile(task.value.id, f)), uploading: false, file: null }); store(); }
    catch (e) { toast(e.message, true); swap(item, []); }
  }
}
async function remove(f) {
  if (task.value && f.id) {
    if (!confirm(_t('移除「{0}」？', f.name || _t('這個附件')))) return;
    try { await api(`/api/tasks/${task.value.id}/images/${f.id}`, { method: 'DELETE' }); } catch (e) { toast(e.message, true); return; }
  }
  list.value = list.value.filter(x => x !== f && !(f.id && x.id === f.id));
  if (f.preview) URL.revokeObjectURL(f.preview);
  store();
}

const isImage = f => f.kind !== 'file';
const images = computed(() => list.value.filter(x => isImage(x) && !x.missing));
const ext = f => kit.extOf(f.name || '');
const size = f => (f.uploading ? _t('上傳中…') : f.missing ? _t('{0} · 尚未下載', kit.sizeText(f.size)) : kit.sizeText(f.size));
const view = f => kit.viewImages(images.value, images.value.indexOf(f));
const missing = f => kit.pendingFile(f, isImage(f) ? () => kit.viewImages([{ ...f, missing: false }], 0) : kit.openFile(f));
ed.files = { add, waiting: () => list.value.filter(x => x.file), reset: () => { list.value = saved(); } };
</script>

<template>
  <div class="kb-ed-files">
    <div v-if="canEdit()" class="kb-ed-drop" :class="{ 'kb-drop-hot': hot }">
      <div><span>{{ _t('把檔案拖到這裡，或 ') }}</span><button class="btn btn-sm" type="button" @click="kit.pickFiles(add)"><Icon name="paperclip" />{{ _t('選擇檔案') }}</button></div>
      <div class="kb-ed-hint">{{ _t('圖片、PDF、Office、md／json／yaml／toml／txt／py／rs／mermaid；也可以 Ctrl+V 貼上') + (task ? _t('，加入後立即儲存') : _t('，按「建立」時一起上傳')) }}</div>
    </div>
    <div v-if="list.length" class="kb-ed-file-list">
      <div v-for="(f, i) in list" :key="f.id || 'new' + i" class="kb-ed-file" :class="{ 'is-uploading': f.uploading }">
        <span class="kb-ed-file-kind">
          <img v-if="isImage(f) && !f.missing && (f.url || f.preview)" class="kb-ed-file-pic" :src="f.url || f.preview" alt="" loading="lazy">
          <span v-else class="kb-file-ext" :style="{ '--ext': kit.EXT_COLOR[ext(f)] || 'var(--text-3)' }">{{ (ext(f) || 'file').slice(0, 4).toUpperCase() }}</span>
        </span>
        <button v-if="f.missing" class="kb-ed-file-name" type="button" :title="_t('{0}：尚未下載', f.name || '')" @click="missing(f)">{{ f.name || _t('檔案') }}</button>
        <button v-else-if="isImage(f)" class="kb-ed-file-name" type="button" :title="_t('檢視')" @click="view(f)">{{ f.name || _t('圖片') }}</button>
        <a v-else-if="f.url" class="kb-ed-file-name" :href="f.url" target="_blank" rel="noopener" :title="_t('開啟 {0}', f.name || '')">{{ f.name || _t('檔案') }}</a>
        <span v-else class="kb-ed-file-name">{{ f.name || _t('檔案') }}</span>
        <span class="kb-ed-file-size" :class="{ 'is-missing': f.missing }">{{ size(f) }}</span>
        <a v-if="f.url && !f.missing" class="kb-file-dl" :href="f.url + '?download=1'" :download="f.name || ''" :title="_t('下載')" :aria-label="_t('下載')"><Icon name="download" /></a>
        <button v-if="canEdit() && !f.uploading" class="kb-ed-file-x" type="button" :aria-label="_t('移除附件')" :title="_t('移除')" @click="remove(f)"><Icon name="x" /></button>
      </div>
    </div>
    <p v-else class="kb-ed-muted">{{ _t('沒有附件') }}</p>
  </div>
</template>
