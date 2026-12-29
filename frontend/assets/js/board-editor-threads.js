/* IPMS — task board, card editor: comments and subtasks, loaded and repainted together. */
import { ime, meInfo } from './board-core.js';
import { find, load, reread } from './board-data.js';
import { localItem, pickFiles, thumbs, uploadFile } from './board-files.js';
import { afterDelete, askDeleteComment, askDeleteSub, refocus } from './board-controls.js';
import { subtaskSaver } from './board-subtask.js';
import { threadTree } from './board-editor-tree.js';

const { api, el, svg, toast } = TT;

/** The card's comment list, shown in two places: its subtasks (內容, right column: counts, four tiles, the status
 *  bar, filters and the tree; a row opens its fields, its comments and the add-below box in place) and its own
 *  comments (the 留言 tab). */
export function cardThreads(dlg) {
  const { isHist, applyFresh, paintTabs, body, paintStatus, wrap, requestClose } = dlg;
  const th = {};   // what the comments and the subtask tree share (th.x is always the present value)
  const subsBox = el('div', { class: 'kb-ed-subs' });
  const cmtBox = el('div', { class: 'kb-ed-cmts' });
  const cmtList = el('div', { class: 'kb-comment-list' });
  const input = el('textarea', { class: 'textarea kb-comment-input', rows: '2', 'aria-label': _t('留言'),
    placeholder: meInfo.people ? _t('留言…（@ 提到同事，Ctrl+Enter 送出）') : _t('留言…（Ctrl+Enter 送出）') });
  TT.richInput(input, { people: meInfo.people });
  const send = el('button', { class: 'btn btn-sm btn-primary', type: 'button', html: svg('message') + TT.esc(_t('送出')) });
  const attach = el('button', { class: 'btn btn-sm kb-comment-attach', type: 'button', title: _t('附加圖片或檔案（也可以貼上或拖曳）'), 'aria-label': _t('附加檔案'), html: svg('paperclip') });
  const pendingBox = el('div', { class: 'kb-comment-pending' });
  let pending = [];
  const paintPending = () => {
    pendingBox.replaceChildren(...(pending.length ? [thumbs(pending, { size: 'sm', onRemove: dropPending })] : []));
    send.disabled = pending.some(x => x.uploading);
  };
  async function dropPending(im) {
    pending = pending.filter(x => x !== im);
    paintPending();
    if (im.id) api(`/api/tasks/${dlg.task.id}/images/${im.id}`, { method: 'DELETE' }).catch(() => {});
  }
  const addCommentImages = async files => {
    if (isHist()) return;
    for (const f of files) {
      const item = { ...localItem(f), file: null, uploading: true };
      pending.push(item);
      paintPending();
      try { Object.assign(item, await uploadFile(dlg.task.id, f, 'comment'), { uploading: false }); }
      catch (e) { toast(e.message, true); pending = pending.filter(x => x !== item); }
      paintPending();
    }
  };
  attach.addEventListener('click', () => pickFiles(addCommentImages));

  const ORDER_KEY = 'tt-comment-order';
  let newestFirst = TT.store.get(ORDER_KEY) === 'desc';
  const orderBtn = el('button', { class: 'btn btn-sm btn-ghost kb-comment-order', type: 'button' });
  const paintOrder = () => {
    orderBtn.innerHTML = svg('clock') + TT.esc(newestFirst ? _t('最新在上') : _t('最舊在上'));
    orderBtn.title = newestFirst ? _t('目前依留言時間遞減（新→舊），點一下改為遞增') : _t('目前依留言時間遞增（舊→新），點一下改為遞減');
  };
  paintOrder();
  orderBtn.addEventListener('click', () => { newestFirst = !newestFirst; TT.store.set(ORDER_KEY, newestFirst ? 'desc' : 'asc'); paintOrder(); paintCmts(); });

  let threadsList = []; th.allThreads = []; th.loaded = false;
  let fetchedAt = Date.now();
  th.replyTo = null; th.replyEl = null;  // { root, mention } and its box
  th.editing = null; th.editEl = null;   // comment id being edited inline, its box
  let lastSig = null;

  // ---- 子任務: what the tree shows
  th.filter = 'all';                  // all | open | late | mine
  th.foldClosed = TT.store.get('kb-fold-closed', true) !== false;   // 已完成的主項收合
  const opened = new Set();            // folded 主項 opened one by one
  th.expanded = null;                 // subtasks whose lower level shows (first paint: the 主項)
  th.openId = null;                   // the row whose fields are open
  th.renaming = null;                 // the row whose title is being renamed
  th.adding = false;                  // the「＋ 新增子任務」box shows
  let prompt = null;                   // { cid, entry }: the note asked for after ■ 停止
  const drafts = new Map();            // text typed in the tree, kept across repaints (comment, lower item, rename …)
  const sending = new Set();           // comments on their way (data-k): a line painted again meanwhile cannot send it twice
  th.focusNext = null;                // data-k to focus after the next paint
  th.pendingPaint = false;            // a repaint waits until the person leaves the box they type in

  const sigOf = c => (c ? JSON.stringify([c.comments, c.subtasks || null]) : null);
  const typing = () => { const a = document.activeElement; return !!a && subsBox.contains(a) && (a.isContentEditable || a.matches('textarea, input:not([type=checkbox]):not([type=radio])')); };
  /** something is being typed (a reply, an edit, a comment or field in the tree): a reload from elsewhere would lose it */
  const busyTyping = () => !!(th.replyEl?.isConnected || th.editEl?.isConnected || prompt || th.renaming != null || typing()
    || [...drafts.values()].some(v => String(v ?? '').trim()) || cmtList.contains(document.activeElement));
  /** Comments and the board together (the board's answer must not fetch the comments a second time). */
  const reloadAll = async () => { await Promise.all([both(true), load(true).catch(() => {})]); };
  const subPut = async (c, body) => {
    try { await api(`/api/tasks/${dlg.task.id}/comments/${c.id}/task`, { method: 'PUT', body }); }
    catch (e) { toast(e.message, true); }
    await reloadAll();
  };

  // after a subtask save: the rows (150 ms), the card for its status and dates, the board (1 s)
  /** the card first, so that nothing somebody else adds between the two is taken for shown */
  async function both(force) { await refreshCard(); await loadComments(force); }
  let soonT = null, boardT = null;
  function boardSoon() {
    clearTimeout(boardT);
    boardT = setTimeout(() => load(true).catch(() => {}), 1000);          // sync() then sees what somebody else changed meanwhile
  }
  function soon() {
    clearTimeout(soonT);
    soonT = setTimeout(both, 150);
    boardSoon();
  }
  async function refreshCard() {
    try {
      applyFresh(await reread(dlg.task.id));
    } catch { /* the board's reload brings it */ }
  }
  /** after adding, ordering, deleting or the timer: the rows and the card now, the board in a moment */
  async function refreshNow(force = true) { await both(force); boardSoon(); }
  const subSv = subtaskSaver(dlg.task.id, { after: (c, ok) => (ok ? soon() : paintSubs(true)), onState: () => paintStatus(), row: id => byId(id) });
  const kit = {
    saver: subSv, people: !!meInfo.people, drafts,
    kids: id => kidsOf(id),
    above: c => { const out = [dlg.task.status]; for (let x = byId(c.task_parent_id), n = 0; x && n < 50; x = byId(x.task_parent_id), n++) out.push(x.task?.status); return out; },
    get fetchedAt() { return fetchedAt; },
    prompt: () => prompt,
    setPrompt: v => { prompt = v; },
    reload: (force = true) => refreshNow(force),
    repaint: () => paintSubs(true),
  };

  const renderBody = text => TT.richText(text, [dlg.t.owner, ...(dlg.t.assignees || []), ...(dlg.t.mentions || [])], { cls: 'kb-comment-body' });
  /** 刪除: a subtask asks with what goes with it (the word typed when items below it go too), a comment asks too
   *  (askDeleteComment). Declined: the focus back on ⋯ / 🗑. Deleted: the next item at its level has the focus;
   *  a comment's box gets it (the subtask's own comment box, or the card's in 留言). */
  async function removeThread(c, isRoot = true) {
    const from = document.activeElement;
    const ok = c.task ? await askDeleteSub(c, { below: id => belowItems(id), titleOf: x => subSv.view(x, 'title') || x.task.title })
      : await askDeleteComment(isRoot ? c.replies?.length : 0);
    if (!ok) { refocus(from, subsBox.closest('.modal')); return; }
    const next = c.task ? afterDelete(c, kidsOf) : null;
    try {
      await api(`/api/tasks/${dlg.task.id}/comments/${c.id}`, { method: 'DELETE' });
      if (th.openId === c.id) th.openId = null;
      const ofSub = !c.task && !!byId(c.parent_id)?.task;
      if (c.task) th.focusNext = next != null ? `title:${next}` : 'addtop';
      else if (ofSub) th.focusNext = `cmt:${c.parent_id}`;
      await reloadAll();
      if (c.task) {
        if (!subsBox.contains(document.activeElement)) (subsBox.querySelector('.kb-ed-ttitle') || subsBox.querySelector('button'))?.focus({ preventScroll: true });
        if (subsBox.contains(document.activeElement)) document.activeElement.scrollIntoView({ block: 'nearest' });
      } else if (!ofSub && (!document.activeElement || document.activeElement === document.body)) input.focus();
    } catch (e) { toast(e.message, true); refocus(from, subsBox.closest('.modal')); }
  }
  const delBtn = (c, isRoot) => {
    if (!c.can_delete) return null;
    const x = el('button', { class: 'kb-comment-del', type: 'button', title: isRoot && c.replies?.length ? _t('刪除留言（連同回覆）') : _t('刪除留言'), 'aria-label': _t('刪除留言'), html: svg('trash') });
    x.addEventListener('click', () => removeThread(c, isRoot));
    return x;
  };
  const linkBtn = (label, icon, fn, title) => {
    const b = el('button', { class: 'kb-link-btn', type: 'button', title: title || label, html: svg(icon) + `<span>${TT.esc(label)}</span>` });
    b.addEventListener('click', fn);
    return b;
  };
  Object.assign(th, { subsBox, opened, drafts, sending, typing, reloadAll, subPut, refreshNow, subSv, kit, renderBody, removeThread, delBtn, linkBtn });
  threadComments(dlg, th);
  const { commentNode } = th;
  threadTree(dlg, th);
  const { byId, kidsOf, subCode, belowItems, paintSubs } = th;

  function paintCmts() {
    const cmts = threadsList.filter(c => !c.task);
    if (newestFirst) cmts.reverse();
    cmtList.replaceChildren(...(cmts.length ? cmts.map(c => commentNode(c, null)) : [el('p', { class: 'kb-ed-muted', text: _t('還沒有留言') })]));
    const hist = isHist();
    composer.hidden = hist; pendingBox.hidden = hist;
  }
  function paint(force = true) {
    paintCmts();
    paintSubs(force);
    paintTabs();
  }

  let askedSeq = 0, shownSeq = 0;      // an answer older than the one already shown is dropped
  async function loadComments(force = false) {
    const my = ++askedSeq, says = sigOf(find(dlg.task.id));
    try {
      const asked = Date.now();
      const list = await api(`/api/tasks/${dlg.task.id}/comments`);
      if (my < shownSeq) { if (force) paint(true); return; }               // newer ones are here, but not painted while a box was typed in
      shownSeq = my;
      lastSig = says;                                                      // as the card was before they were asked for: what came after it is not in them for certain
      th.allThreads = list;
      threadsList = th.allThreads.filter(c => !c.task_parent_id);          // subtasks of subtasks: under their parent
      fetchedAt = Date.now();
      subSv.fresh(asked);
      th.loaded = true;
      if (th.openId != null && !byId(th.openId)?.task) th.openId = null;
      if (prompt && !byId(prompt.cid)?.task) prompt = null;
      paint(force);
    } catch (e) { if (!th.loaded) subsBox.replaceChildren(el('p', { class: 'kb-ed-muted', text: e.message })); }   // shown before: kept until the next answer
  }
  send.addEventListener('click', async () => {
    if (!input.value.trim() && !pending.length) return;
    send.disabled = true;
    try {
      await api(`/api/tasks/${dlg.task.id}/comments`, { method: 'POST', body: { body: input.value, images: pending.map(x => x.id) } });
      input.value = '';
      pending.forEach(x => x.preview && URL.revokeObjectURL(x.preview));
      pending = [];
      paintPending();
      await reloadAll();
      if (newestFirst) body.scrollTop = 0;
    }
    catch (e) { toast(e.message, true); }
    send.disabled = false;
  });
  input.addEventListener('keydown', e => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); e.stopPropagation(); send.click(); }
    // Esc: the editor keeps the key from the dialog, so close from here (a typed comment is asked about first)
    else if (e.key === 'Escape' && !ime(e) && TT.topModal() === wrap) { e.preventDefault(); e.stopPropagation(); requestClose(); }
  });
  const composer = el('div', { class: 'kb-comment-new' }, input, el('div', { class: 'kb-comment-btns' }, attach, send));

  cmtBox.append(
    el('div', { class: 'kb-ed-cmthead' }, el('h2', { class: 'kb-ed-h', text: _t('卡片留言') }), el('span', { class: 'spacer' }), orderBtn),
    cmtList, pendingBox, composer,
    el('p', { class: 'kb-ed-hint', text: _t('子任務的留言留在各子任務裡，這裡只放整張卡片的討論。') }));
  subsBox.append(el('p', { class: 'kb-ed-muted', text: _t('載入中…') }));
  Object.assign(th, { paint });
  let behind = false;
  for (const x of [subsBox, cmtBox]) x.addEventListener('focusout', () => setTimeout(() => { if (behind && x.isConnected && !busyTyping()) { behind = false; loadComments(); } }, 0));
  loadComments();

  return {
    subsBox, cmtBox, addFiles: addCommentImages,
    count: () => (th.loaded ? threadsList.filter(c => !c.task).length : null),
    reload: reloadAll,
    /** a change made elsewhere (another person, portable sync): fetch the comments again, or once the box being typed in is left */
    sync(fresh) { const s = sigOf(fresh); behind = s !== lastSig && busyTyping(); if (s !== lastSig && !behind) { lastSig = s; loadComments(); } },
    hasDraft: () => !!(input.value.trim() || pending.length || (th.replyEl?.isConnected && th.replyEl.value.trim() && th.replyEl.value.trim() !== (th.replyTo?.mention ? `@${th.replyTo.mention}` : ''))
      || (th.editEl?.isConnected && th.editEl.value !== th.editEl.orig) || prompt
      || [...drafts.entries()].some(([k, v]) => /^(cmt|add|ren):|^newtop$/.test(k) && String(v ?? '').trim())),
    /** subtask saves for the footer's save status and the close check */
    failed: () => subSv.failed(),
    pending: () => subSv.pending(),
    savedAt: () => subSv.savedAt(),
    retryNet: () => subSv.retryNet(),
    /** commit what is being typed in the tree (a rename, a date or estimate not left yet), then wait for the saves */
    async flush() {
      const a = document.activeElement;
      if (a && subsBox.contains(a) && a.matches('input')) a.blur();
      await subSv.flush();
    },
    focusComposer: () => input.focus(),
    repaint: () => paintSubs(),
    /** a subtask's outline number (A1, A1-1 …), as the tree shows it */
    code: id => subCode(id),
    stop: () => { clearTimeout(soonT); clearTimeout(boardT); },
  };
}

