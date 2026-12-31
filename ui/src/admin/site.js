/* The folders, links, icons and settings of the portal, as admin.js has read them: it keeps them for the pages that are not made with Vue yet.
   A page calls useSite(props.site) and draws from what it gives back; the parts in it call theSite(). */
import { computed, inject, markRaw, onBeforeUnmount, provide, reactive, shallowRef } from 'vue';

const KEY = Symbol('site');
export const theSite = () => inject(KEY);

export const isFolder = n => n.node_type === 'folder';
/** Everything in it, on every level. */
export const inside = n => (n.children || []).flatMap(c => [c, ...inside(c)]);

export function useSite(of) {
  const tree = shallowRef(of.tree), icons = shallowRef(of.icons), settings = shallowRef(of.settings);
  of.told = () => { tree.value = of.tree; icons.value = of.icons; settings.value = of.settings; };       // read again, by this page or by another part of admin.js
  onBeforeUnmount(() => { of.told = null; });

  const known = computed(() => {
    const nodes = new Map(), parents = new Map();
    const walk = (list, parent) => list.forEach(n => { nodes.set(n.id, n); parents.set(n.id, parent); walk(n.children || [], n); });
    walk(tree.value, null);
    return { nodes, parents };
  });
  const node = id => known.value.nodes.get(id), parent = id => known.value.parents.get(id) || null;
  /** The folders it is in, from the top. */
  function path(id) {
    const out = [];
    for (let p = parent(id); p; p = parent(p.id)) out.unshift(p);
    return out;
  }
  /** Every folder as [id, name set in by its level], without those in `not` and what is in them. */
  function folders(not = new Set()) {
    const walk = (list, depth) => list.filter(n => isFolder(n) && !not.has(n.id)).flatMap(n => [[n.id, '\u3000'.repeat(depth) + n.name], ...walk(n.children || [], depth + 1)]);
    return walk(tree.value, 0);
  }
  /** How many folders and links have each icon. */
  const usage = computed(() => {
    const m = new Map();
    known.value.nodes.forEach(n => { if (n.icon) m.set(n.icon, (m.get(n.icon) || 0) + 1); });
    return m;
  });

  const site = reactive({ tree, icons, settings, usage, node, parent, path, folders, all: () => [...known.value.nodes.values()], of: markRaw(of) });
  provide(KEY, site);
  return site;
}
