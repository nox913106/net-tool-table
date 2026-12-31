<script setup>
/* 後台「組織架構」 (/admin#org): the departments as a tree, on the right what was chosen in it and the people without a department.
   Everything can be done with the mouse in the tree, or on the right (on a phone nothing can be dragged). */
import { computed, ref } from 'vue';
import { _t, Icon, toast } from '../../tt.js';
import Btn from '../../parts/Btn.vue';
import DirSync from '../../parts/DirSync.vue';
import HelpTip from '../../parts/HelpTip.vue';
import SearchBox from '../../parts/SearchBox.vue';
import { reader, useLive } from '../live.js';
import NewUnit from './NewUnit.vue';
import OrgPerson from './OrgPerson.vue';
import OrgUnit from './OrgUnit.vue';
import PersonPane from './PersonPane.vue';
import UnitPane from './UnitPane.vue';
import { makeChart } from './chart.js';

const props = defineProps({ confirmDialog: Function });
const chart = makeChart(), error = ref(''), sync = ref(null);
chart.read().catch(e => { error.value = e.message; });
const readSync = reader('/api/users', d => { sync.value = d.dirsync; });
readSync();

const tops = computed(() => chart.kids(null)), unit = computed(() => chart.picked?.kind === 'unit' && chart.unit(chart.picked.id)), person = computed(() => chart.picked?.kind === 'person' && chart.person(chart.picked.id));
const placed = computed(() => chart.said.people.filter(p => chart.home(p) != null)), rest = computed(() => chart.said.people.filter(p => chart.home(p) == null));
const loose = computed(() => (chart.word ? rest.value.filter(chart.hits) : rest.value));
const manual = computed(() => placed.value.filter(p => p.manager_source === 'manual').length), vacant = computed(() => chart.said.units.filter(u => !u.working_head).length);
const again = () => chart.read().catch(e => toast(e.message, true));
useLive(['org', 'users'], again);
useLive('_dirsync', readSync);

async function seed() {
  if (await props.confirmDialog(_t('從 AD 部門建立？'), _t('每個 AD 部門名稱建立一個最上層部門（已經有同名的就沿用），還沒分配的人放進 AD 上的部門。之後再拖曳調整上下層並指定主管。'), _t('建立'), false)) chart.seed();
}
async function allFollow() {
  if (await props.confirmDialog(_t('{0} 人的上級改回依組織架構？', manual.value), _t('這些人的上級是之前在「帳號管理」手動指定的（標示「例外」），所以不跟著組織架構。改回後，上級一律由部門主管推算。'), _t('全部改回'), false)) chart.allFollow();
}
</script>

<template>
  <Teleport to="#stage-actions">
    <Btn icon="download" @click="seed">{{ _t('從 AD 部門建立') }}</Btn>
    <Btn kind="primary" icon="plus" @click="chart.under = null">{{ _t('新增部門') }}</Btn>
  </Teleport>
  <div class="org-tools">
    <SearchBox v-model="chart.q" class="org-q" :placeholder="_t('搜尋部門或人員…')" :label="_t('搜尋部門或人員')" />
    <Btn kind="ghost" @click="chart.openAll()">{{ _t('全部展開') }}</Btn>
    <Btn kind="ghost" @click="chart.closeAll()">{{ _t('全部收合') }}</Btn>
    <div class="org-stats">
      <template v-if="chart.said">
        <span class="badge">{{ _t('{0} 個部門', chart.said.units.length) }}</span><span class="badge">{{ _t('已分配 {0} / {1} 人', placed.length, chart.said.people.length) }}</span>
        <span v-if="vacant" class="badge badge-warn">{{ _t('{0} 個部門主管出缺', vacant) }}</span>
      </template>
    </div>
  </div>
  <div><DirSync v-if="sync" :info="sync" @read="again" /></div>
  <div>
    <div v-if="chart.said && manual" class="org-notice">
      <span>{{ _t('{0} 人的上級是在「帳號管理」手動指定的（例外），不依組織架構推算。', manual) }}</span><Btn class="btn-sm" kind="primary" @click="allFollow">{{ _t('全部改回依組織架構') }}</Btn>
    </div>
  </div>
  <p class="hint org-how" v-html="_t('拖曳<b>部門</b>可以換上層或調整順序（放在部門上半＝前面、中間＝底下、下半＝後面）；拖曳<b>人員</b>到部門＝換部門，按住 <kbd>Ctrl</kbd> 再放＝<b>兼任</b>；拖到部門的<b>主管格</b>＝設為主管。每個變動立即儲存，所有人的上級會跟著重新推算。')" />
  <div class="org-grid">
    <section class="panel org-main">
      <div class="org-tree" role="tree">
        <template v-if="chart.said">
          <template v-for="u in tops" :key="u.id"><OrgUnit v-if="chart.visible(u.id)" :u="u" :depth="0" /></template>
          <div v-if="!tops.length" class="empty small">
            <div class="empty-icon">🏢</div><h3>{{ _t('還沒有組織架構') }}</h3>
            <p class="hint">{{ _t('按「從 AD 部門建立」把 AD 的部門與人員帶進來，或按「新增部門」從頭建立，再拖曳調整上下層。') }}</p>
          </div>
          <p v-if="chart.word && !tops.some(u => chart.visible(u.id))" class="hint">{{ _t('沒有符合的部門或人員') }}</p>
        </template>
      </div>
      <div class="org-root-drop" :class="{ over: chart.drag.mark.at === 'root' }" v-on="chart.drag.onRoot">{{ _t('拖到這裡：移到最上層') }}</div>
    </section>
    <aside class="org-side">
      <section class="panel org-pane"><div class="org-detail">
        <template v-if="chart.said">
          <UnitPane v-if="unit" :key="'u' + unit.id" :u="unit" :confirm-dialog="confirmDialog" />
          <PersonPane v-else-if="person" :key="'p' + person.id" :p="person" />
          <template v-else>
            <h3 class="org-pane-h"><span class="org-ico"><Icon name="users" /></span><span>{{ _t('詳細') }}</span></h3>
            <p class="hint">{{ _t('點一個部門或人員，在這裡設定主管、兼任、代理主管與部門。') }}</p>
          </template>
        </template>
      </div></section>
      <section class="panel org-pane"><div class="org-loose" :class="{ over: chart.drag.mark.at === 'loose' }" v-on="chart.drag.onLoose">
        <template v-if="chart.said">
          <h3 class="org-pane-h"><span class="org-ico"><Icon name="user" /></span><span>{{ _t('未分配（{0}）', rest.length) }}</span>
            <HelpTip :text="_t('還沒放進組織架構的人：上級與部門依 AD。拖到左邊的部門就放進去；把人拖回這裡＝移出組織架構。')" /></h3>
          <div v-if="loose.length" class="org-loose-list"><OrgPerson v-for="p in loose" :key="p.id" :p="p" /></div>
          <p v-else class="hint">{{ chart.word ? _t('沒有符合的人') : _t('所有人都已分配。') }}</p>
        </template>
      </div></section>
    </aside>
  </div>
  <p v-if="error" class="hint">{{ error }}</p>
  <NewUnit v-if="chart.under !== undefined" :under="chart.under" @close="chart.under = undefined" />
</template>
