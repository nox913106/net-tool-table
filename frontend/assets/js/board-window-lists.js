/* IPMS — task board, task window: the columns of subtasks, and comments. */
import { CLOSED, ime, STATUS, stName } from './board-core.js';
import { isProject } from './board-data.js';
import { thumbs } from './board-files.js';
import { askDeleteComment, refocus } from './board-controls.js';

const { api, el, svg, toast } = TT;

/** The two columns on the left, and the list of lower subtasks. */
export function windowLists(nav) {
  const { people, drafts, cardNow, short, subs, byId, kids, codeOf, parentOf, V, titleOf, nameOf, lateOf, roll, canAdd, flash, go, refreshNow } = nav;

  // ================================================================ col1 / col2
  /** one item in a list: status, number, name, who (people), done/total of everything below (or the due date), › */
  function navRow(c, on) {
    const stKey = V(c, 'status') || 'new', st = STATUS[stKey] || STATUS.new, has = kids(c.id).length > 0, r = has ? roll(c.id) : null;
    const due = V(c, 'due_at'), late = lateOf(c) || (r && r.late > 0), code = codeOf(c), title = titleOf(c), who = people ? V(c, 'assignee') : null;
    const b = el('button', { class: 'kb-nav-row' + (on ? ' is-on' : '') + (CLOSED.has(stKey) ? ' is-closed' : ''), type: 'button', style: { '--c': st.color },
      dataset: { k: `row:${c.id}` }, 'aria-current': on ? 'true' : null, title: _t('{0}（{1}）', (code ? code + ' ' : '') + title, stName(st)) },
      el('span', { class: 'kb-nav-dot', 'aria-hidden': 'true' }),
      code ? el('span', { class: 'kb-nav-code', text: code }) : null,
      el('span', { class: 'kb-nav-rtitle', text: title }),
      who ? TT.avatar(who, 18) : null,
      el('span', { class: 'kb-nav-meta' + (late ? ' is-late' : ''), text: has ? `${r.done}/${r.total}` : short(due) }),
      el('span', { class: 'kb-nav-more', 'aria-hidden': 'true', text: has ? '›' : '' }));
    b.addEventListener('click', () => go(c.id));
    return b;
  }
  /** the card on top of col1: status, kind, name, a bar per status, done/total, overdue, dates */
  function cardHead(on) {
    const t = cardNow(), st = STATUS[t.status] || STATUS.new, all = subs().filter(c => V(c, 'status') !== 'canceled'), r = roll(null);
    const order = ['complete', 'ongoing', 'pending', 'onhold', 'new', 'planning'];
    const starts = subs().map(c => V(c, 'start_at')).filter(Boolean).sort(), dues = subs().map(c => V(c, 'due_at')).filter(Boolean).sort();
    const from = starts[0] || t.start_at, to = dues[dues.length - 1] || t.due_at;
    const b = el('button', { class: 'kb-nav-chead' + (on ? ' is-on' : ''), type: 'button', dataset: { k: 'card' }, title: _t('整張卡片') },
      el('span', { class: 'kb-nav-chead-top' }, el('span', { class: 'kb-nav-stchip', style: { '--c': st.color }, text: TT_LANG === 'en' ? st.label : st.zh }),
        el('span', { class: 'kb-nav-kind', text: isProject(t) ? _t('主卡・專案') : _t('主卡・維運') })),
      el('span', { class: 'kb-nav-chead-t', text: t.title }),
      all.length ? el('span', { class: 'kb-nav-stbar', 'aria-hidden': 'true' }, order.map(k => [k, all.filter(c => (V(c, 'status') || 'new') === k).length]).filter(([, n]) => n)
        .map(([k, n]) => el('span', { style: { flex: String(n), '--c': STATUS[k].color } }))) : null,
      el('span', { class: 'kb-nav-stat' }, el('span', { text: `${r.done}/${r.total}` }), r.late ? el('span', { class: 'is-late', text: _t('逾期 {0}', r.late) }) : null,
        from || to ? el('span', { text: `${short(from) || '—'} → ${short(to) || '—'}` }) : null));
    b.addEventListener('click', () => go(null));
    return b;
  }
  /** an item on top of a list (col1: the grandparent, col2: the parent): number, name, done/total, overdue, due */
  function nodeHead(c, on) {
    const r = roll(c.id), due = V(c, 'due_at');
    const b = el('button', { class: 'kb-nav-nhead' + (on ? ' is-on' : ''), type: 'button', dataset: { k: `head:${c.id}` } },
      el('span', { class: 'kb-nav-nhead-t' }, codeOf(c) ? el('span', { class: 'kb-nav-code', text: codeOf(c) }) : null, el('b', { text: titleOf(c) })),
      el('span', { class: 'kb-nav-stat' }, el('span', { text: `${r.done}/${r.total}` }), r.late ? el('span', { class: 'is-late', text: _t('逾期 {0}', r.late) }) : null,
        due ? el('span', { text: _t('到期 {0}', short(due)) }) : null));
    b.addEventListener('click', () => go(c.id));
    return b;
  }
  /** the card on top of col2 (the overview): its name and counts */
  function cardNode(on) {
    const t = cardNow(), r = roll(null);
    const b = el('button', { class: 'kb-nav-nhead' + (on ? ' is-on' : ''), type: 'button', dataset: { k: 'head:card' } },
      el('span', { class: 'kb-nav-nhead-t' }, el('b', { text: t.title })),
      el('span', { class: 'kb-nav-stat' }, el('span', { text: `${r.done}/${r.total}` }), r.late ? el('span', { class: 'is-late', text: _t('逾期 {0}', r.late) }) : null,
        t.due_at ? el('span', { text: _t('到期 {0}', short(t.due_at)) }) : null));
    b.addEventListener('click', () => go(null));
    return b;
  }
  function col1Items() {
    const c = byId(nav.cur);
    if (!c) return [];                                      // the overview: col2 has the card's items
    const p = parentOf(c), g = p ? parentOf(p) : null, sel = p ? p.id : c.id;
    return [g ? nodeHead(g, false) : cardHead(false),
      el('div', { class: 'kb-nav-list', role: 'list', 'aria-label': g ? nameOf(g) : _t('主項') }, kids(g ? g.id : null).map(x => navRow(x, x.id === sel)))];
  }
  function col2Items() {
    const c = byId(nav.cur), p = parentOf(c);
    const pid = c ? (p ? p.id : c.id) : null;
    const list = kids(pid);
    return [c ? nodeHead(p || c, !p) : cardNode(true),
      el('div', { class: 'kb-nav-list', role: 'list' }, list.map(x => navRow(x, !!p && x.id === c.id))),
      list.length ? null : el('p', { class: 'kb-nav-empty', text: _t('還沒有子任務') }),
      addBox(pid, 'col')];
  }
  /** ＋ 新增: Enter adds below pid (null: the card) */
  function addBox(pid, where) {
    if (!canAdd(pid)) return null;
    const k = `add:${where}:${pid ?? 'card'}`, p = byId(pid);
    const label = where === 'col' ? (p ? _t('＋ 新增 {0} 的子任務，按 Enter', nameOf(p)) : _t('＋ 新增子任務，按 Enter'))
      : (p ? _t('新增 {0} 的下層子任務，按 Enter', nameOf(p)) : _t('新增子任務，按 Enter'));
    const inp = el('input', { class: 'kb-nav-addin', maxlength: '200', placeholder: label, 'aria-label': label, dataset: { k }, value: drafts.get(k) || '' });
    inp.addEventListener('input', () => setDraft(k, inp.value));
    inp.addEventListener('keydown', async e => {
      if (ime(e)) return;
      if (e.key === 'Escape' && inp.value) { e.preventDefault(); e.stopPropagation(); inp.value = ''; drafts.delete(k); return; }
      if (e.key !== 'Enter' || !inp.value.trim()) return;
      e.preventDefault(); e.stopPropagation();
      const title = inp.value.trim();
      inp.disabled = true;
      try {
        await api(`/api/tasks/${nav.card.id}/subtasks`, { method: 'POST', body: pid == null ? { title } : { title, parent: pid } });
        drafts.delete(k); nav.focusNext = k;
        flash(_t('已新增：{0}', title));
        await refreshNow(true);
      } catch (err) { toast(err.message, true); inp.disabled = false; inp.focus(); }
    });
    return where === 'col' ? inp : el('label', { class: 'kb-nav-addrow' }, el('span', { 'aria-hidden': 'true', text: '+' }), inp);
  }
  const setDraft = (k, v) => { if (String(v ?? '').trim()) drafts.set(k, v); else drafts.delete(k); };

  // ================================================================ detail: shared pieces
  const sec = (cls, ...kids_) => el('section', { class: 'kb-nav-sec ' + cls }, ...kids_);
  const h2 = (text, n) => el('div', { class: 'kb-nav-h2row' }, el('h2', { class: 'kb-nav-h2', text }), n != null ? el('span', { class: 'kb-nav-n', text: String(n) }) : null);
  /** one lower item: number, status, name, who, due, › */
  function kidRow(k) {
    const stKey = V(k, 'status') || 'new', st = STATUS[stKey] || STATUS.new, due = V(k, 'due_at');
    const who = people ? V(k, 'assignee') : null;
    const b = el('button', { class: 'kb-nav-kid' + (CLOSED.has(stKey) ? ' is-closed' : ''), type: 'button', style: { '--c': st.color }, dataset: { k: `kid:${k.id}` } },
      el('span', { class: 'kb-nav-code', text: codeOf(k) }),
      el('span', { class: 'kb-nav-kst', text: TT_LANG === 'en' ? st.label : st.zh }),
      el('span', { class: 'kb-nav-rtitle', text: titleOf(k) }),
      people ? (who ? TT.avatar(who, 18) : el('span', { class: 'kb-nav-nobody', 'aria-hidden': 'true' })) : null,
      el('span', { class: 'kb-nav-kdue' + (lateOf(k) ? ' is-late' : ''), text: short(due) }),
      el('span', { class: 'kb-nav-more', 'aria-hidden': 'true', text: '›' }));
    b.addEventListener('click', () => go(k.id));
    return b;
  }
  function kidsSection(pid, title) {
    const list = kids(pid), r = roll(pid);
    return sec('kb-nav-kids',
      h2(title, list.length ? `${r.done}/${r.total}` : '0'),
      list.length ? el('div', { class: 'kb-nav-kidlist' }, list.map(kidRow)) : null,
      addBox(pid, 'detail'));
  }
  Object.assign(nav, { col1Items, col2Items, setDraft, sec, h2, kidsSection });
}

