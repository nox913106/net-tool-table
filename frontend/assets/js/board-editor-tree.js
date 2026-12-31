/* IPMS — task board, card editor: the tree of subtasks. */
import { afterPress, CLOSED, DOT, ime, meInfo, now, pressedIn, SEP, STATUS, stName } from './board-core.js';
import { dayDiff, fmt, fmtMin, fmtMoment, parse, remindMoment, timing } from './board-dates.js';
import { find, openTask } from './board-data.js';
import { thumbs } from './board-files.js';
import { canMoveSub, menuButton, movePicker, toCard } from './board-controls.js';
import { subFields } from './board-subtask.js';
import { openNavigator } from './board-window.js';

const { api, el, svg, toast } = TT;

/** The subtasks: heading, figures, filters and the tree with one row open. */
export function threadTree(dlg, th) {
  const { isHist, requestClose } = dlg;
  const { subsBox, opened, drafts, sending, typing, reloadAll, subPut, refreshNow, subSv, kit, renderBody, removeThread, delBtn, linkBtn, editBox } = th;

  // ================================================================ 子任務 (right column)
  const subs = () => th.allThreads.filter(c => c.task);
  const byId = id => th.allThreads.find(c => c.id === id);
  const byOrder = (a, b) => (a.task.sort_order ?? a.id) - (b.task.sort_order ?? b.id) || a.id - b.id;
  const kidsOf = pid => subs().filter(c => (c.task_parent_id || null) === pid).sort(byOrder);
  let paths = new Map();
  /** a subtask's outline number in this card (A1, A1-1, A1-1.1 …; nothing when the card shows no prefix) */
  const subCode = id => TT.wbs.label(TT.wbs.styleOf(dlg.t), paths.get(id)) || '';
  const nameOf = c => subCode(c.id) || c.task.title;
  const below = id => { let n = 0; const walk = p => kidsOf(p).forEach(k => { n++; walk(k.id); }); walk(id); return n; };
  const belowItems = id => kidsOf(id).flatMap(k => [k, ...belowItems(k.id)]);
  /** The subtasks from the top level down to id (the task window opens on that path). */
  const chainTo = id => { const chain = []; for (let x = byId(id), k = 0; x && k < 50; x = byId(x.task_parent_id), k++) chain.unshift(x.id); return chain; };
  const isLate = c => timing({ status: c.task.status, due_at: c.task.due_at }).due === 'overdue';
  /** the overdue items counted (an item late only because a lower one is late is not counted again) */
  const lateItems = () => {
    const late = subs().filter(isLate), ids = new Set(late.map(c => c.id));
    const lateBelow = id => kidsOf(id).some(k => ids.has(k.id) || lateBelow(k.id));
    return late.filter(c => !lateBelow(c.id));
  };
  const isMine = c => !!meInfo.people && !!c.task.assignee?.username && c.task.assignee.username.toLowerCase() === (meInfo.user?.username || '').toLowerCase();
  const FILTERS = () => [['all', _t('全部'), () => true], ['open', _t('未完成'), c => !CLOSED.has(c.task.status)], ['late', _t('逾期'), isLate],
    ...(meInfo.people ? [['mine', _t('我負責'), isMine]] : [])];
  const canAddTop = () => !isHist() && dlg.t.can_edit !== false;
  /** reorder the subtasks under pid: card editors at the top level; below, also whoever may edit the parent */
  const canOrder = pid => !isHist() && (dlg.t.can_edit !== false || (pid != null && !!byId(pid)?.task?.can_edit));
  const folds = (c, depth) => th.filter === 'all' && th.foldClosed && depth === 0 && CLOSED.has(c.task.status) && !opened.has(c.id);
  const withKids = () => subs().filter(c => kidsOf(c.id).length);
  const allOpen = () => withKids().every(c => th.expanded.has(c.id) && !folds(c, c.task_parent_id ? 1 : 0));
  const openInWindow = c => requestClose(() => openNavigator(find(dlg.task.id) || dlg.task, chainTo(c.id)));

  /** 轉成卡片: afterwards this card's tree follows and the new card opens in the editor */
  const converter = {
    cardId: dlg.task.id, titleOf: x => subSv.view(x, 'title') || x.task.title, flush: () => subSv.flush(),
    below: id => { const out = []; const walk = p => kidsOf(p).forEach(k => { out.push(k); walk(k.id); }); walk(id); return out; },
    async done(id, title) {
      th.openId = null;
      await reloadAll();
      toast(_t('已轉成卡片 #{0}：{1}', id, title));
      requestClose(() => openTask(id));
    },
  };
  /** 移到其他主項…: the picker's view of this card; after the move the row stays open where it went */
  const mover = {
    cardId: dlg.task.id, kids: pid => kidsOf(pid), codeOf: x => subCode(x.id), titleOf: x => subSv.view(x, 'title') || x.task.title,
    dates: x => [subSv.view(x, 'start_at'), subSv.view(x, 'due_at')], status: x => subSv.view(x, 'status'), canTo: pid => canOrder(pid),
    async done(res, pid) {
      for (const id of (res.path || []).slice(0, -1)) { th.expanded.add(id); opened.add(id); }
      th.openId = res.path?.at(-1) ?? th.openId;
      th.focusNext = `more:${th.openId}`;
      await refreshNow();
      subsBox.querySelector(`.kb-ed-trow[data-id="${th.openId}"]`)?.scrollIntoView({ block: 'nearest' });
      const c = byId(th.openId), code = c ? subCode(c.id) : '';
      const where = pid == null ? _t('最上層') : (byId(pid) ? subCode(pid) || byId(pid).task.title : '');
      toast(code ? _t('已移到 {0}，現在是 {1}', where, code) : _t('已移到 {0}', where));
    },
  };

  async function saveOrder(ids, parent, focusId) {
    try { await api(`/api/tasks/${dlg.task.id}/subtasks/order`, { method: 'POST', body: { ids, parent } }); }
    catch (e) { toast(e.message, true); }
    th.focusNext = `title:${focusId}`;
    await refreshNow();
  }
  /** Alt+↑ / Alt+↓: one place up or down among its siblings (every level) */
  function move(c, d) {
    const pid = c.task_parent_id || null;
    if (!canOrder(pid)) return;
    const ids = kidsOf(pid).map(x => x.id), i = ids.indexOf(c.id), j = i + d;
    if (i < 0 || j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    saveOrder(ids, pid, c.id);
  }
  async function addSub(title, parent = null) {
    const body = parent ? { title, parent } : { title };
    await api(`/api/tasks/${dlg.task.id}/subtasks`, { method: 'POST', body });
    if (parent) th.expanded.add(parent);
  }
  function toggleOpen(c) {
    th.openId = th.openId === c.id ? null : c.id;
    th.renaming = null;
    th.focusNext = `title:${c.id}`;
    paintSubs(true);
  }

  // the heading: "子任務  N 主項・M 項 … 全部展開 ＋ 新增子任務"
  function head() {
    const live = subs().filter(c => c.task.status !== 'canceled'), mains = kidsOf(null).filter(c => c.task.status !== 'canceled');
    const exp = subs().length && withKids().length ? el('button', { class: 'btn btn-sm kb-ed-sbtn', type: 'button', dataset: { k: 'expand' }, text: allOpen() ? _t('全部收合') : _t('全部展開') }) : null;
    exp?.addEventListener('click', () => {
      if (allOpen()) { th.expanded.clear(); opened.clear(); }
      else { withKids().forEach(c => th.expanded.add(c.id)); kidsOf(null).forEach(c => opened.add(c.id)); }
      paintSubs(true);
    });
    const add = canAddTop() ? el('button', { class: 'btn btn-sm btn-primary kb-ed-addsub', type: 'button', dataset: { k: 'addtop' }, 'aria-expanded': String(th.adding), text: _t('＋ 新增子任務') }) : null;
    add?.addEventListener('click', () => { th.adding = !th.adding; th.focusNext = th.adding ? 'newtop' : 'addtop'; paintSubs(true); });
    return el('div', { class: 'kb-ed-subhead' }, el('h2', { class: 'kb-ed-subh', text: _t('子任務') }),
      subs().length ? el('span', { class: 'kb-ed-subn', text: _t('{0} 主項・{1} 項', mains.length, live.length) }) : null,
      el('span', { class: 'spacer' }), exp, add);
  }
  function newTopBox() {
    if (!th.adding || !canAddTop()) return null;
    const k = 'newtop';
    const inp = el('input', { class: 'input input-sm kb-ed-newsub', maxlength: '200', placeholder: _t('新增子任務名稱，按 Enter（Esc 取消）'), 'aria-label': _t('新增子任務'), dataset: { k }, value: drafts.get(k) || '' });
    inp.addEventListener('input', () => drafts.set(k, inp.value));
    inp.addEventListener('keydown', async e => {
      if (e.key === 'Escape' && !ime(e)) { e.preventDefault(); e.stopPropagation(); drafts.delete(k); th.adding = false; th.focusNext = 'addtop'; paintSubs(true); return; }
      if (e.key !== 'Enter' || ime(e) || !inp.value.trim()) return;
      e.preventDefault(); e.stopPropagation(); inp.disabled = true;
      try { await addSub(inp.value.trim()); drafts.delete(k); th.focusNext = k; await refreshNow(); }
      catch (err) { toast(err.message, true); inp.disabled = false; inp.focus(); }
    });
    return inp;
  }

  // four tiles: 完成, 逾期 (a filter), 工時, 期間
  function tiles() {
    const all = subs(), live = all.filter(c => c.task.status !== 'canceled'), mains = kidsOf(null).filter(c => c.task.status !== 'canceled');
    const done = live.filter(c => c.task.status === 'complete').length;
    const pct = live.length ? Math.round(done / live.length * 100) : 0;
    const late = lateItems().sort((a, b) => (a.task.due_at < b.task.due_at ? -1 : 1));
    const est = all.reduce((a, c) => a + (c.task.estimate_minutes || 0), 0);
    const spent = all.reduce((a, c) => a + (c.task.spent_minutes || 0), 0);
    const starts = all.map(c => c.task.start_at).filter(Boolean).sort(), dues = all.map(c => c.task.due_at).filter(Boolean).sort();
    const lastDue = dues[dues.length - 1];
    const left = lastDue ? dayDiff(parse(lastDue).date, now()) : null;
    const tile = (label, value, sub, cls = '') => el('div', { class: 'kb-ed-tile' + (cls ? ' ' + cls : '') },
      el('div', { class: 'kb-ed-tile-l', text: label }), value, el('div', { class: 'kb-ed-tile-s', text: sub }));
    const lateBtn = el('button', { class: 'kb-ed-tile is-btn' + (late.length ? ' is-late' : ''), type: 'button', 'aria-pressed': String(th.filter === 'late'), dataset: { k: 'tile-late' },
      title: th.filter === 'late' ? _t('顯示全部子任務') : _t('只看逾期的子任務') },
      el('div', { class: 'kb-ed-tile-l', text: _t('逾期') }), el('div', { class: 'kb-ed-tile-v', text: _t('{0} 項', late.length) }),
      el('div', { class: 'kb-ed-tile-s', text: late.length ? _t('最久 {0} 天（{1}）', dayDiff(now(), parse(late[0].task.due_at).date), nameOf(late[0])) : _t('沒有逾期') }));
    lateBtn.addEventListener('click', () => { th.filter = th.filter === 'late' ? 'all' : 'late'; paintSubs(true); });
    return el('div', { class: 'kb-ed-tiles' },
      tile(_t('完成'), el('div', { class: 'kb-ed-tile-v' }, el('span', { text: String(done) }), el('small', { text: ` / ${live.length}${DOT}${pct}%` })),
        _t('主項 {0} / {1}', mains.filter(c => c.task.status === 'complete').length, mains.length)),
      lateBtn,
      tile(_t('工時'), el('div', { class: 'kb-ed-tile-v' }, el('span', { text: fmtMin(spent) }), est ? el('small', { text: ` / ${fmtMin(est)}` }) : null), _t('含所有下層')),
      tile(_t('期間'), el('div', { class: 'kb-ed-tile-v is-dates', text: starts.length || dues.length ? `${starts.length ? fmt(starts[0]) : '—'} → ${lastDue ? fmt(lastDue) : '—'}` : '—' }),
        left == null ? _t('未設定') : left > 0 ? _t('還有 {0} 天', left) : left === 0 ? _t('今天到期') : _t('已過 {0} 天', -left)));
  }
  // the status bar: one segment per status, the canceled ones counted next to it
  function statusBar() {
    const all = subs();
    const order = ['complete', 'ongoing', 'pending', 'onhold', 'new', 'planning', 'canceled'];
    const segs = order.map(k => [STATUS[k], all.filter(c => (c.task.status || 'new') === k).length]).filter(([, n]) => n);
    const said = segs.map(([s, n]) => `${stName(s)} ${n}`).join(SEP);
    const canceled = all.filter(c => c.task.status === 'canceled').length;
    return el('div', { class: 'kb-ed-stbar' },
      el('div', { class: 'kb-ed-stbar-bar', role: 'img', 'aria-label': said, title: said },
        segs.map(([s, n]) => el('span', { class: 'kb-ed-stbar-seg' + (s.key === 'canceled' ? ' is-canceled' : ''), style: { flex: String(n), '--c': s.color }, title: `${stName(s)} ${n}` }))),
      canceled ? el('span', { class: 'kb-ed-stbar-n', text: _t('{0} 項取消', canceled) }) : null);
  }
  function filters() {
    if (th.filter === 'mine' && !meInfo.people) th.filter = 'all';
    const chips = FILTERS().map(([k, name, test]) => {
      const b = el('button', { class: 'kb-ed-fchip' + (k === 'late' ? ' is-late' : ''), type: 'button', 'aria-pressed': String(th.filter === k), dataset: { k: `f-${k}` } },
        el('span', { text: name }), el('span', { class: 'kb-ed-fchip-n', text: String(k === 'late' ? lateItems().length : subs().filter(test).length) }));
      b.addEventListener('click', () => { th.filter = k; paintSubs(true); });
      return b;
    });
    const fold = el('input', { type: 'checkbox', checked: th.foldClosed, dataset: { k: 'fold' } });
    fold.addEventListener('change', () => { th.foldClosed = fold.checked; opened.clear(); TT.store.set('kb-fold-closed', th.foldClosed); paintSubs(true); });
    return el('div', { class: 'kb-ed-filters', role: 'group', 'aria-label': _t('篩選子任務') }, ...chips, el('span', { class: 'spacer' }),
      el('label', { class: 'kb-ed-fold', title: _t('完成或取消的主項只顯示一行，下層收起來（點 ▸ 單獨展開）') }, fold, el('span', { text: _t('已完成的主項收合') })));
  }

  // one row: grip, ▸, number, status, title, overdue, who, due, done / total; ⋯ when open
  let drag = null;
  function treeRow(c, depth, { has, exp, folded }) {
    const s = c.task, stKey = subSv.view(c, 'status') || 'new', st = STATUS[stKey] || STATUS.new, open = th.openId === c.id;
    const due = subSv.view(c, 'due_at'), tm = timing({ status: stKey, due_at: due });
    const code = subCode(c.id), title = subSv.view(c, 'title') || s.title;
    const pid = c.task_parent_id || null;
    const live = kidsOf(c.id).filter(k => k.task.status !== 'canceled');
    const row = el('div', { class: `kb-ed-trow${open ? ' is-open' : ''}${CLOSED.has(stKey) ? ' is-closed' : ''}${depth ? '' : ' is-main'}`, style: { '--d': depth }, dataset: { id: c.id } });
    const canDrag = canOrder(pid) && th.filter === 'all';
    const chev = has ? el('button', { class: 'kb-ed-tchev', type: 'button', 'aria-expanded': String(exp), dataset: { k: `chev:${c.id}` },
      'aria-label': exp ? _t('收合 {0}', code || s.title) : _t('展開 {0}', code || s.title), text: exp ? '▾' : '▸' }) : el('span', { class: 'kb-ed-tchev', 'aria-hidden': 'true' });
    if (has) chev.addEventListener('click', () => {
      if (folded) { opened.add(c.id); th.expanded.add(c.id); }
      else if (th.filter === 'all') th.expanded.has(c.id) ? th.expanded.delete(c.id) : th.expanded.add(c.id);
      paintSubs(true);
    });
    let titleEl;
    if (th.renaming === c.id) titleEl = renameBox(c);
    else {
      const rename = open && s.can_edit && !isHist();
      titleEl = el('button', { class: 'kb-ed-ttitle', type: 'button', 'aria-expanded': String(open), dataset: { k: `title:${c.id}` },
        title: rename ? _t('點一下改名（Esc 收起）') : open ? _t('收起') : canDrag ? _t('點一下展開編輯；Alt+↑/↓ 調整順序') : _t('點一下展開編輯'), text: title });
      titleEl.addEventListener('click', () => { if (rename) { th.renaming = c.id; th.focusNext = `ren:${c.id}`; paintSubs(true); } else toggleOpen(c); });
    }
    const more = open ? menuButton(el('button', { class: 'kb-ed-tmore', type: 'button', 'aria-label': _t('更多：{0}', code || s.title), title: _t('更多'), text: '⋯', dataset: { k: `more:${c.id}` } }), () => [
      { text: _t('在任務視窗開啟 →'), run: () => openInWindow(c) },
      c.can_make_task && !isHist() ? { text: _t('轉成卡片'), run: () => toCard(c, converter) } : null,
      canMoveSub(c, mover) ? { text: _t('移到其他主項…'), run: () => movePicker(more, c, mover) } : null,
      !pid && c.can_make_task && !kidsOf(c.id).length && !isHist()
        ? { text: _t('改回一般留言'), run: () => { if (confirm(_t("把「{0}」改回一般留言？（工時記錄會保留）", s.title))) { th.openId = null; subPut(c, { is_task: false }).then(() => toast(_t('已改回一般留言（在「留言」分頁）'))); } } } : null,
      c.can_delete && !isHist() ? { text: _t('刪除'), danger: true, run: () => removeThread(c) } : null,
    ], _t('更多')) : null;
    const who = subSv.view(c, 'assignee');
    let av = null;
    if (meInfo.people) { av = who ? TT.avatar(who, 20) : el('span', { class: 'kb-ed-tnobody', 'aria-hidden': 'true' }); av.classList.add('kb-ed-rowmeta'); }
    row.append(el('span', { class: 'kb-ed-tmain' }, ...[
      canDrag ? el('span', { class: 'kb-ed-tgrip', 'aria-hidden': 'true', title: _t('拖曳調整順序（或 Alt+↑/↓）'), html: svg('grip') }) : null,
      chev,
      el('span', { class: 'kb-ed-tcode', text: code }),
      el('span', { class: 'kb-ed-tst', style: { '--c': st.color }, text: TT_LANG === 'en' ? st.label : st.zh }),
      titleEl].filter(Boolean)), el('span', { class: 'kb-ed-tmeta' }, ...[
      s.priority === 'high' ? el('span', { class: 'kb-ed-tflag', title: _t('高優先'), html: svg('flag') }) : null,
      due && s.remind != null && !CLOSED.has(stKey) ? el('span', { class: 'kb-ed-tbell kb-ed-rowmeta', title: _t("提醒：{0}", fmtMoment(remindMoment({ ...s, due_at: due }))), html: svg('bell') }) : null,
      folded && has ? el('span', { class: 'kb-ed-tplus', title: _t('已結案，下層收合'), text: `+${below(c.id)}` }) : null,
      tm.due === 'overdue' ? el('span', { class: 'kb-ed-tlate', text: tm.dueText }) : null,
      av,
      el('span', { class: `kb-ed-tdue kb-ed-rowmeta due-${tm.due || ''}`, text: due ? fmt(due) : '' }),
      el('span', { class: 'kb-ed-tprog kb-ed-rowmeta', text: has ? `${live.filter(k => k.task.status === 'complete').length}/${live.length}` : '' }),
      more].filter(Boolean)));
    row.addEventListener('click', e => { if (!e.target.closest('button, input, a, textarea, select, .rt')) toggleOpen(c); });
    row.addEventListener('keydown', e => {
      if (!e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') || e.target.matches('input, textarea, select')) return;
      e.preventDefault(); e.stopPropagation();
      move(c, e.key === 'ArrowUp' ? -1 : 1);
    });
    if (canDrag) {
      row.draggable = true;
      row.dataset.drop = _t('放在這裡');
      row.addEventListener('dragstart', e => {
        if (e.target !== row) return;
        drag = { id: c.id, pid };
        e.dataTransfer.effectAllowed = 'move';
        TT.dragGhost(e, s.title, _t('拖到要放的位置'), st.color);
        e.dataTransfer.setData('application/x-tool-table-subtask', String(c.id));
        requestAnimationFrame(() => row.classList.add('dragging'));
      });
      row.addEventListener('dragend', () => { drag = null; row.classList.remove('dragging'); subsBox.querySelectorAll('.drop-before,.drop-after').forEach(x => x.classList.remove('drop-before', 'drop-after')); });
    }
    row.addEventListener('dragover', e => {
      if (!drag || drag.id === c.id || drag.pid !== pid) return;
      e.preventDefault(); e.stopPropagation();
      const r = row.getBoundingClientRect(), after = e.clientY > r.top + r.height / 2;
      subsBox.querySelectorAll('.drop-before,.drop-after').forEach(x => x.classList.remove('drop-before', 'drop-after'));
      row.classList.add(after ? 'drop-after' : 'drop-before');
    });
    row.addEventListener('drop', e => {
      if (!drag || drag.id === c.id || drag.pid !== pid) return;
      e.preventDefault(); e.stopPropagation();
      const after = row.classList.contains('drop-after'), id = drag.id;
      const ids = kidsOf(pid).map(x => x.id).filter(x => x !== id);
      ids.splice(ids.indexOf(c.id) + (after ? 1 : 0), 0, id);
      drag = null;
      saveOrder(ids, pid, id);
    });
    return row;
  }
  /** the open row's title as a box: Enter or leaving saves, Esc puts it back */
  function renameBox(c) {
    const k = `ren:${c.id}`, s = c.task;
    const inp = el('input', { class: 'input input-sm kb-ed-tren', maxlength: '200', 'aria-label': _t('子任務名稱'), dataset: { k }, value: drafts.get(k) ?? (subSv.view(c, 'title') || s.title) });
    let done = false;
    /** left (blur): saved at once (closing waits for it), painted a moment later, the focus stays where it went */
    const end = (save, left = false) => {
      if (done) return;
      done = true;
      const v = inp.value.trim();
      drafts.delete(k); th.renaming = null;
      if (save && !v) toast(_t('名稱不能空白，已改回原本的名稱'), true);
      else if (save && v !== (subSv.view(c, 'title') || s.title)) subSv.put(c, { title: v });
      if (left) { afterPress(() => paintSubs()); return; }
      th.focusNext = `title:${c.id}`;
      paintSubs(true);
    };
    inp.addEventListener('input', () => drafts.set(k, inp.value));
    inp.addEventListener('keydown', e => {
      if (e.key === 'Enter' && !ime(e)) { e.preventDefault(); e.stopPropagation(); end(true); }
      else if (e.key === 'Escape' && !ime(e)) { e.preventDefault(); e.stopPropagation(); end(false); }
    });
    inp.addEventListener('blur', () => end(true, true));
    return inp;
  }
  /** a subtask's own comments in its open row: who, text, time, 編輯 / 刪除 */
  function rowComment(r) {
    if (th.editing === r.id) return el('div', { class: 'kb-ed-tcmt is-edit' }, editBox(r));
    return el('div', { class: 'kb-ed-tcmt' },
      meInfo.people ? TT.avatar(r.author, 20) : null,
      el('div', { class: 'kb-ed-tcmt-main' },
        el('div', { class: 'kb-ed-tcmt-head' },
          meInfo.people ? el('strong', { text: TT.nameOf(r.author) }) : null,
          el('small', { text: TT.utcLocalShort(r.created_at) + (r.edited_at ? _t('（已編輯）') : '') }),
          el('span', { class: 'spacer' }),
          r.can_edit_body && !isHist() ? linkBtn(_t('編輯'), 'edit', () => { th.editing = r.id; th.paint(); }) : null,
          isHist() ? null : delBtn(r, false)),
        r.body ? renderBody(r.body) : null,
        r.images?.length ? thumbs(r.images, { size: 'sm' }) : null));
  }
  /** one line: Enter sends (not while the IME is composing), Shift+Enter starts a new line */
  function commentLine(c) {
    const k = `cmt:${c.id}`;
    const ta = el('textarea', { class: 'input kb-ed-tcin', rows: '1', 'aria-label': _t('留言給 {0}', nameOf(c)),
      placeholder: meInfo.people ? _t('留言，按 Enter 送出（@ 提到同事）') : _t('留言，按 Enter 送出') });
    ta.value = drafts.get(k) || '';
    TT.richInput(ta, { people: meInfo.people });
    ta.addEventListener('input', () => { if (ta.value.trim()) drafts.set(k, ta.value); else drafts.delete(k); });
    ta.addEventListener('keydown', async e => {
      // Esc (the editor keeps it from reaching the column): the row closes like from its other boxes, the text stays
      if (e.key === 'Escape' && !ime(e)) { e.preventDefault(); e.stopPropagation(); closeRow(); return; }
      if (e.key !== 'Enter' || e.shiftKey || ime(e)) return;
      e.preventDefault(); e.stopPropagation();
      const body = ta.value.trim();
      if (!body || sending.has(k)) return;
      sending.add(k);
      let sent = false;
      try {
        await api(`/api/tasks/${dlg.task.id}/comments`, { method: 'POST', body: { body, parent_id: c.id } });
        sent = true;
      } catch (err) { toast(err.message, true); }
      sending.delete(k);
      if (!sent) return;
      drafts.delete(k);
      ta.value = '';
      // the line on screen now: a repaint while the comment was on its way replaced this one
      const live = subsBox.querySelector(`[data-k="${CSS.escape(k)}"] textarea`);
      if (live) live.value = '';
      // the row closed or another box typed in meanwhile: the focus stays there
      if (live && (!typing() || live.parentNode.contains(document.activeElement))) th.focusNext = k;
      await refreshNow();
    });
    return el('div', { class: 'kb-ed-tcbox', dataset: { k } }, ta);
  }
  function addBelowBox(c) {
    const k = `add:${c.id}`;
    const inp = el('input', { class: 'input input-sm kb-ed-tadd', maxlength: '200', dataset: { k }, 'aria-label': _t('新增 {0} 的下層子任務', nameOf(c)),
      placeholder: _t('＋ 新增 {0} 的下層子任務，按 Enter', nameOf(c)), value: drafts.get(k) || '' });
    inp.addEventListener('input', () => drafts.set(k, inp.value));
    inp.addEventListener('keydown', async e => {
      if (e.key === 'Escape' && inp.value && !ime(e)) { e.preventDefault(); e.stopPropagation(); inp.value = ''; drafts.delete(k); return; }
      if (e.key !== 'Enter' || ime(e) || !inp.value.trim()) return;
      e.preventDefault(); e.stopPropagation(); inp.disabled = true;
      try { await addSub(inp.value.trim(), c.id); drafts.delete(k); th.focusNext = k; await refreshNow(); }
      catch (err) { toast(err.message, true); inp.disabled = false; inp.focus(); }
    });
    return inp;
  }
  /** the open row: its fields, its comments, the comment line, ＋ 新增 X 的下層子任務, and where the rest is */
  function rowEditor(c, depth) {
    const s = c.task;
    const go = el('button', { class: 'kb-link-btn kb-ed-tgo', type: 'button', dataset: { k: `go:${c.id}` }, text: _t('在任務視窗開啟 →') });
    go.addEventListener('click', () => openInWindow(c));
    const canAdd = !isHist() && (dlg.t.can_edit !== false || s.can_edit);
    return el('div', { class: 'kb-ed-tedit', style: { '--d': depth }, role: 'group', 'aria-label': _t('{0} 的內容', nameOf(c)) },
      subFields(dlg.t, c, { compact: true, kit }),
      c.replies?.length ? el('div', { class: 'kb-ed-tcmts' }, c.replies.map(rowComment)) : null,
      isHist() ? null : commentLine(c),
      canAdd ? addBelowBox(c) : null,
      el('div', { class: 'kb-ed-tfoot' }, el('span', { class: 'kb-ed-hint', text: _t('說明・附件・排程・提醒在任務視窗') }), el('span', { class: 'spacer' }), go));
  }

  function tree() {
    const rows = [];
    const test = FILTERS().find(f => f[0] === th.filter)?.[2];
    let show = null;
    if (th.filter !== 'all') {
      show = new Set();
      subs().filter(test).forEach(c => { for (let x = c, n = 0; x && n < 50; x = byId(x.task_parent_id), n++) show.add(x.id); });
    }
    const walk = (pid, depth) => kidsOf(pid).forEach(c => {
      if (show && !show.has(c.id)) return;
      const has = kidsOf(c.id).length > 0, folded = folds(c, depth);
      const exp = has && !folded && (show ? true : th.expanded.has(c.id));
      rows.push(treeRow(c, depth, { has, exp, folded }));
      if (th.openId === c.id) rows.push(rowEditor(c, depth));
      if (exp) walk(c.id, depth + 1);
    });
    walk(null, 0);
    if (!rows.length) {
      rows.push(el('p', { class: 'kb-ed-tempty', text: subs().length ? _t('沒有符合篩選的子任務')
        : canAddTop() ? _t('還沒有子任務：按「＋ 新增子任務」，或在「留言」分頁把留言設為子任務') : _t('沒有子任務') }));
    }
    return el('div', { class: 'kb-ed-tree' }, rows);
  }

  /** Paint the column again. While a box in it is being typed in, wait until it is left (force: now, e.g. after
   *  sending from it); the focus goes back to the element with the same data-k. A button held down in it is let go
   *  first, forced or not: its click would be lost. */
  let next = null;                     // data-k of the text box that gets the focus in a moment: painted again before it has it, it still does
  let held = null;                     // waiting for that: { force }; painted at once when it is over and somebody asks
  function paintSubs(force = false) {
    if (!th.loaded) return;
    if (pressedIn(subsBox)) {
      if (held) { held.force ||= force; return; }
      const mine = held = { force };
      afterPress(() => { if (held !== mine) return; held = null; if (subsBox.isConnected) paintSubs(mine.force); });
      return;
    }
    if (held) { force ||= held.force; held = null; }
    if (!force && typing()) { th.pendingPaint = true; return; }
    th.pendingPaint = false;
    if (th.expanded == null) th.expanded = new Set(kidsOf(null).filter(c => kidsOf(c.id).length).map(c => c.id));
    const a = document.activeElement;
    const key = th.focusNext || (subsBox.contains(a) ? a.closest('[data-k]')?.dataset.k : a === document.body ? next : null);
    th.focusNext = next = null;
    paths = TT.wbs.paths(subs().sort(byOrder), x => x.task_parent_id);
    const any = subs().length > 0;
    subsBox.replaceChildren(...[head(), newTopBox(),
      any ? tiles() : null, any ? statusBar() : null, any ? filters() : null,
      tree(),
      any ? el('p', { class: 'kb-ed-hint', text: _t('點一列展開編輯，點 ▸ 只展開下層。逾期那一格可以直接篩選。') + (canOrder(null) ? (TT_LANG === 'en' ? ' ' : '') + _t('拖曳或 Alt+↑/↓ 調整順序。') : '') }) : null].filter(Boolean));
    if (key) {
      const n = subsBox.querySelector(`[data-k="${CSS.escape(key)}"]`);
      const f = n && (n.matches('button, input, select, textarea') ? n : n.querySelector('textarea, input, select, button'));
      if (f) {
        if (f.tagName === 'TEXTAREA') { next = key; setTimeout(() => f.isConnected && f.focus(), 0); }    // a text box: its editor is put in place first, and takes it in the next frame
        else f.focus({ preventScroll: true });
      }
    }
  }
  subsBox.addEventListener('focusin', () => { next = null; });             // it has it (or something else here has)
  subsBox.addEventListener('focusout', () => setTimeout(() => { if (th.pendingPaint && !typing()) paintSubs(); }, 0));
  // Esc in an open row (not taken by a box in it): the row closes first, then the dialog
  function closeRow() {
    const id = th.openId;
    th.openId = null; th.renaming = null; th.focusNext = `title:${id}`;
    paintSubs(true);
  }
  subsBox.addEventListener('keydown', e => {
    if (e.key !== 'Escape' || ime(e) || e.defaultPrevented || th.openId == null || TT.popupOpen(e.key)) return;
    if (!e.target.closest('.kb-ed-tedit, .kb-ed-trow.is-open')) return;
    e.preventDefault(); e.stopPropagation();
    closeRow();
  });
  Object.assign(th, { byId, kidsOf, subCode, belowItems, paintSubs });
}
