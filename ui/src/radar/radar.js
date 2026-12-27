/* What the radar shows, worked out from the cards, the analysis of the projects and the rows of the Gantt: where each item is, its colour and its words.
   Distance = urgency: the closer to the centre, the sooner it is due (centre ring = overdue · today · ≤3 days · ≤7 days · ≤30 days · outer edge = later / no due date).
   Quadrant = the card: I high priority · II normal · III low · IV Pending / On hold / Canceled. */
import { _t } from '../tt.js';

export const R = 100, PERIOD = 6;                       // PERIOD: seconds per sweep
const start = performance.now();
/** Where the beam is now, in seconds: an item lights up when it comes by. */
export const phase = () => ((performance.now() - start) / 1000) % PERIOD;

export const RINGS = [                                  // [label, outer radius 0..1, class]
  [_t('逾期'), .24, 'crit'], [_t('今天'), .38, 'warn'], [_t('3 天'), .52, 'warn'], [_t('7 天'), .67, 'ok'], [_t('30 天'), .84, 'ok'], [_t('之後'), 1, 'idle'],
];
const LAST = RINGS.length - 1;
// quadrant → bearing range (clockwise from north): I top-right, II top-left, III bottom-left, IV bottom-right
export const QUADS = [{ label: _t('I 高優先'), from: 0 }, { label: _t('II 一般'), from: 270 }, { label: _t('III 低'), from: 180 }, { label: _t('IV 暫停'), from: 90 }];
export const TYPES = ['overdue', 'blocked', 'conflict', 'xdep', 'window', 'overload'];
export const ZH = { overdue: _t('逾期'), blocked: _t('卡住'), conflict: _t('排程衝突'), xdep: _t('跨專案前置'), window: _t('時段衝突'), overload: _t('超載') };
const CLOSED = new Set(['complete', 'canceled']), PAUSED = new Set(['pending', 'onhold', 'canceled']), SPACE = _t('　');

