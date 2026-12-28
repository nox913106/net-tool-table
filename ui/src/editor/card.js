/* What the parts of the card editor share: the card as it is shown, saving one field at a time, and what was refused.
   kit: functions of frontend/assets/js/board-*.js (see board-editor.js; importing those files here would load them a second time).
   Its savers know nothing of Vue: `turn` goes up whenever one of them changes, and whatever shows their state reads it. */
import { inject, ref, shallowReactive, shallowRef } from 'vue';
import { toast } from '../tt.js';

export const EDITOR = Symbol('card editor');
export const useEditor = () => inject(EDITOR);

export const pick = (o, keys) => Object.fromEntries(keys.map(k => [k, o[k] ?? null]));
export const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
/** '2026-12-10T08:00' → ['2026-12-10', '08:00'] */
export const split = v => { const [d, tm] = (v || '').split('T'); return [d || '', tm || '']; };

const blank = d => ({ title: d.title || '', description: '', status: d.status || 'new', priority: 'normal', start_at: null, due_at: null, remind: 1440,
  repeat: d.repeat || null, repeat_every: 1, assignees: (d.assignees || []).map(p => ({ ...p })), kind: d.kind || 'ops', project_id: d.project_id || null,
  tags: [], milestone: false, deps: [], win: null, started_at: null, outline_style: null, images: [], files: [] });

export function makeEditor(kit, first, defaults) {
  const task = shallowRef(first);                                  // the card of the board; null: a new one, not made yet
  const t = shallowRef(first ? { ...first } : blank(defaults));    // as last saved, or as filled in so far
  const sent = shallowReactive({});                                // field → { v, my }: on its way to the server, shown meanwhile
  const turn = ref(0), boardTurn = ref(0);
  let last = 0;

  const saver = kit.fieldSaver((body, match) => kit.save(task.value.id, match ? { ...body, if_match: match } : body), () => { turn.value++; });
  const ed = {
    kit, task, t, sent, turn, saver,
    tab: ref('content'),
    titleNote: ref(''),                                            // a message under the title, for a moment
    threads: shallowRef(null),                                     // the comments and subtasks (threads.js); null: a new card
    fileList: shallowRef([...(t.value.images || []), ...(t.value.files || [])].map(x => ({ ...x }))),
    files: null, log: null,                                        // what can be done there; set by Files.vue, Log.vue
    title: null, desc: null, dates: null,                          // the same for what closing and 建立 need of those fields
    rows: [],                                                      // the rows of 屬性 (row.js)
    reverts: [],                                                   // [keys, fn]: the field shows the saved value again

    /** the value to show: the one on its way, else the saved one */
    shown: k => (k in sent ? sent[k].v : t.value[k]),
    set(view) { t.value = { ...t.value, ...view }; },
    failOf: key => (turn.value, saver.get(key)),
    /** the first of these fields that was refused: [key, { job, err, kind }] */
    refused: keys => keys.map(k => [k, ed.failOf(k)]).find(x => x[1]) || null,
    /** refused, and still as typed in its box (a conflict shows the other person's value and asks) */
    invalid(keys) { const f = ed.refused(keys); return !!f && f[1].kind !== 'conflict'; },
    /** the cards of the board, read again when they change */
    tasks: () => (boardTurn.value, kit.tasks),
    boardChanged() { boardTurn.value++; },

    isRO: () => !!task.value && t.value.can_edit === false,        // may look and comment
    isHist: () => !!task.value && !!t.value.history,               // 歷史區: may look
    canEdit: () => !ed.isRO(),
    canPlan: () => !ed.isRO() || !!t.value.can_plan,               // when it is done: also a PM (app/pm.py)
    canAdd: () => !ed.isRO() || !!t.value.can_add,                 // new subtasks: also the PM of its project
    canMove: () => !ed.isRO() || !!t.value.can_move,               // which project it belongs to: also an account whose level is PM
    canAssign: () => !!kit.meInfo.people && !ed.isHist()
      && (task.value ? !!t.value.can_assign : kit.meInfo.board?.edit !== 'own' || !!kit.meInfo.board?.team_edit),

    /** Save fields; a new card keeps them for 建立. key: the fields saved together; match(): the values they are based on;
        view: what to show until the answer comes. At once, not in a watcher: closing waits for what is on its way. */
    commit(key, body, { match, view = body, onOk } = {}) {
      if (!task.value) { ed.set(view); saver.drop(key); return; }
      const my = ++last;
      for (const [k, v] of Object.entries(view)) sent[k] = { v, my };
      const clear = () => { for (const k of Object.keys(view)) if (sent[k]?.my === my) delete sent[k]; };
      saver.put(key, { body, view, match: match || (() => pick(t.value, Object.keys(body))),
        onOk: fresh => { clear(); onOk?.(fresh); ed.fresh(fresh); }, onFail: clear, onDrop: clear });
    },
    /** the card as the server has it now */
    fresh(x) { if (x) { task.value = x; t.value = { ...x }; } },
    revert(key) { for (const [keys, fn] of ed.reverts) if (keys.includes(key)) fn(key); },
    /** 用對方的 */
    async theirs(key) {
      saver.drop(key);
      try {
        ed.fresh(await kit.reread(task.value.id));
      } catch (e) { toast(e.message, true); }
      ed.revert(key);
      kit.load(true).catch(() => {});
    },
  };
  return ed;
}
