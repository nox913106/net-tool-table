/* What the pages take from the scripts that are loaded before them (frontend/assets/js/common.js, i18n.js).
   Import from here, not from the globals, so that a wrong name is found by npm run lint. */
import { h } from 'vue';

export const { api, ask, store, svg, esc, toast, nameOf, utcLocalFull, utcLocalShort, zoneBody } = TT;
export const { topModal, popupOpen, wbs, dragGhost, utcLocalDay, richText, richInput, mentionInput } = TT;
export const { isIconFile, iconUrl, initials, isProgram, programPath, looksLikePath, isLinkDrag, isFileDrag, guessIcon, fetchSiteIcon, tagHue } = TT;
export const { applyAppearance, cycleTheme, themePref, togglePerf, cardAt, me: whoAmI, roleText, scopeText } = TT;
export const { onInstallable, installApp } = TT;
export const { _t, _tc, TT_LANG: lang, TTI18n: i18n } = window;

const attrs = e => Object.fromEntries([...e.attributes].map(a => [a.name, a.value]));

/** The line icons of common.js: <Icon name="play" /> is the same <svg> as TT.svg('play'). */
const made = new Map();
export function Icon({ name }) {
  if (!made.has(name)) {
    const t = document.createElement('template');
    t.innerHTML = svg(name);
    const s = t.content.firstChild;
    made.set(name, { ...attrs(s), innerHTML: s.innerHTML });
  }
  return h('svg', made.get(name));
}
Icon.props = ['name'];

/** The round initials of a person, as TT.avatar draws them. */
export function Avatar({ of, size }) {
  const a = TT.avatar(of, size);
  return h('span', attrs(a), a.textContent);
}
Avatar.props = ['of', 'size'];
