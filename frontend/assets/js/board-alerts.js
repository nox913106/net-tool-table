/* IPMS — task board: reminders: the 🔔 bell, desktop notifications, 「週期工作到期」 and the daily overdue list. */

import { STATUS, CLOSED, SEP, tasks, settings, bells, now, openSubs, confirmClosing, started, notes } from './board-core.js';
import { isPast, dueMoment, remindMoment, fmt, isoDate, nextDue, repeatText, closeMoment, timing } from './board-dates.js';
import { complete, openTask } from './board-data.js';
import { openEditor } from './board-editor.js';

const { api, el, svg, toast, store } = TT;

// ---------------------------------------------------------------- alerts
/** Cards that need attention: overdue, due today, reminder time passed, or should have started */
export function alerts(at = now()) {
  const list = [];
  for (const card of tasks) {                                     // subtasks assigned to me, on any card I can see
    for (const sub of card.subtasks?.mine || []) {
      if (CLOSED.has(card.status)) continue;
      const t = { id: card.id, sub: sub.id, title: _t('{0}（{1}）', sub.title, card.title), status: sub.status, due_at: sub.due_at, start_at: sub.start_at, remind: sub.remind ?? null };
      const tm = timing(t, at);
      const rm = remindMoment(t);
      if (tm.due === 'overdue') list.push({ t, card, kind: 'overdue', text: _t('子任務') + tm.dueText, rank: 0 });
      else if (rm && at >= rm) list.push({ t, card, kind: 'remind', text: _t('子任務') + (tm.dueText || _t("{0} 到期", fmt(t.due_at))), rank: 1 });
      else if (tm.due === 'today') list.push({ t, card, kind: 'today', text: _t('子任務') + tm.dueText, rank: 2 });
      else if (tm.start === 'due') list.push({ t, card, kind: 'start', text: _t("子任務開始日 {0}，還在 New", fmt(t.start_at)), rank: 3 });
    }
  }
  for (const t of tasks) {
    if (CLOSED.has(t.status) || t.mine === false) continue;     // admins see every card, but are reminded of their own
    const tm = timing(t, at);
    const rm = remindMoment(t);
    if (tm.due === 'overdue') list.push({ t, kind: 'overdue', text: tm.dueText, rank: 0 });
    else if (rm && at >= rm) list.push({ t, kind: 'remind', text: tm.dueText || _t("{0} 到期", fmt(t.due_at)), rank: 1 });
    else if (tm.due === 'today') list.push({ t, kind: 'today', text: tm.dueText, rank: 2 });
    else if (tm.start === 'due') list.push({ t, kind: 'start', text: _t("開始日 {0}，還在 New", fmt(t.start_at)), rank: 3 });
  }
  return list.sort((a, b) => a.rank - b.rank || (dueMoment(a.t.due_at) || 0) - (dueMoment(b.t.due_at) || 0));
}
const alertKey = a => [a.t.id + (a.t.sub ? `.${a.t.sub}` : ''), a.kind, a.t.due_at || '', a.t.start_at || '', a.t.remind ?? ''].join('|');
const KIND = { overdue: _t('已逾期'), remind: _t('到期提醒'), today: _t('今天到期'), start: _t('該開始了') };

let firstCheck = true;
export function refreshAlerts() {
  const list = alerts();
  const unread = notes.filter(n => !n.read).length;
  document.querySelectorAll('[data-board-badge]').forEach(b => { b.textContent = list.length + unread; b.hidden = !(list.length + unread); });
  bells.forEach(f => f(list));
  notify(list);
  checkClosePrompts();
}

// ----------------------------------------------- recurring: "close it?" prompt
let prompting = null;                                   // { id, due, close }
const snoozed = (t, at) => { const z = store.get('board-snooze', {})[t.id]; return z && z.due === t.due_at && z.until > at.getTime(); };
function snooze(t, minutes) {
  const all = store.get('board-snooze', {});
  for (const [k, v] of Object.entries(all)) if (v.until < Date.now()) delete all[k];   // tidy
  all[t.id] = { due: t.due_at, until: Date.now() + minutes * 60000 };
  store.set('board-snooze', all);
}
function dueForClose(at = now()) {
  return tasks.filter(t => t.mine !== false && t.repeat && t.due_at && !CLOSED.has(t.status) && at >= closeMoment(t) && !snoozed(t, at))
    .sort((a, b) => closeMoment(a) - closeMoment(b));
}
function checkClosePrompts() {
  if (!started) return;
  if (prompting) {
    const t = tasks.find(x => x.id === prompting.id);
    if (!t || CLOSED.has(t.status) || t.due_at !== prompting.due) prompting.close();   // closed elsewhere
    return;
  }
  if (document.querySelector('.modal:not([hidden])')) return;                        // never interrupt another dialog
  const t = dueForClose()[0];
  if (t) showClosePrompt(t);
  else checkOverdueDaily();
}

