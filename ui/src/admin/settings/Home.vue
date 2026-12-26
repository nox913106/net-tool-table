<script setup>
/* 後台「首頁版面」 (/admin#home): what is on the home page of the portal, from the top. */
import { nextTick, ref, toRaw } from 'vue';
import { _t, Icon, toast } from '../../tt.js';
import Btn from '../../parts/Btn.vue';
import Field from '../../parts/Field.vue';
import IconBtn from '../../parts/IconBtn.vue';
import Segmented from '../../parts/Segmented.vue';
import TextArea from '../../parts/TextArea.vue';
import TextBox from '../../parts/TextBox.vue';
import ValueBox from '../../parts/ValueBox.vue';
import { useSite } from '../site.js';
import { useSettings } from './form.js';
import SaveBar from './SaveBar.vue';

const props = defineProps({ site: Object, kinds: Object });       // kinds: SECTION_INFO of admin.js
const site = useSite(props.site), list = ref(null);
const { form, dirty, busy, changed, save, revert } = useSettings(props.site, ['home_sections', 'home_message', 'quick_links_title', 'quick_links_icon']);

const ids = new WeakMap();                        // each part stays the same one when it is moved
let n = 0;
const key = s => { const x = toRaw(s); if (!ids.has(x)) ids.set(x, ++n); return ids.get(x); };

function set(s, k, v) { s[k] = v; changed(); }
function setAll(k, v) { form[k] = v; changed(); }
function move(i, by) { const l = form.home_sections; [l[i], l[i + by]] = [l[i + by], l[i]]; changed(); }
function remove(i) { form.home_sections.splice(i, 1); changed(); }
async function add(type) {
  const s = { type };
  if (type === 'folder') {
    const first = site.folders()[0];
    if (!first) { toast(_t('還沒有任何資料夾'), true); return; }
    s.node_id = first[0];
  }
  form.home_sections.push(s);
  changed();
  await nextTick();
  list.value.lastElementChild.scrollIntoView({ behavior: 'smooth', block: 'center' });
}
/** 「快速連結」 is the server's own word as long as nobody has changed it: shown in the reader's language. */
const word = v => (v && v === props.site.defaults.quick_links_title ? _t(v) : v ?? '');
const usual = s => (s.type === 'folder' ? _t('資料夾名稱') : s.type === 'quick_links' ? word(form.quick_links_title) || props.kinds.quick_links.label : props.kinds[s.type].label);
const most = v => parseInt(v, 10) || undefined;
</script>

<template>
  <Teleport to="#stage-actions"><Btn icon="external" href="/" target="_blank" rel="noopener">{{ _t('預覽首頁') }}</Btn></Teleport>
  <div ref="list" class="sections-list">
    <div v-for="(s, i) in form.home_sections" :key="key(s)" class="section-card panel">
      <div class="section-card-head">
        <span class="section-num">{{ i + 1 }}</span><span class="section-card-icon"><Icon :name="kinds[s.type].icon" /></span>
        <div class="section-card-title"><strong>{{ kinds[s.type].label }}</strong><span class="hint">{{ kinds[s.type].desc }}</span></div>
        <div class="section-card-tools">
          <IconBtn icon="chevron-up" :title="_t('上移')" :disabled="i === 0" @click="move(i, -1)" /><IconBtn icon="chevron-down" :title="_t('下移')" :disabled="i === form.home_sections.length - 1" @click="move(i, 1)" />
          <IconBtn class="danger" icon="trash" :title="_t('移除')" @click="remove(i)" />
        </div>
      </div>
      <div class="section-opts">
        <Field :label="_t('標題')"><TextBox :model-value="s.title || ''" :placeholder="_t('標題（預設：{0}）', usual(s))" @update:model-value="v => set(s, 'title', v)" /></Field>
        <Field v-if="s.type === 'folder'" :label="_t('資料夾')"><select v-model="s.node_id" class="select" @change="changed"><option v-for="[id, name] in site.folders()" :key="id" :value="id">{{ name }}</option></select></Field>
        <div v-if="s.type === 'folder' || s.type === 'roots'" class="field"><span class="field-label">{{ _t('卡片大小') }}</span><Segmented :model-value="s.style || 'grid'" :options="[['grid', _t('一般')], ['compact', _t('精簡')]]" @update:model-value="v => set(s, 'style', v)" /></div>
        <div v-if="s.type === 'board'" class="field"><span class="field-label">{{ _t('完成／取消欄位') }}</span><Segmented :model-value="s.hide_closed ? 'hide' : 'show'" :options="[['show', _t('顯示')], ['hide', _t('隱藏')]]" @update:model-value="v => set(s, 'hide_closed', v === 'hide')" /></div>
        <Field v-if="['favorites', 'recent', 'folder'].includes(s.type)" :label="_t('最多顯示')"><ValueBox :model-value="s.limit" type="number" min="1" max="99" :placeholder="_t('不限')" :read="most" @update:model-value="v => set(s, 'limit', v)" /></Field>
        <div v-if="s.type === 'message'" class="span-all"><Field :label="_t('內容')"><TextArea :model-value="form.home_message" rows="3" :placeholder="_t('公告內容（空白時不顯示）')" @update:model-value="v => setAll('home_message', v)" /></Field></div>
        <template v-if="s.type === 'quick_links'">
          <Field :label="_t('預設名稱')"><ValueBox :model-value="form.quick_links_title" :show="word" :placeholder="_t('快速連結')" @update:model-value="v => setAll('quick_links_title', v)" /></Field>
          <Field :label="_t('圖示（emoji）')"><TextBox :model-value="form.quick_links_icon" class="emoji-input" maxlength="8" placeholder="⚡" @update:model-value="v => setAll('quick_links_icon', v)" /></Field>
        </template>
      </div>
    </div>
    <div v-if="!form.home_sections.length" class="empty small"><div class="empty-icon">🧩</div><h3>{{ _t('首頁目前是空的') }}</h3><p>{{ _t('從下面加入區塊。') }}</p></div>
  </div>
  <h3 class="sub-head">{{ _t('加入區塊') }}</h3>
  <div class="section-adders">
    <button v-for="(kind, type) in kinds" :key="type" class="adder" type="button" @click="add(type)"><span class="adder-icon"><Icon :name="kind.icon" /></span><span><strong>{{ kind.label }}</strong><small>{{ kind.desc }}</small></span></button>
  </div>
  <SaveBar :dirty="dirty" :busy="busy" @save="save" @revert="revert" />
</template>
