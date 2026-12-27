<script setup>
/* The folder or link that is chosen in the tree (Content.vue makes a new one for every item). The form is its own: when the tree is
   read again, because something was dragged, what has been changed here and not saved yet stays. */
import { computed, onBeforeUnmount, reactive, ref, watch } from 'vue';
import { _t, looksLikePath, programPath, toast } from '../../tt.js';
import { settle } from '../../draft.js';
import Btn from '../../parts/Btn.vue';
import Field from '../../parts/Field.vue';
import Segmented from '../../parts/Segmented.vue';
import Switch from '../../parts/Switch.vue';
import TextArea from '../../parts/TextArea.vue';
import TextBox from '../../parts/TextBox.vue';
import { inside, isFolder } from '../site.js';
import ColorPick from '../parts/ColorPick.vue';
import IconField from '../parts/IconField.vue';
import Tile from '../../parts/Tile.vue';
import { useTree } from './tree.js';
import Visibility from './Visibility.vue';

const props = defineProps({ n: Object, auth: Boolean, local: Object });      // local: may programs be started here (standalone copy)
const emit = defineEmits(['add']);
const tree = useTree(), { site } = tree;

const shown = n => ({
  name: n.name, node_type: n.node_type, url: programPath(n.url || ''), description: n.description || '', icon: n.icon || '', color: n.color || '',
  new_tab: n.new_tab !== false && n.new_tab !== 0, is_active: !!n.is_active, parent: String(site.parent(n.id)?.id ?? ''),
  launch_args: n.launch_args || '', launch_cwd: n.launch_cwd || '',
  visible: n.visible_to ? { departments: n.visible_to.departments || [], users: n.visible_to.users || [] } : null,
});
let was = shown(props.n);                         // what the form is compared with: a field that is still the same follows what is stored
const form = reactive({ ...was }), busy = ref(false);
watch(() => props.n, n => { const now = shown(n); settle(form, was, now); was = now; });

let since = false, gone = false;                 // since: changed after it was last sent; gone: another item is shown by now
onBeforeUnmount(() => { gone = true; });
const touch = () => { since = tree.dirty = true; };
/** For v-bind on a control: it shows form[k] and changes it. */
const bind = k => ({ modelValue: form[k], 'onUpdate:modelValue': v => { form[k] = v; touch(); } });
function setType(v) {
  if (v === 'link' && props.n.children?.length) { toast(_t('這個資料夾裡還有項目，無法改成連結'), true); return; }
  form.node_type = v;
  touch();
}
const folder = computed(() => form.node_type === 'folder'), program = computed(() => looksLikePath(form.url));
const crumbs = computed(() => site.path(props.n.id).map(p => p.name).join(' › ') || _t('最上層'));
const places = computed(() => site.folders(new Set([props.n.id, ...inside(props.n).map(d => d.id)])));
const parent = computed({ get: () => form.parent, set: v => { form.parent = v; touch(); } });

async function save() {
  if (busy.value || !tree.dirty) return;
  if (!form.name.trim()) { toast(_t('請輸入名稱'), true); return; }
  if (!folder.value && !/^[a-z][a-z0-9+.-]*:/i.test(form.url.trim()) && !program.value) { toast(_t('請輸入完整網址（https://…）或程式路徑（C:\\…）'), true); return; }
  const sent = { ...form }, seen = form.visible;
  busy.value = true;
  since = false;
  try {
    await tree.save(props.n.id, sent.parent === '' ? null : Number(sent.parent), {
      name: sent.name.trim(), node_type: sent.node_type, url: folder.value ? null : sent.url.trim(), description: sent.description.trim() || null, icon: sent.icon || null, color: sent.color || '',
      new_tab: sent.new_tab, is_active: sent.is_active,
      ...(props.auth ? { visible_to: seen && (seen.departments.length || seen.users.length) ? seen : null } : {}),
      ...(!folder.value && program.value ? { launch_args: sent.launch_args.trim() || null, launch_cwd: sent.launch_cwd.trim() || null } : {}),
    }, () => { was = sent; if (!gone) tree.dirty = since; });
  } catch (e) { toast(e.message, true); }
  finally { busy.value = false; }
}
</script>

