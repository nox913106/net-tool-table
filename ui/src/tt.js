/* What the pages take from the scripts that are loaded before them (frontend/assets/js/common.js, i18n.js).
   Import from here, not from the globals, so that a wrong name is found by npm run lint. */
import { h } from 'vue';

export const { api, store, svg } = TT;
export const _t = window._t;

/** The line icons of common.js: <Icon name="play" /> is the same <svg> as TT.svg('play'). */
const made = new Map();
export function Icon({ name }) {
  if (!made.has(name)) {
    const t = document.createElement('template');
    t.innerHTML = svg(name);
    const s = t.content.firstChild;
    made.set(name, { ...Object.fromEntries([...s.attributes].map(a => [a.name, a.value])), innerHTML: s.innerHTML });
  }
  return h('svg', made.get(name));
}
Icon.props = ['name'];
