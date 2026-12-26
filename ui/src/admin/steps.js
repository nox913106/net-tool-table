/* What <Steps> shows, for the two kinds of work whose result comes step by step. */
import { onBeforeUnmount, ref, shallowRef } from 'vue';
import { _t, api } from '../tt.js';

/** A connection test: { steps, busy, test(address, body) }. */
export function useTest() {
  const steps = shallowRef(null), busy = ref(false);
  async function test(path, body, meanwhile = [{ status: 'info', icon: 'refresh', text: _t('連線中…') }]) {
    busy.value = true;
    if (meanwhile) steps.value = meanwhile;
    try { steps.value = (await api(path, { method: 'POST', body })).steps; }
    catch (e) { steps.value = [{ status: 'fail', text: e.message }]; }
    busy.value = false;
  }
  return { steps, busy, test };
}

/** A change that a service of the server makes, which runs as root: { steps, wait(id) }.
    wait gives { ok, message }, or null when it is no longer of interest: the page is gone, another change was asked for, or nobody answered. */
export function useApply() {
  const steps = shallowRef(null);
  let turn = 0, gone = false;
  onBeforeUnmount(() => { gone = true; });
  async function wait(id) {
    const my = ++turn, over = () => gone || my !== turn;
    steps.value = [{ status: 'info', icon: 'refresh', text: _t('套用中…（由伺服器的管理服務執行，通常幾秒內完成）') }];
    for (let i = 0; i < 40 && !over(); i++) {
      await new Promise(r => setTimeout(r, 1500));
      if (over()) return null;
      let r;
      try { r = await api(`/api/system/apply/${id}`); } catch { continue; }      // nginx may be reloading
      if (over()) return null;
      if (r.pending) continue;
      steps.value = [{ status: r.ok ? 'ok' : 'fail', text: r.message }];
      return r;
    }
    if (!over()) steps.value = [{ status: 'fail', text: _t('等候逾時：伺服器的管理服務（tool-table-apply.path）沒有回應。請重新執行一次升級（upgrade）讓它安裝。') }];
    return null;
  }
  return { steps, wait };
}
