/** After a save: the form shows what was stored, except where something else has been typed since it was sent. */
export function settle(form, sent, stored) {
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  for (const k of Object.keys(sent)) if (k in stored && same(form[k], sent[k])) form[k] = stored[k];
}
