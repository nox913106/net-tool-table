/* IPMS — task board: reading, showing and counting with dates; when a card is late, due or repeats. */

import { CLOSED, SEP, ALL_DAY_REMIND_HOUR, WEEK, CLOSE_PROMPT_HOUR, UNIT, settings, pad, now } from './board-core.js';

function blockedDays(since) {
  const at = Date.parse(String(since || '').replace(' ', 'T') + (/[zZ+]/.test(since || '') ? '' : 'Z'));
  return Number.isFinite(at) ? Math.floor((Date.now() - at) / 864e5) : 0;
}
/** "⛔ 卡住 3 天：reason" / "⛔ 卡住 今天：reason" (one sentence each, so English can word it) */
export const blockedText = (since, reason) => { const d = blockedDays(since); return d > 0 ? _t('⛔ 卡住 {0} 天：{1}', d, reason) : _t('⛔ 卡住 今天：{0}', reason); };

export const localNow = () => { const d = now(); return `${isoDate(d)}T${hm(d)}`; };
export const isPast = (dueAt, at = now()) => {
  if (!dueAt) return false;
  const n = `${isoDate(at)}T${hm(at)}`;
  return dueAt.length === 10 ? dueAt < n.slice(0, 10) : dueAt < n;
};

// ----------------------------------------------------------------- dates
export function parse(v) {
  if (!v) return null;
  const [d, tm] = v.split('T');
  const [y, m, dd] = d.split('-').map(Number);
  const [h, mi] = tm ? tm.split(':').map(Number) : [0, 0];
  return { date: new Date(y, m - 1, dd, h, mi), allDay: !tm };
}
const endOfDay = d => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59);
export const dueMoment = v => { const p = parse(v); return p && (p.allDay ? endOfDay(p.date) : p.date); };
export function remindMoment(t) {
  if (t.remind === null || t.remind === undefined || !t.due_at) return null;
  const p = parse(t.due_at);
  const base = p.allDay ? new Date(p.date.getFullYear(), p.date.getMonth(), p.date.getDate(), ALL_DAY_REMIND_HOUR) : p.date;
  return new Date(base.getTime() - t.remind * 60000);
}
export const dayDiff = (a, b) => Math.round((new Date(a.getFullYear(), a.getMonth(), a.getDate()) - new Date(b.getFullYear(), b.getMonth(), b.getDate())) / 86400000);
export const hm = d => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
export function fmt(v, withWeekday = false) {
  const p = parse(v);
  if (!p) return '';
  const d = p.date;
  let s = `${d.getMonth() + 1}/${d.getDate()}`;
  if (d.getFullYear() !== now().getFullYear()) s = `${d.getFullYear()}/${s}`;
  if (withWeekday) s += _t('（{0}）', WEEK[d.getDay()]);
  if (!p.allDay) s += ` ${hm(d)}`;
  return s;
}
export const fmtMin = m => { m = Math.round(m || 0); const h = Math.floor(m / 60); return h ? `${h}h${m % 60 ? ` ${m % 60}m` : ''}` : `${m}m`; };
export const isoDay = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const fmtMoment = d => _t('{0}（{1}）{2}', `${d.getMonth() + 1}/${d.getDate()}`, WEEK[d.getDay()], hm(d));
export const isoDate = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const dayOnly = d => new Date(d.getFullYear(), d.getMonth(), d.getDate());

