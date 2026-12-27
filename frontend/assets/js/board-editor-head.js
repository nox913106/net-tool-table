/* IPMS — task board, card editor: title, status, tabs and description. */
import { CLOSED, confirmClosing, ime, isSummary, meInfo, openSubs, PRIORITIES, STATUS, STATUSES, SUMMARY_HINT } from './board-core.js';
import { blockedText } from './board-dates.js';
import { find, historyText, load } from './board-data.js';
import { aiSuggestBtn, menuButton } from './board-controls.js';
import { openNavigator } from './board-window.js';
import { stText } from './board-editor-text.js';

const { api, el, svg, toast } = TT;

/** The top of the editor: title, status, priority, ⋯, 卡住, the tabs and the description. */
export function editorHead(dlg) {
  const { V, isRO, isHist, canEdit, saver, failOf, commit, applyFresh, part, paintNow, watchOutside, errSlot } = dlg;

  // ================================================================ header
  const headLabel = el('p', { class: 'kb-ed-label' });
  const titleBox = el('div', { class: 'kb-ed-titlebox kb-ed-errable' });
  const titleErr = errSlot(['title'], 'title', titleBox);
  const stBtn = el('button', { class: 'kb-ed-chip kb-ed-st', type: 'button' });
  const prBtn = el('button', { class: 'kb-ed-chip', type: 'button' });
  const navBtn = el('button', { class: 'kb-ed-hbtn is-strong', type: 'button', text: _t('在任務視窗開啟'), title: _t('任務視窗：子任務由左至右逐層展開') });
  const moreBtn = el('button', { class: 'kb-ed-hbtn kb-ed-icon kb-ed-more', type: 'button', 'aria-label': _t('更多'), title: _t('更多'), text: '⋯' });
  const xBtn = el('button', { class: 'kb-ed-hbtn kb-ed-icon kb-ed-x', type: 'button', 'aria-label': _t('關閉視窗'), title: _t('關閉視窗'), html: svg('x') });
  const headErr = errSlot(['status', 'priority'], 'head');
  const titleMsg = el('div', { class: 'kb-ed-err', role: 'alert', hidden: true });
  // ⋯ and × wrap as one, so × never ends up alone on a row of its own (long English chip labels)
  const head = el('div', { class: 'kb-ed-head' }, headLabel, titleBox, stBtn, prBtn, navBtn, el('span', { class: 'kb-ed-hact' }, moreBtn, xBtn), titleMsg, titleErr, headErr);

  // title: h1, click to edit; Enter / leaving saves, Esc puts it back
  dlg.titleEditing = false; let titleBase = null; dlg.titleIn = null; dlg.unwatchTitle = null;
  let titleForced = false;             // opened by a refused save (not by a click): closes when that is gone
  function flashTitle(msg) { titleMsg.textContent = msg; titleMsg.hidden = false; clearTimeout(flashTitle.t); flashTitle.t = setTimeout(() => { titleMsg.hidden = true; }, 4000); }
  function paintTitle() {
    const f = failOf('title');
    if (titleForced && !f) { titleForced = false; dlg.titleEditing = false; titleBase = null; dlg.unwatchTitle?.(); dlg.unwatchTitle = null; }
    if (!dlg.task || dlg.titleEditing || (f && f.kind !== 'conflict')) {
      if (dlg.task && !dlg.titleEditing) { dlg.titleEditing = true; titleForced = true; titleBase = V('title'); dlg.unwatchTitle = watchOutside(titleBox, () => commitTitle()); }
      dlg.titleIn = el('input', { class: 'input kb-ed-title-in', maxlength: '200', 'aria-label': _t('標題'), placeholder: _t('要做什麼？'),
        value: f?.job?.view?.title ?? (dlg.task ? V('title') : dlg.t.title) ?? '' });
      dlg.titleIn.addEventListener('keydown', e => {
        if (e.key === 'Enter' && !ime(e)) { e.preventDefault(); if (dlg.task) { commitTitle(); titleBox.querySelector('h1')?.focus(); } else dlg.create(); }
        else if (e.key === 'Escape' && dlg.task && !ime(e)) { e.preventDefault(); e.stopPropagation(); saver.drop('title'); endTitle(); }
      });
      if (!dlg.task) dlg.titleIn.addEventListener('input', () => { dlg.t.title = dlg.titleIn.value; });
      titleBox.replaceChildren(dlg.titleIn);
    } else {
      const h = el('h1', { class: 'kb-ed-title' + (canEdit() ? ' can-edit' : ''), text: V('title') || '' });
      if (canEdit()) {
        h.tabIndex = 0;
        h.setAttribute('role', 'button');
        h.title = _t('點一下編輯');
        const go = () => { dlg.titleEditing = true; titleBase = V('title'); dlg.unwatchTitle = watchOutside(titleBox, () => commitTitle()); paintNow(titlePart); setTimeout(() => { dlg.titleIn.focus(); dlg.titleIn.select(); }, 0); };
        h.addEventListener('click', go);
        h.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } });
      }
      titleBox.replaceChildren(h);
    }
  }
  function endTitle(focusBack = true) {
    dlg.titleEditing = false; titleForced = false; titleBase = null; dlg.unwatchTitle?.(); dlg.unwatchTitle = null;
    paintNow(titlePart);
    if (focusBack) titleBox.querySelector('h1')?.focus();
  }
  function commitTitle() {
    if (!dlg.titleEditing || !dlg.titleIn) return;
    const v = dlg.titleIn.value.trim(), base = titleBase;
    if (!v) { saver.drop('title'); flashTitle(_t('標題不能空白，已改回原本的標題')); endTitle(false); return; }
    if (v === (base || '').trim()) { saver.drop('title'); endTitle(false); return; }
    dlg.titleEditing = false; titleForced = false; titleBase = null; dlg.unwatchTitle?.(); dlg.unwatchTitle = null;
    commit('title', { title: v }, { match: () => ({ title: base }) });
    paintNow(titlePart);
  }
  const titlePart = part(() => [!!dlg.task, V('title'), canEdit(), !!failOf('title')], paintTitle, () => dlg.titleEditing && !(titleForced && !failOf('title')));

  // status / priority chips (menus); read-only: plain chips
  function paintChips() {
    const st = STATUS[V('status')] || STATUS.new;
    stBtn.style.setProperty('--c', st.color);
    stBtn.replaceChildren(el('span', { class: 'kb-ed-chip-dot', 'aria-hidden': 'true' }), el('span', { text: stText(st) }));
    stBtn.title = canEdit() ? _t('狀態（點一下修改）') : _t('狀態');
    const pr = V('priority') || 'normal';
    prBtn.classList.toggle('is-high', pr === 'high');
    prBtn.innerHTML = (pr === 'high' ? svg('flag') : '') + `<span>${TT.esc(_t('優先：{0}', (PRIORITIES.find(p => p[0] === pr) || PRIORITIES[1])[1]))}</span>`;
    for (const b of [stBtn, prBtn]) { b.disabled = !canEdit(); b.classList.toggle('is-static', !canEdit()); }
  }
  part(() => [V('status'), V('priority'), canEdit()], paintChips);
  menuButton(stBtn, () => [
    dlg.task && isSummary(dlg.t) && dlg.t.status !== 'canceled' ? { hint: SUMMARY_HINT } : null,
    ...STATUSES.map(s => ({ text: stText(s), c: s.color, on: V('status') === s.key, run: () => setStatus(s.key) }))], _t('狀態'));
  function setStatus(v) {
    if (v === V('status')) return;
    if (dlg.task && !confirmClosing(v, dlg.t.title, openSubs(dlg.t))) return;
    commit('status', { status: v });
  }
  menuButton(prBtn, () => PRIORITIES.map(([v, label]) => ({ html: (v === 'high' ? svg('flag') : '') + TT.esc(label), on: (V('priority') || 'normal') === v,
    run: () => v !== (V('priority') || 'normal') && commit('priority', { priority: v }) })), _t('優先順序'));

  navBtn.addEventListener('click', () => dlg.requestClose(() => openNavigator(find(dlg.task.id) || dlg.task)));
  xBtn.addEventListener('click', () => dlg.requestClose());
  async function copyLink() {
    const url = `${location.origin}/#/card/${dlg.task.id}`;
    try { await navigator.clipboard.writeText(url); toast(_t('已複製連結')); }
    catch { prompt(_t('複製這個連結：'), url); }
  }
  menuButton(moreBtn, () => [
    !CLOSED.has(dlg.t.status) && canEdit() && !dlg.t.blocked ? { text: _t('⛔ 標記卡住…'), run: () => paintBlock(true) } : null,
    !CLOSED.has(dlg.t.status) && canEdit() && dlg.t.blocked ? { text: _t('修改卡住原因…'), run: () => paintBlock(true) } : null,
    window.TTAI?.on ? { html: svg('sparkles') + TT.esc(_t('AI 建議')), run: () => TTAI.suggest({ card_id: dlg.task.id, title: dlg.t.title }, canEdit() ? text => openDesc(text) : null) } : null,
    window.TTAI?.on && window.TTAIPM && !isHist() ? { html: svg('sparkles') + TT.esc(_t('賈維斯')), run: () => TTAIPM.open(dlg.task.id, { target: { card: dlg.task.id, sub: null } }) } : null,
    { html: svg('link') + TT.esc(_t('複製連結')), run: copyLink },
  ], _t('更多'));
  part(() => [!!dlg.task, isRO(), isHist(), V('kind')], () => {
    const verb = !dlg.task ? _t('新增卡片') : isHist() ? _t('歷史案件') : isRO() ? _t('檢視卡片') : _t('編輯卡片');
    headLabel.textContent = `${verb} // ${(V('kind') || 'ops') === 'project' ? _t('專案') : _t('維運')}`;
    navBtn.hidden = moreBtn.hidden = !dlg.task;
  });

  // ---- bars under the header: 卡住, read-only / history
  const blockBox = el('div', { class: 'kb-ed-block' });
  let blockEditing = false;
  function paintBlock(editing = false) {
    blockEditing = editing;
    const b = dlg.t.blocked;
    const canFlag = !!dlg.task && canEdit() && !CLOSED.has(dlg.t.status);
    if (editing && canFlag) {
      const reason = el('input', { class: 'input input-sm', maxlength: 300, placeholder: _t('卡在哪裡、在等誰？例如：等總務回覆配電容量'), value: b?.reason || '', 'aria-label': _t('卡住的原因') });
      const ok = el('button', { class: 'btn btn-sm btn-danger', type: 'button', text: b ? _t('更新原因') : _t('標記卡住') });
      const no = el('button', { class: 'btn btn-sm btn-ghost', type: 'button', text: _t('取消') });
      const go = async () => {
        if (!reason.value.trim()) { toast(_t('請寫一下卡在哪裡'), true); reason.focus(); return; }
        ok.disabled = true;
        try { await setBlocked(true, reason.value.trim()); } catch (e) { toast(e.message, true); ok.disabled = false; }
      };
      ok.addEventListener('click', go);
      reason.addEventListener('keydown', e => {
        if (e.key === 'Enter' && !ime(e)) { e.preventDefault(); go(); }
        if (e.key === 'Escape' && !ime(e)) { e.preventDefault(); e.stopPropagation(); paintBlock(); }
      });
      no.addEventListener('click', () => paintBlock());
      blockBox.replaceChildren(el('div', { class: 'kb-ed-bar is-block' }, el('span', { class: 'kb-ed-bar-lead', text: '⛔' }), reason, ok, no));
      blockBox.hidden = false;
      setTimeout(() => reason.focus(), 20);
      return;
    }
    if (b && !CLOSED.has(dlg.t.status)) {
      const edit = canFlag ? el('button', { class: 'btn btn-sm btn-ghost', type: 'button', text: _t('修改原因') }) : null;
      const clear = canFlag ? el('button', { class: 'btn btn-sm', type: 'button', text: _t('✅ 解除卡住') }) : null;
      edit?.addEventListener('click', () => paintBlock(true));
      clear?.addEventListener('click', async () => { clear.disabled = true; try { await setBlocked(false, ''); } catch (e) { toast(e.message, true); clear.disabled = false; } });
      blockBox.replaceChildren(el('div', { class: 'kb-ed-bar is-block', role: 'status' },
        el('span', { class: 'kb-ed-bar-text', text: blockedText(b.since, b.reason) + (b.by ? _t("（{0} 標記）", b.by) : '') }), edit, clear));
      blockBox.hidden = false;
    } else { blockBox.replaceChildren(); blockBox.hidden = true; }
  }
  async function setBlocked(on, reason) {
    await api(`/api/tasks/${dlg.task.id}/blocked`, { method: 'POST', body: { blocked: on, reason } });
    const fresh = (await load(true)).find(x => x.id === dlg.task.id);
    if (fresh) applyFresh(fresh);
    toast(on ? _t('已標記卡住，已通知負責人與上級') : _t('已解除卡住'));
    paintBlock();
    dlg.threads?.reload();
  }
  part(() => [dlg.t.blocked || null, dlg.t.status, canEdit(), !!dlg.task], () => paintBlock(), () => blockEditing);
  const roBox = el('div', { class: 'kb-ed-ro', hidden: true });
  part(() => [isRO(), isHist(), dlg.t.closed_at || null], () => {
    roBox.hidden = !isRO();
    if (isHist()) roBox.replaceChildren(el('span', { html: svg('archive') }), el('span', { text: _t("歷史案件：{0} 結案，超過 {1}，只能檢視，不能修改或留言。", TT.utcLocalDay(dlg.t.closed_at), historyText()) }));
    else roBox.replaceChildren(el('span', { html: svg('lock') }), el('span', { text: _t('唯讀：這張卡片你可以檢視與留言，不能修改。') }));
    roBox.classList.toggle('is-history', isHist());
  });

  // ================================================================ tabs
  const TABS = [['content', _t('內容')], ['comments', _t('留言')], ['files', _t('附件')], ['log', _t('活動紀錄')]];
  dlg.tab = 'content';
  const tabBtns = {}, panes = {};
  const tabStrip = el('div', { class: 'kb-ed-tabs', role: 'tablist', 'aria-label': _t('卡片內容') }, TABS.map(([k, name]) => {
    const n = el('span', { class: 'kb-ed-tab-n' });
    const b = el('button', { class: 'kb-ed-tab', type: 'button', role: 'tab', id: `kb-ed-tab-${k}`, 'aria-controls': `kb-ed-pane-${k}` }, el('span', { text: name }), n);
    b.n = n;
    b.addEventListener('click', () => setTab(k));
    b.addEventListener('keydown', e => {
      if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
      e.preventDefault();
      const live = TABS.map(x => x[0]).filter(x => !tabBtns[x].disabled);
      const next = live[(live.indexOf(k) + (e.key === 'ArrowRight' ? 1 : -1) + live.length) % live.length];
      setTab(next); tabBtns[next].focus();
    });
    tabBtns[k] = b;
    return b;
  }));
  function setTab(k) {
    if (tabBtns[k].disabled) return;
    dlg.tab = k;
    for (const [x] of TABS) {
      tabBtns[x].setAttribute('aria-selected', String(x === k));
      tabBtns[x].tabIndex = x === k ? 0 : -1;
      panes[x].hidden = x !== k;
    }
    dlg.body.scrollTop = 0;
    if (dlg.wrap.scrollTop > tabStrip.offsetTop) dlg.wrap.scrollTop = tabStrip.offsetTop;   // phones: the window scrolls as a whole
    if (k === 'log' && dlg.task) dlg.loadLog();       // each time it opens: what changed since
  }
  function paintTabs() {
    const nC = dlg.threads?.count();
    tabBtns.comments.n.textContent = nC == null ? '' : String(nC);
    tabBtns.files.n.textContent = String(dlg.cardImages.length);
    for (const k of ['comments', 'log']) {
      tabBtns[k].disabled = !dlg.task;
      tabBtns[k].title = !dlg.task ? (k === 'comments' ? _t('建立卡片後可以留言') : _t('建立卡片後才有活動紀錄')) : '';
    }
  }

  // ================================================================ 內容: left column
  // 說明: text; a click turns it into the editor with its toolbar, 完成 and AI 建議
  const descSec = el('section', { class: 'kb-ed-sec kb-ed-errable' });
  const descErr = errSlot(['description'], 'desc');
  dlg.descEditing = false; let descBase = null, descTa = null; dlg.unwatchDesc = null; let descForced = false;
  const people = () => [dlg.t.owner, ...(dlg.t.assignees || []), ...(dlg.t.mentions || [])].filter(Boolean);
  function paintDesc() {
    const f = failOf('description');
    const head = el('h2', { class: 'kb-ed-h', text: _t('說明') });
    if (descForced && !f) { descForced = false; dlg.descEditing = false; descBase = null; dlg.unwatchDesc?.(); dlg.unwatchDesc = null; descTa = null; }
    if (dlg.descEditing || (f && f.kind !== 'conflict' && canEdit())) {
      if (!dlg.descEditing) { dlg.descEditing = true; descForced = true; descBase = V('description') || ''; dlg.unwatchDesc = watchOutside(descSec, () => commitDesc()); }
      descTa = el('textarea', { class: 'textarea kb-ed-desc-in', rows: '5', 'aria-label': _t('說明'),
        placeholder: meInfo.people ? _t('細節、連結、注意事項（選填）。輸入 @ 可以找同事一起協作') : _t('細節、連結、注意事項（選填）') });
      descTa.value = f?.job?.view?.description ?? (V('description') || '');
      TT.richInput(descTa, { people: meInfo.people });
      descTa.addEventListener('keydown', e => {
        if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); e.stopPropagation(); commitDesc(); }
        else if (e.key === 'Escape' && !ime(e)) { e.preventDefault(); e.stopPropagation(); saver.drop('description'); endDesc(); }
      });
      const done = el('button', { class: 'btn btn-sm', type: 'button', text: _t('完成') });
      done.addEventListener('click', () => commitDesc());
      const ai = dlg.task ? aiSuggestBtn({ card_id: dlg.task.id, title: dlg.t.title }, descTa) : null;
      ai?.classList.add('btn-sm');
      descSec.replaceChildren(head, descTa, el('div', { class: 'kb-ed-desc-btns' }, ai, done), descErr);
    } else {
      const text = V('description') || '';
      const view = text.trim() ? TT.richText(text, people(), { cls: 'kb-ed-desc-text' }) : el('p', { class: 'kb-ed-desc-empty', text: canEdit() ? _t('點一下加上說明') : _t('沒有說明') });
      let box = view;
      if (canEdit()) {
        box = el('div', { class: 'kb-ed-desc-view', role: 'button', tabindex: '0', title: _t('點一下編輯') }, view);
        box.addEventListener('click', e => { if (!e.target.closest('a')) openDesc(); });
        box.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target === box) { e.preventDefault(); openDesc(); } });
      }
      descSec.replaceChildren(head, box, el('span', { class: 'kb-ed-hint', text: canEdit() ? _t('點一下文字編輯，工具列只在編輯時出現') : isHist() ? _t('歷史案件') : _t('唯讀') }), descErr);
    }
  }
  function openDesc(append) {
    if (!canEdit()) return;
    if (!dlg.descEditing) { dlg.descEditing = true; descBase = V('description') || ''; dlg.unwatchDesc = watchOutside(descSec, () => commitDesc()); paintNow(descPart); }
    if (append) { descTa.value = (descTa.value.trim() ? descTa.value.trimEnd() + '\n\n' : '') + append; descTa.dispatchEvent(new Event('input')); }
    setTimeout(() => descTa?.focus(), 0);
  }
  function endDesc() {
    dlg.descEditing = false; descForced = false; descBase = null; dlg.unwatchDesc?.(); dlg.unwatchDesc = null; descTa = null;
    paintNow(descPart);
  }
  function commitDesc() {
    if (!dlg.descEditing || !descTa) return;
    const v = descTa.value.trim(), base = descBase;
    if (v === (base || '').trim()) { saver.drop('description'); endDesc(); return; }
    descForced = false;
    commit('description', { description: v || null }, { match: () => ({ description: base }), view: { description: v } });
    endDesc();
  }
  const descPart = part(() => [V('description'), canEdit(), isHist(), !!failOf('description')], paintDesc, () => dlg.descEditing && !(descForced && !failOf('description')));
  Object.assign(dlg, { titleBox, head, flashTitle, endTitle, commitTitle, blockBox, roBox, tabBtns, panes, tabStrip, setTab, paintTabs, descSec, endDesc,
    commitDesc });
}