// ------------------------------------- one-off cards past due: daily reminder
const overdueOpen = () => tasks.filter(t => t.mine !== false && !t.repeat && t.due_at && !CLOSED.has(t.status) && isPast(t.due_at))
  .sort((a, b) => a.due_at.localeCompare(b.due_at));
function remindTimeToday(at = now()) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(settings.board_overdue_remind_time || '') || [0, 9, 30];
  return new Date(at.getFullYear(), at.getMonth(), at.getDate(), Number(m[1]), Number(m[2]));
}
function checkOverdueDaily() {
  const at = now();
  const list = overdueOpen();
  if (!list.length || at < remindTimeToday(at) || store.get('board-overdue-day') === isoDate(at)) return;
  if (document.querySelector('.modal:not([hidden])')) return;
  showOverdueDialog(list);
}

function showOverdueDialog(list) {
  store.set('board-overdue-day', isoDate(now()));            // once a day (also when the page is reloaded)
  const rows = el('div', { class: 'kb-od-list' });
  const paintRows = () => {
    const open = overdueOpen().filter(t => list.some(x => x.id === t.id));
    if (!open.length) { close(); toast(_t('過期的卡片都結案了 🎉')); return; }
    count.textContent = open.length;
    rows.replaceChildren(...open.map(t => {
      const tm = timing(t);
      const doneBtn = el('button', { class: 'btn btn-sm btn-primary', type: 'button', html: svg('check') + _t('結案') });
      const openBtn = el('button', { class: 'btn btn-sm', type: 'button', html: svg('edit') + _t('開啟') });
      doneBtn.addEventListener('click', async () => {
        doneBtn.disabled = openBtn.disabled = true;
        try { if (await complete(t)) paintRows(); else doneBtn.disabled = openBtn.disabled = false; } catch (err) { toast(err.message, true); doneBtn.disabled = openBtn.disabled = false; }
      });
      openBtn.addEventListener('click', () => { close(); openEditor(t); });
      return el('div', { class: 'kb-od-row' },
        el('div', { class: 'kb-od-text' },
          el('strong', {}, t.priority === 'high' ? el('span', { class: 'kb-flag', html: svg('flag') }) : null, t.title),
          el('span', { class: 'kb-od-meta' },
            el('span', { class: 'kb-chip due-overdue', html: svg('clock') + `<span>${tm.dueText}</span>` }),
            el('span', { text: _t("到期 {0} · {1}", fmt(t.due_at, true), STATUS[t.status]?.zh || '') }))),
        el('div', { class: 'kb-od-actions' }, openBtn, doneBtn));
    }));
  };
  const count = el('span', { class: 'badge badge-alert' });
  const ok = el('button', { class: 'btn btn-primary', type: 'button', text: _t('知道了') });
  const goBoard = el('a', { class: 'btn btn-ghost', href: '/#/board', html: svg('kanban') + _t('開啟看板') });
  const time = settings.board_overdue_remind_time || '09:30';
  const wrap = el('div', { class: 'modal kb-close kb-od' },
    el('div', { class: 'modal-card kb-close-card kb-od-card', role: 'alertdialog', 'aria-modal': 'true', 'aria-label': _t('過期未結案提醒') },
      el('div', { class: 'modal-head' }, el('h3', { html: svg('bell') + _t('過期未結案提醒') }), count),
      el('div', { class: 'modal-body' },
        el('p', { class: 'kb-close-q', text: _t('這些卡片已經過了到期日，還沒結案：') }),
        rows,
        el('p', { class: 'hint', text: _t("每天 {0} 會再提醒一次，直到結案為止。若要延後，請在卡片裡改到期日。", time) })),
      el('div', { class: 'modal-foot' }, goBoard, el('span', { class: 'spacer' }), ok)));
  function close() {
    if (!wrap.isConnected) return;
    wrap.remove();
    document.removeEventListener('keydown', onKey);
    if (!document.querySelector('.modal:not([hidden])')) document.body.classList.remove('modal-open');
  }
  const onKey = e => { if (e.key === 'Escape') close(); };
  ok.addEventListener('click', close);
  goBoard.addEventListener('click', close);
  document.addEventListener('keydown', onKey);
  document.body.append(wrap);
  document.body.classList.add('modal-open');
  paintRows();
  setTimeout(() => ok.focus(), 30);
  if (canNotify()) {
    const n = new Notification(_t("過期未結案：{0} 張卡片", list.length), {
      body: list.slice(0, 4).map(t => '• ' + _t('{0}（{1}）', t.title, timing(t).dueText)).join('\n') + (list.length > 4 ? '\n…' : ''),
      tag: 'tt-overdue-daily', icon: '/assets/app/icon-192.png', requireInteraction: true,
    });
    n.onclick = () => { window.focus(); n.close(); };
  }
}

