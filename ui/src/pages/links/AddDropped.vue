<script setup>
/* A link from the browser, or a program from the computer (the standalone copy), was dropped on the page: its name, icon and folder, then it is added. */
import { computed, onMounted, reactive, ref } from 'vue';
import { _t, api, fetchSiteIcon, guessIcon, looksLikePath, programPath, toast } from '../../tt.js';
import Btn from '../../parts/Btn.vue';
import Dialog from '../../parts/Dialog.vue';
import Field from '../../parts/Field.vue';
import TextBox from '../../parts/TextBox.vue';
import Tile from '../../parts/Tile.vue';
import FolderSelect from './FolderSelect.vue';

const props = defineProps({ site: Object, info: Object, into: Number, end: Function });         // info: { kind: 'url' | 'app', name, url, icon?, args?, cwd?, found? }; into: the folder it was dropped on
const { site, info } = props, app = info.kind === 'app', lost = app && info.found === false;
const at = site.node(props.into);
const f = reactive({ name: info.name || '', target: !app ? info.url : lost ? '' : programPath(info.url), args: info.args || '', into: at ? (at.personal ? 'me:' : '') + at.id : '' });
const icon = ref(info.icon || ''), doing = ref(''), busy = ref(false), waiting = ref(false);
const nameBox = ref(null), targetBox = ref(null);
let named = false, fetching = null;                // named: the name was typed, so what the program is called does not replace it; fetching: the icon of the site

const where = computed(() => (app ? _t('本機程式 · ') + (f.target.split(/[\\/]/).pop() || _t('尚未指定程式')) : site.hostOf(f.target) || f.target));
const color = computed(() => { const n = site.node(Number(f.into.replace(/^me:/, ''))); return n && site.colorOf(n); });

onMounted(async () => {
  (app && !f.target ? targetBox : nameBox).value.$el.focus();
  if (app || icon.value) return;
  try { icon.value = guessIcon(info.url, info.name, (await api('/api/icons')).map(i => i.name)); } catch { /* the site's own, then */ }
  if (icon.value) return;
  doing.value = _t('正在取得網站圖示…');
  fetching = fetchSiteIcon(info.url).then(got => {
    if (got) icon.value = got;
    doing.value = got ? '' : _t('抓不到網站圖示，先用名稱縮寫（之後可在後台更換）');
    fetching = null;
  });
});
/** Another program: what it is called, and its icon. */
async function inspect() {
  const path = f.target.trim();
  if (!app || !path) return;
  doing.value = _t('正在讀取程式資訊…');
  try {
    const r = await api('/api/local/inspect', { method: 'POST', body: { path } });
    if (r.icon) icon.value = r.icon;
    if (!named && r.name) f.name = r.name;
    doing.value = '';
  } catch (e) { doing.value = e.message; }
}
async function add() {
  const name = f.name.trim(), url = f.target.trim(), mine = f.into.startsWith('me:'), parent = Number(f.into.replace(/^me:/, '')) || null;
  if (busy.value) return;
  if (!name) { toast(_t('請輸入名稱'), true); return; }
  if (app ? !looksLikePath(url) : !/^https?:\/\//i.test(url)) { toast(app ? _t('請輸入完整路徑（例如 C:\\Program Files\\…）') : _t('請輸入完整網址（例如 https://…）'), true); return; }
  busy.value = true;
  if (fetching) {                                  // not without its icon, if that comes soon
    waiting.value = true;
    await Promise.race([fetching, new Promise(done => setTimeout(done, 12000))]);
    waiting.value = false;
  }
  try {
    const made = await api(mine ? '/api/my/nodes' : '/api/nodes', { method: 'POST',
      body: { parent_id: parent, name, node_type: 'link', url, icon: icon.value || null, ...(app ? { launch_args: f.args.trim() || null, launch_cwd: info.cwd || null } : {}) } });
    props.end();
    await site.added(made, parent);
  } catch (e) { toast(e.message, true); busy.value = false; }
}
const enter = e => { if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); add(); } };
</script>

<template>
  <Dialog :title="app ? _t('新增程式') : _t('新增連結')" cross still @close="end">
    <div class="drop-preview">
      <Tile :icon="icon" :name="f.name || info.name" :color="color" :size="46" />
      <div class="drop-preview-text"><strong>{{ f.name || _t('（未命名）') }}</strong><span>{{ where }}</span><span class="drop-preview-status">{{ doing }}</span></div>
    </div>
    <Field :label="_t('名稱')"><TextBox ref="nameBox" v-model="f.name" maxlength="200" @input="named = true" @keydown="enter" /></Field>
    <template v-if="app">
      <Field :label="_t('程式路徑')" :hint="lost ? _t('在電腦上找不到「{0}」的位置：請在檔案總管對它按 Shift + 右鍵 →「複製為路徑」，貼到這裡', info.name) : _t('可以改成其他程式、文件或資料夾的路徑')">
        <TextBox ref="targetBox" v-model="f.target" class="mono" :placeholder="_t('C:\\Program Files\\…\\程式.exe')" @change="inspect" @keydown="enter" />
      </Field>
      <Field :label="_t('啟動參數')"><TextBox v-model="f.args" class="mono" :placeholder="_t('選填，例如 --profile work')" @keydown="enter" /></Field>
    </template>
    <Field v-else :label="_t('網址')"><TextBox v-model="f.target" placeholder="https://" @keydown="enter" /></Field>
    <Field :label="_t('放到資料夾')"><FolderSelect v-model="f.into" :site="site" :open="site.canEditPublic() && !app" :mine="site.personalOn()" /></Field>
    <p class="hint">{{ _t('說明、顏色與圖示可以之後到管理後台修改。') }}</p>
    <template #foot>
      <Btn kind="ghost" @click="end">{{ _t('取消') }}</Btn>
      <Btn kind="primary" :icon="waiting ? null : 'plus'" :disabled="busy" @click="add">{{ waiting ? _t('取得圖示中…') : _t('新增') }}</Btn>
    </template>
  </Dialog>
</template>
