/* What the parts of the task window share: the card and its subtasks, the item shown, what is open and what is typed.
   All of it is kept here and not in the components: those of an item go away when another one is chosen, while an answer may still be on its way.
   kit: functions of frontend/assets/js/board-*.js (see board-editor-kit.js). Its savers know nothing of Vue: `turn` goes up whenever one of them changes. */
import { computed, inject, nextTick, onBeforeUnmount, reactive, ref, shallowReactive, shallowRef, watch } from 'vue';
import { EDITOR } from '../editor/card.js';
import { makeItems } from '../editor/items.js';
import { rest } from '../editor/threads.js';
import { _t, api, cardAt, lang, store, toast, topModal, wbs } from '../tt.js';

/** Under the key of the card editor, so that its small parts (RichBox, MenuButton, SubErrors, Thumbs …) work here too. */
export const useNav = () => inject(EDITOR).nav;

/** A ref for a RichBox, which can then be found by its data-k: something else puts text into it, or empties it once that was sent. */
export function useBox(k) {
  const { boxes } = useNav(), box = ref(null), away = was => { if (boxes.get(k) === was) boxes.delete(k); };
  watch(box, (now, was) => { if (now) boxes.set(k, now); else away(was); }, { flush: 'sync' });
  onBeforeUnmount(() => away(box.value));
  return box;
}

const isField = x => !!x && x !== document.body && (x.isContentEditable || !!x.matches?.('input, textarea, select'));

