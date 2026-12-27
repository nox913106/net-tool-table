<script setup>
/* Add or change a link or a folder of my own area. */
import { onMounted, reactive, ref } from 'vue';
import { _t, api, fetchSiteIcon, guessIcon, isProgram, toast } from '../../tt.js';
import Btn from '../../parts/Btn.vue';
import Dialog from '../../parts/Dialog.vue';
import Field from '../../parts/Field.vue';
import TextBox from '../../parts/TextBox.vue';
import FolderSelect from './FolderSelect.vue';

const props = defineProps({ site: Object, node: Object, parentId: Number, type: { type: String, default: 'link' }, end: Function });        // node: the one to change
const { site, node } = props, link = (node ? node.node_type : props.type) === 'link', program = link && !!node && isProgram(node.url);
const at = node ? site.parent(node)?.id ?? null : props.parentId ?? null;          // the folder it is in
const f = reactive({ name: node?.name || '', url: node?.url || '', desc: node?.description || '', into: `me:${at ?? ''}` });
const title = (node ? _t('編輯') : _t('新增')) + (link ? _t('個人連結') : _t('個人資料夾'));
const first = ref(null), busy = ref(false);
onMounted(() => first.value.$el.focus());

async function icon(url, name) {
  let is = null;
  try { is = guessIcon(url, name, (await api('/api/icons')).map(i => i.name)); } catch { /* without one */ }
  return is || Promise.race([fetchSiteIcon(url).catch(() => null), new Promise(done => setTimeout(done, 8000, null))]);
}
async function save() {
  const name = f.name.trim(), url = f.url.trim(), description = f.desc.trim() || null, into = Number(f.into.slice(3)) || null;
  if (busy.value) return;
  if (!name) { toast(_t('請輸入名稱'), true); return; }
  if (link && !program && !/^https?:\/\//i.test(url)) { toast(_t('請輸入完整網址（例如 https://…）'), true); return; }
  busy.value = true;
  try {
    if (node) {
      await api(`/api/my/nodes/${node.id}`, { method: 'PUT', body: { name, description, ...(link && !program ? { url } : {}) } });
      if (at !== into) await api(`/api/my/nodes/${node.id}/move`, { method: 'PUT', body: { new_parent_id: into } });
    } else await api('/api/my/nodes', { method: 'POST', body: { parent_id: into, name, node_type: props.type, url: link ? url : null, icon: link ? await icon(url, name) : null, description } });
    props.end();
    await site.reload();
    toast(node ? _t('已儲存') : _t('已新增「{0}」', name));
  } catch (e) { toast(e.message, true); busy.value = false; }
}
async function remove() {
  const kids = (node.children || []).length;
  if (!confirm(_t('刪除「{0}」？', node.name) + (kids ? _t('\n裡面的 {0} 個項目也會一起刪除。', kids) : ''))) return;
  try {
    await api(`/api/my/nodes/${node.id}`, { method: 'DELETE' });
    props.end();
    await site.reload();
    toast(_t('已刪除'));
  } catch (e) { toast(e.message, true); }
}
const enter = e => { if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); save(); } };
</script>

<template>
  <Dialog :title="title" still @close="end">
    <Field :label="_t('名稱')"><TextBox ref="first" v-model="f.name" maxlength="200" :placeholder="link ? _t('例如：請假系統') : _t('例如：常用報表')" @keydown="enter" /></Field>
    <Field v-if="link" :label="program ? _t('程式（在單機版修改）') : _t('網址')"><TextBox v-model="f.url" type="url" placeholder="https://" :disabled="program" @keydown="enter" /></Field>
    <Field :label="_t('說明')"><TextBox v-model="f.desc" maxlength="500" :placeholder="_t('選填')" @keydown="enter" /></Field>
    <Field :label="_t('放到資料夾')"><FolderSelect v-model="f.into" :site="site" mine :skip="node && !link ? node.id : null" /></Field>
    <p class="hint">{{ _t('個人區只有你自己看得到。') }}</p>
    <template #foot>
      <template v-if="node"><Btn class="btn-danger" kind="ghost" icon="trash" @click="remove">{{ _t('刪除') }}</Btn><span class="spacer" /></template>
      <Btn kind="ghost" @click="end">{{ _t('取消') }}</Btn><Btn kind="primary" :icon="node ? 'check' : 'plus'" :disabled="busy" @click="save">{{ node ? _t('儲存') : _t('新增') }}</Btn>
    </template>
  </Dialog>
</template>
