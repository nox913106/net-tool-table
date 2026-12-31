/* The settings of one page as a form that is saved with the bar at its foot. site: what useSite() gives; site.of, that is admin.js, keeps what is stored.
   When somebody else saves settings, those that were not touched here show it. */
import { onBeforeUnmount, reactive, ref, watch } from 'vue';
import { _t, toast } from '../../tt.js';
import { follow } from '../../draft.js';

const copy = v => (v === undefined ? v : JSON.parse(JSON.stringify(v)));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

export function useSettings(site, keys) {
  const { of } = site;
  const stored = () => Object.fromEntries(keys.map(k => [k, copy(of.settings[k])]));
  const form = reactive(stored()), dirty = ref(false), busy = ref(false);
  let gone = false, draft = follow(form, stored());
  onBeforeUnmount(() => { gone = true; });
  watch(() => site.settings, () => { draft.take(stored()); });

  const mark = v => { dirty.value = of.dirty = v; };
  /** To be called after every change. */
  const changed = () => mark(true);
  async function save() {
    const sent = copy(form);
    busy.value = true;
    try {
      await of.save(sent);
      draft.saved(sent, stored());
      // The form stays as it is, also where the server has put it in another order: new rows would take the place someone is typing in.
      if (!gone) mark(!same(form, sent));         // changed since it was sent? (gone: another page is open by now)
      toast(_t('已儲存'));
    } catch (e) { toast(e.message, true); }
    finally { busy.value = false; }
  }
  function revert() { Object.assign(form, stored()); draft = follow(form, stored()); mark(false); }

  return { form, dirty, busy, changed, save, revert };
}
