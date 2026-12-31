export const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const copy = v => (v === undefined ? v : JSON.parse(JSON.stringify(v)));

/** After a save: the form shows what was stored, except where something else has been typed since it was sent. */
export function settle(form, sent, stored) {
  for (const k of Object.keys(sent)) if (k in stored && same(form[k], sent[k])) form[k] = stored[k];
}

/** A form that stays open while others may change what it was made from. `stored`: its fields as they are stored.
    take(now): stored again, by somebody else or read once more. A field that has not been touched here shows it, another keeps what was typed.
    saved(sent, now): this form was saved and the server answered. It stays as it is, also where the server writes something in another way. */
export function follow(form, stored) {
  let base = copy(stored), mine = copy(stored);              // what the server had last; what the form had for it
  return {
    take(now) {
      for (const k of Object.keys(now)) {
        if (same(now[k], base[k])) continue;
        if (same(form[k], mine[k])) form[k] = copy(now[k]);
        mine[k] = copy(now[k]);
      }
      base = { ...base, ...copy(now) };
    },
    saved(sent, now) {
      for (const k of Object.keys(now)) {
        if (!same(form[k], sent[k]) && same(form[k], mine[k])) continue;           // somebody else's, read while this was on its way: only the next take() knows which of the two is stored
        mine[k] = copy(sent[k]);
        base[k] = copy(now[k]);
      }
    },
  };
}
