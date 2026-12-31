/* IPMS — task board: the fields of one subtask (status, person, dates, time spent, timer), the same in the card editor
   and in the task window. */

import { ime, STATUSES, stName, STATUS, CLOSED, SEP, PRIORITIES, REMINDS, pad, now, confirmClosing, openBelow,
  canceledAbove } from './board-core.js';
import { fmt, fmtMin, isoDay, timing } from './board-dates.js';
import { fieldSaver } from './board-controls.js';

const { api, el, svg, toast } = TT;

// ----------------------------------------------------------------- subtask fields
// Shared by the card editor's 子任務 tree (a row opens its fields in place) and the task window.
export const SUB_STATUSES = STATUSES.filter(x => x.key !== 'recurring' && x.key !== 'overdue');
export const SUB_NAMES = { title: _t('名稱'), status: _t('狀態'), assignee: _t('負責'), estimate_minutes: _t('預估'), start_at: _t('開始'), due_at: _t('到期'), priority: _t('優先'),
  remind: _t('提醒'), milestone: _t('里程碑'), deps: _t('前置任務'), win: _t('共用時段'), started_at: _t('實際開始'), base_start: _t('基準線'), base_due: _t('基準線') };
/** the value v of field f of a subtask, as people read it */
export const subValue = (f, v) => (f === 'assignee' ? (v ? TT.nameOf(v) : _t('（空白）')) : f === 'status' ? stName(STATUS[v] || STATUS.new)
  : f === 'estimate_minutes' ? (v ? fmtMin(v) : _t('（空白）')) : /_at$/.test(f) ? (v ? fmt(v) : _t('（空白）'))
  : f === 'priority' ? (PRIORITIES.find(p => p[0] === v) || [, v])[1] : f === 'remind' ? (REMINDS.find(r => r[0] === String(v ?? '')) || [, v])[1]
  : f === 'milestone' ? (v ? _t('是') : _t('否')) : f === 'deps' ? _t('{0} 個前置任務', (v || []).length) : String(v ?? _t('（空白）')));

/**
 * A card's subtasks saved one field at a time: one fieldSaver per subtask (PUT …/comments/{c}/task with only that
 * field and if_match). A second change of the same field is based on the value the first one saved, so it is not
 * taken for someone else's change. after(c, ok): the caller refreshes (ok) or shows the refused value (not ok).
 * row(cid): the subtask as last fetched (a box painted before a refetch still saves against the fresh values).
 */
