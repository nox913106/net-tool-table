/* Dragging in 內容: an item to another place in the tree, or a link of the browser (standalone: also a program) into it.
   All of it is heard on the grid, not on every row; `drops` is of admin.js, which hears what is dropped anywhere else. */
import { onBeforeUnmount, onMounted, ref, shallowRef } from 'vue';
import { inside, isFolder } from '../site.js';

export function useDrag(tree, drops, add) {
  const { site } = tree;
  const held = ref(null), moving = ref(null), mark = shallowRef({});     // held: the item that is dragged; mark: { at: an item or 'root', how }
  const show = (at, how) => { if (mark.value.at !== at || mark.value.how !== how) mark.value = { at, how }; };

  function start(e, n) {
    held.value = n.id;
    drops.own(n.id);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', String(n.id));
    // a moment later: a page that changes right now makes the browser give the drag up
    requestAnimationFrame(() => { if (held.value === n.id) { moving.value = n.id; document.body.classList.add('is-dragging'); } });
  }
  function end() {
    held.value = moving.value = null;
    mark.value = {};
    drops.own(null);
    document.body.classList.remove('is-dragging');
  }
  onMounted(() => document.addEventListener('dragend', end));
  onBeforeUnmount(() => { document.removeEventListener('dragend', end); end(); });

  /** Over what the pointer is: { at, how }, or {} beside everything. Of a folder the upper part is before it, the middle in it, the lower part after it. */
  function place(e) {
    if (e.target.closest('.atree-root-drop')) return { at: 'root', how: 'root' };
    const row = e.target.closest('.arow'), n = row && site.node(Number(row.dataset.id));
    if (!n) return {};
    if (held.value === null) return { at: n.id, how: isFolder(n) ? 'inside' : 'after' };           // something new: into the folder, or beside the link
    if (n.id === held.value || inside(site.node(held.value)).includes(n)) return {};
    const r = row.getBoundingClientRect(), y = (e.clientY - r.top) / r.height;
    return { at: n.id, how: isFolder(n) ? (y < .28 ? 'before' : y > .72 ? 'after' : 'inside') : y < .5 ? 'before' : 'after' };
  }

  const on = {
    dragover(e) {
      const extra = drops.adds(e);
      if (!extra && held.value === null) return;
      const { at, how } = place(e);
      show(at, how);
      if (extra) e.dataTransfer.dropEffect = 'copy';
      if (extra || at) e.preventDefault();
    },
    dragleave(e) { if (!e.currentTarget.contains(e.relatedTarget)) mark.value = {}; },
    async drop(e) {
      const { at, how } = place(e), id = held.value;
      if (id !== null) {
        e.preventDefault();
        end();
        if (at) tree.move(id, how === 'root' ? null : at, how);
        return;
      }
      if (!drops.adds(e)) return;
      mark.value = {};
      const what = await drops.read(e);                                    // what is in it can only be read right now, so nothing may be awaited before
      if (what) add(how === 'inside' ? at : how === 'after' ? site.parent(at)?.id ?? null : null, what);
    },
  };
  return { mark, moving, held, start, on };
}