const hash = n => { let h = 2166136261; for (const c of String(n)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return (h >>> 0) / 4294967296; };
export const polar = (deg, r) => { const rad = deg * Math.PI / 180; return [Math.sin(rad) * r, -Math.cos(rad) * r]; };
const ringR = (ring, seed) => { const inner = ring ? RINGS[ring - 1][1] : .07, outer = RINGS[ring][1] - .04; return (inner + (outer - inner) * (.2 + .6 * hash(seed))) * R; };
export const md = v => (v ? `${+v.slice(5, 7)}/${+v.slice(8, 10)}` : '');

function daysLeft(due) {
  if (!due) return null;
  const [d, tm] = due.split('T'), [y, m, dd] = d.split('-').map(Number);
  return (new Date(y, m - 1, dd, ...(tm ? tm.split(':').map(Number) : [23, 59])) - new Date()) / 864e5;
}
function ringOf(t) {
  if (t.status === 'overdue') return 0;
  const d = daysLeft(t.due_at);
  if (d == null) return LAST;
  if (d < 0) return 0;
  const today = new Date();
  today.setHours(23, 59, 59, 999);
  if (new Date(Date.now() + d * 864e5) <= today) return 1;
  return d <= 3 ? 2 : d <= 7 ? 3 : d <= 30 ? 4 : LAST;
}
const quadOf = t => (PAUSED.has(t.status) ? 3 : t.priority === 'high' ? 0 : t.priority === 'low' ? 2 : 1);
const whenText = (ring, due) => (ring < LAST ? RINGS[ring][0] : due ? _t('到期 ') + due.replace('T', ' ') : _t('未設到期日'));
const typesText = types => (types.length ? SPACE + types.map(k => ZH[k]).join(_t('、')) : '');
/** The ids from the first level down to x */
const pathOf = (x, by) => { const out = []; for (let c = x, n = 0; c && n < 1000; c = c.parent ? by.get(c.parent) : null, n++) out.unshift(c.id); return out; };

/** A card's open subtasks at every level, with the path from the card (for the task window) */
function subsOf(t) {
  const all = [...(t.subtasks?.items || []).map(x => ({ ...x, parent: null })), ...(t.subtasks?.below || [])], by = new Map(all.map(x => [x.id, x]));
  return all.filter(x => !CLOSED.has(x.status)).map(x => ({ ...x, path: pathOf(x, by), ring: ringOf(x) }));
}
/** Every open item, for the counts (also of the small square) */
export const itemsOf = cards => cards.filter(t => t.status !== 'complete').map(t => {
  const subs = t.status === 'canceled' ? [] : subsOf(t), own = t.status === 'canceled' ? LAST : ringOf(t);
  return { t, own, subs, ring: Math.min(own, ...subs.map(x => x.ring)) };
});
export const overdueCount = items => items.reduce((n, c) => n + (c.t.status !== 'canceled' && c.own === 0 ? 1 : 0) + c.subs.filter(x => x.ring === 0).length, 0);
/** How many items there are in each ring */
export function ringCounts(items) {
  const n = RINGS.map(() => 0);
  items.forEach(({ t, own, subs }) => { if (t.status !== 'canceled') n[own]++; subs.forEach(x => n[x.ring]++); });
  return n;
}

function problemsOf(ana) {
  const m = new Map();
  (ana?.problems || []).forEach(p => { if (p.type !== 'overload') (m.get(p.key) || m.set(p.key, []).get(p.key)).push(p.type); });
  return key => m.get(key) || [];
}

/* An item in the picture: { key, x, y, a (its bearing), shape: dot (subtask) | dia (card, milestone) | hex (project), cls, label, pulse, n, tether, go }.
   go: [what, …]: ['card', id], ['sub', card, path] or ['project', id]. Its key says where it is: in another place it is another one, which lights up at another time. */

/** Everything: what is late or in trouble (or all of it), each project as one hexagon. normal: how many were left out */
export function everything(items, ana, cards, all) {
  const probs = problemsOf(ana), projects = new Set(cards.filter(t => (t.kind || 'ops') === 'project').map(t => t.id)), nodes = [];
  let normal = 0;
  items.forEach(({ t, own, subs, ring }) => {
    if ((t.kind || 'ops') === 'project' || projects.has(t.project_id)) return;           // inside a project: the hexagon speaks for it
    const types = probs(`t:${t.id}`), late = subs.filter(x => x.ring === 0 || probs(`s:${x.id}`).length);
    const bad = t.status !== 'canceled' && (own === 0 || types.length > 0);
    if (!bad && !late.length && !all) { normal += 1 + subs.length; return; }
    const r = all ? ring : Math.min(bad ? own : LAST, ...late.map(x => x.ring)), q = quadOf(t), a = QUADS[q].from + 10 + hash(t.id) * 70, [x, y] = polar(a, ringR(r, 'r' + t.id));
    (all ? subs : late).slice(0, 10).forEach((s, k, arr) => {
      const oa = (k / arr.length) * Math.PI * 2 + hash('o' + t.id) * Math.PI, ox = x + Math.cos(oa) * 12, oy = y + Math.sin(oa) * 12;
      nodes.push({ key: `s${s.id} ${q}`, x: ox, y: oy, a, shape: 'dot', cls: RINGS[s.ring][2], pulse: s.ring === 0, tether: [x - ox, y - oy], go: ['sub', t, s.path],
        label: `↳ ${s.title}${SPACE}${whenText(s.ring, s.due_at)}${typesText(probs(`s:${s.id}`))}${_t('（{0}）', t.title)}` });
    });
    const canceled = t.status === 'canceled';
    nodes.push({ key: `t${t.id} ${q}`, x, y, a, shape: 'dia', cls: canceled ? 'idle is-canceled' : types.includes('blocked') && r > 0 ? 'warn' : RINGS[r][2], pulse: r === 0 && !canceled, go: ['card', t.id],
      label: `◆ ${t.title}${SPACE}${canceled ? _t('已取消') : whenText(own, t.due_at)}${typesText(types)}${late.length ? _t("　有問題的子任務 {0}", late.length) : ''}` });
  });
  (ana?.projects || []).filter(p => !CLOSED.has(p.status)).forEach(p => {
    const ring = p.next?.due ? ringOf({ due_at: p.next.due, status: '' }) : LAST, q = quadOf(p), a = QUADS[q].from + 12 + hash('p' + p.id) * 66, [x, y] = polar(a, ringR(ring, 'pr' + p.id));
    const hard = (p.problems.overdue || 0) + (p.problems.blocked || 0) + (p.problems.xdep || 0);
    const cls = PAUSED.has(p.status) ? 'idle' : hard || (p.slip || 0) > 3 ? 'crit' : p.problem_items || (p.slip || 0) > 0 ? 'warn' : 'ok';
    nodes.push({ key: `p${p.id} ${q}`, x, y, a, shape: 'hex', cls, n: p.problem_items || '', pulse: cls === 'crit', go: ['project', p.id],
      label: _t("⬡ {0}　{1}　{2}　問題 {3}（點一下看專案雷達）", p.title, p.next ? _t("下個里程碑 {0} {1}", p.next.title, md(p.next.due)) : _t('沒有里程碑'), p.slip > 0 ? _t("落後 {0} 天", p.slip) : _t('進度正常'), p.problem_items) });
  });
  return { nodes, normal };
}

/** One project: its phases are the sectors, with the cards that belong to it as the last one.
    p: what the analysis says about it; rows: those of the Gantt */
export function project(p, rows, ana, cards, all) {
  const probs = problemsOf(ana), attached = new Set(p.attached || []), mine = rows.filter(r => r.card === p.id || attached.has(r.card)), by = new Map(mine.map(r => [r.id, r]));
  const sectors = [...mine.filter(r => r.card === p.id && !r.parent).map(r => ({ id: r.id, title: r.title })), ...(attached.size ? [{ id: 'att', title: _t('歸屬卡片') }] : [])];
  if (!sectors.length) sectors.push({ id: 'none', title: p.title });
  sectors.forEach((sc, i) => { sc.mark = sc.id === 'att' ? '＋' : String(i + 1); sc.open = sc.bad = 0; });
  const W = 360 / sectors.length, parents = new Set(mine.map(r => r.parent).filter(Boolean)), nodes = [];
  let normal = 0;
  const put = (sector, key, seed, x, types, shape, sign, go) => {
    const ring = ringOf(x), sc = sectors[sector];
    sc.open++;
    if (ring === 0 || types.length) sc.bad++;
    else if (!all) { normal++; return; }
    const a = sector * W + W * (.12 + .76 * hash(seed)), [px, py] = polar(a, ringR(ring, seed === 'c' + x.id ? seed : 'q' + x.id));
    nodes.push({ key: `${key} ${sector}/${sectors.length}`, x: px, y: py, a, shape, cls: types.includes('blocked') && ring > 0 ? 'warn' : RINGS[ring][2], pulse: ring === 0, go, label: `${sign} ${x.title}${SPACE}${whenText(ring, x.due_at)}${typesText(types)}` });
  };
  mine.forEach(r => {
    if (CLOSED.has(r.status) || (!r.parent && r.card === p.id && parents.has(r.id))) return;            // phases are the sectors
    let top = r;
    for (let n = 0; top.parent && by.get(top.parent) && n < 1000; n++) top = by.get(top.parent);
    const at = Math.max(0, sectors.findIndex(sc => sc.id === (top.card !== p.id ? 'att' : top.id))), on = cards.find(t => t.id === r.card);
    put(at, `s${r.id}`, 'a' + r.id, r, probs(`s:${r.id}`), r.milestone ? 'dia' : 'dot', r.milestone ? '◆' : '●', on && ['sub', on, pathOf(r, by)]);
  });
  if (attached.size) cards.filter(t => attached.has(t.id) && !CLOSED.has(t.status)).forEach(t => put(sectors.length - 1, `t${t.id}`, 'c' + t.id, t, probs(`t:${t.id}`), 'dia', '◆', ['card', t.id]));
  return { nodes, normal, sectors, W };
}
