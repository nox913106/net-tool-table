<script setup>
/* The department that was chosen: name, 主管, 代理主管, 兼任 and the people in it. */
import { computed } from 'vue';
import { _t, Avatar, Icon } from '../../tt.js';
import Btn from '../../parts/Btn.vue';
import HelpTip from '../../parts/HelpTip.vue';
import SaveBox from '../../parts/SaveBox.vue';
import OrgMembers from './OrgMembers.vue';
import OrgPick from './OrgPick.vue';
import { useChart } from './chart.js';

const props = defineProps({ u: Object, confirmDialog: Function });
const chart = useChart();
const head = computed(() => chart.person(props.u.head_id)), working = computed(() => chart.person(props.u.working_head)), people = computed(() => chart.people(props.u.id));
const rename = text => text.trim() && chart.rename(props.u.id, text.trim());
const above = p => (p.manager_id ? _t('上級 {0}', chart.nameOf(p.manager_id)) + (p.manager_source === 'manual' ? _t('（例外）') : '') : _t('沒有上級'));
async function remove() {
  const { id, name } = props.u;
  if (await props.confirmDialog(_t('刪除「{0}」？', name), _t('底下的部門與人員會移到上一層，兼任與代理設定一併移除。'), _t('刪除')) && await chart.dropUnit(id) && chart.picked?.id === id) chart.picked = null;
}
</script>

<template>
  <h3 class="org-pane-h"><span class="org-ico"><Icon name="users" /></span><span>{{ _t('部門') }}</span></h3>
  <p class="hint org-path">{{ u.path }}</p>
  <label class="field"><span class="field-label">{{ _t('名稱') }}</span><SaveBox :value="u.name" :save="rename" large maxlength="60" :aria-label="_t('部門名稱')" /></label>
  <div class="org-block">
    <h4>{{ _t('主管') }}<HelpTip :text="_t('部門成員的上級就是這位主管；主管的上級是上一層部門的主管。出缺時成員接到再上一層的主管，不會斷掉。')" /></h4>
    <div v-if="head" class="org-mrow">
      <Avatar :of="{ username: head.username, name: head.name }" :size="22" /><span>{{ head.name }}</span><small v-if="!head.active" class="org-tag offline">{{ _t('停用') }}</small>
      <button class="kb-link-btn" type="button" @click="chart.setHead(u.id, 0)">{{ _t('設為出缺') }}</button>
    </div>
    <p v-else class="hint">{{ working ? _t('出缺，目前由 {0} 代理', working.name) : _t('出缺：成員的上級是再上一層部門的主管') }}</p>
    <OrgPick :label="head ? _t('更換主管（輸入姓名）') : _t('指定主管（輸入姓名）')" @pick="p => chart.setHead(u.id, p.id)" />
  </div>
  <OrgMembers :u="u" role="acting" :title="_t('代理主管')" :tip="_t('主管請假或出缺時由代理人帶領：期間內代理人看得到、改得到整個部門（含下層）的卡片；主管出缺時代理人就是部門成員的上級。不填日期＝一直有效。')" />
  <OrgMembers :u="u" role="concurrent" :title="_t('兼任')" :tip="_t('同時屬於這個部門的人：這個部門的主管也是他的上級（看得到、改得到他的卡片），原本的部門不變。')" />
  <div class="org-block">
    <h4>{{ _t('成員（{0}）', people.length) }}</h4>
    <div v-if="people.length" class="org-mlist">
      <div v-for="p in people" :key="p.id" class="org-mrow"><Avatar :of="{ username: p.username, name: p.name }" :size="20" /><span>{{ p.name }}</span><small class="hint">{{ above(p) }}</small></div>
    </div>
    <p v-else class="hint">{{ _t('還沒有成員：把人拖到左邊這個部門上。') }}</p>
  </div>
  <div class="org-pane-foot">
    <Btn class="btn-sm" icon="plus" @click="chart.under = u.id">{{ _t('新增下層部門') }}</Btn>
    <Btn class="btn-sm" kind="danger" icon="trash" @click="remove">{{ _t('刪除部門') }}</Btn>
  </div>
</template>