function showClosePrompt(t) {
  const tm = timing(t);
  const next = nextDue(t.due_at, t.repeat, t.repeat_every || 1);
  const waiting = dueForClose().length - 1;
  const later = el('button', { class: 'btn btn-ghost', type: 'button', html: svg('clock') + _t('1 小時後再問') });
  const open = el('button', { class: 'btn', type: 'button', html: svg('edit') + _t('開啟卡片') });
  const done = el('button', { class: 'btn btn-primary', type: 'button', html: svg('check') + _t('結案並排下一次') });
  const wrap = el('div', { class: 'modal kb-close' },
    el('div', { class: 'modal-card kb-close-card', role: 'alertdialog', 'aria-modal': 'true', 'aria-label': _t('週期工作到期') },
      el('div', { class: 'modal-head' }, el('h3', { html: svg('repeat') + _t('週期工作到期') })),
      el('div', { class: 'modal-body' },
        el('div', { class: 'kb-close-title' }, t.priority === 'high' ? el('span', { class: 'kb-flag', html: svg('flag') }) : null, el('strong', { text: t.title })),
        t.description ? TT.richText(t.description, [t.owner, ...(t.assignees || []), ...(t.mentions || [])], { cls: 'kb-close-desc' }) : null,
        el('div', { class: 'kb-chips' },
          el('span', { class: `kb-chip due-${tm.due || 'later'}`, html: svg('clock') + `<span>${tm.dueText || fmt(t.due_at)}</span>` }),
          el('span', { class: 'kb-chip repeat', html: svg('repeat') + `<span>${repeatText(t.repeat, t.repeat_every, t.due_at)}</span>` })),
        el('p', { class: 'kb-close-q', text: _t('這一次完成了嗎？') }),
        el('p', { class: 'hint', text: _t("結案後這張會移到「Complete」，並自動複製一張到「週期工作」，到期日 {0}。", fmt(next, true)) }),
        waiting > 0 ? el('p', { class: 'hint', text: _t("還有 {0} 張週期工作等你確認。", waiting) }) : null),
      el('div', { class: 'modal-foot' }, later, el('span', { class: 'spacer' }), open, done)));

  const close = () => {
    wrap.remove();
    document.removeEventListener('keydown', onKey);
    if (!document.querySelector('.modal:not([hidden])')) document.body.classList.remove('modal-open');
    prompting = null;
    setTimeout(checkClosePrompts, 400);                 // next one in the queue
  };
  const onKey = e => { if (e.key === 'Escape') { snooze(t, 60); close(); } };
  prompting = { id: t.id, due: t.due_at, close };
  later.addEventListener('click', () => { snooze(t, 60); close(); toast(_t('1 小時後會再問一次')); });
  open.addEventListener('click', () => { snooze(t, 10); close(); openEditor(t); });
  done.addEventListener('click', async () => {
    if (!confirmClosing('complete', t.title, openSubs(t))) return;
    [done, later, open].forEach(b => { b.disabled = true; });
    done.innerHTML = svg('check') + _t('處理中…');
    try { await complete(t, true); close(); } catch (err) { toast(err.message, true); [done, later, open].forEach(b => { b.disabled = false; }); }
  });
  document.addEventListener('keydown', onKey);
  document.body.append(wrap);
  document.body.classList.add('modal-open');
  setTimeout(() => done.focus(), 30);

  // desktop notification once per occurrence
  const key = `${t.id}|${t.due_at}`;
  const told = store.get('board-close-told', []);
  if (canNotify() && !told.includes(key)) {
    const n = new Notification(_t("週期工作到期：{0}", t.title), { body: _t('這一次完成了嗎？點這裡結案並排下一次。'), tag: 'tt-close-' + key, icon: '/assets/app/icon-192.png', requireInteraction: true });
    n.onclick = () => { window.focus(); n.close(); };
    store.set('board-close-told', [...told.slice(-50), key]);
  }
}

