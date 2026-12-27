/* IPMS — task board, task window: the chosen item: fields, title, description. */
import { afterPress, canceledAbove, confirmClosing, ime, openBelow, PRIORITIES, STATUS } from './board-core.js';
import { fmt, fmtMin, timing } from './board-dates.js';
import { isProject } from './board-data.js';
import { thumbs } from './board-files.js';
import { afterDelete, aiSuggestBtn, askDeleteSub, canMoveSub, menuButton, movePicker, refocus, toCard } from './board-controls.js';
import { baselineText, scheduleText, TIPS } from './board-schedule.js';
import { SUB_STATUSES, subFields } from './board-subtask.js';
import { openTaskWindow } from './board-window.js';

const { api, el, svg, toast } = TT;

/** The item itself: fields, ⋯, title and description. */
export function windowDetail(nav) {
  const { people, base, drafts, descSent, descBase, cardNow, hist, stText, byId, kids, codeOf, below, V, titleOf, nameOf, canAdd, sv, bodySv, put, kit, full,
    detail, wrap, flash, paintAll, go, focusCur, soon, refreshNow, sec, h2, kidsSection, cmtNode, composer } = nav;
  /** a facts grid of text (the card overview) */
  function factsText(list) {
    const grid = el('div', { class: 'kb-sf-grid', style: { '--cols': String(list.length) } },
      list.map(([label, value]) => el('div', { class: 'kb-sf-f' }, el('span', { class: 'kb-sf-l', text: label }), value)));
    return el('div', { class: 'kb-sf is-facts' }, grid);
  }
  const roText = (text, cls = '') => el('span', { class: 'kb-sf-ro' + (cls ? ' ' + cls : ''), text });
  /** a collapsible box on the side: 排程, 提醒與附件 */
  function sideBox(cls, open, onToggle, title, state, stateCls, body, tip) {
    const t = el('button', { class: 'kb-nav-stoggle', type: 'button', 'aria-expanded': String(open), dataset: { k: `toggle:${cls}` } },
      el('span', { class: 'kb-nav-chev', 'aria-hidden': 'true', text: open ? '▾' : '▸' }), el('span', { class: 'kb-nav-sname', text: title }),
      state ? el('span', { class: 'kb-nav-sstate' + (stateCls ? ' ' + stateCls : ''), text: state }) : null);
    t.addEventListener('click', onToggle);
    return el('section', { class: 'kb-nav-sbox ' + cls }, el('div', { class: 'kb-nav-shead' }, t, tip ? TT.helpTip(tip) : null), open ? el('div', { class: 'kb-nav-sbody' }, body()) : null);
  }

  // ================================================================ detail: the card overview
  function overviewItems() {
    const t = cardNow(), st = STATUS[t.status] || STATUS.new, tm = timing(t), sub = t.subtasks || {};
    const more = menuButton(el('button', { class: 'kb-nav-hbtn', type: 'button', dataset: { k: 'more' }, text: _t('更多 ⋯') }), () => [
      { html: svg('link') + TT.esc(_t('複製連結')), run: () => copyLink(`${location.origin}/#/card/${nav.card.id}`) },
      window.TTAI?.on && window.TTAIPM && !hist() ? { html: svg('sparkles') + TT.esc(_t('賈維斯')), run: () => TTAIPM.open(nav.card.id, { target: { card: nav.card.id, sub: null } }) } : null,
    ], _t('更多'));
    const facts = [
      people ? [_t('負責人'), (t.assignees || []).length ? el('span', { class: 'kb-sf-ro' }, t.assignees.map(p => el('span', { class: 'kb-sf-person' }, TT.avatar(p, 18), el('span', { text: TT.nameOf(p) })))) : roText(_t('未指派'), 'is-muted')] : null,
      [_t('開始'), roText(t.start_at ? fmt(t.start_at, true) : '—', 'is-mono')],
      [_t('到期'), roText(t.due_at ? fmt(t.due_at, true) : '—', 'is-mono' + (tm.due === 'overdue' ? ' is-over' : ''))],
      [_t('優先'), roText((PRIORITIES.find(p => p[0] === (t.priority || 'normal')) || PRIORITIES[1])[1])],
      [_t('工時 / 預估'), roText(`${fmtMin(sub.spent || 0)} / ${sub.estimate ? fmtMin(sub.estimate) : '—'}`, 'is-mono')],
    ].filter(Boolean);
    const desc = (t.description || '').trim();
    const cmts = nav.threads.filter(c => !c.task);
    const spent = sub.spent || 0, est = sub.estimate || 0;
    const fullBtn = el('button', { class: 'kb-link-btn', type: 'button', dataset: { k: 'full2' }, text: hist() || t.can_edit === false ? _t('檢視卡片 →') : _t('完整編輯 →') });
    fullBtn.addEventListener('click', () => full.click());
    return [
      el('div', { class: 'kb-nav-dhead' },
        el('div', { class: 'kb-nav-dtop' },
          el('span', { class: 'kb-nav-kicker', text: isProject(t) ? _t('主卡・專案') : _t('主卡・維運') }),
          el('span', { class: 'kb-nav-st is-static', style: { '--c': st.color } }, el('span', { class: 'kb-nav-st-dot', 'aria-hidden': 'true' }), el('span', { text: stText(st) })),
          tm.due === 'overdue' ? el('span', { class: 'kb-nav-late', text: tm.dueText }) : null,
          el('span', { class: 'spacer' }), more),
        el('h1', { class: 'kb-nav-title', tabindex: '-1', dataset: { k: 'h1' }, text: t.title }),
        factsText(facts),
        el('p', { class: 'kb-nav-hint', text: _t('卡片的欄位在「完整編輯」修改；這裡可以新增子任務和留言。') })),
      el('div', { class: 'kb-nav-dbody' },
        el('div', { class: 'kb-nav-dmain' },
          kidsSection(null, _t('子任務')),
          sec('kb-nav-desc', h2(_t('說明')),
            desc ? TT.richText(desc, [t.owner, ...(t.assignees || []), ...(t.mentions || [])], { cls: 'kb-nav-desc-text' }) : el('p', { class: 'kb-nav-muted', text: _t('沒有說明') }),
            el('div', { class: 'kb-nav-btns is-start' }, fullBtn)),
          sec('kb-nav-cmts', h2(_t('卡片留言'), cmts.length),
            ...cmts.flatMap(c => [cmtNode(c, () => { nav.replyOpen = nav.replyOpen === c.id ? null : c.id; nav.focusNext = nav.replyOpen ? `reply:${c.id}` : `rp:${c.id}`; paintAll(true); }),
              c.replies?.length || nav.replyOpen === c.id ? el('div', { class: 'kb-nav-replies' }, (c.replies || []).map(r => cmtNode(r)),
                nav.replyOpen === c.id ? composer(c.id, `reply:${c.id}`, _t('回覆 {0}…', TT.nameOf(c.author))) : null) : null]),
            cmts.length ? null : el('p', { class: 'kb-nav-muted', text: _t('還沒有留言') }),
            composer(null, 'cmt:card', _t('在卡片留言…')),
            el('p', { class: 'kb-nav-hint', text: _t('子任務的留言留在各子任務裡，這裡只放整張卡片的討論。') }))),
        el('div', { class: 'kb-nav-dside' },
          el('section', { class: 'kb-nav-sbox kb-nav-time' },
            el('div', { class: 'kb-nav-time-head' }, el('h2', { class: 'kb-nav-h2', text: _t('工時') }), el('span', { class: 'kb-nav-mono' + (est && spent > est ? ' is-over' : ''), text: `${fmtMin(spent)} / ${est ? fmtMin(est) : '—'}` })),
            timeBar(spent, est),
            el('p', { class: 'kb-nav-hint', text: _t('含所有下層；計時與明細在各子任務') })),
          sideBox('kb-nav-sched', nav.schedOpen, () => { nav.schedOpen = !nav.schedOpen; TT.store.set('kb-nav-sched-open', nav.schedOpen); paintAll(true); },
            _t('排程（甘特）'), baselineText(t) || '', '', () => scheduleText({ ...t, deps: t.deps || [] }, { onDep: nav.goDep }).el, TIPS.sched),
          (t.images || []).length || (t.files || []).length ? el('section', { class: 'kb-nav-sbox' }, el('div', { class: 'kb-nav-time-head' }, el('h2', { class: 'kb-nav-h2', text: _t('附件') }),
            el('span', { class: 'kb-nav-n', text: String((t.images || []).length + (t.files || []).length) })), thumbs([...(t.images || []), ...(t.files || [])], { size: 'sm' })) : null)),
    ];
  }
  function timeBar(spent, est) {
    const pct = est ? Math.min(100, Math.round(spent / est * 100)) : 0;
    return el('div', { class: 'kb-nav-bar', role: 'img', 'aria-label': est ? _t('已用 {0}%', Math.round(spent / est * 100)) : _t('沒有預估') },
      el('i', { class: est && spent > est ? 'is-over' : '', style: { width: `${pct}%` } }));
  }

  // ================================================================ detail: one item
  function detailItems(c) {
    if (!c) return [];
    const s = c.task, code = codeOf(c), stKey = V(c, 'status') || 'new', st = STATUS[stKey] || STATUS.new;
    const tm = timing({ status: stKey, due_at: V(c, 'due_at') });
    const up = el('button', { class: 'kb-nav-hbtn kb-nav-up', type: 'button', dataset: { k: 'up' }, text: _t('‹ 上一層') });
    up.addEventListener('click', () => go(c.task_parent_id || null));
    let stCtl;
    if (s.can_update && !hist()) {
      stCtl = menuButton(el('button', { class: 'kb-nav-st', type: 'button', style: { '--c': st.color }, dataset: { k: 'st' }, title: _t('狀態（點一下修改）') },
        el('span', { class: 'kb-nav-st-dot', 'aria-hidden': 'true' }), el('span', { text: stText(st) }), el('span', { class: 'kb-nav-caret', 'aria-hidden': 'true', text: '▾' })),
      () => [kids(c.id).length ? { hint: TIPS.derived } : null,
        ...SUB_STATUSES.map(x => ({ text: stText(x), c: x.color, on: x.key === (V(c, 'status') || 'new'), run: () => setStatus(c, x.key) }))], _t('狀態'));
    } else stCtl = el('span', { class: 'kb-nav-st is-static', style: { '--c': st.color } }, el('span', { class: 'kb-nav-st-dot', 'aria-hidden': 'true' }), el('span', { text: stText(st) }));
    const more = menuButton(el('button', { class: 'kb-nav-hbtn', type: 'button', dataset: { k: 'more' }, text: _t('更多 ⋯') }), () => moreItems(c), _t('更多'));
    return [
      el('div', { class: 'kb-nav-dhead' },
        el('div', { class: 'kb-nav-dtop' }, up, code ? el('span', { class: 'kb-nav-dcode', text: code }) : null, stCtl,
          tm.due === 'overdue' ? el('span', { class: 'kb-nav-late', text: tm.dueText }) : null, el('span', { class: 'spacer' }), more),
        titleNode(c),
        subFields(cardNow(), c, { compact: false, kit })),
      el('div', { class: 'kb-nav-dbody' },
        el('div', { class: 'kb-nav-dmain' },
          kidsSection(c.id, _t('下層子任務')),
          descSection(c),
          sec('kb-nav-cmts', h2(_t('留言'), (c.replies || []).length),
            ...(c.replies || []).map(r => cmtNode(r)),
            composer(c.id, `cmt:${c.id}`, _t('留言…')))),
        el('div', { class: 'kb-nav-dside' }, nav.timeSection(c), nav.schedSection(c), nav.remindSection(c))),
    ];
  }
  function setStatus(c, v) {
    if (v === (V(c, 'status') || 'new')) return;
    if (canceledAbove(kit.above(c), v) || !confirmClosing(v, c.task.title, openBelow(kids, c.id, k => V(k, 'status')))) return;
    put(c, { status: v });
  }
  function moreItems(c) {
    const s = c.task, ai = !!window.TTAI?.on;
    return [
      { html: svg('link') + TT.esc(_t('複製連結')), run: () => copyLink(`${location.origin}/#/card/${nav.card.id}/s/${c.id}`) },
      !hist() && c.can_make_task ? { text: _t('轉成卡片'), run: () => toCard(c, converter) } : null,
      !hist() && canMoveSub(c, mover) ? { text: _t('移到其他主項…'), run: () => movePicker(detail.querySelector('[data-k="more"]') || wrap, c, mover) } : null,
      ai ? { html: svg('sparkles') + TT.esc(_t('AI 建議')), run: () => TTAI.suggest({ card_id: nav.card.id, comment_id: c.id, title: s.title }, c.can_edit_body && !hist() ? text => openDesc(c, text) : null) } : null,
      ai && window.TTAIPM && !hist() ? { html: svg('sparkles') + TT.esc(_t('賈維斯')), run: () => TTAIPM.open(nav.card.id, { target: { card: nav.card.id, sub: c.id } }) } : null,
      !c.task_parent_id && c.can_make_task && !kids(c.id).length && !hist() ? { text: _t('改回一般留言'), run: () => backToComment(c) } : null,
      c.can_delete && !hist() ? { sep: true } : null,
      c.can_delete && !hist() ? { html: svg('trash') + TT.esc(_t('刪除')), danger: true, run: () => removeItem(c) } : null,
    ];
  }
  /** 轉成卡片: this card's items follow, then the window shows the new card (its overview, the same items below) */
  const converter = {
    cardId: nav.card.id, below: id => below(id), titleOf: x => titleOf(x), flush: () => Promise.all([sv.flush(), bodySv.flush()]),
    async done(id, title) {
      const c = byId(nav.cur);
      if (c) go(c.task_parent_id || null);
      await refreshNow(true);
      toast(_t('已轉成卡片 #{0}：{1}', id, title));
      nav.requestClose(() => openTaskWindow(id));
    },
  };
  /** 移到其他主項…: the picker's view of this card; the window stays on the item, now under its new parent */
  const mover = {
    cardId: nav.card.id, kids: pid => kids(pid), codeOf: x => codeOf(x), titleOf: x => titleOf(x),
    dates: x => [V(x, 'start_at'), V(x, 'due_at')], status: x => V(x, 'status'), canTo: pid => canAdd(pid),
    async done(res, pid) {
      const id = res.path?.at(-1) ?? nav.cur;
      await refreshNow(true);
      if (id !== nav.cur) go(id);                 // the same item: its open forms (+ 記錄, a comment being edited) stay open
      else if (!wrap.contains(document.activeElement)) focusCur(false);
      const c = byId(id), code = codeOf(c), p = byId(pid);
      const where = pid == null ? _t('最上層') : p ? nameOf(p) : '';
      flash(code ? _t('已移到 {0}，現在是 {1}', where, code) : _t('已移到 {0}', where));
    },
  };
  async function copyLink(url) {
    try { await navigator.clipboard.writeText(url); flash(_t('已複製連結')); }
    catch { prompt_(_t('複製這個連結：'), url); }
  }
  const prompt_ = (msg, v) => window.prompt(msg, v);
  async function backToComment(c) {
    if (!confirm(_t('把「{0}」改回一般留言？（工時記錄會保留）', titleOf(c)))) return;
    try {
      await api(`${base}/${c.id}/task`, { method: 'PUT', body: { is_task: false } });
      go(null);
      flash(_t('已改回一般留言（在卡片留言）'));
      await refreshNow(true);
    } catch (e) { toast(e.message, true); }
  }
  /** 刪除 (asks first; the word typed when items below go too). Declined: back on ⋯. Deleted: the window shows the
   *  next item at its level, else the one before, else the one above (the card's overview at the top). */
  async function removeItem(c) {
    const from = document.activeElement;
    if (!(await askDeleteSub(c, { below: id => below(id), titleOf: x => titleOf(x) }))) { refocus(from, detail); return; }
    const next = afterDelete(c, kids), title = titleOf(c);
    try {
      await api(`${base}/${c.id}`, { method: 'DELETE' });
      flash(_t('已刪除：{0}', title));
      await refreshNow(true);
      if (!wrap.isConnected) return;
      go(byId(next) ? next : byId(c.task_parent_id) ? c.task_parent_id : null, { key: true });
    } catch (e) { toast(e.message, true); refocus(from, detail); }
  }

  // ---- the title: click to edit; Enter or leaving saves, Esc puts it back
  function titleNode(c) {
    const s = c.task, can = !!s.can_edit && !hist(), text = titleOf(c);
    if (nav.titleEditing === c.id && can) {
      const k = `title:${c.id}`, turn = nav.titleTurn;
      const inp = el('input', { class: 'input kb-nav-title-in', maxlength: '200', 'aria-label': _t('子任務名稱'), dataset: { k }, value: drafts.get(k) ?? text });
      inp.addEventListener('input', () => drafts.set(k, inp.value));
      inp.addEventListener('keydown', e => {
        if (ime(e)) return;
        if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); commitTitle(); }
        else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); drafts.delete(k); nav.titleEditing = null; nav.focusNext = 'h1'; paintAll(true); }
      });
      inp.addEventListener('blur', () => afterPress(() => {
        // not when it was only drawn anew, or opened again meanwhile
        if (nav.titleEditing === c.id && nav.titleTurn === turn && document.hasFocus() && !document.activeElement?.matches('.kb-nav-title-in') && wrap.isConnected) commitTitle(false);
      }));
      return inp;
    }
    const h = el('h1', { class: 'kb-nav-title' + (can ? ' can-edit' : ''), tabindex: can ? '0' : '-1', dataset: { k: 'h1' }, text });
    if (can) {
      h.setAttribute('role', 'button');
      h.title = _t('點一下編輯');
      const start = () => { nav.titleEditing = c.id; nav.titleTurn = (nav.titleTurn || 0) + 1; nav.focusNext = `title:${c.id}`; paintAll(true); detail.querySelector('.kb-nav-title-in')?.select(); };
      h.addEventListener('click', start);
      h.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); start(); } });
    }
    return h;
  }
  function commitTitle(back = true) {
    const c = byId(nav.titleEditing);
    const k = `title:${nav.titleEditing}`, v = (drafts.get(k) ?? '').trim();
    nav.titleEditing = null;
    if (c && drafts.has(k)) {
      if (!v) toast(_t('名稱不能空白，已改回原本的名稱'), true);
      else if (v !== titleOf(c)) put(c, { title: v });
    }
    drafts.delete(k);
    if (back) nav.focusNext = 'h1';
    paintAll(true);
  }

  // ---- 說明: text; a click opens the editor (toolbar while editing, 完成, AI 建議); 完成 / Ctrl+Enter / leaving saves
  const storedDesc = c => (c.body && c.body.trim() !== (c.task.title || '').trim() ? c.body : '');
  /** as typed (refused), on its way, saved but the items not read again yet, else as last read */
  const descOf = c => bodySv.get(`desc:${c.id}`)?.job?.view?.body ?? descSent.get(c.id) ?? descBase.get(c.id)?.v ?? storedDesc(c);
  nav.unwatchDesc = null;
  function openDesc(c, append) {
    if (!c.can_edit_body || hist()) return;
    const k = `desc:${c.id}`;
    if (nav.descEditing !== c.id) { if (nav.descEditing != null) commitDesc(false); nav.descEditing = c.id; watchDesc(); }
    if (append) drafts.set(k, ((drafts.get(k) ?? descOf(c)).trim() ? (drafts.get(k) ?? descOf(c)).trimEnd() + '\n\n' : '') + append);
    nav.focusNext = k;
    paintAll(true);
  }
  /** a click or the focus outside the description (not in its @ list, link box, a menu or a「!」bubble) saves it */
  function watchDesc() {
    nav.unwatchDesc?.();
    let down = false;
    const sel = '.kb-nav-descsec';
    const away = x => !!x && x.isConnected !== false && !x.closest?.(`${sel}, .mention-pop, .rt-linkpop, .kb-menu, .help-bubble`) && TT.topModal() === wrap;
    const pd = () => { down = true; };
    const pu = e => { down = false; if (away(e.target)) commitDesc(false); };
    const fi = e => { if (!down && away(e.target)) commitDesc(false); };
    document.addEventListener('pointerdown', pd, true);
    document.addEventListener('pointerup', pu, true);
    document.addEventListener('focusin', fi, true);
    nav.unwatchDesc = () => { document.removeEventListener('pointerdown', pd, true); document.removeEventListener('pointerup', pu, true); document.removeEventListener('focusin', fi, true); nav.unwatchDesc = null; };
  }
  function commitDesc(back = true) {
    const c = byId(nav.descEditing), k = `desc:${nav.descEditing}`;
    nav.descEditing = null; nav.unwatchDesc?.();
    if (c && drafts.has(k)) {
      const v = drafts.get(k).trim(), was = descOf(c);
      if (v !== was.trim()) saveDesc(c, v);
    }
    drafts.delete(k);
    if (back) nav.focusNext = `descview:${c?.id}`;
    setTimeout(() => paintAll(true), 0);              // after the click that left it has landed
  }
  function saveDesc(c, v) {
    const key = `desc:${c.id}`;
    descSent.set(c.id, v);
    bodySv.put(key, { body: { cid: c.id, body: v }, view: { body: v },
      // the stored text as it is (a comment made into a subtask keeps body = its title, shown as no description)
      match: () => ({ body: descBase.has(c.id) ? descBase.get(c.id).v : (byId(c.id) || c).body || '' }),
      onOk: () => { descSent.delete(c.id); descBase.set(c.id, { v, at: Date.now() }); flash(_t('已儲存：{0}', `${nameOf(c)} ${_t('說明')}`)); soon(); },
      onFail: () => { descSent.delete(c.id); paintAll(); },
      onDrop: () => { descSent.delete(c.id); paintAll(); } });
    // drawn by commitDesc, a moment later: now would take away the row that is being clicked, and the click with it
  }
  function descSection(c) {
    const can = !!c.can_edit_body && !hist(), k = `desc:${c.id}`, text = descOf(c), f = bodySv.get(k);
    if (nav.descEditing === c.id && can) {
      const ta = el('textarea', { class: 'textarea kb-nav-desc-in', rows: '5', 'aria-label': _t('說明'), dataset: { k },
        placeholder: people ? _t('細節、步驟、注意事項…（@ 提到同事）') : _t('細節、步驟、注意事項…') });
      ta.value = drafts.get(k) ?? text;
      if (!drafts.has(k)) drafts.set(k, ta.value);
      TT.richInput(ta, { people });
      ta.addEventListener('input', () => drafts.set(k, ta.value));
      ta.addEventListener('keydown', e => {
        if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); e.stopPropagation(); commitDesc(); }
        else if (e.key === 'Escape' && !ime(e)) { e.preventDefault(); e.stopPropagation(); drafts.delete(k); nav.descEditing = null; nav.unwatchDesc?.(); nav.focusNext = `descview:${c.id}`; paintAll(true); }
      });
      const done = el('button', { class: 'btn btn-sm', type: 'button', text: _t('完成'), dataset: { k: `descdone:${c.id}` } });
      done.addEventListener('click', () => commitDesc());
      const ai = aiSuggestBtn({ card_id: nav.card.id, comment_id: c.id, title: c.task.title }, ta);
      ai?.classList.add('btn-sm');
      return sec('kb-nav-descsec kb-nav-editing', h2(_t('說明')), ta, el('div', { class: 'kb-nav-btns' }, ai, done));
    }
    let view;
    if (text.trim()) {
      const rich = TT.richText(text, [cardNow().owner, ...(cardNow().assignees || []), ...(cardNow().mentions || [])], { cls: 'kb-nav-desc-text' });
      if (can) {
        view = el('div', { class: 'kb-nav-descview', role: 'button', tabindex: '0', title: _t('點一下編輯'), dataset: { k: `descview:${c.id}` } }, rich);
        view.addEventListener('click', e => { if (!e.target.closest('a, button')) openDesc(c); });
        view.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target === view) { e.preventDefault(); openDesc(c); } });
      } else view = rich;
    } else if (can) {
      view = el('button', { class: 'kb-nav-adddesc', type: 'button', dataset: { k: `descview:${c.id}` }, text: _t('＋ 加說明') });
      view.addEventListener('click', () => openDesc(c));
    } else view = el('p', { class: 'kb-nav-muted', text: _t('沒有說明') });
    return sec('kb-nav-descsec', h2(_t('說明')), view, f ? descError(c, k, f) : null);
  }
  function descError(c, k, { err, kind }) {
    const drop = el('button', { class: 'kb-link-btn', type: 'button', text: _t('放棄這次修改') });
    drop.addEventListener('click', () => bodySv.drop(k));
    if (kind === 'conflict') {
      const mine = el('button', { class: 'btn btn-sm', type: 'button', text: _t('用我的') });
      const theirs = el('button', { class: 'btn btn-sm', type: 'button', text: _t('用對方的') });
      mine.addEventListener('click', () => bodySv.retry(k, true));
      theirs.addEventListener('click', () => { bodySv.drop(k); refreshNow(true); });
      const v = String(err.detail?.current?.body ?? '').replace(/\s+/g, ' ').slice(0, 40) || _t('（空白）');
      return el('div', { class: 'kb-ed-conflict', role: 'alert' }, el('span', { text: _t('「{0}」剛被別人改成 {1}', _t('說明'), v) }), el('span', { class: 'spacer' }), mine, theirs);
    }
    if (kind === 'net') {
      const again = el('button', { class: 'kb-link-btn', type: 'button', html: svg('refresh') + `<span>${TT.esc(_t('重試'))}</span>` });
      again.addEventListener('click', () => bodySv.retry(k));
      return el('div', { class: 'kb-ed-err', role: 'alert' }, el('span', { text: _t('⚠ 沒有存到（連不上伺服器），你的修改還在') }), again, drop);
    }
    return el('div', { class: 'kb-ed-err', role: 'alert' }, el('span', { text: _t('{0}：{1}', _t('說明'), err.message) }), drop);
  }
  Object.assign(nav, { roText, sideBox, overviewItems, timeBar, detailItems, commitTitle, commitDesc });
}
