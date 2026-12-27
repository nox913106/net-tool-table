/* What came back from the AI 接入點 (app/ai.py): { mode, results, answer }. */
/** The answers to show: of every service when all were asked (parallel), else the one that answered. */
export const shown = r => (r?.results ? (r.mode === 'parallel' ? r.results : [r.answer || r.results.at(-1)].filter(Boolean)) : []);
/** The text of the one that is looked at; '' when that service did not answer. */
export const textOf = (r, cur) => { const a = shown(r)[cur]; return a?.ok ? a.text : ''; };