export function canNotify() {
  return settings.board_notify !== false && 'Notification' in window && Notification.permission === 'granted';
}
function notify(list) {
  const seen = new Set(store.get('board-notified', []));
  const fresh = list.filter(a => !seen.has(alertKey(a)));
  store.set('board-notified', list.map(alertKey));     // only keep what is still active
  if (!fresh.length) { firstCheck = false; return; }
  const open = () => { window.focus(); if (location.pathname === '/') location.hash = '#/board'; else location.href = '/#/board'; };
  // on page load, one summary instead of a burst
  if (firstCheck && fresh.length > 1) {
    const title = _t("{0} 個待辦需要注意", fresh.length);
    const body = fresh.slice(0, 4).map(a => _t('{0}：{1}', KIND[a.kind], a.t.title)).join('\n') + (fresh.length > 4 ? '\n…' : '');
    if (canNotify()) { const n = new Notification(title, { body, tag: 'tt-board-summary', icon: '/assets/app/icon-192.png' }); n.onclick = open; }
    else toast(`🔔 ${title}`);
  } else {
    fresh.forEach(a => {
      if (canNotify()) {
        const n = new Notification(_t('{0}：{1}', KIND[a.kind], a.t.title), { body: a.text, tag: 'tt-' + alertKey(a), icon: '/assets/app/icon-192.png' });
        n.onclick = open;
      } else toast(_t('🔔 {0}：{1}（{2}）', KIND[a.kind], a.t.title, a.text));
    });
  }
  firstCheck = false;
}

/** Ask once for desktop notifications (must come from a click) */
export function askPermission(quiet = false) {
  if (settings.board_notify === false || !('Notification' in window) || Notification.permission !== 'default') return;
  if (quiet && store.get('board-asked')) return;
  store.set('board-asked', true);
  Notification.requestPermission().then(p => {
    bells.forEach(f => f(alerts()));
    if (p === 'granted') toast(_t('已開啟桌面通知：到期與提醒時間到會通知你'));
  }).catch(() => {});
}

