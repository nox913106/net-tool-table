/* What a page of its own needs to know of this system before anyone signs in: its name, language and look. */
import { shallowRef } from 'vue';
import { api, applyAppearance, i18n } from '../tt.js';

export const site = shallowRef({});
export async function readSite() {
  try {
    site.value = await api('/api/public/branding');
    i18n.site(site.value.language || 'zh-TW');
    applyAppearance(site.value);
  } catch { /* defaults */ }
}
