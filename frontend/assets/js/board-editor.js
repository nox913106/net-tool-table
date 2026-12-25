/* IPMS — task board: the card editor (編輯卡片 / 新增卡片). Every field saves by itself; its parts are in board-editor-*.js. */
import { ime, meInfo, PRIORITIES, REMINDS, SEP, STATUS, tasks } from './board-core.js';
import { fmt, hm, repeatText } from './board-dates.js';
import { deleteCard, find, isProject, load, remember, save } from './board-data.js';
import { attachFiles, uploadFile } from './board-files.js';
import { askBox, closeOpenWork, fieldSaver, focusBack, tabInside } from './board-controls.js';
import { askPermission } from './board-alerts.js';
import { exportReport } from './board-export.js';
import { editorHead } from './board-editor-head.js';
import { editorFields } from './board-editor-fields.js';
import { editorFiles, editorLog } from './board-editor-files.js';
import { cardThreads } from './board-editor-threads.js';

const { api, el, svg, toast } = TT;

/**
 * The card editor (編輯卡片): a header (title, status, priority, 在任務視窗開啟, ⋯), the tabs 內容 / 留言 / 附件 /
 * 活動紀錄 and a footer. Every field saves on its own as soon as it is changed (fieldSaver: only that field, with
 * if_match), so there is no 儲存 button. A new card (task = null) is filled in the same window, created with
 * 建立, and the window then goes on with autosave.
 */
