/* Whom a mail goes to: the people, and what is still being typed. MailTo.vue shows it. */
import { reactive, ref } from 'vue';
import { api } from '../../tt.js';

export const mailbook = q => api('/api/weekly/mailbook?q=' + encodeURIComponent(q));

/** text: "名字 <a@b.c>; d@e.f", as text() gives it. */
export function useRecipients({ person, SPLIT }, text) {
  const list = ref([]), typed = ref('');
  const has = mail => list.value.some(x => x.email.toLowerCase() === mail.toLowerCase());

  function add({ name, email }) {
    if (has(email)) return;
    list.value.push({ name, email });
    const p = list.value.at(-1);                    // the one that is shown: a name given to it later is seen
    if (!name) mailbook(email).then(r => {          // a typed address: show whose it is
      const hit = (r || []).find(x => x.email.toLowerCase() === email.toLowerCase());
      if (hit && hit.name !== hit.email) p.name = hit.name;
    }).catch(() => {});
  }
  function type(v) { typed.value = v; }
  function remove(p) { list.value = list.value.filter(x => x !== p); }

  /** Every whole address typed becomes a person; the rest stays to be corrected, and is given back. */
  function flush() {
    const rest = [];
    typed.value.split(SPLIT).map(x => x.trim()).filter(Boolean).forEach(v => { const p = person(v); if (p) add(p); else rest.push(v); });
    typed.value = rest.join('; ');
    return rest;
  }

  text.split(SPLIT).map(person).filter(Boolean).forEach(add);
  return reactive({
    list, typed, type, has, add, remove, flush,
    people: () => list.value.map(p => ({ name: p.name, email: p.email })),
    text: () => list.value.map(p => p.name ? `${p.name.replace(new RegExp(SPLIT, 'g'), ' ')} <${p.email}>` : p.email).join('; '),
  });
}
