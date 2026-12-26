<script setup>
/* Who sees a folder or link (server edition): everyone, or only some departments and people. A limit on a folder covers
   everything in it; each limited level must let the person in. */
import { computed, ref, watch } from 'vue';
import { _t, Icon } from '../../tt.js';
import Segmented from '../../parts/Segmented.vue';
import { isFolder } from '../site.js';
import { useTree } from './tree.js';

const props = defineProps({ n: Object });
const seen = defineModel({ type: Object });       // { departments, users }, or null: everyone
const tree = useTree(), all = ref(null), error = ref('');
const above = computed(() => tree.site.path(props.n.id).filter(p => p.visible_to).map(p => p.name).join(_t('、')));
const mode = computed({ get: () => (seen.value ? 'some' : 'all'), set: v => { seen.value = v === 'some' ? seen.value || { departments: [], users: [] } : null; } });
watch(mode, m => { if (m === 'some' && !all.value) tree.people().then(d => { all.value = d; error.value = ''; }, e => { error.value = e.message; }); }, { immediate: true });

const flip = (key, v) => { const was = seen.value[key]; seen.value = { ...seen.value, [key]: was.includes(v) ? was.filter(x => x !== v) : [...was, v] }; };
function add(e) {
  const u = e.target.value;
  e.target.value = '';
  if (u && !seen.value.users.includes(u)) flip('users', u);
}
const departments = computed(() => [...new Set([...all.value.departments, ...seen.value.departments])]);
function label(u) {
  const x = all.value.users.find(p => p.username === u);
  return x ? (x.display_name || x.username) + (x.department ? ` · ${x.department}` : '') : u;
}
</script>

<template>
  <div class="vis-box">
    <span class="field-label">{{ _t('可見範圍') }}</span>
    <Segmented v-model="mode" :options="[['all', _t('所有人'), 'users'], ['some', _t('指定部門或人員'), 'lock']]" />
    <p v-if="above" class="hint vis-inherit"><Icon name="lock" />{{ _t('上層「{0}」已限定可見範圍；這裡的限定再加上去（兩者都符合才看得到）', above) }}</p>
    <div class="vis-body">
      <p v-if="!seen" class="hint">{{ isFolder(n) ? _t('所有登入的人都看得到這個資料夾（除非上層有限定）') : _t('所有登入的人都看得到（除非上層有限定）') }}</p>
      <p v-else-if="error" class="hint">{{ error }}</p>
      <template v-else-if="all">
        <span class="field-label">{{ _t('部門') }}</span>
        <div class="scope-box">
          <button v-for="d in departments" :key="d" type="button" class="scope-chip" :aria-pressed="seen.departments.includes(d)" @click="flip('departments', d)">{{ d }}</button>
          <span v-if="!departments.length" class="hint">{{ _t('帳號都還沒有部門資料（AD 的 department）') }}</span>
        </div>
        <span class="field-label">{{ _t('人員') }}</span>
        <div class="scope-box"><button v-for="u in seen.users" :key="u" type="button" class="scope-chip" aria-pressed="true" :title="_t('移除')" @click="flip('users', u)">{{ label(u) }} ✕</button></div>
        <select class="select" @change="add">
          <option value="">{{ _t('＋ 加入人員…') }}</option>
          <option v-for="u in all.users" :key="u.username" :value="u.username">{{ _t('{0}（{1}）', u.display_name || u.username, u.username) + (u.department ? ' · ' + u.department : '') }}</option>
        </select>
        <p class="hint vis-sum">{{ seen.departments.length || seen.users.length ? _t('看得到：{0} 個部門、{1} 位人員（系統管理員一律看得到）', seen.departments.length, seen.users.length) : _t('尚未選擇：儲存後等同所有人') }}</p>
      </template>
    </div>
  </div>
</template>
