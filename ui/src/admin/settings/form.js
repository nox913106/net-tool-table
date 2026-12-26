/* The settings of one page as a form that is saved with the bar at its foot. of: `site` of admin.js, which keeps what is stored. */
import { onBeforeUnmount, reactive, ref } from 'vue';
import { _t, toast } from '../../tt.js';
import { settle } from '../../draft.js';

const copy = v => (v === undefined ? v : JSON.parse(JSON.stringify(v)));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

export function useSettings(of, keys) {
  const stored = () => Object.fromEntries(keys.map(k => [k, copy(of.settings[k])]));
  const form = reactive(stored()), dirty = ref(false), busy = ref(false);
  let gone = false;
  onBeforeUnmount(() => { gone = true; });

  const mark = v => { dirty.value = of.dirty = v; };
  /** To be called after every change. */
  const changed = () => mark(true);
  async function save() {
    const sent = copy(form);
    busy.value = true;
    try {
      await of.save(sent);
      if (!gone) {                                // else another page is open by now
        settle(form, sent, stored());
        mark(!same(form, stored()));              // something has been changed since it was sent
      }
      toast(_t('已儲存'));
    } catch (e) { toast(e.message, true); }
    finally { busy.value = false; }
  }
  function revert() { Object.assign(form, stored()); mark(false); }

  return { form, dirty, busy, changed, save, revert };
}