export function subtaskSaver(cardId, { after = () => {}, onState = () => {}, row = () => null } = {}) {
  // cid → saver; "cid:field" → { v (as shown: a person for 負責), at (ms) } saved last / the value on its way
  // mine: "cid:field" → { v, n } the value saved here last, and when (n: the number of saves until then)
  const savers = new Map(), base = new Map(), sent = new Map(), mine = new Map();
  let saves = 0;
  const k = (cid, f) => `${cid}:${f}`;
  const matchOf = (s, f) => (f === 'assignee' ? s.assignee?.username || null : s[f] ?? null);
  const toMatch = (f, v) => (f === 'assignee' ? (v && typeof v === 'object' ? v.username : v) || null : v);
  const of = cid => {
    if (!savers.has(cid)) {
      savers.set(cid, fieldSaver((body, match) => api(`/api/tasks/${cardId}/comments/${cid}/task`,
        { method: 'PUT', body: match ? { ...body, if_match: match } : body }), onState));
    }
    return savers.get(cid);
  };
  const all = () => [...savers.entries()];
  return {
    /** save body (one field; `below` goes with the status) of subtask c; view: what to show meanwhile (a person for 負責); done(): saved */
    put(c, body, view = body, done = null) {
      const fields = Object.keys(body).filter(f => f !== 'below'), key = fields.join('+'), s = (row(c.id) || c).task, asked = saves;
      // what the change was made to: the value then, or the one saved here since; also when it is sent again much later (重試)
      const seen = Object.fromEntries(fields.map(f => [f, base.has(k(c.id, f)) ? toMatch(f, base.get(k(c.id, f)).v) : matchOf(s, f)]));
      const now = f => { const m = mine.get(k(c.id, f)); return m && m.n > asked ? toMatch(f, m.v) : seen[f]; };
      fields.forEach(f => sent.set(k(c.id, f), view[f]));
      const clear = () => fields.forEach(f => { if (sent.get(k(c.id, f)) === view[f]) sent.delete(k(c.id, f)); });
      of(c.id).put(key, { body, view,
        match: () => Object.fromEntries(fields.map(f => [f, now(f)])),
        onOk: () => { const at = Date.now(), n = ++saves; fields.forEach(f => { base.set(k(c.id, f), { v: view[f], at }); mine.set(k(c.id, f), { v: view[f], n }); }); clear(); after(c, true); done?.(); },
        onFail: () => { clear(); after(c, false); },
        onDrop: () => { clear(); after(c, false); } });
    },
    /** the value to show: refused (kept as typed), on its way, else the saved one */
    view(c, f) {
      const bad = savers.get(c.id)?.get(f);
      if (bad?.job?.view && f in bad.job.view) return bad.job.view[f];
      if (sent.has(k(c.id, f))) return sent.get(k(c.id, f));
      if (base.has(k(c.id, f))) return base.get(k(c.id, f)).v;
      return (row(c.id) || c).task[f] ?? null;
    },
    /** [key, { job, err, kind }] of one subtask, or [label, …] of all (for the save status line) */
    failed: cid => (cid == null ? all().flatMap(([, s]) => s.failed()) : savers.get(cid)?.failed() || []),
    pending: () => all().reduce((n, [, s]) => n + s.pending(), 0),
    savedAt: () => all().map(([, s]) => s.savedAt()).filter(Boolean).sort((a, b) => b - a)[0] || null,
    flush: () => Promise.all(all().map(([, s]) => s.flush())),
    drop: (cid, key) => savers.get(cid)?.drop(key),
    retry: (cid, key, force = false) => savers.get(cid)?.retry(key, force),
    retryNet: () => all().forEach(([, s]) => s.retryNet()),
    /** the rows were fetched again (asked at `since`, ms): they hold what was saved before that. A save that came
     *  back while they were on their way stays, or the box would show the value from before it. */
    fresh: (since = Infinity) => { for (const [key, b] of base) if (b.at < since) base.delete(key); },
  };
}

/** A running timer's clock (h:mm:ss), counting on by itself; elapsed (s) as of `at` (ms). */
let clockTicker = null;
const paintClock = x => {
  const sec = Math.max(0, Math.floor((Date.now() - Number(x.dataset.from)) / 1000));
  x.textContent = `${Math.floor(sec / 3600)}:${pad(Math.floor(sec / 60) % 60)}:${pad(sec % 60)}`;
};
export function liveClock(elapsed, at = Date.now()) {
  const c = el('span', { class: 'kb-sf-clock', role: 'timer', dataset: { from: String(at - (Number(elapsed) || 0) * 1000) } });
  paintClock(c);
  clockTicker ||= setInterval(() => {
    const list = document.querySelectorAll('.kb-sf-clock');
    if (!list.length) { clearInterval(clockTicker); clockTicker = null; return; }
    list.forEach(paintClock);
  }, 1000);
  return c;
}

const noteAsked = new WeakSet();     // entries whose note box took the focus once: a repaint of the form does not take it again
/** Log time on subtask c, or (entry given) fix an entry. After ■ 停止 it opens by itself with the note focused
 *  (prompt: 「計時已停止…這段時間做了什麼？」). done(): saved (the caller reloads); cancel(): closed unsaved. */
