<script setup>
/* 後台「內容」 (/admin#content): the folders and links of the portal as a tree, and on the right the one that is chosen. */
import { nextTick, reactive, ref } from 'vue';
import { _t, Icon } from '../../tt.js';
import Btn from '../../parts/Btn.vue';
import IconBtn from '../../parts/IconBtn.vue';
import SearchBox from '../../parts/SearchBox.vue';
import { isFolder, useSite } from '../site.js';
import { useDrag } from './drag.js';
import NewNode from './NewNode.vue';
import NodeEditor from './NodeEditor.vue';
import TreeRow from './TreeRow.vue';
import { makeTree } from './tree.js';

const props = defineProps({ confirmDialog: Function, site: Object, drops: Object });
const site = useSite(props.site), tree = makeTree(site, props);
const making = ref(null), editor = ref(null);     // making: { under, given } while the dialog 新增 is open
const add = (under, given) => { making.value = { under, given }; };
const drag = useDrag(tree, props.drops, add);
tree.drag = reactive(drag);

async function pick(id) {
  if (!(await tree.choose(id))) return;
  await nextTick();
  // one below the other (phone, tablet): the editor is under the whole tree, so bring it into view
  if (matchMedia('(max-width: 1100px)').matches) editor.value?.scrollIntoView({ block: 'start', behavior: 'smooth' });
}
tree.pick = pick;
</script>

<template>
  <Teleport to="#stage-actions"><Btn kind="primary" icon="plus" @click="add(tree.node && isFolder(tree.node) ? tree.node.id : null)">{{ _t('新增') }}</Btn></Teleport>
  <div class="content-grid" v-on="drag.on">
    <section class="panel tree-panel">
      <div class="panel-tools">
        <SearchBox v-model="tree.q" :placeholder="_t('篩選名稱或網址…')" />
        <IconBtn icon="chevron-down" :title="_t('全部展開')" @click="tree.openAll()" /><IconBtn icon="chevron-up" :title="_t('全部收合')" @click="tree.closeAll()" />
      </div>
      <div id="atree" class="atree" role="tree">
        <TreeRow v-for="n in site.tree" :key="n.id" :n="n" />
        <div v-if="!site.tree.length" class="empty small"><div class="empty-icon">🌱</div><h3>{{ _t('從第一個資料夾開始') }}</h3><p>{{ _t('按右上角「新增」建立資料夾或連結。') }}</p></div>
      </div>
      <div class="atree-root-drop" :class="{ over: tree.drag.mark.at === 'root' }">{{ tree.drag.held === null ? _t('放到這裡：新增到最上層') : _t('拖到這裡：移到最上層') }}</div>
      <p class="hint tree-hint"><Icon name="grip" /><span>{{ _t('拖曳排序；拖到資料夾中間＝放進資料夾。也可以把瀏覽器的網址或連結直接拖進來新增。') }}</span></p>
    </section>
    <section id="editor" ref="editor" class="panel editor-panel">
      <NodeEditor v-if="tree.node" :key="tree.node.id" :n="tree.node" :auth="props.site.auth" :local="props.site.local" @add="add" />
      <div v-else class="empty"><div class="empty-icon"><Icon name="edit" /></div><h3>{{ _t('選擇左邊的項目來編輯') }}</h3><p>{{ _t('或按「新增」建立新的資料夾、連結。') }}</p></div>
    </section>
  </div>
  <NewNode v-if="making" :under="making.under" :given="making.given" @close="making = null" />
</template>