export function makeNav(kit, first, startId) {
  const id = first.id, base = `/api/tasks/${id}/comments`, people = !!kit.meInfo.people;
  const { CLOSED, STATUS, SEP } = kit;
  const t = shallowRef({ ...first });                                // the card. A copy: the board changes its cards in place
  const turn = ref(0), boardTurn = ref(0);
  const loaded = ref(false), error = ref('');
  const cur = ref(startId);                                          // the item in the detail pane; null: the card itself
  const titleEditing = ref(null), descEditing = ref(null);           // the item whose title, whose description is a box
  const editCmt = ref(null), replyOpen = ref(null);                  // the comment being changed, the comment of the card being answered
  const timeOpen = ref(null), entryOpen = shallowRef(null), prompt = shallowRef(null);     // ＋ 記錄 (item), an entry being changed { cid, entry }, the note asked for after ■ (the same)
  const timing = ref(null);                                          // { cid, at }: the timer being started or stopped; at: answered
  const schedOpen = ref(store.get('kb-nav-sched-open', true) !== false), remindOpen = ref(store.get('kb-nav-remind-open', false) === true);
  const drafts = reactive(new Map());                                // typed, not saved or sent yet: data-k → text
  const cmtBase = new Map();                                         // the comment as it was when its change was begun
  const sending = reactive(new Set());                               // comments on their way (data-k)
  const uploads = shallowReactive(new Map());                        // item → files on their way
  const descSent = reactive(new Map()), descBase = reactive(new Map());      // a description on its way; saved last { v, at }
  const boxes = new Map();                                           // the text boxes on screen: data-k → what they can do
  const note = ref('');                                              // 「已儲存：…」, for a moment
  let noteT = null, gone = false;

  const items = makeItems({ kit, id, turn, style: () => (boardTurn.value, wbs.styleOf(t.value)), signature: c => (c ? JSON.stringify([c.comments, c.subtasks || null, c.updated_at || null]) : null),
    show, onCard: x => { t.value = { ...x }; }, failed: e => { if (loaded.value) toast(e.message, true); else error.value = e.message; } });
  const { all, byId, kidsOf, below, view, titleOf, saver, refreshNow, soon } = items;

  // ---- the card and its items
  const hist = () => !!t.value.history;
  const item = x => { const c = x == null ? null : byId(x); return c?.task ? c : null; };
  const current = computed(() => item(cur.value));
  const parentOf = c => item(c?.task_parent_id);
  const chain = x => items.upward(item(x) || undefined).reverse();   // from the top down to it
  const codeOf = c => (c ? items.code(c.id) : '');
  const nameOf = c => codeOf(c) || titleOf(c);
  const statusOf = c => view(c, 'status') || 'new';
  const lateOf = c => kit.timing({ status: statusOf(c), due_at: view(c, 'due_at') }).due === 'overdue';
  /** everything below an item (null: on the card): done, all, late */
  function roll(pid) {
    const d = below(pid).filter(x => statusOf(x) !== 'canceled');
    return { done: d.filter(x => statusOf(x) === 'complete').length, total: d.length, late: d.filter(lateOf).length };
  }
  const treeMinutes = c => below(c.id).reduce((n, k) => n + (k.task.spent_minutes || 0), c.task.spent_minutes || 0);
  const canAdd = pid => !hist() && (t.value.can_edit !== false || !!t.value.can_add || (pid != null && !!item(pid)?.task.can_edit));
  const names = computed(() => [t.value.owner, ...(t.value.assignees || []), ...(t.value.mentions || [])].filter(Boolean));
  /** the note that nothing can be changed here */
  const readOnly = computed(() => {
    if (hist()) return _t('歷史案件：只能瀏覽與搜尋，欄位以文字顯示。');
    const c = current.value;
    if (t.value.can_edit === false && t.value.can_plan && !c?.task.can_edit) return t.value.can_add ? _t('你是這個專案的 PM：可以調整日期、排程與優先順序，也可以新增子任務；其他內容由負責人修改。') : _t('你是 PM：可以調整日期、排程與優先順序；其他內容由負責人修改。');
    return t.value.can_edit === false && (!c || !(c.task.can_edit || c.task.can_update || c.task.can_assign || c.can_edit_body)) ? _t('唯讀：你可以瀏覽、搜尋和留言；欄位以文字顯示。') : '';
  });

  // ---- the focus, by data-k
  const nodeOf = (k, within = nav.panes()) => within?.querySelector(`[data-k="${CSS.escape(k)}"]`);
  const mine = a => !!a && a !== document.body && nav.wrap().contains(a) && !a.disabled;
  function land(n) {
    if (n?.tagName === 'TEXTAREA') setTimeout(() => n.isConnected && n.focus(), 0);      // a text box: its editor is put in place first
    else n?.focus({ preventScroll: true });
  }
  /** once it is drawn. late: after an answer; not when the person has gone on to something else by now, e.g. the next box of the same form */
  async function focusOn(k, { late = false } = {}) {
    await nextTick();
    const n = !gone && nodeOf(k), f = n && (n.matches('button, input, select, textarea, [tabindex]') ? n : n.querySelector('textarea, input, select, button')), a = document.activeElement;
    if (f && !(late && mine(a) && (!f.parentNode.contains(a) || a.matches('input, select')))) land(f);
  }
  /** the row of the item shown, else its title */
  function focusCurrent(scroll = true) {
    const row = ['col2', 'col1'].map(p => nodeOf(`row:${cur.value}`, nav.panes().querySelector(`.kb-nav-${p}`))).find(n => n?.offsetParent);
    (row || nav.panes().querySelector('.kb-nav-title'))?.focus({ preventScroll: true });
    if (row && scroll) row.scrollIntoView({ block: 'nearest' });
  }

  /** Another item (null: the card). What is open for the one before is saved or put away. key: with the keyboard */
  async function go(to, { key = false } = {}) {
    if (titleEditing.value != null) commitTitle(false);
    if (descEditing.value != null) commitDesc(false);
    const moved = to !== cur.value, pane = document.activeElement?.closest('.kb-nav-pane, .kb-nav-detail'), k = pane && document.activeElement.closest('[data-k]')?.dataset.k;
    cur.value = to;
    editCmt.value = replyOpen.value = timeOpen.value = entryOpen.value = null;
    nav.search?.clear();
    await nextTick();
    if (gone) return;
    if (moved) { nav.panes().querySelector('.kb-nav-detail').scrollTop = 0; nav.wrap().scrollTop = 0; }      // phones: the window scrolls as a whole
    if (k && !mine(document.activeElement)) nodeOf(k, pane)?.focus({ preventScroll: true });                // the same button for the other item, e.g. 上一層
    if (key || !mine(document.activeElement)) focusCurrent(key);
  }

  // ---- reading
  function show(list, since) {
    const was = chain(cur.value).map(x => x.id), begun = loaded.value;
    items.take(list, since);
    for (const [k, b] of [...descBase]) if (b.at < since) descBase.delete(k);
    loaded.value = true;
    if (cur.value != null && !item(cur.value)) {                     // gone (deleted, a comment again): the nearest one above
      if (!begun) toast(_t('找不到這個子任務，已改為顯示整張卡片'), true);
      cur.value = was.reverse().find(x => item(x)) ?? null;
    }
    if (prompt.value && !item(prompt.value.cid)) prompt.value = null;
    if (!begun) nextTick(() => { if (!gone && !nav.wrap().contains(document.activeElement)) focusCurrent(); });
  }

  // ---- saving
  function flash(text) { note.value = text; clearTimeout(noteT); noteT = setTimeout(() => { note.value = ''; }, 1800); }
  /** one field of item c; shown: what to show until the answer comes */
  function put(c, body, shown = body) {
    saver.put(c, body, shown, () => flash(_t('已儲存：{0}', `${nameOf(c)} ${[...new Set(Object.keys(body).filter(f => f !== 'below').map(f => kit.SUB_NAMES[f] || f))].join(SEP)}`)));
    // a reminder that can now come (set where there is a due date, or the other way round): ask once whether the browser may show it
    if (('remind' in body || body.due_at) && view(c, 'remind') != null && view(c, 'due_at')) kit.askPermission(true);
  }
  const above = c => [t.value.status, ...items.upward(c).slice(1).map(x => view(x, 'status'))];
  function setStatus(c, v) {
    const was = statusOf(c);
    if (v !== was && (kit.canceledAbove(above(c), v) || !kit.confirmClosing(v, c.task.title, kit.openBelow(kidsOf, c.id, statusOf)))) return;
    kit.choosing(v, was, c.task.title, kit.alongBelow(kidsOf, c.id, statusOf, v), more => put(c, { status: v, ...more }, { status: v }), { item: true });
  }

  // ---- the title: a box while it is edited
  async function editTitle(c) {
    titleEditing.value = c.id;
    await nextTick();
    const n = nodeOf(`title:${c.id}`);
    n?.focus(); n?.select();
  }
  function endTitle(back) { drafts.delete(`title:${titleEditing.value}`); titleEditing.value = null; if (back) focusOn('h1'); }
  function commitTitle(back = true) {
    const c = item(titleEditing.value), typed = drafts.get(`title:${titleEditing.value}`), v = typed?.trim();
    if (c && typed != null) {
      if (!v) toast(_t('名稱不能空白，已改回原本的名稱'), true);
      else if (v !== titleOf(c)) put(c, { title: v });
    }
    endTitle(back);
  }

  // ---- 說明: text, or a box; saved when it is left
  const descSaver = kit.fieldSaver(({ cid, body }, match) => api(`${base}/${cid}`, { method: 'PUT', body: match ? { body, if_match: match } : { body } }), () => { turn.value++; });
  const failedDesc = c => (turn.value, descSaver.get(`desc:${c.id}`));
  /** as typed (refused), on its way, saved but not read again yet, else as last read. A comment that was made a subtask has its title as text: no description */
  const descOf = c => failedDesc(c)?.job?.view?.body ?? descSent.get(c.id) ?? descBase.get(c.id)?.v ?? (c.body && c.body.trim() !== (c.task.title || '').trim() ? c.body : '');
  /** add: AI 建議, after what is there */
  function editDesc(c, add = '') {
    if (!c.can_edit_body || hist()) return;
    const k = `desc:${c.id}`;
    if (descEditing.value !== c.id) {
      if (descEditing.value != null) commitDesc(false);
      const text = descOf(c);
      drafts.set(k, add && text.trim() ? `${text.trimEnd()}\n\n${add}` : add || text);
      descEditing.value = c.id;
    } else if (add) boxes.get(k)?.append(add);
    focusOn(k);
  }
  function endDesc(back) { const x = descEditing.value; drafts.delete(`desc:${x}`); descEditing.value = null; if (back) focusOn(`descview:${x}`); }
  function commitDesc(back = true) {
    const c = item(descEditing.value), v = drafts.get(`desc:${descEditing.value}`)?.trim();
    if (c && v != null && v !== descOf(c).trim()) saveDesc(c.id, v);
    endDesc(back);
  }
  function saveDesc(cid, v) {
    descSent.set(cid, v);
    const over = () => descSent.delete(cid);
    descSaver.put(`desc:${cid}`, { body: { cid, body: v }, view: { body: v },
      match: () => ({ body: descBase.has(cid) ? descBase.get(cid).v : byId(cid)?.body || '' }),        // the text as it is stored
      onOk: () => { over(); descBase.set(cid, { v, at: Date.now() }); const c = item(cid); if (c) flash(_t('已儲存：{0}', `${nameOf(c)} ${_t('說明')}`)); soon(); },
      onFail: over, onDrop: over });
  }

  // ---- subtasks and comments
  /** false: refused. k: the box it was typed in */
  async function add(pid, title, k) {
    try { await api(`/api/tasks/${id}/subtasks`, { method: 'POST', body: pid == null ? { title } : { title, parent: pid } }); }
    catch (e) { toast(e.message, true); return false; }
    drafts.delete(k);
    flash(_t('已新增：{0}', title));
    await refreshNow();
    return true;
  }
  /** what is typed in box k as a comment (an answer to `parent`). The box may be another one by the time it was sent: it is found by its name */
  async function send(k, parent) {
    const body = drafts.get(k) || '';
    if (!body.trim() || sending.has(k)) return;
    sending.add(k);
    try { await api(base, { method: 'POST', body: parent ? { body, parent_id: parent } : { body } }); }
    catch (e) { toast(e.message, true); return; }
    finally { sending.delete(k); }
    const left = rest(drafts.get(k) || '', body.trim());             // typed on meanwhile
    keep(k, left);
    boxes.get(k)?.set(left);
    if (replyOpen.value === parent && !left) replyOpen.value = null;
    focusOn(k, { late: true });
    flash(_t('已送出留言'));
    await refreshNow();
  }
  function keep(k, v) { if (String(v ?? '').trim()) drafts.set(k, v); else drafts.delete(k); }
  function editComment(r) {
    if (!drafts.has(`edit:${r.id}`)) cmtBase.set(r.id, r.body || '');
    editCmt.value = r.id;
    focusOn(`edit:${r.id}`);
  }
  function endComment(r) { drafts.delete(`edit:${r.id}`); if (editCmt.value === r.id) { editCmt.value = null; focusOn(`ed:${r.id}`, { late: true }); } }      // not another one that was opened meanwhile
  /** false: not saved */
  async function saveComment(r) {
    const was = cmtBase.get(r.id) ?? '';
    try { await api(`${base}/${r.id}`, { method: 'PUT', body: { body: drafts.get(`edit:${r.id}`) ?? was, if_match: { body: was } } }); }
    catch (e) { toast(e.status === 409 ? _t('這則留言剛被別人修改，請重新開啟後再改') : e.message, true); return false; }
    endComment(r);
    flash(_t('已儲存：{0}', _t('留言')));
    await refreshNow();
    return true;
  }
  async function removeComment(r) {
    const from = document.activeElement;
    if (!(await kit.askDeleteComment(r.replies?.length))) { kit.refocus(from, nav.wrap()); return; }
    try { await api(`${base}/${r.id}`, { method: 'DELETE' }); } catch (e) { toast(e.message, true); return; }
    flash(_t('已刪除留言'));
    await refreshNow();
    if (!gone && !mine(document.activeElement)) land(nodeOf(item(r.parent_id) ? `cmt:${r.parent_id}` : 'cmt:card'));
  }

  // ---- 工時
  async function timer(c) {
    const running = c.task.my_timer, code = nameOf(c);
    timing.value = { cid: c.id, at: 0 };
    const my = timing.value;
    try {
      const r = await api(`${base}/${c.id}/timer`, { method: 'POST', body: { action: running ? 'stop' : 'start', work_date: kit.isoDay(kit.now()) } });
      if (running && r?.entry) prompt.value = { cid: c.id, entry: r.entry };
      flash(running ? _t('已停止計時：{0}', code) : _t('開始計時：{0}', code));
    } catch (e) { toast(e.message, true); }
    my.at = Date.now();
    await refreshNow();
    if (timing.value === my) timing.value = null;
    focusOn(formOf(c.id) ? `tn:${c.id}` : `timer:${c.id}`, { late: true });
  }
  /** the form open for an item: the note after ■, else the entry being changed, else a new one */
  function formOf(cid) {
    if (prompt.value?.cid === cid) return { is: 'ask', cid, entry: prompt.value.entry };
    if (entryOpen.value?.cid === cid) return { is: 'edit', cid, entry: entryOpen.value.entry };
    return timeOpen.value === cid ? { is: 'new', cid, entry: null } : null;
  }
  function logTime(cid) {
    timeOpen.value = timeOpen.value === cid ? null : cid;
    entryOpen.value = null;
    focusOn(timeOpen.value ? `th:${cid}` : `addtime:${cid}`);
  }
  function editEntry(c, entry) { entryOpen.value = { cid: c.id, entry }; timeOpen.value = null; focusOn(`tn:${c.id}`); }
  /** Saved or not. The answer may come after another form was opened: that one stays. */
  function endTime({ is, cid, entry }, saved) {
    if (is === 'ask' && prompt.value?.entry === entry) { prompt.value = null; if (!saved) focusOn(`timer:${cid}`); }
    if (is === 'edit' && entryOpen.value?.entry === entry) entryOpen.value = null;
    if (is === 'new' && timeOpen.value === cid) { timeOpen.value = null; focusOn(`addtime:${cid}`, { late: true }); }
  }
  async function removeEntry(c, e) {
    if (!confirm(_t('刪除這筆工時？'))) return;
    try { await api(`${base}/${c.id}/time/${e.id}`, { method: 'DELETE' }); } catch (err) { toast(err.message, true); return; }
    flash(_t('已刪除工時'));
    await refreshNow();
  }

  // ---- 附件
  const setUploads = (cid, fn) => uploads.set(cid, fn(uploads.get(cid) || []));
  async function addFiles(c, list) {
    const cid = c.id;
    remindOpen.value = true;
    for (const f of list) {
      const x = { ...kit.localItem(f), file: null, uploading: true };
      const swap = next => setUploads(cid, a => a.flatMap(y => (y === x ? next : [y])));
      setUploads(cid, a => [...a, x]);
      try { swap([{ ...x, ...(await kit.uploadFile(id, f, 'comment', cid)), uploading: false }]); flash(_t('已附加：{0}', f.name || _t('圖片'))); }
      catch (e) { toast(e.message, true); swap([]); }
    }
    await refreshNow();
    setUploads(cid, a => a.filter(x => x.uploading));                // the others are among those of the item now
  }
  async function removeFile(cid, f) {
    const name = f.name || _t('這個附件');
    if (!confirm(_t('移除「{0}」？', name))) return;
    try { await api(`/api/tasks/${id}/images/${f.id}`, { method: 'DELETE' }); } catch (e) { toast(e.message, true); return; }
    all.value = all.value.map(c => (c.id === cid ? { ...c, images: (c.images || []).filter(x => x.id !== f.id) } : c));      // now: drawn before the items come back, it would ask for a picture that is gone
    flash(_t('已移除：{0}', name));
    await refreshNow();
  }

  // ---- 更多 ⋯
  const flush = () => Promise.all([saver.flush(), descSaver.flush()]);
  /** 轉成卡片: what is below goes along, then the window shows the new card */
  const converter = { cardId: id, below, titleOf, flush,
    async done(newId, title) {
      if (current.value) go(current.value.task_parent_id || null);
      await refreshNow();
      toast(_t('已轉成卡片 #{0}：{1}', newId, title));
      nav.requestClose(() => kit.openTaskWindow(newId));
    } };
  /** 移到其他主項…: the window stays on the item, now below another one */
  const mover = { cardId: id, kids: kidsOf, codeOf, titleOf, dates: x => [view(x, 'start_at'), view(x, 'due_at')], status: x => view(x, 'status'), canTo: canAdd,
    async done(res, pid) {
      const x = res.path?.at(-1) ?? cur.value;
      await refreshNow();
      if (gone) return;
      if (x !== cur.value) await go(x); else if (!mine(document.activeElement)) focusCurrent(false);       // the same item: what is open for it stays open
      const code = codeOf(item(x)), p = item(pid), where = pid == null ? _t('最上層') : p ? nameOf(p) : '';
      flash(code ? _t('已移到 {0}，現在是 {1}', where, code) : _t('已移到 {0}', where));
    } };
  const copyLink = () => cardAt.copy(id, cur.value, flash);
  async function backToComment(c) {
    if (!confirm(_t('把「{0}」改回一般留言？（工時記錄會保留）', titleOf(c)))) return;
    try { await api(`${base}/${c.id}/task`, { method: 'PUT', body: { is_task: false } }); } catch (e) { toast(e.message, true); return; }
    go(null);
    flash(_t('已改回一般留言（在卡片留言）'));
    await refreshNow();
  }
  /** Asks first. Afterwards the window shows the next item of the same level, else the one before, else the one above. */
  async function remove(c) {
    const from = document.activeElement, back = () => kit.refocus(from, nav.panes().querySelector('.kb-nav-detail'));
    if (!(await kit.askDeleteSub(c, { below, titleOf }))) { back(); return; }
    const next = kit.afterDelete(c, kidsOf), title = titleOf(c);
    try { await api(`${base}/${c.id}`, { method: 'DELETE' }); } catch (e) { toast(e.message, true); back(); return; }
    flash(_t('已刪除：{0}', title));
    await refreshNow();
    if (!gone) go(item(next) ? next : item(c.task_parent_id) ? c.task_parent_id : null, { key: true });
  }
  /** a predecessor: in this card it is shown; a subtask of another card in the task window of that one; a card in its editor */
  async function goDep(d) {
    const m = /^([ts]):(\d+)$/.exec(d.key || '');
    if (!m) return;
    const x = Number(m[2]);
    if (m[1] === 't') { if (x === id) go(null); else nav.requestClose(() => kit.openTask(x)); return; }
    if (item(x)) { go(x); return; }
    const cardId = d.card || (await kit.ganttRows().catch(() => [])).find(r => r.id === x)?.card;
    if (cardId) nav.requestClose(() => kit.openTaskWindow(cardId, x)); else toast(_t('找不到這個前置任務'), true);
  }

  const nav = {
    kit, id, t, people, loaded, error, cur, current, note, turn,
    titleEditing, descEditing, editCmt, replyOpen, timeOpen, timing, schedOpen, remindOpen, drafts, sending, uploads, boxes,
    asked: new WeakSet(),                                            // the entries whose note had the focus once, after ■
    wrap: () => null, panes: () => null, search: null, requestClose: null,       // the elements, and what can be done there: set by Window.vue and Search.vue
    all, items: items.tree, fetchedAt: items.fetchedAt, kidsOf, view, titleOf, saver, refreshNow,
    hist, item, parentOf, chain, codeOf, nameOf, statusOf, lateOf, roll, treeMinutes, canAdd, names, readOnly,
    focusOn, go, flash, put, setStatus, editTitle, endTitle, commitTitle, descOf, descSaver, failedDesc, editDesc, endDesc, commitDesc,
    add, send, keep, editComment, endComment, saveComment, removeComment, timer, formOf, logTime, editEntry, endTime, removeEntry, addFiles, removeFile,
    converter, mover, copyLink, backToComment, remove, goDep, flush,
    onTop: () => topModal() === nav.wrap(),
    openCard: () => nav.requestClose(() => kit.openEditor(kit.find(id) || t.value)),
    statusText: s => (lang === 'en' ? s.label : `${s.label} ${s.zh}`),
    short: v => (v ? kit.fmt(v.slice(0, 10)) : ''),
    colorOf: key => (STATUS[key] || STATUS.new).color,
    isClosed: key => CLOSED.has(key),
    isField,
    failed: () => (turn.value, [...saver.failed(), ...descSaver.failed()]),
    /** something typed and not saved or sent */
    dirty: () => [...drafts.values()].some(v => String(v ?? '').trim()),
    /** the board has read its cards again, or changed them */
    changed() {
      boardTurn.value++;
      const x = kit.find(id);
      if (x) { t.value = { ...x }; items.sync(x); }
    },
    start: items.start,
    stop() { gone = true; items.stop(); clearTimeout(noteT); },
  };
  return nav;
}
