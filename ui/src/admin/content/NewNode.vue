<script setup>
/* 新增: into the folder `under` (null: at the top). `given`: what was dropped, { kind: 'url' | 'app', name, url, icon, args, cwd, found }. */
import { computed, onMounted, reactive, ref } from 'vue';
import { _t, api, fetchSiteIcon, guessIcon, looksLikePath, programPath, toast } from '../../tt.js';
import Btn from '../../parts/Btn.vue';
import Dialog from '../../parts/Dialog.vue';
import Field from '../../parts/Field.vue';
import Segmented from '../../parts/Segmented.vue';
import TextBox from '../../parts/TextBox.vue';
import IconField from '../parts/IconField.vue';
import { useTree } from './tree.js';

const props = defineProps({ under: Number, given: Object });
const emit = defineEmits(['close']);
const tree = useTree(), { site } = tree, app = props.given?.kind === 'app', lost = app && props.given.found === false;       // lost: a program, but where it is on the computer is not known
const form = reactive({ node_type: 'link', name: props.given?.name || '', url: !props.given || lost ? '' : app ? programPath(props.given.url) : props.given.url, launch_args: props.given?.args || '', description: '', icon: props.given?.icon || '' });
const nameBox = ref(null), urlBox = ref(null), waiting = ref(false);
const folder = computed(() => form.node_type === 'folder'), program = computed(() => looksLikePath(form.url));
const place = props.under ? site.node(props.under).name : _t('最上層'), what = app ? _t('程式') : props.given ? _t('網址') : '';
onMounted(() => (lost ? urlBox : nameBox).value.$el.focus());

// a link that was dropped: an icon of the library that fits, else the site's own
let coming = null;
if (props.given && !app && !form.icon) {
  form.icon = guessIcon(form.url, form.name, site.icons.map(i => i.name));
  if (!form.icon) {
    coming = fetchSiteIcon(form.url).then(icon => {
      if (icon && !form.icon) { form.icon = icon; site.of.readIcons(); }
      coming = null;
    });
  }
}
/** The path of a program was typed: its icon and name, where there is none yet. */
async function look() {
  if (!program.value || form.icon) return;
  try {
    const r = await api('/api/local/inspect', { method: 'POST', body: { path: form.url.trim() } });
    if (r.icon && !form.icon) form.icon = r.icon;
    if (r.name && !form.name.trim()) form.name = r.name;
  } catch (e) { toast(e.message, true); }
}

let busy = false;
async function make() {
  if (busy) return;
  if (!form.name.trim()) { toast(_t('請輸入名稱'), true); return; }
  if (!folder.value && !program.value && !/^[a-z][a-z0-9+.-]*:/i.test(form.url.trim())) { toast(_t('請輸入完整網址（https://…）或程式路徑（C:\\…）'), true); return; }
  busy = true;
  if (coming) {                                   // not without the icon that is being fetched
    waiting.value = true;
    await Promise.race([coming, new Promise(r => { setTimeout(r, 12000); })]);
    waiting.value = false;
  }
  try {
    const { id } = await api('/api/nodes', {
      method: 'POST', body: {
        parent_id: props.under ?? null, name: form.name.trim(), node_type: form.node_type, url: folder.value ? null : form.url.trim(), icon: form.icon || null, description: form.description.trim() || null,
        ...(!folder.value && program.value ? { launch_args: form.launch_args.trim() || null, launch_cwd: props.given?.cwd || null } : {}),
      },
    });
    emit('close');
    await tree.made(id, props.under);
  } catch (e) { toast(e.message, true); }
  finally { busy = false; }
}
const enter = e => { if (e.isComposing || e.target.tagName !== 'INPUT') return; e.preventDefault(); make(); };
</script>

<template>
  <Dialog :title="what ? _t('把{0}新增到「{1}」', what, place) : _t('新增到「{0}」', place)" cross @close="emit('close')">
    <div class="stack" @keydown.enter="enter">
      <div class="field"><span class="field-label">{{ _t('類型') }}</span><Segmented v-model="form.node_type" :options="[['link', _t('連結 / 程式'), 'link'], ['folder', _t('資料夾'), 'folder']]" /></div>
      <Field :label="_t('名稱')"><TextBox ref="nameBox" v-model="form.name" :placeholder="_t('例如：Grafana')" maxlength="200" /></Field>
      <div class="field-group" :hidden="folder">
        <Field :label="_t('網址或程式路徑')" :hint="lost ? _t('在電腦上找不到「{0}」：請在檔案總管對它按 Shift + 右鍵 →「複製為路徑」，貼到這裡', given.name) : ''">
          <TextBox ref="urlBox" v-model="form.url" :class="{ mono: program }" type="text" spellcheck="false" :placeholder="_t('https://…　或　C:\\Program Files\\…\\程式.exe')" @change="look" />
        </Field>
        <Field :label="_t('啟動參數')" :hidden="!program"><TextBox v-model="form.launch_args" class="mono" :placeholder="_t('選填')" /></Field>
      </div>
      <Field :label="_t('說明')"><TextBox v-model="form.description" :placeholder="_t('選填')" /></Field>
      <div class="field"><span class="field-label">{{ _t('圖示') }}</span><IconField v-model="form.icon" :name="form.name" :folder="folder" :from="() => form.url" /></div>
    </div>
    <template #foot>
      <Btn kind="ghost" @click="emit('close')">{{ _t('取消') }}</Btn>
      <Btn kind="primary" :icon="waiting ? null : 'plus'" :disabled="waiting" @click="make">{{ waiting ? _t('取得圖示中…') : _t('建立') }}</Btn>
    </template>
  </Dialog>
</template>