// ------------------------------------------------------------ recurrence
// Same rules as the server (app/routes/tasks.py) — used for previews and labels.
function stepDate(d, rule, every) {
  const add = n => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
  const isoDay = x => x.getDay() || 7;
  if (rule === 'daily') return add(every);
  if (rule === 'weekdays') { let n = 1; while ([0, 6].includes(add(n).getDay())) n++; return add(n); }
  if (rule.startsWith('weekly')) {
    const days = (rule.includes(':') ? rule.split(':')[1] : String(isoDay(d))).split(',').map(Number).sort((a, b) => a - b);
    const later = days.filter(x => x > isoDay(d));
    if (later.length) return add(later[0] - isoDay(d));
    return add(1 - isoDay(d) + 7 * every + days[0] - 1);
  }
  if (rule.startsWith('monthly')) {
    const day = rule.includes(':') ? Number(rule.split(':')[1]) : d.getDate();
    const y = d.getFullYear(), m = d.getMonth() + every;
    return new Date(y, m, Math.min(day, new Date(y, m + 1, 0).getDate()));
  }
  if (rule === 'yearly') {
    const y = d.getFullYear() + every;
    return d.getMonth() === 1 && d.getDate() === 29 && new Date(y, 1, 29).getMonth() !== 1 ? new Date(y, 1, 28) : new Date(y, d.getMonth(), d.getDate());
  }
  return null;
}
/** Next due string (missed periods skipped, like the server) */
export function nextDue(dueAt, rule, every = 1) {
  if (!dueAt || !rule) return null;
  const today = dayOnly(now());
  let d = stepDate(dayOnly(parse(dueAt).date), rule, every);
  for (let i = 0; d && d < today && i < 5000; i++) d = stepDate(d, rule, every);
  return d ? isoDate(d) + dueAt.slice(10) : null;
}
export function repeatText(rule, every = 1, dueAt = null) {
  if (!rule) return '';
  const kind = rule.split(':')[0];
  const each = every > 1 ? _t("每 {0} {1}", every, UNIT[kind] || '') : { daily: _t('每天'), weekly: _t('每週'), monthly: _t('每月'), yearly: _t('每年') }[kind];
  if (kind === 'weekdays') return _t('每個工作日');
  if (kind === 'weekly') {
    const days = (rule.split(':')[1] || '').split(',').filter(Boolean).map(Number);
    return days.length ? _tc('repeat', '{0}{1}', each, days.map(x => WEEK[x % 7]).join(SEP)) : each;     // 每週一、四 / Weekly on Mon, Thu
  }
  if (kind === 'monthly') { const day = rule.split(':')[1] || (dueAt ? Number(dueAt.slice(8, 10)) : ''); return _t("{0} {1} 日", each, day); }
  if (kind === 'yearly' && dueAt) { const p = parse(dueAt).date; return `${each} ${p.getMonth() + 1}/${p.getDate()}`; }
  return each;
}
/** When a recurring card asks "close it?" */
export function closeMoment(t) {
  const p = parse(t.due_at);
  if (!p) return null;
  return p.allDay ? new Date(p.date.getFullYear(), p.date.getMonth(), p.date.getDate(), CLOSE_PROMPT_HOUR) : p.date;
}

/** How a card stands right now: due / start state and their labels */
export function timing(t, at = now()) {
  const out = { due: null, dueText: '', start: null, startText: '' };
  const closed = CLOSED.has(t.status);
  const soonDays = Number(settings.board_due_soon_days ?? 2);
  if (t.due_at) {
    const p = parse(t.due_at);
    const days = dayDiff(p.date, at);
    const time = p.allDay ? '' : ` ${hm(p.date)} `;
    if (closed) { out.due = 'done'; out.dueText = _t("{0} 到期", fmt(t.due_at)); }
    else if (at > dueMoment(t.due_at)) {
      out.due = 'overdue';
      const late = dayDiff(at, p.date);
      out.dueText = late >= 1 ? _t("逾期 {0} 天", late) : _t("已逾期（{0}）", hm(p.date));
    }
    else if (days === 0) { out.due = 'today'; out.dueText = _t("今天{0}到期", time); }
    else if (days === 1) { out.due = 'soon'; out.dueText = _t("明天{0}到期", time); }
    else if (days <= soonDays) { out.due = 'soon'; out.dueText = _t("{0} 天後到期", days); }
    else { out.due = 'later'; out.dueText = _t("{0} 到期", fmt(t.due_at)); }
  }
  if (t.start_at && !closed) {
    const p = parse(t.start_at);
    if (at < p.date) {
      const d = dayDiff(p.date, at);
      out.start = 'waiting';
      out.startText = d === 0 ? _t("今天 {0} 開始", hm(p.date)) : d === 1 ? _t('明天開始') : d <= 7 ? _t("{0} 天後開始", d) : _t("{0} 開始", fmt(t.start_at));
    } else if (t.status === 'new') {
      out.start = 'due';
      out.startText = _t('該開始了');
    }
  }
  return out;
}
