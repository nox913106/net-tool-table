<script setup>
/* 後台「圖示」 (/admin#icons): the pictures that folders and links can have. */
import { computed, ref } from 'vue';
import { _t, api, Icon, iconUrl, toast } from '../tt.js';
import Btn from '../parts/Btn.vue';
import IconBtn from '../parts/IconBtn.vue';
import PickFile from '../parts/PickFile.vue';
import SearchBox from '../parts/SearchBox.vue';
import IconRename from './IconRename.vue';
import { useSite } from './site.js';

const props = defineProps({ confirmDialog: Function, site: Object, drops: Object });
const site = useSite(props.site), file = ref(null), q = ref(''), over = ref(false), renaming = ref('');
const found = computed(() => { const w = q.value.trim().toLowerCase(); return site.icons.filter(i => !w || i.name.toLowerCase().includes(w)); });
const used = name => site.usage.get(name) || 0;
const upload = files => props.site.upload(files);
function dropped(e) {
  over.value = false;
  props.drops.take(e);
  upload([...e.dataTransfer.files]);
}
async function remove(name) {
  if (!(await props.confirmDialog(_t('刪除圖示「{0}」？', name), _t('刪除後無法復原。'), _t('刪除')))) return;
  try {
    await api(`/api/icons/${encodeURIComponent(name)}`, { method: 'DELETE' });
    await props.site.readIcons();
    toast(_t('已刪除'));
  } catch (e) { toast(e.message, true); }
}
</script>

<template>
  <Teleport to="#stage-actions"><Btn kind="primary" icon="upload" @click="file.pick()">{{ _t('上傳圖示') }}</Btn></Teleport>
  <PickFile ref="file" accept=".png,.jpg,.jpeg,.svg,.webp,.gif" multiple @files="upload" />
  <div class="dropzone" :class="{ over }" @click="file.pick()" @dragenter.prevent="over = true" @dragover.prevent="over = true" @dragleave="over = false" @drop="dropped">
    <Icon name="upload" /><span>{{ _t('把圖片拖到這裡上傳（PNG / JPG / SVG / WebP / GIF，5 MB 內）') }}</span>
  </div>
  <div class="gallery-tools"><SearchBox v-model="q" :placeholder="_t('搜尋檔名…')" /><span class="hint">{{ _t('{0} / {1} 個', found.length, site.icons.length) }}</span></div>
  <div class="icon-gallery">
    <div v-for="i in found" :key="i.name" class="icon-card panel">
      <div class="icon-card-img"><img :src="iconUrl(i.name)" alt="" loading="lazy"></div>
      <div class="icon-card-name" :title="i.name">{{ i.name }}</div>
      <div class="icon-card-meta">
        <span>{{ (i.size / 1024).toFixed(i.size < 10240 ? 1 : 0) }} KB</span>
        <span v-if="used(i.name)" class="badge">{{ _t('使用中 {0}', used(i.name)) }}</span><span v-else class="hint">{{ _t('未使用') }}</span>
      </div>
      <div class="icon-card-tools">
        <IconBtn icon="edit" :title="_t('重新命名')" @click="renaming = i.name" />
        <IconBtn icon="trash" class="danger" :title="used(i.name) ? _t('使用中（{0}）無法刪除', used(i.name)) : _t('刪除')" :disabled="used(i.name) > 0" @click="remove(i.name)" />
      </div>
    </div>
  </div>
  <IconRename v-if="renaming" :name="renaming" :site="props.site" @close="renaming = ''" />
</template>
