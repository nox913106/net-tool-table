<script setup>
/* 後台「快速連結」 (/admin#quick): the links that are always in sight on the portal, in groups. */
import { computed, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue';
import { _t, api, Icon, isFileDrag, isLinkDrag, toast } from '../tt.js';
import Btn from '../parts/Btn.vue';
import IconBtn from '../parts/IconBtn.vue';
import { useLive } from './live.js';
import QuickEdit from './QuickEdit.vue';

const props = defineProps({ confirmDialog: Function, site: Object, drops: Object });
const links = shallowRef(null), editing = ref(null);        // editing: { link, given } while the dialog is open
let turn = 0;
async function read() {
  const my = ++turn;
  try { const got = await api('/api/auth-links/all'); if (my === turn) links.value = got; } catch (e) { toast(e.message, true); }
}
read();
useLive('auth_links', read);

const GROUP = '\u7fa4\u7d44';                      // the server's own word for a group: shown in the reader's language
const word = computed(() => { const w = props.site.settings.quick_links_group_label; return !w || w === GROUP ? _t('群組') : w; });
const groups = computed(() => {
  const m = new Map();
  (links.value || []).forEach(l => { const g = l.region || ''; if (!m.has(g)) m.set(g, []); m.get(g).push(l); });
  return [...m].sort(([a], [b]) => !a - !b || a.localeCompare(b));                                // those without one come last
});
const names = computed(() => groups.value.map(([g]) => g).filter(Boolean));

async function remove(l) {
  if (!(await props.confirmDialog(_t('刪除「{0}」？', l.name), l.url, _t('刪除')))) return;
  try {
    await api(`/api/auth-links/${l.id}`, { method: 'DELETE' });
    toast(_t('已刪除'));
    await read();
  } catch (e) { toast(e.message, true); }
}

// a link of the browser can be dropped anywhere on the page, not only on the list
const dragover = e => { if (isLinkDrag(e) || isFileDrag(e)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } };
function drop(e) {
  if (isFileDrag(e)) { props.drops.take(e); toast(_t('快速連結只能放網址；程式請拖到「內容」'), true); return; }
  if (!isLinkDrag(e)) return;
  const given = props.drops.link(e);
  if (given) editing.value = { given };
}
const stage = document.getElementById('stage-body');
onMounted(() => { stage.addEventListener('dragover', dragover); stage.addEventListener('drop', drop); });
onBeforeUnmount(() => { stage.removeEventListener('dragover', dragover); stage.removeEventListener('drop', drop); });
</script>

<template>
  <Teleport to="#stage-actions"><Btn kind="primary" icon="plus" @click="editing = {}">{{ _t('新增連結') }}</Btn></Teleport>
  <div class="quick-admin">
    <section v-for="[g, list] in groups" :key="g" class="panel quick-group-panel">
      <div class="quick-group-head"><strong>{{ g || _t('未分{0}', word) }}</strong><span class="badge">{{ list.length }}</span></div>
      <div class="qlist">
        <div v-for="l in list" :key="l.id" class="qrow" :class="{ inactive: !l.is_active }">
          <span class="chip-dot" />
          <div class="qrow-text"><strong>{{ l.name }}</strong><a class="hint" :href="l.url" target="_blank" rel="noopener">{{ l.url }}</a></div>
          <span v-if="!l.is_active" class="atag"><Icon name="eye-off" /></span>
          <IconBtn icon="edit" :title="_t('編輯')" @click="editing = { link: l }" /><IconBtn icon="trash" class="danger" :title="_t('刪除')" @click="remove(l)" />
        </div>
      </div>
    </section>
    <div v-if="links && !links.length" class="empty"><div class="empty-icon"><Icon name="zap" /></div><h3>{{ _t('還沒有快速連結') }}</h3><p>{{ _t('常用、需要一鍵直達的網址（例如上網驗證、VPN）適合放這裡。') }}</p></div>
  </div>
  <QuickEdit v-if="editing" :link="editing.link" :given="editing.given" :word="word" :names="names" @close="editing = null" @saved="read" />
</template>