<template>
  <div class="editor-head">
    <div class="editor-preview"><Tile :icon="form.icon" :name="form.name" :color="form.color" :folder="folder" :size="52" /></div>
    <div class="editor-title"><h2>{{ n.name }}</h2><div class="hint">{{ crumbs }}</div></div>
    <span class="badge">{{ isFolder(n) ? _t('資料夾') : _t('連結') }}</span>
  </div>
  <div class="editor-form" @keydown="e => { if ((e.ctrlKey || e.metaKey) && e.key === 's') { e.preventDefault(); save(); } }">
    <div class="form-row">
      <Field :label="_t('名稱')"><TextBox v-bind="bind('name')" maxlength="200" /></Field>
      <div class="field">
        <span class="field-label">{{ _t('類型') }}</span>
        <Segmented :model-value="form.node_type" :options="[['folder', _t('資料夾'), 'folder'], ['link', _t('連結'), 'link']]" @update:model-value="setType" />
      </div>
    </div>
    <div class="field-group" :hidden="folder">
      <Field :label="_t('網址或程式路徑')" :hint="local.allowed ? _t('程式只能在執行單機版的這台電腦上啟動') : ''">
        <TextBox v-bind="bind('url')" :class="{ mono: program }" type="text" :placeholder="_t('https://…　或　C:\\Program Files\\…\\程式.exe')" spellcheck="false" />
      </Field>
      <Switch :on="form.new_tab" :hidden="program" @set="bind('new_tab')['onUpdate:modelValue']"><span>{{ _t('在新分頁開啟') }}</span></Switch>
      <div class="form-row" :hidden="!program">
        <Field :label="_t('啟動參數')"><TextBox v-bind="bind('launch_args')" class="mono" :placeholder="_t('選填')" /></Field>
        <Field :label="_t('工作資料夾')"><TextBox v-bind="bind('launch_cwd')" class="mono" :placeholder="_t('預設為程式所在資料夾')" /></Field>
      </div>
    </div>
    <Field :label="_t('說明')"><TextArea v-bind="bind('description')" rows="2" :placeholder="_t('顯示在卡片上的簡短說明（選填）')" /></Field>
    <div class="field"><span class="field-label">{{ _t('圖示') }}</span><IconField v-bind="bind('icon')" :name="form.name" :color="form.color" :folder="folder" :from="folder ? null : () => form.url" /></div>
    <div class="field"><span class="field-label">{{ _t('顏色') }}</span><ColorPick v-bind="bind('color')" /><span class="hint">{{ _t('資料夾的顏色會套用到裡面沒有自訂顏色的項目') }}</span></div>
    <div class="form-row">
      <Field :label="_t('所屬資料夾')"><select v-model="parent" class="select"><option value="">{{ _t('（最上層）') }}</option><option v-for="[id, name] in places" :key="id" :value="String(id)">{{ name }}</option></select></Field>
      <div class="field"><span class="field-label">{{ _t('狀態') }}</span><Switch :on="form.is_active" @set="bind('is_active')['onUpdate:modelValue']"><span>{{ _t('在入口顯示') }}</span></Switch></div>
    </div>
    <Visibility v-if="auth" v-bind="bind('visible')" :n="n" />
  </div>
  <div class="editor-actions">
    <Btn kind="primary" icon="check" :disabled="busy || !tree.dirty" @click="save">{{ _t('儲存') }}</Btn>
    <Btn icon="plus" :hidden="!isFolder(n)" @click="emit('add', n.id)">{{ _t('新增子項目') }}</Btn>
    <span class="spacer" /><Btn kind="danger" icon="trash" @click="tree.remove(n)">{{ _t('刪除') }}</Btn>
  </div>
</template>