export function timeForm(cardId, c, { entry = null, prompt = false, done, cancel }) {
  const mins = entry ? entry.minutes || 0 : 60;
  const h = el('input', { class: 'input input-sm', type: 'number', min: '0', max: '24', step: '1', value: String(Math.floor(mins / 60)), 'aria-label': _t('小時') });
  const m = el('input', { class: 'input input-sm', type: 'number', min: '0', max: '59', step: '5', value: String(mins % 60), 'aria-label': _t('分鐘') });
  const day = el('input', { class: 'input input-sm', type: 'date', value: entry?.work_date || isoDay(now()), 'aria-label': _t('日期') });
  const note = el('input', { class: 'input input-sm kb-time-note-in', maxlength: '200', value: entry?.note || '', 'aria-label': _t('做了什麼'),
    placeholder: entry ? _t('這段時間做了什麼？例如：編寫腳本、測試、與廠商確認') : _t('做了什麼（選填）') });
  const ok = el('button', { class: 'btn btn-sm btn-primary', type: 'button', text: entry ? _t('儲存') : _t('記錄') });
  const skip = el('button', { class: 'btn btn-sm btn-ghost', type: 'button', text: prompt ? _t('略過') : _t('取消') });
  skip.addEventListener('click', () => cancel?.());
  ok.addEventListener('click', async () => {
    const minutes = (parseInt(h.value, 10) || 0) * 60 + (parseInt(m.value, 10) || 0);
    if (minutes < 1) { toast(_t('請輸入工時'), true); return; }
    ok.disabled = true;
    const base = `/api/tasks/${cardId}/comments/${c.id}/time`;
    try {
      if (entry) await api(`${base}/${entry.id}`, { method: 'PUT', body: { minutes, note: note.value, work_date: day.value || null } });
      else await api(base, { method: 'POST', body: { minutes, note: note.value, work_date: day.value || null } });
      await done?.();
    } catch (e) { toast(e.message, true); ok.disabled = false; }
  });
  note.addEventListener('keydown', e => { if (e.key === 'Enter' && !ime(e)) { e.preventDefault(); e.stopPropagation(); ok.click(); } });
  const form = el('div', { class: 'kb-time-form' + (entry ? ' is-edit' : ''), role: 'group', 'aria-label': _t('工時') });
  form.addEventListener('keydown', e => { if (e.key === 'Escape' && !ime(e)) { e.preventDefault(); e.stopPropagation(); skip.click(); } });
  if (entry) setTimeout(() => {
    if (!note.isConnected || noteAsked.has(entry)) return;
    noteAsked.add(entry);
    if (!form.contains(document.activeElement)) note.focus();          // not when somebody is in the hours already
  }, 40);
  const head = entry ? el('div', { class: 'kb-time-form-head', text: prompt ? _t("計時已停止：{0}。這段時間做了什麼？", fmtMin(entry.minutes)) : _t('修改這筆工時') }) : null;
  form.append(...[head, h, el('span', { text: _t('小時') }), m, el('span', { text: _t('分') }), day, note, skip, ok].filter(Boolean));
  return form;
}

/** the timer's button stays off, also when painted again, until the items were fetched after the answer: a second
 *  press would start or stop it twice */
export const timerOff = (timing, cid, fetchedAt) => timing?.cid === cid && !(timing.at && fetchedAt >= timing.at);

/**
 * One subtask's fields, each saving on its own (only that field, with if_match). A field the person may not change
 * is text (can_update: status and the timer; can_edit: the rest; can_assign: 負責).
 *   compact (the card editor's open row): 狀態 (6), 負責 (指派 / 改派 / ×), 預估（小時）, 開始 / 到期 (the time of day
 *     is kept; text and「由下層推算」when it has lower items), 工時 with ▶ / ■, the live clock and the note asked for after ■.
 *   not compact (the task window's facts grid; its status, timer and time log are elsewhere in the window): 負責,
 *     開始 / 到期 with the time of day, 優先, 工時 / 預估.
 * kit: { saver (subtaskSaver), people, kids(cid), fetchedAt, drafts (Map, kept across repaints), prompt() / setPrompt(v),
 *        reload(force) (after the timer or a time entry), repaint() (a refused value dropped) }
 * kit.picking is kept here: the 負責 search box that is open, { cid, text, box, left }, so that a repaint draws it again;
 * and kit.timing: { cid, at }, the subtask whose timer is being started or stopped (at: answered): see timerOff.
 */
