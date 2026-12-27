<script setup>
import { computed, nextTick, onMounted, ref } from 'vue';
import { _t, isIconFile } from '../../tt.js';
import Btn from '../../parts/Btn.vue';
import Dialog from '../../parts/Dialog.vue';
import PickFile from '../../parts/PickFile.vue';
import SearchBox from '../../parts/SearchBox.vue';
import Segmented from '../../parts/Segmented.vue';
import TextBox from '../../parts/TextBox.vue';
import { theSite } from '../site.js';
import Tile from '../../parts/Tile.vue';

const props = defineProps({ icon: String });
const emit = defineEmits(['close', 'choose']);
const EMOJI = ['📁', '📂', '🗂️', '📊', '📈', '📉', '🖥️', '💻', '🖧', '🌐', '🔐', '🔑', '🛡️', '🔥', '⚙️', '🧰', '🛠️', '🔧', '📡', '📶', '☁️', '🗄️', '💾', '🧪',
  '📚', '📘', '📝', '📋', '📌', '🗺️', '🧭', '🏢', '🏭', '🏠', '👥', '💬', '📧', '📞', '🎫', '🚀', '⭐', '❤️', '✅', '⚠️', '🧠', '🤖', '🎨', '🎬'];
const site = theSite(), file = ref(null), body = ref(null);
const own = props.icon && !isIconFile(props.icon);
const tab = ref(own ? 'emoji' : 'library'), q = ref(''), emoji = ref(own ? props.icon : '');
const found = computed(() => { const w = q.value.trim().toLowerCase(); return site.icons.filter(i => !w || i.name.toLowerCase().includes(w)); });
onMounted(() => nextTick(() => body.value?.querySelector('input:not([type=file])')?.focus()));

const choose = v => { emit('choose', v); emit('close'); };
const typed = () => { if (emoji.value.trim()) choose(emoji.value.trim()); };
async function upload(files) {
  const names = await site.of.upload(files);
  if (names.length === 1) choose(names[0]);
}
</script>

<!-- An icon of the library, an emoji, or none ('' is chosen then). -->
<template>
  <Dialog :title="_t('選擇圖示')" wide cross @close="emit('close')">
    <div ref="body" class="picker">
      <Segmented v-model="tab" :options="[['library', _t('圖示庫'), 'image'], ['emoji', 'Emoji', 'sparkles']]" />
      <div v-if="tab === 'library'" class="picker-pane">
        <div class="picker-tools">
          <SearchBox v-model="q" :placeholder="_t('搜尋圖示…')" /><Btn class="btn-sm" icon="upload" @click="file.pick()">{{ _t('上傳') }}</Btn>
          <PickFile ref="file" accept=".png,.jpg,.jpeg,.svg,.webp,.gif" multiple @files="upload" />
        </div>
        <div class="picker-grid">
          <button v-for="i in found" :key="i.name" type="button" class="picker-item" :class="{ on: i.name === icon }" :title="i.name" @click="choose(i.name)">
            <Tile :icon="i.name" :name="i.name" :size="40" /><span>{{ i.name.replace(/\.[^.]+$/, '') }}</span>
          </button>
          <p v-if="!found.length" class="hint">{{ _t('沒有符合的圖示') }}</p>
        </div>
      </div>
      <div v-else class="picker-pane">
        <div class="picker-tools">
          <TextBox v-model="emoji" class="emoji-input" type="text" maxlength="8" :placeholder="_t('輸入或貼上 emoji')" @keydown.enter.prevent="$event.isComposing || typed()" />
          <Btn class="btn-sm" kind="primary" @click="typed">{{ _t('使用') }}</Btn>
        </div>
        <div class="emoji-grid"><button v-for="e in EMOJI" :key="e" type="button" class="emoji-item" @click="choose(e)">{{ e }}</button></div>
      </div>
    </div>
    <template #foot>
      <Btn kind="ghost" @click="choose('')">{{ _t('不使用圖示') }}</Btn><span class="spacer" /><Btn @click="emit('close')">{{ _t('取消') }}</Btn>
    </template>
  </Dialog>
</template>
