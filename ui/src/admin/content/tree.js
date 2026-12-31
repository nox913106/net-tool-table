/* 後台「內容」: what is chosen, open and searched for in the tree, and every change of it.
   Content.vue makes it; the rows and the editor take it with useTree(). */
import { computed, inject, nextTick, provide, reactive, ref, watch } from 'vue';
import { _t, api, store, toast } from '../../tt.js';
import { useLive } from '../live.js';
import { inside, isFolder } from '../site.js';

const KEY = Symbol('tree');
export const useTree = () => inject(KEY);

const picked = ref(null), q = ref('');            // stay when another page of the administration is opened

export function makeTree(site, { confirmDialog }) {
  const { of } = site;
  const node = computed(() => site.node(picked.value) || null);

  // ---- open folders (kept for the next visit) and the search
  const opened = ref(new Set(store.get('admin-expanded', [])));
  function keep(set) { opened.value = set; store.set('admin-expanded', [...set]); }
  const open = id => { if (!opened.value.has(id)) keep(new Set([...opened.value, id])); };
  function toggle(id) { const s = new Set(opened.value); if (!s.delete(id)) s.add(id); keep(s); }
  const openAll = () => keep(new Set([...opened.value, ...site.all().filter(isFolder).map(n => n.id)])), closeAll = () => keep(new Set());

  const word = computed(() => q.value.trim().toLowerCase());
  const hits = n => n.name.toLowerCase().includes(word.value) || (n.url || '').toLowerCase().includes(word.value);
  /** While something is searched for: what is found, and the folders it is in. */
  const found = computed(() => {
    if (!word.value) return null;
    const out = new Set(), walk = n => { const below = (n.children || []).map(walk).some(Boolean); if (below || hits(n)) out.add(n.id); return out.has(n.id); };
    site.tree.forEach(walk);
    return out;
  });

  // ---- changes that are not saved: admin.js asks before another page is opened
  const dirty = ref(false);
  watch(dirty, v => { of.dirty = v; }, { flush: 'sync' });
  // deleted by somebody else while it is open here
  watch(node, (n, was) => {
    if (n || !was || picked.value !== was.id) return;
    if (dirty.value) toast(_t('「{0}」已被別人刪除，還沒儲存的修改無法保留。', was.name), true);
    dirty.value = false;
    picked.value = null;
  });
  /** Another item is chosen; says whether it was. */
  async function choose(id) {
    if (picked.value === id || dirty.value && !(await confirmDialog(_t('放棄未儲存的變更？'), _t('目前編輯的項目還沒儲存。'), _t('放棄變更')))) return false;
    dirty.value = false;
    picked.value = id;
    return true;
  }

  // ---- moving, saving and deleting: one after the other, each from the tree the one before left
  let line = Promise.resolve();
  const inTurn = job => (line = line.then(job, job));
  const refused = e => { toast(e.message, true); return of.read().catch(() => {}); };

  /** To before, after or into (inside) another item, or to the end of the top (root). */
  const move = (id, at, how) => inTurn(async () => {
    const n = site.node(id), target = site.node(at);
    if (!n || how !== 'root' && (!target || target === n || inside(n).includes(target))) return;
    const to = how === 'root' ? null : how === 'inside' ? target : site.parent(at);
    const list = (to ? to.children : site.tree).filter(x => x.id !== id);
    list.splice(how === 'before' ? list.indexOf(target) : how === 'after' ? list.indexOf(target) + 1 : list.length, 0, n);
    try {
      if (site.parent(id) !== to) await api(`/api/nodes/${id}/move`, { method: 'PUT', body: { new_parent_id: to ? to.id : null } });
      await api('/api/nodes/reorder', { method: 'PUT', body: { items: list.map((x, i) => ({ id: x.id, sort_order: i })) } });
      if (to) open(to.id);
      await of.read();
      toast(how === 'inside' ? _t('已移到「{0}」', target.name) : _t('已更新順序'));
    } catch (e) { await refused(e); }
  });

  /** Saves an item: in the folder `parent` (null: at the top), with these values. Throws when it is refused. `saved` is called before the tree is read again. */
  const save = (id, parent, values, saved) => inTurn(async () => {
    if ((site.parent(id)?.id ?? null) !== parent) {
      await api(`/api/nodes/${id}/move`, { method: 'PUT', body: { new_parent_id: parent } });
      if (parent) open(parent);
    }
    await api(`/api/nodes/${id}`, { method: 'PUT', body: values });
    saved();
    await of.read();
    toast(_t('已儲存'));
  });

  async function remove(n) {
    const count = inside(n).length;
    if (!(await confirmDialog(_t('刪除「{0}」？', n.name), count ? _t('裡面的 {0} 個項目也會一起刪除，無法復原。', count) : _t('刪除後無法復原。'), _t('刪除')))) return;
    await inTurn(async () => {
      try {
        await api(`/api/nodes/${n.id}`, { method: 'DELETE' });
        if (picked.value === n.id) { dirty.value = false; picked.value = null; }
        await of.read();
        toast(_t('已刪除'));
      } catch (e) { toast(e.message, true); }
    });
  }

  /** Something new was made in the folder `parent`: it is chosen and in sight. */
  const made = (id, parent) => inTurn(async () => {
    if (parent) open(parent);
    await Promise.all([of.read(), of.readIcons()]);
    dirty.value = false;
    picked.value = id;
    await nextTick();
    document.querySelector(`.arow[data-id="${id}"]`)?.scrollIntoView({ block: 'nearest' });
    toast(_t('已建立'));
  });

  // ---- who can be chosen for 可見範圍: read when it is first needed
  let asked = null;
  useLive(['users', 'org'], () => { asked = null; });
  const people = () => (asked ||= api('/api/users')
    .then(d => ({ departments: d.departments || [], users: (d.users || []).filter(u => u.active && !u.local_admin && u.source !== 'local') }))
    .catch(e => { asked = null; throw e; }));

  const tree = reactive({ site, picked, node, q, word, hits, found, opened, toggle, openAll, closeAll, dirty, choose, move, save, remove, made, people });
  provide(KEY, tree);
  return tree;
}