// ------------------------------------------------------------------- bell
export function mountBell(btn) {
  btn.hidden = false;
  btn.innerHTML = svg('bell');
  const badge = el('span', { class: 'bell-badge', dataset: { boardBadge: '' }, hidden: true });
  btn.append(badge);
  let pop = null;
  const close = () => { pop?.remove(); pop = null; document.removeEventListener('mousedown', outside); document.removeEventListener('keydown', esc); };
  const outside = e => { if (pop && !pop.contains(e.target) && !btn.contains(e.target)) close(); };
  const esc = e => { if (e.key === 'Escape') close(); };

  const paint = list => {
    const unread = notes.filter(n => !n.read);
    btn.title = [list.length && _t("{0} 個待辦需要注意", list.length), unread.length && _t("{0} 則新通知", unread.length)].filter(Boolean).join(SEP) || _t('待辦提醒');
    btn.classList.toggle('has-alerts', list.length + unread.length > 0);
    if (!pop) return;
    const noteRows = notes.slice(0, 12).map(n => {
      const row = el('button', { class: 'bell-item bell-note' + (n.read ? ' is-read' : ''), type: 'button' },
        el('span', { class: 'bell-kind kind-note', html: svg(['aipm', 'aipm_my', 'aipm_close'].includes(n.kind) ? 'sparkles' : n.kind === 'comment' ? 'message' : n.kind === 'assigned' ? 'user' : n.kind === 'subtask' ? 'check' : ['project', 'card'].includes(n.kind) ? 'flag' : 'users') }),
        el('span', { class: 'bell-text' }, el('strong', { text: n.text }), el('small', { text: TT.utcLocalShort(n.created_at) })));
      row.addEventListener('click', async () => {
        close();
        if (!n.read) { n.read = 1; api('/api/notifications/read', { method: 'POST', body: { ids: [n.id] } }).catch(() => {}); refreshAlerts(); }
        if (n.kind === 'aipm' && n.task_id && window.TTAIPM) { TTAIPM.open(n.task_id); return; }
        if (n.kind === 'aipm_my') { location.hash = '#/aipm'; return; }
        if (n.kind === 'aipm_close') { location.hash = '#/aipm/closures'; return; }
        if (n.kind === 'project') { if (n.task_id) location.hash = `#/project/${n.task_id}`; else { TT.store.set('projects-tab', 'load'); location.hash = '#/projects'; } return; }
        openTask(n.task_id);
      });
      return row;
    });
    const readAll = unread.length ? el('button', { class: 'section-link', type: 'button', text: _t('全部已讀') }) : null;
    readAll?.addEventListener('click', async () => {
      notes.forEach(n => { n.read = 1; });
      api('/api/notifications/read', { method: 'POST', body: {} }).catch(() => {});
      refreshAlerts();
    });
    const perm = 'Notification' in window && settings.board_notify !== false ? Notification.permission : 'n/a';
    const items = list.length ? list.map(a => {
      const row = el('button', { class: `bell-item kind-${a.kind}`, type: 'button' },
        el('span', { class: 'bell-kind', text: KIND[a.kind] }),
        el('span', { class: 'bell-text' }, el('strong', { text: a.t.title }), el('small', { text: a.text })));
      row.addEventListener('click', () => { close(); openEditor(a.card || a.t); });
      return row;
    }) : [el('div', { class: 'bell-empty', text: _t('目前沒有需要注意的待辦 🎉') })];
    const enable = perm === 'default' ? el('button', { class: 'btn btn-sm', type: 'button', html: svg('bell') + _t('開啟桌面通知') }) : null;
    enable?.addEventListener('click', () => askPermission());
    const permHint = perm === 'denied' ? el('p', { class: 'hint', text: _t('瀏覽器已封鎖通知：點網址列左側的圖示可以重新允許。') })
      : perm === 'n/a' && 'Notification' in window ? null
      : !('Notification' in window) || !window.isSecureContext ? el('p', { class: 'hint', text: _t('這個連線無法使用桌面通知（需要 HTTPS 或本機），提醒會顯示在頁面上。') }) : null;
    const go = el('a', { class: 'btn btn-sm btn-ghost', href: '/#/board', html: svg('kanban') + _t('開啟看板') });
    go.addEventListener('click', close);
    pop.replaceChildren(...[      // DOM replaceChildren() would print a null as the text "null"
      noteRows.length ? el('div', { class: 'bell-head' }, el('strong', { text: _t('通知') }), readAll || el('span', { class: 'badge', text: '0' })) : null,
      noteRows.length ? el('div', { class: 'bell-list bell-notes' }, noteRows) : null,
      el('div', { class: 'bell-head' }, el('strong', { text: _t('待辦提醒') }), el('span', { class: 'badge', text: list.length })),
      el('div', { class: 'bell-list' }, items),
      permHint,
      el('div', { class: 'bell-foot' }, enable, el('span', { class: 'spacer' }), go)].filter(Boolean));
  };
  btn.addEventListener('click', () => {
    if (pop) return close();
    pop = el('div', { class: 'bell-pop glass', role: 'dialog', 'aria-label': _t('待辦提醒') });
    document.body.append(pop);
    const r = btn.getBoundingClientRect();
    pop.style.top = `${r.bottom + 8}px`;
    pop.style.right = `${Math.max(8, Math.min(window.innerWidth - r.right - 8, window.innerWidth - pop.offsetWidth - 8))}px`;   // under the bell, never past the left edge (phones)
    paint(alerts());
    setTimeout(() => { document.addEventListener('mousedown', outside); document.addEventListener('keydown', esc); }, 0);
  });
  bells.add(paint);
  paint(alerts());
}
