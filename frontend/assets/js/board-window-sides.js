/* IPMS — task board, task window: time, schedule, reminder and files of the chosen item. */
import { CLOSED, DOT, now, REMINDS, SEP } from './board-core.js';
import { dayDiff, fmt, fmtMin, fmtMoment, isoDay, parse, remindMoment, timing } from './board-dates.js';
import { openTask } from './board-data.js';
import { localItem, pickFiles, thumbs } from './board-files.js';
import { dayNum, ganttRows, scheduleBlock, TIPS } from './board-schedule.js';
import { liveClock, timeForm, timerOff } from './board-subtask.js';
import { openTaskWindow } from './board-window.js';

const { api, el, svg, toast } = TT;

/** The boxes beside it: time, schedule, reminder, files. */
export function windowSides(nav) {
  const { people, base, drafts, uploads, cardNow, hist, short, byId, V, nameOf, treeMinutes, put, flash, paintAll, go, refreshNow, roText, sideBox, timeBar } = nav;

  // ---- side: 工時 (bar, own + below, the clock, ▶ / ■ and the note asked after it, + 記錄, the log)
  function timeSection(c) {
    const s = c.task, spent = s.spent_minutes || 0, est = V(c, 'estimate_minutes') || 0, running = s.my_timer;
    const all = treeMinutes(c.id), code = nameOf(c);
    const others = (s.entries || []).filter(e => e.running && !(running && e.id === running.id));
    const can = s.can_update && !hist() && (running || !CLOSED.has(V(c, 'status') || 'new'));
    const btns = can ? (() => {
      const tb = el('button', { class: 'btn btn-sm kb-nav-timer' + (running ? ' is-on' : ''), type: 'button', dataset: { k: `timer:${c.id}` },
        text: running ? _t('■ 停止計時') : _t('▶ 計時'), title: running ? _t('停止計時並記下這段工時') : _t('開始計時（再按一次停止，工時自動記錄）') });
      tb.disabled = timerOff(nav.timing, c.id, nav.fetchedAt);
      tb.addEventListener('click', async () => {
        tb.disabled = true;
        const mine = nav.timing = { cid: c.id, at: 0 };
        try {
          const r = await api(`${base}/${c.id}/timer`, { method: 'POST', body: { action: running ? 'stop' : 'start', work_date: isoDay(now()) } });
          if (running && r?.entry) { nav.prompt = { cid: c.id, entry: r.entry }; if (nav.cur === c.id) nav.focusNext = `tn:${c.id}`; } else if (nav.cur === c.id) nav.focusNext = `timer:${c.id}`;      // not when the person went on
          flash(running ? _t('已停止計時：{0}', code) : _t('開始計時：{0}', code));
        } catch (e) { toast(e.message, true); }
        mine.at = Date.now();
        await refreshNow(true);
        if (nav.timing === mine) nav.timing = null;
      });
      const add = el('button', { class: 'btn btn-sm btn-ghost kb-nav-addtime', type: 'button', dataset: { k: `addtime:${c.id}` }, 'aria-expanded': String(nav.timeOpen === c.id), text: _t('＋ 記錄') });
      add.addEventListener('click', () => { nav.timeOpen = nav.timeOpen === c.id ? null : c.id; nav.editEntry = null; nav.focusNext = nav.timeOpen ? `th:${c.id}` : `addtime:${c.id}`; paintAll(true); });
      return el('div', { class: 'kb-nav-btns is-split' }, tb, add);
    })() : null;
    const form = (() => {
      const { prompt, editEntry } = nav, adding = nav.timeOpen === c.id;
      const which = prompt?.cid === c.id ? 'prompt' : editEntry?.cid === c.id ? 'edit' : adding ? 'new' : null;
      if (!which) return null;
      const entry = which === 'prompt' ? prompt.entry : which === 'edit' ? editEntry.entry : null;
      const of = p => `${p}:${c.id}${entry ? `:${entry.id}` : ''}`;        // typed for this entry, not for another one of the same item
      // answered after the person went on to another form: that one stays open
      const close_ = () => {
        ['th', 'tm', 'td', 'tn'].forEach(p => drafts.delete(of(p)));
        if (which === 'prompt' && nav.prompt === prompt) nav.prompt = null;
        if (which === 'edit' && nav.editEntry === editEntry) nav.editEntry = null;
        if (which === 'new' && nav.timeOpen === c.id) { nav.timeOpen = null; nav.focusNext = `addtime:${c.id}`; }
      };
      const f = timeForm(nav.card.id, c, { entry, prompt: which === 'prompt',
        done: () => { close_(); flash(which === 'edit' ? _t('已儲存：{0}', `${code} ${_t('工時')}`) : _t('已記錄工時：{0}', code)); return refreshNow(true); },
        cancel: () => { close_(); if (which === 'prompt') nav.focusNext = `timer:${c.id}`; paintAll(true); } });
      f.classList.add('kb-nav-editing');
      const ins = f.querySelectorAll('input');           // hours, minutes, date, note: kept across repaints
      ['th', 'tm', 'td', 'tn'].forEach((p, i) => {
        const inp = ins[i], k = of(p);
        if (!inp) return;
        inp.dataset.k = `${p}:${c.id}`;
        if (drafts.has(k)) inp.value = drafts.get(k);
        inp.addEventListener('input', () => drafts.set(k, inp.value));
      });
      return f;
    })();
    const log = (s.entries || []).map(e => {
      const ed = e.can_delete && !e.running && !hist() ? el('button', { class: 'kb-comment-del', type: 'button', title: _t('修改'), 'aria-label': _t('修改'), dataset: { k: `te:${e.id}` }, html: svg('edit') }) : null;
      const del = e.can_delete && !e.running && !hist() ? el('button', { class: 'kb-comment-del', type: 'button', title: _t('刪除'), 'aria-label': _t('刪除'), dataset: { k: `tx:${e.id}` }, html: svg('trash') }) : null;
      ed?.addEventListener('click', () => { nav.editEntry = { cid: c.id, entry: e }; nav.timeOpen = null; nav.focusNext = `tn:${c.id}`; paintAll(true); });
      del?.addEventListener('click', async () => {
        if (!confirm(_t('刪除這筆工時？'))) return;
        try { await api(`${base}/${c.id}/time/${e.id}`, { method: 'DELETE' }); flash(_t('已刪除工時')); await refreshNow(true); } catch (err) { toast(err.message, true); }
      });
      return el('div', { class: 'kb-nav-log' },
        el('span', { class: 'kb-nav-mono', text: e.work_date ? short(e.work_date) : '' }),
        el('b', { class: 'kb-nav-mono', text: e.running ? _t('計時中…') : fmtMin(e.minutes) }),
        el('span', { class: 'kb-nav-lognote' + (e.note ? '' : ' is-empty'), text: e.note || (e.running ? '' : _t('（沒有說明）')) }),
        people && e.user ? el('span', { class: 'kb-nav-logwho', text: TT.nameOf(e.user) }) : null, ed, del);
    });
    return el('section', { class: 'kb-nav-sbox kb-nav-time' },
      el('div', { class: 'kb-nav-time-head' }, el('h2', { class: 'kb-nav-h2', text: _t('工時') }), TT.helpTip(TIPS.timelog),
        el('span', { class: 'kb-nav-mono' + (est && spent > est ? ' is-over' : ''), text: `${fmtMin(spent)} / ${est ? fmtMin(est) : '—'}` })),
      timeBar(spent, est),
      all > spent ? el('p', { class: 'kb-nav-hint', text: _t('含下層 {0}', fmtMin(all)) }) : null,
      running ? el('div', { class: 'kb-nav-running' }, el('span', { text: _t('計時中') }), liveClock(running.elapsed, nav.fetchedAt)) : null,
      others.length ? el('p', { class: 'kb-nav-hint', text: _t('{0} 計時中', others.map(e => TT.nameOf(e.user || {}) || _t('有人')).join(SEP)) }) : null,
      btns, form,
      log.length ? el('div', { class: 'kb-nav-logs' }, log) : el('p', { class: 'kb-nav-hint', text: _t('還沒有工時紀錄') }));
  }

  // ---- side: 排程 (milestone, predecessors with their lag, 共用時段, 實際開始, baseline); a predecessor is a link
  function schedState(c) {
    const st = V(c, 'status') || 'new', due = V(c, 'due_at'), tm = timing({ status: st, due_at: due });
    if (st === 'complete') return [_t('已完成'), 'is-ok'];
    if (st === 'canceled' || !due) return ['', ''];
    if (tm.due === 'overdue') return [_t('延誤 {0} 天', Math.max(1, dayDiff(now(), parse(due).date))), 'is-late'];
    const slip = c.task.base_due ? dayNum(due) - dayNum(c.task.base_due) : 0;
    return slip > 0 ? [_t('延誤 {0} 天', slip), 'is-late'] : [_t('準時'), 'is-ok'];
  }
  function schedSection(c) {
    const s = c.task, [state, cls] = schedState(c);
    return sideBox('kb-nav-sched', nav.schedOpen, () => { nav.schedOpen = !nav.schedOpen; TT.store.set('kb-nav-sched-open', nav.schedOpen); nav.focusNext = 'toggle:kb-nav-sched'; paintAll(true); },
      _t('排程（甘特）'), state, cls, () => scheduleBlock({ key: `s:${c.id}`, editable: !!s.can_edit && !hist(), onDep: goDep, sub: !!s.can_edit && !hist() && cardNow().can_edit !== false,
        item: { ...s, milestone: !!V(c, 'milestone'), deps: V(c, 'deps') || [], win: V(c, 'win') ?? null, started_at: V(c, 'started_at') ?? null, due_at: V(c, 'due_at'),
          start_at: V(c, 'start_at') ?? null, base_start: V(c, 'base_start') ?? null, base_due: V(c, 'base_due') ?? null },
        onChange: (part, all) => {
          if (part.milestone && !V(c, 'due_at')) { toast(_t('里程碑需要到期日'), true); paintAll(true); return; }
          put(c, part, part.deps ? { deps: all.deps } : part);       // the predecessors keep their names on screen
        } }).el, TIPS.sched);
  }
  /** a predecessor: in this card, go there; a subtask of another card: its task window; a card: its editor */
  async function goDep(d) {
    const m = /^([ts]):(\d+)$/.exec(d.key || '');
    if (!m) return;
    const id = Number(m[2]);
    if (m[1] === 't') { if (id === nav.card.id) go(null); else nav.requestClose(() => openTask(id)); return; }
    if (byId(id)) { go(id); return; }
    let cardId = d.card;
    if (!cardId) cardId = (await ganttRows().catch(() => [])).find(r => r.id === id)?.card;
    if (cardId) nav.requestClose(() => openTaskWindow(cardId, id)); else toast(_t('找不到這個前置任務'), true);
  }

  // ---- side: 提醒與附件
  function remindSection(c) {
    const s = c.task, rv = V(c, 'remind'), due = V(c, 'due_at');
    const files = [...(c.images || []), ...(uploads.get(c.id) || []).filter(x => !(c.images || []).some(y => y.id && y.id === x.id))];
    const rText = rv == null ? _t('不提醒') : (REMINDS.find(r => r[0] === String(rv)) || [, String(rv)])[1];
    const canFiles = !!c.can_edit_body && !hist();
    const body = () => {
      let ctl;
      if (s.can_edit && !hist()) {
        ctl = el('select', { class: 'select input-sm', 'aria-label': _t('提醒'), dataset: { k: `remind:${c.id}` }, disabled: !due },
          REMINDS.map(([v, l]) => el('option', { value: v, text: l })));
        ctl.value = rv == null ? '' : String(rv);
        ctl.addEventListener('change', () => put(c, { remind: ctl.value === '' ? null : Number(ctl.value) }));
      } else ctl = roText(rText);
      const hintOf = (d, r) => {
        const rm = d ? remindMoment({ due_at: d, remind: r ?? null }) : null;
        return d ? _t('到期：{0}{1} · {2}', fmt(d, true), d.includes('T') ? '' : _t('（當天結束前）'), rm ? _t('提醒：') + fmtMoment(rm) : _t('不提醒')) : _t('沒有到期日就不會提醒');
      };
      const hint = el('p', { class: 'kb-nav-hint kb-nav-live', text: hintOf(due, rv) });
      // the due date was changed while a box keeps the pane from repainting: the hint and the select follow it
      hint.live = () => { const d = V(c, 'due_at'); hint.textContent = hintOf(d, V(c, 'remind')); if (ctl.tagName === 'SELECT') ctl.disabled = !d; };
      const add = canFiles ? el('button', { class: 'btn btn-sm', type: 'button', dataset: { k: `addfile:${c.id}` }, html: svg('paperclip') + TT.esc(_t('＋ 附加檔案')) }) : null;
      add?.addEventListener('click', () => pickFiles(list => addFiles(c, list)));
      return el('div', { class: 'kb-nav-remind' },
        el('label', { class: 'kb-nav-field' }, el('span', { class: 'kb-sf-l' }, _t('提醒'), TT.helpTip(TIPS.remind)), ctl),
        hint,
        el('div', { class: 'kb-nav-field' }, el('span', { class: 'kb-sf-l', text: _t('附件') }),
          files.length ? thumbs(files, { size: 'sm', onRemove: canFiles ? im => removeFile(c, im) : null }) : el('span', { class: 'kb-nav-hint', text: _t('沒有附件') })),
        add ? el('div', { class: 'kb-nav-btns is-start' }, add, el('span', { class: 'kb-nav-hint', text: _t('也可以貼上（Ctrl+V）或拖進來；加入後立即儲存') })) : null);
    };
    return sideBox('kb-nav-remindbox', nav.remindOpen, () => { nav.remindOpen = !nav.remindOpen; TT.store.set('kb-nav-remind-open', nav.remindOpen); nav.focusNext = 'toggle:kb-nav-remindbox'; paintAll(true); },
      _t('提醒與附件'), `${rText}${DOT}${_t('附件 {0}', files.length)}`, '', body);
  }
  async function addFiles(c, list) {
    if (!uploads.has(c.id)) uploads.set(c.id, []);
    const arr = uploads.get(c.id);
    nav.remindOpen = true;
    for (const f of list) {
      const item = { ...localItem(f), file: null, uploading: true };
      arr.push(item);
      paintAll();
      try {
        const form = new FormData();
        form.append('file', f, f.name || 'image.png'); form.append('target', 'comment'); form.append('comment_id', String(c.id));
        Object.assign(item, await api(`/api/tasks/${nav.card.id}/images`, { method: 'POST', form }), { uploading: false });
        flash(_t('已附加：{0}', f.name || _t('圖片')));
      } catch (e) { toast(e.message, true); arr.splice(arr.indexOf(item), 1); }
    }
    await refreshNow();
    uploads.set(c.id, arr.filter(x => x.uploading));
    paintAll();
  }
  async function removeFile(c, im) {
    if (!confirm(_t('移除「{0}」？', im.name || _t('這個附件')))) return;
    try {
      await api(`/api/tasks/${nav.card.id}/images/${im.id}`, { method: 'DELETE' });
      // gone from the item now: a repaint before the items come back (the card's refetch) does not ask for it again
      for (const x of [c, byId(c.id)]) if (x?.images) x.images = x.images.filter(y => y.id !== im.id);
      flash(_t('已移除：{0}', im.name || _t('這個附件')));
      await refreshNow(true);
    }
    catch (e) { toast(e.message, true); }
  }
  Object.assign(nav, { timeSection, schedSection, goDep, remindSection, addFiles });
}
