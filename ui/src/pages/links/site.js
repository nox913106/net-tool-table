/* The links and folders, read by the script of the portal (portal.js, linkKit): the sidebar and the search use the same ones.
   They are plain values that are changed in place, so `turn` says when to look again: links have changed, a star, or grid / list. */
import { onBeforeUnmount, onMounted, provide, inject, ref } from 'vue';

const SITE = Symbol('site');

/** For the page: → now(fn) works fn out, and again whenever something has changed. */
export function useSite(site) {
  const turn = ref(0), changed = () => { turn.value++; };
  onMounted(() => document.addEventListener('tt:links', changed));
  onBeforeUnmount(() => document.removeEventListener('tt:links', changed));
  const it = { site, turn };
  provide(SITE, it);
  return it;
}
/** For the parts of the page. */
export const theSite = () => inject(SITE);
