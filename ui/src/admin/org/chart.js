/* The chart of 組織架構 while the page is open: what the server said last, what follows from it, and the changes. Every change is
   stored at once and answered with the whole chart, because the 上級 of everyone is worked out again there (app/org.py).
   Org.vue makes it; the parts of the page take it with useChart(). */
import { computed, inject, nextTick, onBeforeUnmount, provide, reactive, ref, shallowRef } from 'vue';
import { _t, api, store, toast } from '../../tt.js';
import { useDrag } from './drag.js';

const KEY = Symbol('chart');
export const useChart = () => inject(KEY);

export function makeChart() {
  const said = shallowRef(null);                  // { units, members, people, today }
  const q = ref(''), picked = shallowRef(null);   // picked: { kind: 'unit' | 'person', id }
  const under = ref(undefined);                   // the department that a new one is being made in; null: at the top

  // ---- asking the server
  let asked = 0, shown = 0, going = 0, mixed = false, gone = false;
  onBeforeUnmount(() => { gone = true; });
  /** An answer to an earlier question never replaces that to a later one. Of two that were on their way together, neither has to
      hold the change of the other: then the chart is read once more at the end. */
  async function ask(path, opts) {
    const n = ++asked;
    if (going++) mixed = true;
    try {
      const got = await api(path, opts);
      if (n > shown) { shown = n; said.value = got; }
      return got;
    } finally {
      if (!--going && mixed) { mixed = false; if (!gone) ask('/api/org').catch(() => {}); }
    }
  }
  /** Gives back the answer, or null when it was refused. */
  async function change(path, method, body, ok) {
    try {
      const got = await ask(path, { method, body });
      if (ok) toast(ok);
      return got;
    } catch (e) { toast(e.message, true); return null; }
  }

  // ---- what follows from the answer
  const all = computed(() => {
    const { units = [], people = [], members = [] } = said.value || {};
    const unit = new Map(units.map(u => [u.id, u])), person = new Map(people.map(p => [p.id, p]));
    const kids = new Map(), inside = new Map(), roles = new Map(), leads = new Map();
    const put = (map, key, x) => { if (map.has(key)) map.get(key).push(x); else map.set(key, [x]); };
    for (const u of [...units].sort((a, b) => a.sort_order - b.sort_order || a.id - b.id)) put(kids, u.parent_id ?? null, u);
    for (const u of units) if (u.head_id && !leads.has(u.head_id)) leads.set(u.head_id, u.id);
    for (const p of people) if (p.unit_id && unit.get(p.unit_id)?.head_id !== p.id) put(inside, p.unit_id, p);
    for (const m of members) put(roles, m.unit_id + m.role, m);
    const count = new Map();                      // people in the department and below
    const add = u => {
      const n = (inside.get(u.id) || []).length + (u.head_id ? 1 : 0) + (kids.get(u.id) || []).reduce((sum, k) => sum + add(k), 0);
      count.set(u.id, n);
      return n;
    };
    (kids.get(null) || []).forEach(add);
    return { unit, person, kids, inside, roles, leads, count };
  });
  const unit = id => all.value.unit.get(id), person = id => all.value.person.get(id);
  const nameOf = id => person(id)?.name || '—';
  const kids = id => all.value.kids.get(id) || [], people = id => all.value.inside.get(id) || [];
  const members = (id, role) => all.value.roles.get(id + role) || [];
  const home = p => p.unit_id ?? all.value.leads.get(p.id) ?? null;
  /** Is the department `id` somewhere below `top`? */
  const below = (id, top) => { for (let u = unit(id); u; u = unit(u.parent_id)) if (u.parent_id === top) return true; return false; };

  // ---- the search
  const word = computed(() => q.value.trim().toLowerCase());
  const has = text => !!word.value && text.toLowerCase().includes(word.value);
  const hits = p => has(p.name + p.username);
  const found = computed(() => {                  // the departments with something in them that was searched for
    const ids = new Set();
    const look = u => {
      const here = [has(u.name), people(u.id).some(hits), !!person(u.head_id) && hits(person(u.head_id)), ...kids(u.id).map(look)].some(Boolean);
      if (here) ids.add(u.id);
      return here;
    };
    if (word.value) kids(null).forEach(look);
    return ids;
  });
  const visible = id => !word.value || found.value.has(id);

  // ---- closed departments (remembered)
  const closed = reactive(new Set(store.get('org-collapsed', [])));
  const remember = () => store.set('org-collapsed', [...closed]);
  const shut = id => !word.value && closed.has(id);
  const toggle = id => { if (closed.has(id)) closed.delete(id); else closed.add(id); remember(); };
  const open = id => { closed.delete(id); remember(); };
  const openAll = () => { closed.clear(); remember(); };
  const closeAll = () => { all.value.unit.forEach((_, id) => closed.add(id)); remember(); };

  // ---- changes
  const name = id => unit(id)?.name;
  const changes = {
    moveUnit: (id, parent_id, index) => change(`/api/org/units/${id}/move`, 'PUT', { parent_id, index }),
    rename: (id, text) => change(`/api/org/units/${id}`, 'PUT', { name: text }, _t('已改名')),
    addUnit: (text, parent_id) => change('/api/org/units', 'POST', { name: text, parent_id }, _t('已新增「{0}」', text)),
    dropUnit: id => change(`/api/org/units/${id}`, 'DELETE', undefined, _t('已刪除部門')),
    place: (id, unit_id) => change(`/api/org/people/${id}`, 'PUT', { unit_id }, unit_id ? _t('{0} → {1}', nameOf(id), name(unit_id)) : _t('{0} → 未分配', nameOf(id))),
    setHead: (id, head_id) => change(`/api/org/units/${id}`, 'PUT', { head_id }, head_id ? _t('{0} 的主管：{1}', name(id), nameOf(head_id)) : _t('{0}：主管出缺', name(id))),
    addMember: (id, user_id, role, dates) => change(`/api/org/units/${id}/members`, 'POST', { user_id, role, ...dates },
      role === 'acting' ? _t('{0}：{1} 代理主管', name(id), nameOf(user_id)) : _t('{0}：{1} 兼任', name(id), nameOf(user_id))),
    dropMember: (id, user_id, role) => change(`/api/org/units/${id}/members/${user_id}/${role}`, 'DELETE'),
    seed: () => change('/api/org/seed', 'POST', {}, _t('已從 AD 部門建立')),
    allFollow: () => change('/api/org/auto-managers', 'POST', undefined, _t('已改回依組織架構')),
    /** The 上級 that was set by hand in 帳號管理 is taken away: it follows the chart again. */
    async follow(p) {
      try {
        await api(`/api/users/${p.id}`, { method: 'PUT', body: { manager: '@ad' } });
        await ask('/api/org');
        toast(_t('{0} 的上級改回依組織架構', p.name));
      } catch (e) { toast(e.message, true); }
    },
  };

  /** Shows a department or a person on the right. On a phone or a tablet that is below the whole tree, so it is brought into view. */
  async function choose(kind, id) {
    picked.value = { kind, id };
    await nextTick();
    if (matchMedia('(max-width: 960px)').matches) document.querySelector('.org-pane')?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }

  const chart = reactive({ said, q, word, picked, under, read: () => ask('/api/org'), unit, person, nameOf, kids, people, members, count: id => all.value.count.get(id), home, below,
    has, hits, visible, shut, toggle, open, openAll, closeAll, choose, ...changes });
  chart.drag = useDrag(chart);
  provide(KEY, chart);
  return chart;
}
