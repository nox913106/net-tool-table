/* The other language. Its name is written in that language, so these two texts are never translated. */
import { api, i18n, lang } from './tt.js';

const other = lang === 'en' ? 'zh-TW' : 'en';
export const short = lang === 'en' ? '中' : 'EN';          // not translated: the other language
export const says = lang === 'en' ? '切換為繁體中文' : 'Switch to English';          // not translated: in the other language
export async function switchLang() {
  try { await api('/api/auth/lang', { method: 'PUT', body: { lang: other } }); } catch { /* not signed in: this browser only */ }
  i18n.set(other);
}