/** Comments and the box to write one. */
export function windowComments(nav) {
  const { people, base, drafts, sending, cardNow, hist, byId, isField, detail, wrap, flash, paintAll, refreshNow, setDraft } = nav;
  /** a comment: who, when, text, images; 編輯 / 刪除 for whoever may; 回覆 on card comments */
  function cmtNode(r, onReply) {
    if (nav.editCmt === r.id) return editBox(r);
    const ed = r.can_edit_body && !hist() ? el('button', { class: 'kb-link-btn', type: 'button', dataset: { k: `ed:${r.id}` }, html: svg('edit') + `<span>${TT.esc(_t('編輯'))}</span>` }) : null;
    const del = r.can_delete && !hist() ? el('button', { class: 'kb-link-btn is-danger', type: 'button', dataset: { k: `del:${r.id}` }, 'aria-label': _t('刪除留言'), html: svg('trash') + `<span>${TT.esc(_t('刪除'))}</span>` }) : null;
    const rp = onReply && !hist() ? el('button', { class: 'kb-link-btn', type: 'button', dataset: { k: `rp:${r.id}` }, html: svg('message') + `<span>${TT.esc(_t('回覆'))}</span>` }) : null;
    ed?.addEventListener('click', () => { nav.editCmt = r.id; nav.focusNext = `edit:${r.id}`; paintAll(true); });
    del?.addEventListener('click', async () => {
      const from = document.activeElement;
      if (!(await askDeleteComment(r.replies?.length))) { refocus(from, wrap); return; }
      try { await api(`${base}/${r.id}`, { method: 'DELETE' }); flash(_t('已刪除留言')); await refreshNow(true); }
      catch (e) { toast(e.message, true); return; }
      // deleted: the focus goes to the comment box of the same place (the item's, or the card's)
      const a = document.activeElement;
      if (!a || a === document.body || !wrap.contains(a)) detail.querySelector(`[data-k="${byId(r.parent_id) ? `cmt:${r.parent_id}` : 'cmt:card'}"]`)?.focus();
    });
    rp?.addEventListener('click', onReply);
    return el('div', { class: 'kb-nav-cmt', dataset: { cid: r.id } },
      people ? TT.avatar(r.author, 22) : null,
      el('div', { class: 'kb-nav-cmt-main' },
        el('div', { class: 'kb-nav-cmt-head' }, people ? el('strong', { text: TT.nameOf(r.author) }) : null,
          el('small', { text: TT.utcLocalShort(r.created_at) + (r.edited_at ? _t('（已編輯）') : '') }), el('span', { class: 'spacer' }), rp, ed, del),
        r.body ? TT.richText(r.body, [cardNow().owner, ...(cardNow().assignees || []), ...(cardNow().mentions || [])], { cls: 'kb-nav-cmt-body' }) : null,
        r.images?.length ? thumbs(r.images, { size: 'sm' }) : null));
  }
  function editBox(r) {
    const k = `edit:${r.id}`;
    const ta = el('textarea', { class: 'textarea kb-nav-cin', rows: '3', 'aria-label': _t('修改留言'), dataset: { k } });
    ta.value = drafts.get(k) ?? (r.body || '');
    TT.richInput(ta, { people });
    ta.addEventListener('input', () => { if (ta.value !== (r.body || '')) drafts.set(k, ta.value); else drafts.delete(k); });
    const ok = el('button', { class: 'btn btn-sm btn-primary', type: 'button', text: _t('儲存') });
    const no = el('button', { class: 'btn btn-sm btn-ghost', type: 'button', text: _t('取消') });
    no.addEventListener('click', () => { drafts.delete(k); nav.editCmt = null; nav.focusNext = `ed:${r.id}`; paintAll(true); });
    ok.addEventListener('click', async () => {
      ok.disabled = true;
      try {
        await api(`${base}/${r.id}`, { method: 'PUT', body: { body: ta.value, if_match: { body: r.body || '' } } });
        drafts.delete(k);
        if (nav.editCmt === r.id) { nav.editCmt = null; nav.focusNext = `ed:${r.id}`; }     // not another one opened meanwhile
        flash(_t('已儲存：{0}', _t('留言')));
        await refreshNow(true);
      } catch (e) { toast(e.status === 409 ? _t('這則留言剛被別人修改，請重新開啟後再改') : e.message, true); ok.disabled = false; }
    });
    ta.addEventListener('keydown', e => {
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); e.stopPropagation(); ok.click(); }
      else if (e.key === 'Escape' && !ime(e)) { e.preventDefault(); e.stopPropagation(); no.click(); }
    });
    return el('div', { class: 'kb-nav-cmt is-edit kb-nav-editing' }, el('div', { class: 'kb-nav-cmt-main' }, ta, el('div', { class: 'kb-nav-btns' }, no, ok)));
  }
  /** the comment box: Ctrl+Enter or 送出 (history: none) */
  function composer(parentId, k, placeholder) {
    if (hist()) return null;
    const ta = el('textarea', { class: 'textarea kb-nav-cin', rows: '2', 'aria-label': _t('留言'), dataset: { k },
      placeholder: placeholder + (people ? _t('（@ 提到同事，Ctrl+Enter 送出）') : _t('（Ctrl+Enter 送出）')) });
    ta.value = drafts.get(k) || '';
    TT.richInput(ta, { people });
    ta.addEventListener('input', () => setDraft(k, ta.value));
    const send = el('button', { class: 'btn kb-nav-send', type: 'button', text: _t('送出'), disabled: sending.has(k), dataset: { k: `${k}:send` } });
    // the box and button on screen now: a repaint while the comment was on its way replaced these
    const shown = key => detail.querySelector(`[data-k="${CSS.escape(key)}"]`);
    const go_ = async () => {
      const body = ta.value;
      if (!body.trim() || sending.has(k)) return;
      sending.add(k); send.disabled = true;
      let sent = false;
      try {
        await api(base, { method: 'POST', body: parentId ? { body, parent_id: parentId } : { body } });
        sent = true;
      } catch (e) { toast(e.message, true); }
      sending.delete(k);
      const live = shown(k), btn = shown(`${k}:send`), a = document.activeElement;
      if (btn) btn.disabled = false;
      if (!sent) return;
      drafts.delete(k); ta.value = '';
      if (live) live.value = '';
      // gone to another item or typing in another box meanwhile: the focus stays there
      if (live && (!isField(a) || live.parentNode.contains(a))) nav.focusNext = k;
      if (nav.replyOpen === parentId) nav.replyOpen = null;
      flash(_t('已送出留言'));
      await refreshNow(true);
    };
    send.addEventListener('click', go_);
    ta.addEventListener('keydown', e => {
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); e.stopPropagation(); go_(); }
      // Esc: the text editor keeps the key from the window, so close from here (a typed comment is asked about first)
      else if (e.key === 'Escape' && !ime(e) && TT.topModal() === wrap && !TT.popupOpen(e.key)) { e.preventDefault(); e.stopPropagation(); nav.requestClose(); }
    });
    return el('div', { class: 'kb-nav-composer' }, ta, send);
  }
  Object.assign(nav, { cmtNode, composer });
}
