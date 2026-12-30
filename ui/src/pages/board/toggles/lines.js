/* 展開清單: what its lines say, worked out from the cards (model.js) and their subtasks (ganttRows), as plain values.
   s: { by: how it is grouped, isOpen(key, by itself), adding: what a line for a new one was asked for, limits, pend: values on their way to the server } */
import { _t, lang, nameOf, wbs } from '../../../tt.js';

export const GROUPS = [['status', _t('狀態')], ['project', _t('專案')], ['person', _t('負責人')]];
export const LEVELS = [['groups', _t('分組')], ['cards', _t('卡片')], ['all', _t('全部')]];
const STEP = 300;                                  // lines of a group before 再顯示

/** A status by its name alone: 「進行中」 in Chinese, "On going" in English */
export const statusName = x => (lang === 'en' ? x.label : x.zh);
const day = v => v?.slice(0, 10) || '';

export default function lines(kit, board, model, f) {
  const { CLOSED, fmt, isProject, timing } = kit;
  const none = { rows: [], kids: new Map(), byId: new Map(), paths: new Map() };

  /** The subtasks of every card: card → { rows, kids: what is under → its rows, byId, paths: their place in the numbering } */
  function trees(rows) {
    const by = new Map();
    for (const r of rows || []) {
      if (!by.has(r.card)) by.set(r.card, { rows: [], kids: new Map(), byId: new Map() });
      const x = by.get(r.card);
      x.rows.push(r);
      x.byId.set(r.id, r);
      if (!x.kids.has(r.parent)) x.kids.set(r.parent, []);
      x.kids.get(r.parent).push(r);
    }
    for (const x of by.values()) x.paths = wbs.paths(x.rows, r => r.parent);
    return by;
  }

  function dates(x) {
    const a = day(x.start_at), b = day(x.due_at), late = timing({ status: x.status, due_at: x.due_at }).due === 'overdue';
    const text = x.milestone && b ? `◆ ${fmt(b)}` : a && b && a !== b ? _t('{0}～{1}', fmt(a), fmt(b)) : b ? fmt(b) : a ? _t('{0}～', fmt(a)) : '';
    return { late, text, title: [x.start_at && _t('開始：{0}', fmt(x.start_at, true)), x.due_at && _t('到期：{0}', fmt(x.due_at, true))].filter(Boolean).join('\n') };
  }
  /** what is said about the people on it: one by name, more by their number */
  const crew = list => ({ faces: list.slice(0, 3), text: list.length > 1 ? _t('{0} 人', list.length) : list.length ? nameOf(list[0]) : '', title: list.map(nameOf).join(kit.SEP) });
  const extras = (n, m) => [n && _t('留言 {0}', n), m && _t('附件 {0}', m)].filter(Boolean).join(_t('・'));
  const bar = (n, of) => (of ? { n, of, pct: Math.round(n / of * 100) } : null);

  const keyOf = t => `c:${t.uid ?? t.id}`;
  const subKey = r => `s:${r.uid ?? r.id}`;

  function cardLine(t0, s, tree) {
    const key = keyOf(t0), t = { ...t0, ...s.pend[key] }, x = model.look(t0), editor = t0.can_edit !== false && !t0.history, people = !!board.meInfo.people;
    const pr = kit.progressOf(t0), own = t.assignees || [], list = own.length ? own : t.owner ? [t.owner] : [];
    return { key, id: t0.id, card: t0, sub: null, title: t.title, code: '', status: t.status, high: t.priority === 'high', team: x.team, blocked: x.blocked, tags: x.tags,
      isProject: x.isProject, belongs: s.by === 'project' ? null : x.belongs, text: t0.description, names: x.names, more: extras(kit.commentsOf(t0), (t0.images?.length || 0) + (t0.files?.length || 0)),
      people: { ...crew(list), own: own.length > 0 }, assignees: own, start_at: t.start_at, due_at: t.due_at, milestone: t.milestone, repeat: t0.repeat, dates: dates(t), bar: pr && bar(pr.done, pr.total), barTitle: x.progress?.title,
      // a project's dates are those of its subtasks, as soon as one of them has any
      derived: x.isProject && (tree.kids.get(null) || []).some(r => r.status !== 'canceled' && (r.start_at || r.due_at)),
      can: { status: editor, assign: people && !!t0.can_assign && !t0.history, plan: !t0.history && (editor || !!t0.can_plan), add: !t0.history && (editor || !!t0.can_add),
        move: !t0.history && !x.isProject && (editor || !!t0.can_move), remove: !t0.history && t0.can_delete !== false } };
  }
  function subLine(r0, t, s, tree) {
    const key = subKey(r0), r = { ...r0, ...s.pend[key] }, editor = t.can_edit !== false && !t.history, live = !r0.history && !t.history;
    const kids = (tree.kids.get(r0.id) || []).filter(k => k.status !== 'canceled'), above = tree.byId.get(r0.parent);
    const added = !editor && !!t.can_add && r0.by_me;             // a PM's own addition to somebody else's card (app/pm.py)
    return { key, id: r0.id, card: t, sub: r0, title: r.title, code: wbs.label(wbs.styleOf(t), tree.paths.get(r0.id)), status: r.status, high: r.priority === 'high', tags: [],
      text: r0.text, plain: true, more: extras(r0.comments, r0.files), people: { ...crew(r.assignee ? [r.assignee] : []), own: true }, assignees: r.assignee ? [r.assignee] : [],
      start_at: r.start_at, due_at: r.due_at, milestone: r.milestone, dates: dates(r), bar: bar(kids.filter(k => k.status === 'complete').length, kids.length), derived: (tree.kids.get(r0.id) || []).length > 0,
      can: { status: live && (editor || r0.mine_edit), assign: live && !!board.meInfo.people && (editor || !!above?.mine_edit || added), plan: live && (editor || r0.mine_edit || !!t.can_plan),
        add: live && (editor || !!t.can_add || r0.mine_edit) } };
  }

  /** The subtasks that are shown: with a 時段 those that fall in it and what they are under; without the finished ones when those are hidden. */
  function shownIn(t, tree) {
    const hit = board.range && kit.rangeOf(t.id);
    let ids = null;
    if (hit) {
      ids = new Set();
      for (const id of hit.ids) for (let r = tree.byId.get(id), n = 0; r && !ids.has(r.id) && n < 1000; r = tree.byId.get(r.parent), n++) ids.add(r.id);
    }
    const kids = id => (tree.kids.get(id) || []).filter(r => (!ids || ids.has(r.id)) && !(f.hideClosed && CLOSED.has(r.status)));
    return { kids, hidden: id => (tree.kids.get(id) || []).length - kids(id).length };
  }

  const lateCard = t => !CLOSED.has(t.status) && (timing(t).due === 'overdue'
    || [...(t.subtasks?.items || []), ...(t.subtasks?.below || [])].some(x => timing(x).due === 'overdue'));

  /** The groups in their order: { key, name, color, tasks, own: open by itself, add: what a new card in it begins with (null: none can be added) } */
  function groups(by) {
    const cols = model.columns(), into = Number(f.project) ? { project_id: Number(f.project) } : {};
    if (by === 'status') {
      return cols.map(c => ({ key: `g:${c.key}`, name: statusName(c), color: c.color, tasks: c.tasks, own: !CLOSED.has(c.key), status: c.key,
        add: CLOSED.has(c.key) || c.key === 'overdue' ? null : { status: c.key, ...into } }));
    }
    const all = cols.flatMap(c => c.tasks);
    if (by === 'person') {
      return model.rows(cols).map(r => ({ key: `g:p:${r.none ? 'none' : r.p.username ?? r.id}`, name: nameOf(r.p) + (r.me ? _t('（我）') : ''), color: r.none ? 'var(--text-3)' : 'var(--accent)', person: r.none ? null : r.p, own: true,
        tasks: all.filter(t => model.rowOf(t) === r.id), add: r.add ? { status: 'new', ...into, ...(r.me ? {} : { assignees: [r.p.username] }) } : null })).filter(g => g.tasks.length);
    }
    const out = new Map();
    for (const t of all) {
      const pid = isProject(t) ? t.id : t.project_id || 'none';
      if (!out.has(pid)) out.set(pid, []);
      out.get(pid).push(t);
    }
    const of = [...out].map(([pid, tasks]) => ({ pid, p: pid === 'none' ? null : board.find(pid), tasks: tasks.sort((a, b) => isProject(b) - isProject(a)) }));
    const rank = g => (g.pid === 'none' ? 2e9 : g.p?.rank ?? 1e9);
    return of.sort((a, b) => rank(a) - rank(b) || (a.p?.title || '').localeCompare(b.p?.title || '', 'zh-Hant')).map(({ pid, p, tasks }) => ({ key: `g:j:${p?.uid ?? pid}`,
      name: pid === 'none' ? _t('未歸屬專案') : p?.title ?? _t('專案'), color: pid === 'none' ? 'var(--text-3)' : 'var(--proj)', tasks, own: true, link: p ? `#/project/${pid}` : null,
      add: pid === 'none' ? { status: 'new' } : p && !p.history ? { status: 'new', project_id: pid } : null }));
  }

  /** All lines from the top to the bottom. rows: the subtasks (null: not read yet), failed: they could not be read */
  function build(rows, s, failed) {
    const by = trees(rows), out = [];
    for (const g of groups(s.by)) {
      const n = g.tasks.length, open = n > 0 && s.isOpen(g.key, g.own, 'group'), adding = g.add && s.adding.has(g.key);
      out.push({ type: 'group', ...g, n, late: g.tasks.filter(lateCard).length, open, ids: g.tasks.map(t => t.id) });
      if (adding) out.push({ type: 'card', key: `+${g.key}`, depth: 1, group: g });
      if (!open) continue;
      const end = out.length + (s.limits[g.key] || STEP);
      for (const [i, t] of g.tasks.entries()) {
        if (out.length >= end) { out.push({ type: 'rest', key: `>${g.key}`, group: g.key, n: n - i, next: (s.limits[g.key] || STEP) + STEP }); break; }
        const tree = by.get(t.id) || none, view = shownIn(t, tree);
        const branch = (x, depth, above) => {
          const id = x.sub?.id ?? null, kids = view.kids(id), any = !!(kids.length || x.text || x.more) || (!rows && !x.sub && !!t.subtasks?.total);
          Object.assign(x, { type: 'row', depth, above, any, folds: any || x.can.add || view.hidden(id) > 0 });
          x.open = x.folds && s.isOpen(x.key, board.range ? kids.length > 0 : any, x.sub ? 'sub' : 'card');
          x.kidsOf = tree.kids;
          out.push(x);
          if (!x.open) return;
          if (x.text || x.more) out.push({ type: 'text', key: `t${x.key}`, depth, x });
          if (!rows && !x.sub && t.subtasks?.total) { out.push({ type: 'note', key: `n${x.key}`, depth, text: failed ? _t('無法讀取子任務') : _t('載入中…') }); return; }
          for (const r of kids) branch(subLine(r, t, s, tree), depth + 1, [...above, x.status]);
          if (view.hidden(id)) out.push({ type: 'note', key: `n${x.key}`, depth, text: _t('另有 {0} 個子任務因為篩選沒有顯示', view.hidden(id)) });
          if (x.can.add && (!x.sub || kids.length || s.byHand(x.key) || s.adding.has(x.key))) out.push({ type: 'sub', key: `+${x.key}`, depth, x });
        };
        branch(cardLine(t, s, tree), 1, []);
      }
    }
    return out;
  }
  return { build, keyOf };
}
