<script setup>
/* 後台「外觀與設定」 (/admin#settings). The switch 「使用 Vue 新版頁面」 is here: should this page not come up, mount.js says so and the one before it is shown. */
import { onBeforeUnmount, ref, watch } from 'vue';
import { _t, toast } from '../../tt.js';
import Btn from '../../parts/Btn.vue';
import { useSite } from '../site.js';
import Cards from './Cards.vue';
import { useSettings } from './form.js';
import SaveBar from './SaveBar.vue';
import Setting from './Setting.vue';

const props = defineProps({ confirmDialog: Function, site: Object, groups: Array });      // groups: SETTINGS_GROUPS of admin.js
const site = useSite(props.site);
const keys = props.groups.flatMap(g => g.fields.map(f => f.key));
const { form, dirty, busy, changed, save, revert } = useSettings(site, keys);
const round = ref(0);                             // the cards are drawn anew when everything goes back: half a number or a tag without a colour goes too

const LOOK = ['theme', 'accent_color', 'background', 'density'];
const preview = () => props.site.preview(Object.fromEntries(LOOK.map(k => [k, form[k]])));
watch(() => site.settings, () => { if (dirty.value) preview(); });                 // saved by somebody else: the page has just taken their look
function set(k, v) {
  form[k] = v;
  changed();
  if (LOOK.includes(k)) preview();
}
/** A word that is still the server's own (搜尋…, 快速篩選) is shown in the reader's language. */
const words = Object.fromEntries(keys.map(k => [k, v => (v && v === props.site.defaults[k] ? _t(v) : v ?? '')]));

async function store() {
  await save();
  if (dirty.value && !gone) preview();                     // refused, or changed since: the page looks as the form says
}
function back() {
  revert();
  props.site.preview({});
  round.value++;
}
let gone = false;
onBeforeUnmount(() => { gone = true; if (dirty.value) props.site.preview({}); });
async function reset() {
  if (!(await props.confirmDialog(_t('還原預設設定？'), _t('所有外觀與設定（含首頁版面）會回到預設值，內容資料不受影響。'), _t('還原')))) return;
  try {
    await props.site.reset();
    back();
    toast(_t('已還原預設'));
  } catch (e) { toast(e.message, true); }
}
</script>

<template>
  <Teleport to="#stage-actions"><Btn kind="ghost" icon="refresh" @click="reset">{{ _t('全部還原預設') }}</Btn></Teleport>
  <Cards :key="round" v-slot="{ f }" :groups="groups"><Setting :f="f" :model-value="form[f.key]" :word="words[f.key]" :name="form.site_title" @update:model-value="v => set(f.key, v)" /></Cards>
  <SaveBar :dirty="dirty" :busy="busy" @save="store" @revert="back" />
</template>