/** A card comment with its replies. */
export function threadComments(dlg, th) {
  const { isHist } = dlg;
  const { reloadAll, subPut, renderBody, delBtn, linkBtn } = th;

  function editBox(c) {
    const box = el('textarea', { class: 'textarea kb-reply-input', rows: '3', 'aria-label': _t('修改留言') });
    box.value = c.body || '';
    box.orig = c.body || '';
    TT.richInput(box, { people: meInfo.people });
    th.editEl = box;
    const ok = el('button', { class: 'btn btn-sm btn-primary', type: 'button', text: _t('儲存') });
    const cancel = el('button', { class: 'btn btn-sm btn-ghost', type: 'button', text: _t('取消') });
    cancel.addEventListener('click', () => { th.editing = null; th.editEl = null; th.paint(); });
    ok.addEventListener('click', async () => {
      ok.disabled = true;
      try { await api(`/api/tasks/${dlg.task.id}/comments/${c.id}`, { method: 'PUT', body: { body: box.value, if_match: { body: c.body || '' } } }); th.editing = null; th.editEl = null; await reloadAll(); }
      catch (e) { toast(e.status === 409 ? _t('這則留言剛被別人修改，請重新開啟後再改') : e.message, true); ok.disabled = false; }
    });
    box.addEventListener('keydown', e => {
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); e.stopPropagation(); ok.click(); }
      if (e.key === 'Escape' && !ime(e)) { e.preventDefault(); e.stopPropagation(); cancel.click(); }
    });
    setTimeout(() => box.focus(), 0);
    return el('div', { class: 'kb-reply-new' }, box, el('div', { class: 'kb-comment-btns' }, ok, cancel));
  }

  function replyBox(root) {
    const box = el('textarea', { class: 'textarea kb-reply-input', rows: '2', 'aria-label': _t('回覆'), placeholder: _t("回覆 {0}…（Ctrl+Enter 送出，Esc 取消）", TT.nameOf(root.author)) });
    TT.richInput(box, { people: meInfo.people });
    if (th.replyTo.mention) box.value = `@${th.replyTo.mention} `;
    th.replyEl = box;
    const go = el('button', { class: 'btn btn-sm btn-primary', type: 'button', text: _t('回覆') });
    const cancel = el('button', { class: 'btn btn-sm btn-ghost', type: 'button', text: _t('取消') });
    cancel.addEventListener('click', () => { th.replyTo = null; th.replyEl = null; th.paint(); });
    go.addEventListener('click', async () => {
      if (!box.value.trim()) return;
      go.disabled = true;
      try { await api(`/api/tasks/${dlg.task.id}/comments`, { method: 'POST', body: { body: box.value, parent_id: root.id } }); th.replyTo = null; th.replyEl = null; await reloadAll(); }
      catch (e) { toast(e.message, true); go.disabled = false; }
    });
    box.addEventListener('keydown', e => {
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); e.stopPropagation(); go.click(); }
      if (e.key === 'Escape' && !ime(e)) { e.preventDefault(); e.stopPropagation(); cancel.click(); }
    });
    setTimeout(() => { box.focus(); box.setSelectionRange?.(box.value.length, box.value.length); }, 0);
    return el('div', { class: 'kb-reply-new' }, box, el('div', { class: 'kb-comment-btns' }, go, cancel));
  }

  /** A card comment (the 留言 tab) with its replies: 回覆, 編輯 (own), 設為子任務 (card editors), 刪除. */
  function commentNode(c, root) {
    const isRoot = !root;
    const actions = el('span', { class: 'kb-comment-actions' },
      !isHist() ? linkBtn(_t('回覆'), 'message', () => { th.replyTo = { root: (root || c).id, mention: isRoot ? null : c.author?.username }; th.paint(); }) : null,
      c.can_edit_body ? linkBtn(_t('編輯'), 'edit', () => { th.editing = c.id; th.paint(); }) : null,
      isRoot && c.can_make_task && !c.task_parent_id
        ? linkBtn(_t('設為子任務'), 'check', () => subPut(c, { is_task: true }).then(() => toast(_t('已設為子任務（在「內容」分頁）'))), _t('把這則留言變成這張卡片的子任務（可設定狀態、負責人、日期與工時）')) : null,
      delBtn(c, isRoot));
    return el('div', { class: 'kb-comment' + (isRoot ? '' : ' is-reply'), dataset: { cid: c.id } }, TT.avatar(c.author, isRoot ? 28 : 22),
      el('div', { class: 'kb-comment-main' },
        el('div', { class: 'kb-comment-head' }, el('strong', { text: TT.nameOf(c.author) }), el('small', { text: TT.utcLocalShort(c.created_at) }), actions),
        th.editing === c.id ? editBox(c) : c.body ? renderBody(c.body) : null,
        c.edited_at && th.editing !== c.id ? el('small', { class: 'kb-edited', text: _t('（已編輯）') }) : null,
        c.images?.length ? thumbs(c.images, { size: 'sm' }) : null,
        isRoot && c.replies.length ? el('div', { class: 'kb-replies' }, c.replies.map(r => commentNode(r, c))) : null,
        isRoot && th.replyTo?.root === c.id ? replyBox(c) : null));
  }
  Object.assign(th, { editBox, commentNode });
}
