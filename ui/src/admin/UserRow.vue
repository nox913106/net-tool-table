<script setup>
/* One account in 帳號管理, with the changes on their way to the server already in it. Every change is saved at once:
   `save` hands it to Users.vue as (what to send, made from the account as it is set; what shows meanwhile; the message). */
import { computed, nextTick, ref } from 'vue';
import { _t, Avatar, nameOf, utcLocalFull } from '../tt.js';
import PersonSearch from '../parts/PersonSearch.vue';
import Switch from '../parts/Switch.vue';

const props = defineProps({ user: Object, roles: Array, departments: Array });
const emit = defineEmits(['save']);
const save = (body, { shown = body, said } = {}) => emit('save', { body, shown, said });

const local = computed(() => props.user.role === 'superadmin');
const guest = computed(() => props.user.role === 'guest');
const name = computed(() => props.user.display_name || props.user.username);
const account = computed(() => props.user.username + (props.user.source === 'local' ? _t(' · 本機帳號') : props.user.source === 'demo' ? _t(' · 示範帳號') : '') + (props.user.email ? ' · ' + props.user.email : ''));

const setRole = role => save(() => ({ role }), { said: x => `${name.value} → ${props.roles.find(r => r.key === x.role)?.label || x.role}` });
// 系統管理: an extra identity on top of the level (any level except guest) — the admin panel only
const admin = computed(() => !guest.value && !!props.user.sys_admin);
const setAdmin = on => save(() => ({ sys_admin: on }), { said: () => (on ? _t('{0}：已賦予系統管理', name.value) : _t('{0}：已移除系統管理', name.value)) });
const setActive = on => save(() => ({ active: on }), { said: () => (on ? _t('已啟用') : _t('已停用（已登出）')) });

const scoped = computed(() => ['dept_admin', 'dept_viewer', 'pm'].includes(props.user.role));
const pm = computed(() => props.user.role === 'pm'), ALL = '*';            // * : the whole company, for a PM only (app/roles.py EVERYWHERE)
const everywhere = computed(() => pm.value && !!props.user.scope_departments?.includes(ALL));
const scopeOf = x => { const some = (x.scope_departments || []).filter(d => d !== ALL); return some.length ? some : x.department && !(x.role === 'pm' && x.scope_departments?.length) ? [x.department] : []; };
const scope = computed(() => scopeOf(props.user));
const choices = computed(() => [...new Set([...props.departments, ...scope.value])]);
const toggle = d => save(x => ({ scope_departments: scopeOf(x).includes(d) ? scopeOf(x).filter(y => y !== d) : [...scopeOf(x), d] }));
const toggleAll = () => save(x => ({ scope_departments: x.scope_departments?.includes(ALL) ? [] : [ALL] }));

// 上級 (reporting line): from AD's manager attribute, or picked here (then AD leaves it alone)
const picking = ref(false), search = ref(null), cell = ref(null);
const source = { manual: _t('手動'), org: _t('組織') };
async function openSearch() {
  picking.value = true;
  await nextTick();
  search.value.focus();
}
function left(e) {                               // closed when the focus goes elsewhere — not when the button that opened it is taken away
  if (!e.target.closest('.boss-btn') && !cell.value.contains(e.relatedTarget)) picking.value = false;
}
function setBoss(manager, shown, said) {
  picking.value = false;
  save(() => ({ manager }), { shown: () => shown, said });
}
const pickBoss = p => setBoss(p.username, { manager: { username: p.username, name: nameOf(p) }, manager_source: 'manual' }, () => _t('{0} 的上級：{1}', name.value, nameOf(p)));
const noBoss = () => setBoss('', { manager: null, manager_source: 'manual' });
const autoBoss = () => setBoss('@ad', { manager_source: null }, x => (x.unit_id ? _t('已改回依組織架構') : _t('下次登入時依 AD 更新')));
</script>

<template>
  <div class="users-row" :class="{ 'is-off': !user.active, 'is-guest': guest }">
    <span class="users-who"><Avatar :of="{ ...user, name: user.display_name }" :size="32" />
      <span><strong>{{ name }}<span v-if="guest" class="users-guest">{{ _t('待開通') }}</span></strong><small>{{ account }}</small></span></span>
    <span>{{ user.department || '—' }}</span>
    <div ref="cell" class="boss-cell" @focusout="left">
      <span v-if="local" class="muted">—</span>
      <template v-else-if="picking">
        <PersonSearch ref="search" class="input-sm" :placeholder="_t('輸入上級的姓名或帳號…')" @pick="pickBoss" @escape="picking = false" />
        <button class="kb-link-btn" type="button" @mousedown.prevent @click="noBoss">{{ _t('無上級') }}</button>
        <button v-if="user.manager_source === 'manual'" class="kb-link-btn" type="button" @mousedown.prevent @click="autoBoss">{{ user.unit_id ? _t('改回依組織架構') : _t('改回依 AD') }}</button>
      </template>
      <template v-else>
        <button class="boss-btn" type="button" :title="_t('設定上級')" @click="openSearch">
          <Avatar v-if="user.manager" :of="user.manager" :size="20" /><span>{{ user.manager ? user.manager.name : _t('（無）') }}</span>
          <small v-if="user.manager_source" class="boss-src">{{ source[user.manager_source] || 'AD' }}</small></button>
        <small v-if="user.reports" class="muted">{{ _t('下級 {0} 人', user.reports) }}</small>
      </template>
    </div>
    <span class="muted">{{ _t('建 {0} · 負責 {1}', user.created_cards, user.assigned_cards) }}</span>
    <span class="muted">{{ user.last_login ? utcLocalFull(user.last_login) : _t('尚未登入') }}</span>
    <span v-if="local" class="role-badge role-superadmin">{{ _t('本機最高管理員') }}</span>
    <div v-else class="role-cell">
      <div class="role-line">
        <select class="select role-select" :value="user.role" @change="setRole($event.target.value)"><option v-for="r in roles" :key="r.key" :value="r.key">{{ r.label }}</option></select>
        <label class="sa-toggle" :class="{ on: admin }" :title="guest ? _t('訪客不能被賦予系統管理，請先開通為使用者或以上') : _t('系統管理：可以進後台調整設定與查詢（稽核紀錄、系統狀態…）；看板上的權限仍依左邊的等級')">
          <input type="checkbox" :checked="admin" :disabled="guest" @change="setAdmin($event.target.checked)"><span>{{ _t('＋系統管理') }}</span></label>
      </div>
      <div class="scope-box" :hidden="!scoped">
        <span class="scope-label">{{ pm ? _t('看得到的範圍：') : _t('管理部門：') }}</span>
        <button v-if="pm" type="button" class="scope-chip" :aria-pressed="everywhere" @click="toggleAll">{{ _t('全公司') }}</button>
        <button v-for="d in choices" :key="d" type="button" class="scope-chip" :aria-pressed="scope.includes(d)" @click="toggle(d)">{{ d }}</button>
        <span v-if="!everywhere && !scope.length" class="hint">{{ pm ? _t('此帳號在 AD 沒有部門，請勾選看得到的部門，或選全公司') : _t('此帳號在 AD 沒有部門，請勾選要管理的部門') }}</span>
      </div>
    </div>
    <span v-if="local" />
    <Switch v-else :on="!!user.active" @set="setActive" />
  </div>
</template>
