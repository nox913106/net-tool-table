<script setup>
import { onBeforeUnmount, ref } from 'vue';
import { _t, isIconFile, toast } from '../../tt.js';
import Btn from '../../parts/Btn.vue';
import { theSite } from '../site.js';
import IconPicker from './IconPicker.vue';
import Tile from '../../parts/Tile.vue';

const props = defineProps({ name: String, color: String, folder: Boolean, from: Function });       // from: gives the address or program that 自動 takes the icon from
const icon = defineModel({ type: String, default: '' });
const site = theSite(), picking = ref(false), busy = ref(false);
let gone = false;
onBeforeUnmount(() => { gone = true; });

async function auto() {
  busy.value = true;
  try {
    const got = await site.of.autoIcon(props.from());
    if (!gone) { icon.value = got; toast(_t('已取得圖示')); }              // else another item is shown by now: it is only in the library
    await site.of.readIcons();
  } catch (e) { if (!gone) toast(e.message, true); }
  finally { busy.value = false; }
}
</script>

<!-- The icon of something, with the buttons that change it. -->
<template>
  <div class="icon-field">
    <Tile :icon="icon" :name="name" :color="color" :folder="folder" :size="44" />
    <div class="icon-field-text">
      <strong>{{ icon ? (isIconFile(icon) ? icon : _t('Emoji：{0}', icon)) : _t('未設定') }}</strong>
      <span class="hint">{{ icon ? '' : folder ? _t('顯示資料夾圖示') : _t('顯示名稱縮寫') }}</span>
    </div>
    <div class="icon-field-tools">
      <Btn v-if="from" class="btn-sm" icon="wand" :title="_t('程式：取用程式本身的圖示；網址：抓取網站圖示')" :disabled="busy" @click="auto">{{ _t('自動') }}</Btn>
      <Btn class="btn-sm" @click="picking = true">{{ _t('更換…') }}</Btn>
    </div>
    <IconPicker v-if="picking" :icon="icon" @choose="v => { icon = v; }" @close="picking = false" />
  </div>
</template>