export function openEditor(task, defaults = {}) {
  const dlg = { task };   // what the parts of this editor share (dlg.x is always the present value)
  const open = document.querySelector('.modal.kb-ed-modal');
  if (dlg.task && open?.cardId?.() === dlg.task.id) return;              // that card's editor is already open
  if (closeOpenWork(() => openEditor(dlg.task, defaults))) return;
  const giveBack = focusBack();
  dlg.t = dlg.task ? { ...dlg.task } : { title: defaults.title || '', description: '', status: defaults.status || 'new', priority: 'normal',
    start_at: null, due_at: null, remind: 1440, repeat: defaults.repeat || null, repeat_every: 1,
    assignees: (defaults.assignees || []).map(p => ({ ...p })), kind: defaults.kind || 'ops', project_id: defaults.project_id || null,
    tags: [], milestone: false, deps: [], win: null, started_at: null, outline_style: null, images: [], files: [] };
  const opt = {};                     // field → { v, seq }: a value on its way to the server (shown meanwhile)
  let seq = 0;
  const V = k => (k in opt ? opt[k].v : dlg.t[k]);
  const isRO = () => !!dlg.task && dlg.t.can_edit === false;            // read-only managers: view + comment
  const isHist = () => !!dlg.task && !!dlg.t.history;                    // 歷史區: view only
  const canEdit = () => !isRO();
  const canAssign = () => !!meInfo.people && !isHist() && (dlg.task ? !!dlg.t.can_assign : meInfo.board?.edit !== 'own' || !!meInfo.board?.team_edit);
  const split = v => { const [d, tm] = (v || '').split('T'); return [d || '', tm || '']; };
  const pick = (o, keys) => Object.fromEntries(keys.map(k => [k, o[k] ?? null]));
  const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
  const NAMES = { title: _t('標題'), description: _t('說明'), status: _t('狀態'), priority: _t('優先'), assignees: _t('負責人'), start_at: _t('開始'),
    due_at: _t('到期'), tags: _t('標籤'), remind: _t('提醒'), repeat: _t('重複'), repeat_every: _t('重複'), kind: _t('類型'), project_id: _t('歸屬專案'),
    outline_style: _t('階層前綴'), milestone: _t('里程碑'), deps: _t('前置任務'), win: _t('共用時段'), started_at: _t('實際開始') };
  const STYLE_NAMES = { alpha: _t('英數階層'), num: _t('數字大綱'), zh: _t('中文公文'), pts: _t('階段／工作'), none: _t('不加前綴') };
  const ymd = v => (v ? v.slice(0, 10).replace(/-/g, '/') + (v.length > 10 ? ' ' + v.slice(11, 16) : '') : '');
  const md = v => (v ? `${+v.slice(5, 7)}/${+v.slice(8, 10)}` : '');
  const stText = s => (TT_LANG === 'en' ? s.label : `${s.label} ${s.zh}`);

  // ---- saving
  const saver = fieldSaver((body, match) => save(dlg.task.id, match ? { ...body, if_match: match } : body), () => paintStatus());
  const failOf = key => saver.get(key);
  /** Save fields; a new card keeps them for 建立. key: the fields saved together; match(): the values they were based on;
   *  view: what to show until the answer comes (defaults to body). */
  function commit(key, body, { match, view = body, onOk } = {}) {
    if (!dlg.task) { Object.assign(dlg.t, view); saver.drop(key); repaint(); return; }
    const my = ++seq;
    for (const [k, v] of Object.entries(view)) opt[k] = { v, seq: my };
    const clear = () => { for (const k of Object.keys(view)) if (opt[k]?.seq === my) delete opt[k]; };
    saver.put(key, { body, view, match: match || (() => pick(dlg.t, Object.keys(body))),
      onOk: fresh => { clear(); onOk?.(fresh); applyFresh(fresh); },
      onFail: () => { clear(); repaint(); },
      onDrop: () => { clear(); repaint(); } });
    repaint();
  }
  /** The card as the server has it now (after a save, or a change made elsewhere): repaint what is not being edited. */
  function applyFresh(fresh) {
    if (!fresh || !wrap.isConnected) return;
    dlg.task = fresh;
    dlg.t = { ...fresh };
    repaint();
  }

  // ---- painted parts: each repaints when what it shows changed (and not while it is being edited)
  const parts = [];
  const part = (sig, paint, editing = () => false) => { const p = { sig, paint, editing, last: null }; parts.push(p); return p; };
  function repaint(force = false) {
    for (const p of parts) {
      if (!force && p.editing()) continue;
      const s = JSON.stringify(p.sig());
      if (!force && s === p.last) continue;
      p.last = s;
      p.paint();
    }
    paintErrors();
  }
  /** Repaint one part now (it was opened / closed for editing). */
  const paintNow = p => { p.last = JSON.stringify(p.sig()); p.paint(); paintErrors(); };

  /** Clicks and focus outside node (not in its @ list, link box, menu or「!」bubble) call fn: an inline editor closes.
   *  Reacts on pointer-up, so the click that moved away still lands where it was aimed. */
  function watchOutside(node, fn) {
    let down = false;
    const away = x => !!x && x.isConnected !== false && !node.contains(x) && !x.closest?.('.mention-pop, .rt-linkpop, .kb-menu, .help-bubble') && TT.topModal() === wrap;
    const pd = () => { down = true; };
    const pu = e => { down = false; if (away(e.target)) fn(); };
    const fi = e => { if (!down && away(e.target)) fn(); };
    document.addEventListener('pointerdown', pd, true);
    document.addEventListener('pointerup', pu, true);
    document.addEventListener('focusin', fi, true);
    return () => {
      document.removeEventListener('pointerdown', pd, true);
      document.removeEventListener('pointerup', pu, true);
      document.removeEventListener('focusin', fi, true);
    };
  }

  // ---- errors: under the field, with the server's message; 409 asks whose value to keep
  const errSlots = [];                 // { el, keys, owner }
  /** target: the box outlined red while the field is refused (default: the .kb-ed-errable around the message) */
  const errSlot = (keys, owner, target = null) => { const s = { el: el('div', { class: 'kb-ed-err-slot' }), keys, owner, target }; errSlots.push(s); return s.el; };
  const showVal = (k, v) => {
    if (v == null || v === '' || (Array.isArray(v) && !v.length)) return _t('（空白）');
    if (k === 'start_at' || k === 'due_at' || k === 'started_at') return fmt(v);
    if (k === 'status') return stText(STATUS[v] || STATUS.new);
    if (k === 'priority') return (PRIORITIES.find(p => p[0] === v) || [, v])[1];
    if (k === 'assignees') return v.map(p => (typeof p === 'string' ? p : TT.nameOf(p))).join(SEP);
    if (k === 'tags') return v.map(x => '#' + x).join(' ');
    if (k === 'remind') return (REMINDS.find(r => r[0] === String(v)) || [, v])[1];
    if (k === 'repeat') return repeatText(v, dlg.t.repeat_every, dlg.t.due_at);
    if (k === 'kind') return v === 'project' ? _t('專案') : _t('一般（維運）');
    if (k === 'project_id') return tasks.find(x => x.id === v)?.title || `#${v}`;
    if (k === 'outline_style') return STYLE_NAMES[v] || v;
    if (k === 'milestone') return v ? _t('是') : _t('否');
    if (k === 'deps') return _t('{0} 個前置任務', v.length);
    if (k === 'description' || k === 'title') return String(v).replace(/\s+/g, ' ').slice(0, 40);
    return String(v).slice(0, 60);
  };
  /** 用對方的: the card as the server has it, and the field goes back to showing it. */
  async function takeTheirs(key) {
    saver.drop(key);
    try { const fresh = await api(`/api/tasks/${dlg.task.id}`); remember([fresh]); const i = tasks.findIndex(x => x.id === fresh.id); if (i >= 0) tasks[i] = fresh; applyFresh(fresh); }
    catch (e) { toast(e.message, true); }
    closeEditorsOf(key);
    load(true).catch(() => {});
  }
  /** Status, priority and schedule have no editor to press Esc in: the message offers to drop the change. */
  function dropFailure(key) {
    saver.drop(key);
    if (['milestone', 'deps', 'win', 'started_at'].includes(key)) paintNow(schedPart);
    repaint();
  }
  function paintErrors() {
    for (const s of errSlots) {
      const f = s.keys.map(k => [k, failOf(k)]).find(x => x[1]);
      (s.target || s.el.closest('.kb-ed-errable'))?.classList.toggle('is-invalid', !!f && f[1].kind !== 'conflict');
      if ((f && f[1]) === s.shown && s.el.isConnected === s.wasIn) continue;    // unchanged: keep it (and the focus in it)
      s.shown = f && f[1]; s.wasIn = s.el.isConnected;
      if (!f) { s.el.replaceChildren(); continue; }
      const [key, { err, kind }] = f;
      const drop = s.owner === 'head' || s.owner === 'sched' ? el('button', { class: 'kb-link-btn', type: 'button', text: _t('放棄這次修改') }) : null;
      drop?.addEventListener('click', () => dropFailure(key));
      if (kind === 'conflict') {
        const k = err.detail?.field, cur = err.detail?.current || {};
        const mine = el('button', { class: 'btn btn-sm', type: 'button', text: _t('用我的') });
        const theirs = el('button', { class: 'btn btn-sm', type: 'button', text: _t('用對方的') });
        mine.addEventListener('click', () => saver.retry(key, true));
        theirs.addEventListener('click', () => takeTheirs(key));
        s.el.replaceChildren(el('div', { class: 'kb-ed-conflict', role: 'alert' },
          el('span', { text: _t('「{0}」剛被別人改成 {1}', NAMES[k] || k || '', showVal(k, cur[k])) }), el('span', { class: 'spacer' }), mine, theirs));
      } else if (kind === 'net') {
        const again = el('button', { class: 'kb-link-btn', type: 'button', html: svg('refresh') + `<span>${TT.esc(_t('重試'))}</span>` });
        again.addEventListener('click', () => saver.retry(key));
        s.el.replaceChildren(el('div', { class: 'kb-ed-err', role: 'alert' }, el('span', { text: _t('⚠ 沒有存到（連不上伺服器），你的修改還在') }), again, drop));
      } else s.el.replaceChildren(el('div', { class: 'kb-ed-err', role: 'alert' }, el('span', { text: err.message }), drop));
    }
  }
  Object.assign(dlg, { opt, V, isRO, isHist, canEdit, canAssign, split, pick, same, NAMES, STYLE_NAMES, ymd, md, stText, saver, failOf, commit, applyFresh,
    part, repaint, paintNow, watchOutside, errSlot });
  editorHead(dlg);
  const { titleBox, head, flashTitle, commitTitle, blockBox, roBox, tabBtns, panes, tabStrip, setTab, paintTabs, commitDesc } = dlg;
  editorFields(dlg);
  const { rows, closeEditorsOf, dateRow, depsOut, schedPart, left, right } = dlg;
  editorFiles(dlg);
  const { filesPane, addCardImages } = dlg;
  editorLog(dlg);
  const { logPane, loadLog, paintLog } = dlg;

  // ================================================================ frame
  const body = el('div', { class: 'kb-ed-body' });
  panes.content = el('div', { class: 'kb-ed-pane kb-ed-cols', role: 'tabpanel', id: 'kb-ed-pane-content', 'aria-labelledby': 'kb-ed-tab-content' }, left, right);
  panes.comments = el('div', { class: 'kb-ed-pane', role: 'tabpanel', id: 'kb-ed-pane-comments', 'aria-labelledby': 'kb-ed-tab-comments' });
  panes.files = el('div', { class: 'kb-ed-pane', role: 'tabpanel', id: 'kb-ed-pane-files', 'aria-labelledby': 'kb-ed-tab-files' }, filesPane);
  panes.log = el('div', { class: 'kb-ed-pane', role: 'tabpanel', id: 'kb-ed-pane-log', 'aria-labelledby': 'kb-ed-tab-log' }, logPane);
  body.append(panes.content, panes.comments, panes.files, panes.log);

  // footer: 刪除 · 匯出 Excel · 日報 … save status · 關閉   (new card: 取消 … 建立)
  const foot = el('div', { class: 'kb-ed-foot' });
  const statusEl = el('span', { class: 'kb-ed-status', role: 'status', 'aria-live': 'polite' });
  function paintFoot() {
    if (!dlg.task) {
      const cancel = el('button', { class: 'btn kb-ed-cancel', type: 'button', text: _t('取消') });
      const ok = el('button', { class: 'btn btn-primary kb-ed-create', type: 'button', html: svg('check') + TT.esc(_t('建立')) });
      cancel.addEventListener('click', () => requestClose());
      ok.addEventListener('click', () => create());
      foot.replaceChildren(cancel, el('span', { class: 'spacer' }), statusEl, ok);
    } else {
      const del = dlg.t.can_delete !== false && !isHist() ? el('button', { class: 'btn kb-ed-del', type: 'button', html: svg('trash') + TT.esc(_t('刪除')) }) : null;
      del?.addEventListener('click', async () => {
        if (await deleteCard(dlg.task, (dlg.titleEditing && dlg.titleIn?.value.trim()) || V('title'))) close();
        else if (!del.isConnected && !document.querySelector('.tt-danger')) foot.querySelector('.kb-ed-del')?.focus({ preventScroll: true });   // repainted meanwhile
      });
      const xls = el('button', { class: 'btn kb-ed-fbtn', type: 'button', title: _t('把這張卡片（含子任務、留言、工時）匯出成 Excel'), html: svg('download') + TT.esc(_t('匯出 Excel')) });
      xls.addEventListener('click', () => exportReport([dlg.task.id]));
      const daily = window.TTDaily && TTDaily.applies(dlg.task) ? el('button', { class: 'btn kb-ed-fbtn', type: 'button', title: _t('用公司日報範本產出 Excel（這張卡片或整個專案）'), html: svg('file') + TT.esc(_t('日報')) }) : null;
      daily?.addEventListener('click', () => {
        const pid = isProject(dlg.task) ? dlg.task.id : dlg.task.project_id;
        TTDaily.open({ scope: isProject(dlg.task) ? 'project' : 'card', ids: [dlg.task.id],
          scopes: [...(isProject(dlg.task) ? [] : [['card', _t('這張卡片')]]), ...(pid ? [['project', _t('整個專案（含歸屬的卡片）'), [pid]]] : [])] });
      });
      const shut = el('button', { class: 'btn kb-ed-close', type: 'button', text: _t('關閉視窗') });
      shut.addEventListener('click', () => requestClose());
      foot.replaceChildren(...[del, xls, daily, el('span', { class: 'spacer' }), statusEl, shut].filter(Boolean));
    }
    paintStatus();
  }
  part(() => [!!dlg.task, dlg.t.can_delete, isHist(), dlg.t.kind, dlg.t.project_id], paintFoot);
  function paintStatus() {
    const failed = [...saver.failed(), ...(dlg.threads?.failed() || [])];      // card fields and subtask fields
    const savedAt = [saver.savedAt(), dlg.threads?.savedAt()].filter(Boolean).sort((a, b) => b - a)[0];
    statusEl.classList.toggle('is-bad', failed.length > 0);
    if (!dlg.task) { statusEl.textContent = failed.length ? _t('⚠ {0} 個欄位要修正', failed.length) : _t('按「建立」後，每個欄位改了就存'); paintErrors(); return; }
    if (isHist()) statusEl.textContent = _t('歷史案件・只能檢視');
    else if (failed.length) {
      const net = failed.filter(([, f]) => f.kind === 'net');
      if (net.length === failed.length) {
        const again = el('button', { class: 'kb-link-btn kb-ed-retry', type: 'button', text: _t('重試') });
        again.addEventListener('click', () => { saver.retryNet(); dlg.threads?.retryNet(); });
        statusEl.replaceChildren(el('span', { text: _t('⚠ 儲存失敗・') }), again);
      } else statusEl.textContent = failed.length === 1 ? _t('⚠ 1 個欄位沒存：{0}', failed[0][1].err.message) : _t('⚠ {0} 個欄位沒存', failed.length);
    } else if (saver.pending() || dlg.threads?.pending()) statusEl.textContent = _t('儲存中…');
    else if (savedAt) statusEl.textContent = _t('所有修改都已自動儲存・{0}', hm(savedAt));
    else if (isRO()) statusEl.textContent = _t('唯讀');                      // a subtask of theirs still saves
    else statusEl.textContent = _t('每個欄位改了就存，不用按儲存');
    paintErrors();
  }

  const dropMask = el('div', { class: 'kb-ed-dropmask', hidden: true });
  const card = el('div', { class: 'modal-card kb-ed', role: 'dialog', 'aria-modal': 'true', 'aria-label': dlg.task ? _t('編輯卡片') : _t('新增卡片') },
    head, blockBox, roBox, tabStrip, body, foot, dropMask);
  const wrap = el('div', { class: 'modal kb-ed-modal' }, card);
  wrap.shut = after => requestClose(after);
  wrap.cardId = () => dlg.task?.id ?? null;

  // ================================================================ 子任務 + 留言 (existing cards)
  dlg.threads = null;
  // the subtask column follows the card: its numbering (階層前綴, the project's) and what may be changed there
  part(() => [!!dlg.task, TT.wbs.styleOf(dlg.t), dlg.t.can_edit !== false, isHist()], () => dlg.threads?.repaint());
  function startThreads() {
    if (dlg.threads || !dlg.task) {
      if (!dlg.task) {
        right.replaceChildren(el('h2', { class: 'kb-ed-subh', text: _t('子任務') }), el('p', { class: 'kb-ed-muted', text: _t('建立卡片後可以新增子任務') }));
        panes.comments.replaceChildren(el('p', { class: 'kb-ed-muted kb-ed-pad', text: _t('建立卡片後可以留言') }));
      }
      return;
    }
    dlg.threads = cardThreads(dlg);
    right.replaceChildren(dlg.threads.subsBox);
    panes.comments.replaceChildren(dlg.threads.cmtBox);
  }

  // ================================================================ keys, paste / drop, closing
  let closing = false;
  /** Commit what is open (title, description, a field being typed), wait for the saves, then ask if anything
   *  failed or a draft (comment, reply, time form…) would be lost. after(): runs once closed. */
  async function requestClose(after) {
    if (closing || !wrap.isConnected) return;
    closing = true;
    try {
      if (!dlg.task) {
        if ((dlg.t.title || '').trim() && !(await askBox(_t('這張新卡片還沒建立，關閉後剛才填的內容不會保留。仍要關閉？'), _t('不建立，關閉')))) return;
        close(); after?.(); return;
      }
      if (wrap.contains(document.activeElement) && document.activeElement !== document.body) document.activeElement.blur?.();   // date inputs, tag box: commit on leaving
      if (dlg.titleEditing) commitTitle();
      if (dlg.descEditing) commitDesc();
      rows.filter(r => r.open).forEach(r => r.close());
      await Promise.all([saver.flush(), dlg.threads?.flush()]);
      if (!wrap.isConnected) return;
      if ((saver.failed().length || dlg.threads?.failed().length || dlg.threads?.hasDraft()) && !(await askBox(_t('有尚未儲存或送出的內容，仍要關閉？'), _t('仍要關閉')))) return;
      close(); after?.();
    } finally { closing = false; }
  }
  function close() {
    dlg.threads?.stop();
    wrap.remove();
    document.removeEventListener('keydown', onKey);
    document.removeEventListener('keydown', onTab);
    document.removeEventListener('tt:tasks', onTasks);
    document.querySelectorAll('.kb-menu').forEach(m => m.close?.(false));
    dlg.unwatchTitle?.(); dlg.unwatchDesc?.(); rows.forEach(r => r.stop());
    clearTimeout(refreshTimer);
    if (!document.querySelector('.modal:not([hidden])')) document.body.classList.remove('modal-open');
    giveBack();
  }
  // Esc closes (an open editor, menu, @ list or dialog on top takes it first). Ctrl+Enter no longer saves the card:
  // it sends the comment / reply box it was typed in and finishes the description.
  const onKey = e => {
    if (TT.popupOpen(e.key) || TT.topModal() !== wrap) return;
    if (e.key === 'Escape' && !e.defaultPrevented && !ime(e)) { e.preventDefault(); requestClose(); }   // an Esc that cancels an IME candidate list is the IME's
  };
  wrap.addEventListener('mousedown', e => { if (e.target === wrap) requestClose(); });
  const onTab = tabInside(wrap, card);

  // paste / drop files: on the 留言 tab → the comment being written; anywhere else → the card's attachments
  const target = () => (dlg.tab === 'comments' ? (dlg.task && !isHist() ? dlg.threads?.addFiles : null) : canEdit() ? addCardImages : null);
  wrap.addEventListener('paste', e => {
    const files = [...(e.clipboardData?.items || [])].filter(i => i.kind === 'file');
    if (!files.length) return;
    const to = target();
    if (!to) return;
    const ok = attachFiles(files);
    e.preventDefault();
    if (ok.length) { to(ok); if (dlg.tab === 'content') toast(_t('已加入 {0} 個附件（在「附件」分頁）', ok.length)); }
  });
  const hasFiles = e => [...(e.dataTransfer?.types || [])].includes('Files');
  const unhot = () => { dropMask.hidden = true; card.querySelectorAll('.kb-drop-hot').forEach(x => x.classList.remove('kb-drop-hot')); };
  wrap.addEventListener('dragenter', e => { if (hasFiles(e)) e.stopPropagation(); });   // not the portal's "add a program" overlay
  wrap.addEventListener('dragover', e => {
    if (!hasFiles(e)) return;
    e.stopPropagation();
    e.preventDefault();
    const to = target();
    e.dataTransfer.dropEffect = to ? 'copy' : 'none';
    if (!to) return unhot();
    dropMask.textContent = dlg.tab === 'comments' ? _t('放開：附加到留言') : _t('放開：加入卡片附件');
    dropMask.hidden = false;
    if (dlg.tab === 'files') filesPane.querySelector('.kb-ed-drop')?.classList.add('kb-drop-hot');
  });
  wrap.addEventListener('dragleave', e => { if (e.target === wrap || !wrap.contains(e.relatedTarget)) unhot(); });
  wrap.addEventListener('drop', e => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    e.stopPropagation();
    unhot();
    const to = target();
    const ok = attachFiles(e.dataTransfer.files);
    if (to && ok.length) { to(ok); if (dlg.tab === 'content') toast(_t('已加入 {0} 個附件（在「附件」分頁）', ok.length)); }
  });

  // a change made elsewhere (other people, portable sync, the board): show it in the fields not being edited
  let refreshTimer = null;
  const onTasks = () => {
    if (!dlg.task) return;
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(() => {
      const fresh = find(dlg.task.id);
      if (!fresh || !wrap.isConnected) return;
      if (fresh !== dlg.task) applyFresh(fresh);
      dlg.threads?.sync(fresh);
      if (dlg.tab === 'log') loadLog();             // 活動紀錄 open: the new entries show up
    }, 120);
  };
  document.addEventListener('tt:tasks', onTasks);

  // ================================================================ new card: 建立
  async function create() {
    const title = (dlg.titleIn?.value ?? dlg.t.title).trim();
    if (!title) { flashTitle(_t('請輸入標題')); dlg.titleIn?.focus(); return; }
    rows.filter(r => r.open).forEach(r => r.close());
    if (dlg.descEditing) commitDesc();
    const bad = saver.failed();
    if (bad.length) { toast(bad[0][1].err.message, true); return; }
    const body = {
      title, description: (dlg.t.description || '').trim() || null, status: dlg.t.status, priority: dlg.t.priority || 'normal',
      start_at: dlg.t.milestone ? null : dlg.t.start_at, due_at: dlg.t.due_at, remind: dlg.t.remind ?? null, repeat: dlg.t.repeat || null,
      repeat_every: Math.min(365, Math.max(1, Number(dlg.t.repeat_every) || 1)), tags: dlg.t.tags || [], kind: dlg.t.kind || 'ops',
    };
    if ((dlg.t.kind || 'ops') !== 'project' && dlg.t.project_id) body.project_id = dlg.t.project_id;
    if (dlg.t.outline_style) body.outline_style = dlg.t.outline_style;
    if (dlg.t.milestone) body.milestone = true;
    if (dlg.t.deps?.length) body.deps = depsOut(dlg.t.deps);
    if (dlg.t.win) body.win = dlg.t.win;
    if (dlg.t.started_at) body.started_at = dlg.t.started_at;
    if (canAssign()) body.assignees = (dlg.t.assignees || []).map(p => p.username);
    if (body.milestone && !body.due_at) { toast(_t('里程碑需要到期日'), true); dateRow.openIt(); return; }
    if (body.start_at && body.due_at && body.start_at.slice(0, 10) > body.due_at.slice(0, 10)) { toast(_t('開始日不能晚於到期日'), true); dateRow.openIt(); return; }
    if (body.repeat && !body.due_at) { toast(_t('重複的卡片需要設定到期日'), true); dateRow.openIt(); return; }
    const btn = foot.querySelector('.kb-ed-create');
    if (btn) btn.disabled = true;
    let saved;
    try { saved = await save(null, body); }
    catch (err) { toast(err.message, true); if (btn) btn.disabled = false; return; }
    const queued = dlg.cardImages.filter(x => x.file);
    let failedUp = 0;
    for (const im of queued) { try { await uploadFile(saved.id, im.file, 'card'); } catch (e) { failedUp++; toast(e.message, true); } }
    queued.forEach(x => x.preview && URL.revokeObjectURL(x.preview));
    if (queued.length) await load(true).catch(() => {});
    toast(_t("已新增「{0}」", body.title) + (queued.length ? _t("（{0} 個附件）", queued.length - failedUp) : ''));
    if (body.due_at && body.remind !== null) askPermission(true);
    // the same window goes on, now saving each change
    dlg.task = find(saved.id) || saved;
    dlg.t = { ...dlg.task };
    dlg.cardImages = [...(dlg.t.images || []), ...(dlg.t.files || [])].map(x => ({ ...x }));
    card.setAttribute('aria-label', _t('編輯卡片'));
    startThreads();
    dlg.log = { ...dlg.log, items: [], more: false, loaded: false, busy: false, again: false, err: null, seq: dlg.log.seq + 1 };
    paintLog();
    repaint(true);
    paintTabs();
  }
  Object.assign(dlg, { body, paintStatus, wrap, requestClose, create });

  // ================================================================ open
  startThreads();
  paintLog();
  repaint(true);
  setTab('content');
  paintTabs();
  document.addEventListener('keydown', onKey);
  document.addEventListener('keydown', onTab);
  document.body.append(wrap);
  document.body.classList.add('modal-open');
  setTimeout(() => {
    if (!dlg.task) dlg.titleIn?.focus();
    else if (isRO()) tabBtns.content.focus();
    else titleBox.querySelector('h1')?.focus();
  }, 30);
}