export function subFields(card, c, { compact = false, kit }) {
  const s = c.task, sv = kit.saver;
  let fails = new Map(sv.failed(c.id));
  const shown = f => sv.view(c, f);
  const people = !!kit.people;
  const dk = f => `${f}:${c.id}`;
  const draft = f => kit.drafts?.get(dk(f));
  const keep = (inp, f) => {                         // typed but not saved yet: survives a repaint
    if (draft(f) != null) inp.value = draft(f);
    inp.addEventListener('input', () => kit.drafts?.set(dk(f), inp.value));
  };
  /** Esc: what was typed is dropped and the saved value is back before the row closes, so leaving the box
   *  (or a typed date waiting to be applied) sends nothing */
  const revert = (inp, f, saved) => inp.addEventListener('keydown', e => {
    if (e.key !== 'Escape' || ime(e)) return;
    // the task window: the first Esc only puts a typed value back; the next one closes the window
    if (!compact && (inp.value !== saved() || inp.validity?.badInput)) { e.preventDefault(); e.stopPropagation(); }
    inp.value = saved();
    kit.drafts?.delete(dk(f));
  });
  const allText = !s.can_update && !s.can_edit && !(people && s.can_assign);
  const box = el('div', { class: 'kb-sf' + (compact ? ' is-compact' : ' is-facts') + (allText && compact ? ' is-ro' : '') });
  const grid = el('div', { class: 'kb-sf-grid' });
  const ro = (text, cls = '') => el('span', { class: 'kb-sf-ro' + (cls ? ' ' + cls : ''), text });
  const field = (label, ctl, key, more = null, cls = '') =>
    el('div', { class: 'kb-sf-f' + (key && fails.has(key) && fails.get(key).kind !== 'conflict' ? ' is-invalid' : '') + (cls ? ' ' + cls : ''), dataset: key ? { f: key } : null },
      el('span', { class: 'kb-sf-l' }, label), ctl, more);

  // 狀態 (the task window has it in its header, as a menu)
  const stKey = shown('status') || 'new', st = STATUS[stKey] || STATUS.new;
  let stField = null;
  if (compact) {
    let stCtl;
    if (s.can_update) {
      stCtl = el('select', { class: 'select input-sm kb-sf-in', 'aria-label': _t('子任務狀態'), dataset: { k: dk('status') } },
        SUB_STATUSES.map(x => el('option', { value: x.key, text: stName(x) })));
      stCtl.value = stKey;
      stCtl.addEventListener('change', () => {
        const v = stCtl.value;
        if (canceledAbove(kit.above(c), v) || !confirmClosing(v, c.task.title, openBelow(kit.kids, c.id, k => k.task.status))) { stCtl.value = stKey; return; }
        sv.put(c, { status: v });
      });
    } else stCtl = el('span', { class: 'kb-sf-ro kb-sf-st', style: { '--c': st.color } }, el('span', { class: 'kb-sf-dot', 'aria-hidden': 'true' }), el('span', { text: stName(st) }));
    stField = field(_t('狀態'), stCtl, 'status');
  }

  // 負責 (only where people can be looked up)
  let whoField = null;
  if (people) {
    const who = el('div', { class: 'kb-sf-who' });
    const paintWho = () => {
      const cur = shown('assignee');
      const open = kit.picking?.cid === c.id && !kit.picking.left && s.can_assign ? kit.picking : null;
      if (open) {
        const shut = () => { kit.picking = null; paintWho(); who.querySelector('button')?.focus(); };
        const inp = TT.mentionInput(el('input', { class: 'input input-sm kb-sf-in', placeholder: _t('輸入姓名或帳號…'), 'aria-label': _t('指派負責人'), dataset: { k: dk('pick') } }), {
          onPick: p => { kit.picking = null; sv.put(c, { assignee: p.username }, { assignee: { username: p.username, name: TT.nameOf(p), department: p.department } }); shut(); },
        });
        inp.addEventListener('keydown', e => { if (e.key === 'Escape' && !ime(e)) { e.preventDefault(); e.stopPropagation(); shut(); } });
        inp.addEventListener('input', () => { open.text = inp.value; });
        inp.addEventListener('blur', () => {
          // a repaint takes the box away too, and draws a new one: only a box still in place was left by the person
          queueMicrotask(() => { if (open.box === inp && inp.isConnected && document.activeElement !== inp) open.left = true; });
          setTimeout(() => {
            if (kit.picking !== open || open.box !== inp || document.activeElement === inp) return;
            kit.picking = null;
            if (inp.isConnected) paintWho();
          }, 200);
        });
        inp.addEventListener('focus', () => { open.left = false; });
        inp.value = open.text;
        open.box = inp;
        who.replaceChildren(inp);
        setTimeout(() => {
          if (!inp.isConnected) return;
          inp.focus();
          if (inp.value) { inp.setSelectionRange(inp.value.length, inp.value.length); inp.dispatchEvent(new Event('input')); }     // drawn again: its list too
        }, 0);
        return;
      }
      const chip = cur ? el('span', { class: 'kb-sf-person' }, TT.avatar(cur, 18), el('span', { text: TT.nameOf(cur) })) : el('span', { class: 'kb-sf-ro is-muted', text: _t('未指派') });
      const x = s.can_assign && cur ? el('button', { class: 'kb-person-x', type: 'button', 'aria-label': _t('取消指派'), title: _t('取消指派'), html: svg('x'), dataset: { k: dk('unassign') } }) : null;
      x?.addEventListener('click', () => { sv.put(c, { assignee: '' }, { assignee: null }); paintWho(); who.querySelector('button')?.focus(); });
      const pick = s.can_assign ? el('button', { class: 'kb-link-btn kb-sf-pick', type: 'button', text: cur ? _t('改派') : _t('指派'), dataset: { k: dk('assign') } }) : null;
      pick?.addEventListener('click', () => { kit.picking = { cid: c.id, text: '', box: null, left: false }; paintWho(); });
      who.replaceChildren(...[chip, x, pick].filter(Boolean));
    };
    paintWho();
    whoField = field(_t('負責'), who, 'assignee');
  }

  // 優先 (the task window)
  let prField = null;
  if (!compact) {
    const pr = shown('priority') || 'normal';
    let prCtl;
    if (s.can_edit) {
      prCtl = el('select', { class: 'select input-sm kb-sf-in', 'aria-label': _t('優先'), dataset: { k: dk('priority') } }, PRIORITIES.map(([v, l]) => el('option', { value: v, text: l })));
      prCtl.value = pr;
      prCtl.addEventListener('change', () => sv.put(c, { priority: prCtl.value }));
    } else prCtl = ro((PRIORITIES.find(p => p[0] === pr) || PRIORITIES[1])[1], pr === 'high' ? 'is-high' : '');
    prField = field(_t('優先'), prCtl, 'priority');
  }

  // 預估（小時）
  const estMin = shown('estimate_minutes');
  const hours = m => (m ? String(+(m / 60).toFixed(2)) : '');
  let estCtl;
  if (s.can_edit) {
    estCtl = el('input', { class: 'input input-sm kb-sf-in kb-sf-num', type: 'number', min: '0', max: '1000', step: '0.5', placeholder: '—', inputmode: 'decimal',
      'aria-label': _t('預估（小時）'), dataset: { k: dk('est') }, value: hours(estMin) });
    keep(estCtl, 'est');
    revert(estCtl, 'est', () => hours(shown('estimate_minutes')));
    estCtl.addEventListener('change', () => {
      kit.drafts?.delete(dk('est'));
      const h = parseFloat(estCtl.value), v = Number.isFinite(h) && h > 0 ? Math.round(h * 60) : null;
      if (v !== (shown('estimate_minutes') || null)) sv.put(c, { estimate_minutes: v });
    });
  } else estCtl = ro(estMin ? fmtMin(estMin) : '—', 'is-mono');

  // 開始 / 到期: a subtask with lower items spans them (the server works the dates out); a milestone has no start.
  // The task window also sets the time of day (empty = by the end of that day).
  const derived = kit.kids(c.id).length > 0;
  const tm = timing({ status: stKey, due_at: shown('due_at') });
  const split = v => { const [d, t] = (v || '').split('T'); return [d || '', (t || '').slice(0, 5)]; };
  const dateField = (f, label) => {
    const v = shown(f);
    let ctl;
    if (derived) ctl = el('span', { class: 'kb-sf-ro is-mono' }, el('span', { text: v ? fmt(v) : '—' }), el('small', { class: 'kb-sf-hint', text: _t('由下層推算') }));
    else if (!compact && f === 'start_at' && shown('milestone')) ctl = el('span', { class: 'kb-sf-ro is-mono' }, el('span', { text: '—' }), el('small', { class: 'kb-sf-hint', text: _t('里程碑') }));
    else if (s.can_edit) {
      const date = el('input', { class: 'input input-sm kb-sf-in kb-sf-date', type: 'date', value: split(v)[0], 'aria-label': label, dataset: { k: dk(f) },
        title: compact && v?.includes('T') ? _t('時間 {0}（時間在任務視窗修改）', v.slice(11, 16)) : '' });
      keep(date, f);
      revert(date, f, () => split(shown(f))[0]);
      if (compact) {
        TT.onDateCommit(date, d => {
          kit.drafts?.delete(dk(f));
          const now = shown(f), val = d ? d + (now?.includes('T') ? now.slice(10) : '') : null;
          if (val !== (now || null)) sv.put(c, { [f]: val });
        });
        ctl = date;
      } else {
        const time = el('input', { class: 'input input-sm kb-sf-in kb-sf-clock-in', type: 'time', value: split(v)[1], dataset: { k: dk(f + '-t') },
          'aria-label': `${label} ${_t('時間')}`, title: _t('時間（選填；不填＝當天結束前）') });
        keep(time, f + '-t');
        revert(time, f + '-t', () => split(shown(f))[1]);
        const send = () => {
          kit.drafts?.delete(dk(f)); kit.drafts?.delete(dk(f + '-t'));
          const d = date.value, val = d ? d + (time.value ? `T${time.value}` : '') : null;
          if (val !== (shown(f) || null)) sv.put(c, { [f]: val });
        };
        TT.onDateCommit(date, send);
        let lastT = time.value;
        const commitT = () => { if (time.value === lastT) return; lastT = time.value; if (date.value) send(); else kit.drafts?.delete(dk(f + '-t')); };
        time.addEventListener('change', () => { if (document.activeElement !== time) commitT(); });
        time.addEventListener('blur', commitT);
        time.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); commitT(); } });
        ctl = el('div', { class: 'kb-sf-dt' }, date, time);
      }
    } else ctl = ro(v ? fmt(v, true) : '—', 'is-mono');
    return field(label, ctl, f, null, f === 'due_at' && tm.due === 'overdue' ? 'is-late' : '');
  };
  const startField = dateField('start_at', _t('開始')), dueField = dateField('due_at', _t('到期'));

  const spent = s.spent_minutes || 0, est = s.estimate_minutes || 0;
  const over = est && spent > est;
  if (!compact) {
    // 工時 / 預估: what was logged on this item / its estimate (the timer and the log are in the window's 工時 box)
    const te = el('div', { class: 'kb-sf-te' }, el('span', { class: 'kb-sf-ro is-mono' + (over ? ' is-over' : ''), text: `${fmtMin(spent)} /` }), estCtl,
      s.can_edit ? el('span', { class: 'kb-sf-ro is-mono', 'aria-hidden': 'true', text: 'h' }) : null);
    const list = [whoField, startField, dueField, prField, field(_t('工時 / 預估'), te, 'estimate_minutes')].filter(Boolean);
    grid.style.setProperty('--cols', String(list.length));
    grid.append(...list);
    box.append(grid);
  } else {
    grid.append(...[stField, whoField, field(s.can_edit ? _t('預估（小時）') : _t('預估'), estCtl, 'estimate_minutes'), startField, dueField].filter(Boolean));
    // 工時 with ▶ / ■ and the live clock
    const running = s.my_timer;
    const others = (s.entries || []).filter(e => e.running && !(running && e.id === running.id));
    const timerBtn = s.can_update && (running || !CLOSED.has(s.status))
      ? el('button', { class: 'btn btn-sm kb-sf-timer' + (running ? ' is-on' : ''), type: 'button', dataset: { k: dk('timer') }, text: running ? _t('■ 停止') : _t('▶ 計時'),
        title: running ? _t('停止計時並記下這段工時') : _t('開始計時（再按一次停止，工時自動記錄）') }) : null;
    if (timerBtn) timerBtn.disabled = timerOff(kit.timing, c.id, kit.fetchedAt);
    timerBtn?.addEventListener('click', async () => {
      timerBtn.disabled = true;
      const mine = kit.timing = { cid: c.id, at: 0 };
      try {
        const r = await api(`/api/tasks/${card.id}/comments/${c.id}/timer`, { method: 'POST', body: { action: running ? 'stop' : 'start', work_date: isoDay(now()) } });
        if (running && r?.entry) kit.setPrompt({ cid: c.id, entry: r.entry });     // stopped: ask what the time was for
      } catch (e) { toast(e.message, true); }
      mine.at = Date.now();
      await kit.reload(true);
      if (kit.timing === mine) kit.timing = null;
    });
    grid.append(field(_t('工時'), el('div', { class: 'kb-sf-time' },
      el('span', { class: 'kb-sf-ro is-mono' + (over ? ' is-over' : ''), text: fmtMin(spent) + (est ? ` / ${fmtMin(est)}` : '') }),
      running ? liveClock(running.elapsed, kit.fetchedAt) : null, timerBtn),
      null, others.length ? el('small', { class: 'kb-sf-hint', text: _t("{0} 計時中", others.map(e => TT.nameOf(e.user || {}) || _t('有人')).join(SEP)) }) : null));
    box.append(grid);
  }
  if (stKey === 'complete' && s.completed_at) box.append(el('p', { class: 'kb-sf-hint', text: _t("完成於 {0}", TT.utcLocalFull(s.completed_at)) }));

  // a refused save: the message, and what can be done about it (Esc puts the saved value back)
  const errRows = () => [...fails].map(([key, { err, kind }]) => {
    const drop = el('button', { class: 'kb-link-btn', type: 'button', text: _t('放棄這次修改') });
    drop.addEventListener('click', () => { sv.drop(c.id, key); kit.repaint(); });
    if (kind === 'conflict') {
      const f = err.detail?.field || key, cur = err.detail?.current || {};
      const mine = el('button', { class: 'btn btn-sm', type: 'button', text: _t('用我的') });
      const theirs = el('button', { class: 'btn btn-sm', type: 'button', text: _t('用對方的') });
      mine.addEventListener('click', () => sv.retry(c.id, key, true));
      theirs.addEventListener('click', () => { sv.drop(c.id, key); kit.reload(true); });
      return el('div', { class: 'kb-ed-conflict', role: 'alert' }, el('span', { text: _t('「{0}」剛被別人改成 {1}', SUB_NAMES[f] || f, subValue(f, cur[f])) }), el('span', { class: 'spacer' }), mine, theirs);
    }
    if (kind === 'net') {
      const again = el('button', { class: 'kb-link-btn', type: 'button', html: svg('refresh') + `<span>${TT.esc(_t('重試'))}</span>` });
      again.addEventListener('click', () => sv.retry(c.id, key));
      return el('div', { class: 'kb-ed-err', role: 'alert' }, el('span', { text: _t('⚠ 沒有存到（連不上伺服器），你的修改還在') }), again, drop);
    }
    return el('div', { class: 'kb-ed-err', role: 'alert' }, el('span', { text: _t('{0}：{1}', SUB_NAMES[key] || key, err.message) }), drop);
  });
  box.append(...errRows());
  // the task window keeps a pane as it is while a box in it has the focus (the start date refused while the
  // focus went on to its time box): the messages and red outlines come and go anyway, the boxes are not touched
  box.classList.add('kb-nav-live');
  const sigOf = m => JSON.stringify([...m].map(([k, f]) => [k, f.kind, f.err?.message]));
  box.live = () => {
    const now = new Map(sv.failed(c.id));
    if (sigOf(now) === sigOf(fails)) return;
    fails = now;
    box.querySelectorAll(':scope > .kb-ed-err, :scope > .kb-ed-conflict').forEach(n => n.remove());
    const form = box.querySelector(':scope > .kb-time-form');
    if (form) form.before(...errRows()); else box.append(...errRows());
    box.querySelectorAll('.kb-sf-f[data-f]').forEach(n => n.classList.toggle('is-invalid', fails.has(n.dataset.f) && fails.get(n.dataset.f).kind !== 'conflict'));
  };
  box.addEventListener('keydown', e => {
    if (e.key !== 'Escape' || ime(e) || e.defaultPrevented || !fails.size || TT.popupOpen(e.key)) return;
    e.preventDefault(); e.stopPropagation();
    [...fails.keys()].forEach(k => sv.drop(c.id, k));
    kit.repaint();
  });

  // the note asked for after ■ 停止
  const pr = kit.prompt?.();
  if (pr && pr.cid === c.id) {
    const form = timeForm(card.id, c, { entry: pr.entry, prompt: true,
      done: () => { kit.drafts?.delete(dk('note')); kit.setPrompt(null); return kit.reload(true); },
      cancel: () => { kit.drafts?.delete(dk('note')); kit.setPrompt(null); kit.repaint(); } });
    const note = form.querySelector('.kb-time-note-in');
    note.dataset.k = dk('note');                    // a repaint keeps what was typed and the focus
    keep(note, 'note');
    box.append(form);
  }
  return box;
}
