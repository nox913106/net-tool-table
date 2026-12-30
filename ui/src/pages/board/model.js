/* What the board draws, worked out from the cards as they are now, as plain values: a card is changed in place, so the page could not see it.
   k: the pieces of board.js (kit), board: TTBoard, f: what is chosen on the page { who, kind, project, lanes, hideClosed, focus }; ranged: the 時段 counts */
import { _t, nameOf } from '../../tt.js';

export default function model(k, board, f, { ranged = true } = {}) {
  const { STATUSES, CLOSED, SEP, byStatus, fmt, fmtMin, involvement, isBlocked, isProject, isSummary, leadOf, timing } = k;
  const me = () => board.meInfo.user?.id, team = () => board.meInfo.team || [];
  const teamIds = () => new Set(team().map(p => p.id));
  const byName = (a, b) => nameOf(a).localeCompare(nameOf(b), 'zh-Hant');

  // ------------------------------------------------------------------ which cards
  const people = t => [t.owner, ...(t.assignees || [])].filter(Boolean);
  function isWhose(t) {
    const [what, id] = [f.who.split(':')[0], f.who.slice(f.who.indexOf(':') + 1)];
    if (what === 'mine') return t.mine !== false;
    if (what === 'team') { const ids = teamIds().add(me()); return people(t).some(p => p.id != null && ids.has(p.id)); }
    if (what === 'user') return people(t).some(p => String(p.id) === id);
    return what !== 'dept' || (t.departments || []).includes(id);
  }
  /** project: 'all' | 'none' (cards of no project) | the id of one: its card and those that belong to it */
  const ofProject = t => !f.project || f.project === 'all' || (f.project === 'none' ? !isProject(t) && !t.project_id : [t.id, t.project_id].includes(Number(f.project)));
  // the filters without the 時段: the 時段工作報告 looks at every card shown for its 下期預定
  const passes = (t, range = true) => k.tagPass(t) && (f.kind === 'all' || (t.kind || 'ops') === f.kind) && ofProject(t) && isWhose(t) && !(ranged && range && board.range && !k.rangeOf(t.id));
  const inFocus = t => f.focus == null || involvement(t).some(x => x.p.id === f.focus);
  const open = s => !(f.hideClosed && CLOSED.has(s.key));

  /** What the board shows now, for the Gantt, the 時段 list and the report. */
  const cards = (range = true) => STATUSES.filter(open).flatMap(s => byStatus(s.key).filter(t => passes(t, range) && inFocus(t)));
  /** … by column: [{ key, label, zh, color, tasks }]; Overdue only when something is in it */
  const columns = () => STATUSES.filter(open).map(s => ({ ...s, tasks: byStatus(s.key).filter(t => passes(t) && (f.lanes || inFocus(t))) })).filter(c => c.key !== 'overdue' || c.tasks.length);

  /** … in words, for the 時段工作報告 */
  function scopeText() {
    const all = board.tasks.flatMap(t => [...people(t), ...involvement(t).map(x => x.p)]).filter(Boolean);
    const name = id => { const p = all.find(x => String(x.id) === String(id)); return p ? nameOf(p) : `#${id}`; };
    return [f.who === 'mine' ? _t('只看我的') : f.who === 'team' ? _t('我和下級') : f.who.startsWith('user:') ? _t('人員：{0}', name(f.who.slice(5))) : f.who.startsWith('dept:') ? _t('部門：{0}', f.who.slice(5)) : null,
      f.project === 'none' ? _t('未歸屬專案') : f.project && f.project !== 'all' ? _t('專案：{0}', board.find(Number(f.project))?.title || `#${f.project}`) : null,
      f.kind === 'project' ? _t('類型：專案') : f.kind === 'ops' ? _t('類型：一般') : null, k.tagFilter ? _t('標籤：#{0}', k.tagFilter) : null,
      f.focus != null ? _t('專注：{0}', name(f.focus)) : null, f.hideClosed ? _t('隱藏完成／取消') : null].filter(Boolean).join(SEP) || _t('看板上的全部卡片');
  }

  // ------------------------------------------------------------------ people
  /** Everyone who takes part in what is shown, with how many items in which status: [{ id, p, n: { status: count }, blocked, team, me }] */
  function involved() {
    const by = new Map(), mine = me(), below = teamIds();
    const of = p => { if (!by.has(p.id)) by.set(p.id, { id: p.id, p, n: {}, blocked: 0, team: below.has(p.id), me: p.id === mine }); return by.get(p.id); };
    board.tasks.filter(t => passes(t) && open({ key: t.status })).forEach(t => involvement(t).forEach(x => {
      if (x.p.id == null) return;
      const e = of(x.p), lead = x.kind === 'main';
      if (lead && isBlocked(t)) e.blocked++;
      if (lead && isSummary(t)) return;                  // a summary card is not a task of its own
      const st = x.kind === 'collab' && x.done ? 'complete' : x.status;
      e.n[st] = (e.n[st] || 0) + 1;
    }));
    if (f.who !== 'mine' && !k.tagFilter && (f.project || 'all') === 'all') team().forEach(of);          // everyone below me, also those with nothing on the board yet
    const rank = x => (x.me ? 0 : x.team ? 1 : 2);
    return [...by.values()].sort((a, b) => rank(a) - rank(b) || byName(a.p, b.p));
  }

  /** 依人員: whose row a card is in */
  const rowOf = t => leadOf(t)?.id ?? 'none';
  /** One row per person: me, everyone below me (also with nothing), whoever leads a card, and the cards of nobody. */
  function rows(cols) {
    const info = board.meInfo, mine = me(), below = teamIds(), by = new Map(), add = p => { if (p && !by.has(p.id ?? 'none')) by.set(p.id ?? 'none', p); };
    if (info.people && mine != null) add({ id: mine, username: info.user.username, name: info.user.display_name || info.user.username, department: info.user.department });
    if (f.who === 'all' || f.who === 'team') team().forEach(add);
    const shown = cols.flatMap(c => c.tasks);
    shown.forEach(t => add(leadOf(t) || { id: 'none', name: _t('未指派') }));
    const rank = p => (p.id === mine ? 0 : below.has(p.id) ? 1 : p.id === 'none' ? 3 : 2);
    return [...by].filter(([id]) => !f.who.startsWith('user:') || String(id) === f.who.slice(5)).sort(([, a], [, b]) => rank(a) - rank(b) || byName(a, b)).map(([id, p]) => {
      const own = shown.filter(t => rowOf(t) === id);
      return { id, p, me: p.id === mine, none: p.id === 'none', about: [p.department, below.has(p.id) ? _t('下級') : null].filter(Boolean).join(' · ') || ' ',
        open: own.filter(t => !CLOSED.has(t.status)).length, late: own.filter(t => timing(t).due === 'overdue').length,
        add: p.id !== 'none' && (p.id === mine || info.board?.edit !== 'own' || !!info.board?.team_edit),
        cells: cols.map(c => ({ key: c.key, color: c.color, tasks: own.filter(t => t.status === c.key) })) };
    });
  }

  // ------------------------------------------------------------------ one card
  const md = v => (v ? `${+v.slice(5, 7)}/${+v.slice(8, 10)}` : '');

  function chips(t) {
    const tm = timing(t), sub = t.subtasks, out = [], add = (key, cls, icon, title, text, style) => out.push({ key, cls, icon, title, text, style });
    const hit = board.range && k.rangeOf(t.id), why = hit && k.rangeWhy(hit);
    if (why) add('range', 'kb-chip-range', 'calendar', why.title, why.text);
    if (tm.start) add('start', `start-${tm.start}`, 'play', _t('開始：{0}', fmt(t.start_at, true)), tm.startText);
    if (tm.due) add('due', `due-${tm.due}`, 'clock', _t('到期：{0}', fmt(t.due_at, true)), tm.dueText);
    if (t.repeat) { const text = k.repeatText(t.repeat, t.repeat_every, t.due_at); add('repeat', 'repeat', 'repeat', _t('重複：{0}', text), text); }
    if (t.due_at && t.remind != null && !CLOSED.has(t.status)) add('remind', 'remind', 'bell', _t('提醒：{0}', k.fmtMoment(k.remindMoment(t))));
    if (sub?.total) {
      const counted = sub.total - sub.canceled, pct = counted ? Math.round(sub.done / counted * 100) : 0;
      add('sub', ['kb-chip-sub', counted && sub.done === counted && 'all-done'], 'check', _t('子任務 {0}/{1} 完成（{2}%）', sub.done, counted, pct)
        + (sub.spent || sub.estimate ? _t('\n工時 {0}{1}', fmtMin(sub.spent), sub.estimate ? _t(' / 預估 {0}', fmtMin(sub.estimate)) : '') : '')
        + (sub.start || sub.end ? _t('\n期間 {0} → {1}', sub.start ? fmt(sub.start) : '—', sub.end ? fmt(sub.end) : '—') : ''), `${sub.done}/${counted}`, { '--pct': `${pct}%` });
    }
    if (sub?.timer) add('timer', 'kb-chip-timer', 'clock', _t('計時中：{0}', sub.timer.title), _t('計時中'));
    if (t.images?.length) add('images', '', 'image', _t('{0} 張圖片', t.images.length), String(t.images.length));
    if (t.files?.length) add('files', '', 'paperclip', _t('附件：') + t.files.map(x => x.name).join(SEP), String(t.files.length));
    return [tm, out];
  }

  /** A project card: how the project stands (the analysis; it may not be known yet), and my part in it. */
  function project(t) {
    const h = k.projHealth(t.id), slip = h?.slip ?? null, mine = (t.subtasks?.mine || []).length;
    return { rank: h?.rank, late: slip > 0, slip: slip === null ? '' : slip > 0 ? _t('落後 {0} 天', slip) : slip < 0 ? _t('提前 {0} 天', -slip) : _t('準時'),
      problems: h?.problem_items ? _t('問題 {0}', h.problem_items) : '', which: h?.problem_items ? Object.entries(h.problems).filter(([, n]) => n).map(([x, n]) => `${k.PROBLEM_ZH[x]} ${n}`).join(SEP) : null,
      next: h?.next ? `◆ ${h.next.title} ${md(h.next.due)}` : '', pct: h?.pct ?? 0, mine: mine ? _t('我在這個專案的工作 {0} 項 ›', mine) : '' };
  }

  /** Who is on it: "<creator> 與其他 N 人" when the creator is one of them, else "N 位負責人"; the faces of those who do it. */
  function crew(t) {
    if (!board.meInfo.people) return null;
    const own = !!t.assignees?.length, faces = own ? t.assignees : t.owner ? [t.owner] : [], same = p => p.id ?? p.username, comments = k.commentsOf(t);
    if (!faces.length && !comments && !t.mentions?.length) return null;
    const by = new Map();
    [...(t.assignees || []), ...(t.mentions || [])].forEach(p => { if (p && !by.has(same(p))) by.set(same(p), p); });
    const all = [...by.values()];
    const lead = t.owner && all.find(p => same(p) === same(t.owner));
    return { comments, own, faces: faces.slice(0, 4), names: (own ? _t('負責：') : _t('建立：')) + faces.map(nameOf).join(SEP),
      all: all.length ? _t('負責與協作：') + all.map(nameOf).join(SEP) : '', lead: lead ? nameOf(lead) : '',
      rest: !lead ? _t('{0} 位負責人', all.length) : all.length > 1 ? _t(' 與其他 {0} 人', all.length - 1) : '' };
  }

  /** Everything a card shows. */
  function look(t) {
    const [tm, list] = chips(t), pr = k.progressOf(t), pj = isProject(t), blocked = isBlocked(t), lead = leadOf(t), took = involvement(t);
    const subs = t.subtasks?.items || [], collab = took.filter(x => x.kind === 'collab');
    // somebody is looked at, and this is a task of somebody else they are part of
    const part = f.focus != null && !f.lanes && lead?.id !== f.focus ? took.filter(x => x.p.id === f.focus) : null;
    const cover = t.images?.find(x => !x.missing);
    return { id: t.id, t, title: t.title, high: t.priority === 'high', status: t.status, movable: t.can_edit !== false, project: pj ? project(t) : null, isProject: pj, chips: list, crew: crew(t),
      cls: [`prio-${t.priority}`, { 'is-project': pj, [`is-${tm.due}`]: tm.due, 'is-start': tm.start === 'due', 'is-closed': CLOSED.has(t.status), 'is-blocked': blocked, 'kb-card-part': part, 'is-team': t.team }],
      cover: cover?.url, team: t.team ? _t('下級的卡片（你是上級，可以') + (board.meInfo.board?.team_edit ? _t('檢視、留言與增刪修）') : _t('檢視與留言）')) : null,
      tags: (t.tags || []).map(name => ({ name, on: k.tagFilter?.toLowerCase() === name.toLowerCase(), color: k.tagColor(name) })),
      belongs: !pj && t.project_id ? { href: `#/project/${t.project_id}`, text: `↳ ${board.tasks.find(x => x.id === t.project_id)?.title ?? _t('專案')}` } : null,
      blocked: blocked ? { title: t.blocked.by ? _t('卡住（{0} 標記）：{1}', t.blocked.by, t.blocked.reason) : _t('卡住：{0}', t.blocked.reason), text: k.blockedText(t.blocked.since, t.blocked.reason) } : null,
      text: t.description, names: [t.owner, ...(t.assignees || []), ...(t.mentions || [])],
      progress: pr && { pct: pr.pct, title: _t('完成 {0} / {1}（子任務 {2}{3}）', pr.done, pr.total, pr.subs, pr.collab ? _t('、協作 {0}', pr.collab) : '') },
      below: [subs.length ? _t('子任務 {0}/{1}', subs.filter(s => s.status === 'complete').length, subs.length) : null,
        collab.length ? _t('協作 {0}/{1}', collab.filter(x => x.done).length, collab.filter(x => x.counts).length || collab.length) : null].filter(Boolean).join(' · '),
      part: part && { lead: _t('主責：{0}', nameOf(lead || {})),
        what: _t('{0} 在這個任務：{1}', nameOf(part[0]?.p || {}), part.map(x => (x.kind === 'sub' ? _t('子任務「{0}」', x.sub.title) : x.why)).join(SEP)) } };
  }

  return { cards, columns, scopeText, involved, rows, rowOf, look };
}
