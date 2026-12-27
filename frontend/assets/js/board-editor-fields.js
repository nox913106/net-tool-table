/* IPMS — task board, card editor: person, dates, kind, tags, reminder and schedule. */
import { DOT, ime, knownTags, meInfo, now, pad, REMINDS, REPEATS, SEP, tagChip, tasks, UNIT, WEEK } from './board-core.js';
import { fmt, fmtMoment, nextDue, remindMoment, repeatText, timing } from './board-dates.js';
import { find, isProject } from './board-data.js';
import { dayNum, depsOut, scheduleBlock, TIPS } from './board-schedule.js';
import { askPermission } from './board-alerts.js';
import { STYLE_NAMES } from './board-editor-text.js';

const { el, svg, toast } = TT;

/** The fields on the left: person, dates, kind, tags, reminder, and the 排程 block. */
export function editorFields(dlg) {
  const { opt, V, canEdit, canAssign, split, pick, same, ymd, md, saver, failOf, commit, applyFresh, part, repaint, paintNow, watchOutside,
    errSlot, endTitle, descSec, endDesc } = dlg;

  // 屬性 rows: text; a click opens the row's editor in place (each change saves; Esc puts back the last saved value)
  const rows = [];
  function propRow({ label, tip, keys, fields, text, editor, can = canEdit, onClose }) {
    const row = el('div', { class: 'kb-ed-prop kb-ed-errable' });
    const err = errSlot(keys, 'row');
    const r = { row, keys, fields, open: false, base: null };
    let unwatch = null;
    const failing = () => keys.some(k => failOf(k) && failOf(k).kind !== 'conflict');
    r.draft = () => { const d = pick(dlg.t, fields); for (const k of keys) Object.assign(d, failOf(k)?.job?.view || {}); for (const f of fields) if (f in opt) d[f] = opt[f].v; return d; };
    r.cmp = () => (dlg.task ? r.base || pick(dlg.t, fields) : pick(dlg.t, fields));   // a new card: compare with what is filled in
    r.match = list => () => pick(r.cmp(), list);
    r.ok = fresh => { r.base = pick(fresh, fields); };
    const start = () => { r.open = true; r.base = Object.fromEntries(fields.map(f => [f, V(f) ?? null])); unwatch = watchOutside(row, () => r.close()); };
    r.stop = () => { unwatch?.(); unwatch = null; };
    r.openIt = (focus = true) => {
      if (!can()) return;
      if (!r.open) start();
      paintNow(r.part);
      if (focus) setTimeout(() => row.querySelector('.kb-ed-pe :is(input:not([type=checkbox]):not([disabled]), select:not([disabled]), button:not([disabled]))')?.focus(), 0);
    };
    /** revert (Esc, 用對方的): what was typed but not applied yet is dropped, not saved on the way out */
    r.close = (force = false, revert = false) => {
      if (!r.open) return;
      if (!revert) onClose?.(r);
      if (failing() && !force) return;          // a refused value stays open with its message
      r.open = false; unwatch?.(); unwatch = null;          // base stays: a save still waiting is based on it
      paintNow(r.part);
    };
    row.addEventListener('keydown', e => {
      if (e.key !== 'Escape' || ime(e) || !r.open || e.defaultPrevented) return;
      e.preventDefault(); e.stopPropagation();
      keys.forEach(k => saver.drop(k));
      r.close(true, true);
      row.querySelector('.kb-ed-pv')?.focus();
    });
    function paint() {
      if (!r.open && failing() && can()) start();
      if (r.open && !can()) { r.open = false; unwatch?.(); unwatch = null; }
      row.classList.toggle('is-open', r.open);
      const lab = el('span', { class: 'kb-ed-pl' }, el('span', { text: label }), tip ? TT.helpTip(TIPS[tip]) : null);
      if (r.open) {
        row.replaceChildren(lab, el('div', { class: 'kb-ed-pe' }, ...[].concat(editor(r)).filter(Boolean)), err);
      } else {
        const shown = [].concat(text()).filter(x => x != null && x !== false);
        const val = can() ? el('button', { class: 'kb-ed-pv', type: 'button', title: _t('點一下編輯') }, ...shown) : el('span', { class: 'kb-ed-pv' }, ...shown);
        if (can()) val.addEventListener('click', () => r.openIt());
        row.replaceChildren(lab, val, err);
      }
    }
    r.part = part(() => [fields.map(f => V(f) ?? null), can(), !!dlg.task, failing(), fields.includes('assignees') ? canAssign() : 0, fields.includes('remind') ? V('due_at') ?? null : 0, fields.includes('start_at') ? [V('milestone') ?? null, V('status')] : 0, label], paint, () => r.open);
    rows.push(r);
    return r;
  }
  /** close the inline editors that show these saver keys (用對方的 / Esc) */
  function closeEditorsOf(key) {
    rows.filter(r => r.keys.includes(key)).forEach(r => r.close(true, true));
    if (key === 'title' && dlg.titleEditing) endTitle(false);
    if (key === 'description' && dlg.descEditing) endDesc();
    if (['milestone', 'deps', 'win', 'started_at'].includes(key)) paintNow(schedPart);
  }
  const muted = text => el('span', { class: 'kb-ed-muted', text });

  // 負責人
  const ownerRow = meInfo.people ? propRow({ label: _t('負責人'), tip: 'owner', keys: ['assignees'], fields: ['assignees'], can: canAssign,
    text: () => {
      const list = V('assignees') || [];
      if (list.length) return el('span', { class: 'kb-ed-people' }, list.map(p => el('span', { class: 'kb-ed-person' }, TT.avatar(p, 20), el('span', { text: TT.nameOf(p) }))));
      return muted(canAssign() ? _t('未指派') : dlg.task ? _t('未指派（只有建立者、管理員或上級可以指派）') : _t('新卡片會指派給你自己'));
    },
    editor: r => {
      let list = (r.draft().assignees || []).map(p => ({ ...p }));
      const box = el('div', { class: 'kb-assignees' });
      const send = () => commit('assignees', { assignees: list.map(p => p.username) }, { view: { assignees: list.map(p => ({ ...p })) },
        match: () => ({ assignees: (r.base.assignees || []).map(p => p.username) }), onOk: r.ok });
      const input = TT.mentionInput(el('input', { class: 'input kb-assign-input', placeholder: _t('輸入姓名或帳號，指派負責人…'), 'aria-label': _t('指派負責人') }), {
        onPick: p => { if (!list.some(a => a.username === p.username)) { list.push({ username: p.username, name: TT.nameOf(p), department: p.department }); send(); } paintList(); setTimeout(() => input.focus(), 0) },
      });
      function paintList() {
        box.replaceChildren(...list.map(p => {
          const x = el('button', { type: 'button', class: 'kb-person-x', 'aria-label': _t('移除 {0}', TT.nameOf(p)), html: svg('x') });
          x.addEventListener('click', () => { list = list.filter(a => a.username !== p.username); send(); paintList(); input.focus(); });
          return el('span', { class: 'kb-person' }, TT.avatar(p, 22), el('span', { text: TT.nameOf(p) }), x);
        }), input);
      }
      paintList();
      return box;
    } }) : null;

  // 期間: start and due (date + optional time), quick chips, the hint line
  const dateRow = propRow({ label: _t('期間'), keys: ['dates'], fields: ['start_at', 'due_at', 'repeat'],
    text: () => {
      const s = V('start_at'), d = V('due_at');
      if (V('milestone')) return d ? el('span', { class: 'kb-ed-mono', text: `◆ ${ymd(d)}` }) : muted(_t('里程碑：還沒有到期日'));
      if (!s && !d) return muted(_t('未設定'));
      const tm = d ? timing({ status: V('status'), due_at: d }) : {};
      return [el('span', { class: 'kb-ed-mono', text: `${s ? ymd(s) : '—'} → ${d ? ymd(d) : '—'}` }),
        tm.due === 'overdue' || tm.due === 'today' ? el('span', { class: `kb-chip due-${tm.due}`, text: tm.dueText }) : null];
    },
    editor: r => {
      const d0 = r.draft(), ms = !!V('milestone');
      const [sd, stm] = split(d0.start_at), [dd, dtm] = split(d0.due_at);
      const startD = el('input', { class: 'input input-sm', type: 'date', value: sd, 'aria-label': _t('開始日') });
      const startT = el('input', { class: 'input input-sm kb-time', type: 'time', value: stm, title: _t('時間（選填）'), 'aria-label': _t('開始時間') });
      const dueD = el('input', { class: 'input input-sm', type: 'date', value: dd, 'aria-label': _t('到期日') });
      const dueT = el('input', { class: 'input input-sm kb-time', type: 'time', value: dtm, title: _t('時間（選填；不填＝當天結束前）'), 'aria-label': _t('到期時間') });
      const hint = el('p', { class: 'kb-ed-hint' });
      const val = (a, b) => (a.value ? a.value + (b.value ? 'T' + b.value : '') : null);
      const paintHint = () => {
        const due = val(dueD, dueT), s = ms ? null : val(startD, startT), rm = V('remind');
        const parts = [];
        if (s) parts.push(_t("開始：{0}", fmt(s, true)));
        if (due) {
          parts.push(_t("到期：{0}{1}", fmt(due, true), due.includes('T') ? '' : _t('（當天結束前）')));
          const m = remindMoment({ due_at: due, remind: rm });
          parts.push(m ? _t("提醒：{0}", fmtMoment(m)) : _t('不提醒'));
        } else parts.push(_t('沒有到期日就不會提醒'));
        hint.textContent = parts.join(' · ');
      };
      const go = () => {
        if (!r.open || !dueD.isConnected) return;        // Esc closed it while a typed date waited to be applied
        paintHint();
        const s = ms ? null : val(startD, startT), du = val(dueD, dueT);
        const body = ms ? { due_at: du } : { start_at: s, due_at: du };
        if (s && du && s.slice(0, 10) > du.slice(0, 10)) return saver.fail('dates', _t('開始日不能晚於到期日'), { view: body });
        if (ms && !du) return saver.fail('dates', _t('里程碑需要到期日'), { view: body });
        const base = r.cmp();
        if (!du && (base.repeat || V('repeat'))) {
          if (!confirm(_t('清除到期日也會取消重複（{0}）。確定嗎？', repeatText(V('repeat'), V('repeat_every'), base.due_at)))) {
            const [bd, bt] = split(base.due_at); dueD.value = bd; dueT.value = bt; paintHint(); return;
          }
          body.repeat = null;
        }
        if (Object.keys(body).every(k => same(body[k], base[k]))) { saver.drop('dates'); return; }
        commit('dates', body, { match: r.match(Object.keys(body)), onOk: f => { r.ok(f); if (f.due_at && f.remind != null) askPermission(true); } });
      };
      TT.onDateCommit(startD, go); TT.onDateCommit(dueD, go);
      [startT, dueT].forEach(x => x.addEventListener('change', go));
      const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
      const plus = n => { const d = now(); d.setDate(d.getDate() + n); return iso(d); };
      const nextMonday = () => { const d = now(); d.setDate(d.getDate() + ((8 - d.getDay()) % 7 || 7)); return iso(d); };
      const chip = (label, fn) => { const b = el('button', { class: 'chip kb-date-chip', type: 'button', text: label }); b.addEventListener('click', () => { fn(); go(); }); return b; };
      const line = (lab, dIn, tIn, chips) => el('div', { class: 'kb-ed-dt' }, el('span', { class: 'kb-ed-dt-l', text: lab }), el('div', { class: 'kb-dt' }, dIn, tIn), el('div', { class: 'kb-date-chips' }, ...chips));
      paintHint();
      return [
        ms ? null : line(_t('開始'), startD, startT, [chip(_t('今天'), () => { startD.value = plus(0); }), chip(_t('明天'), () => { startD.value = plus(1); }),
          chip(_t('清除'), () => { startD.value = ''; startT.value = ''; })]),
        line(ms ? _t('到期（里程碑）') : _t('到期'), dueD, dueT, [chip(_t('今天'), () => { dueD.value = plus(0); }), chip(_t('明天'), () => { dueD.value = plus(1); }),
          chip(_t('下週一'), () => { dueD.value = nextMonday(); }), chip(_t('一週後'), () => { dueD.value = plus(7); }), chip(_t('清除'), () => { dueD.value = ''; dueT.value = ''; })]),
        hint];
    } });

  // 類型: 一般（維運）/ 專案, 歸屬專案, 階層前綴
  const styleText = () => {
    const own = V('outline_style'), pid = (V('kind') || 'ops') === 'project' ? null : V('project_id');
    const proj = pid && tasks.find(x => x.id === pid);
    const k = own || (proj ? TT.wbs.styleOf(proj) : 'alpha');
    const ex = (TT.wbs.STYLES.find(s => s[0] === k) || [])[1];
    return (!own && proj ? _t('跟隨專案') + ' ' : '') + (ex ? _t('階層 {0}', ex) : STYLE_NAMES[k] || '');
  };
  const kindRow = propRow({ label: _t('類型'), tip: 'kind', keys: ['kind', 'project_id', 'outline_style'], fields: ['kind', 'project_id', 'outline_style'],
    text: () => {
      const proj = (V('kind') || 'ops') !== 'project' && V('project_id') ? tasks.find(x => x.id === V('project_id')) : null;
      return el('span', { text: [(V('kind') || 'ops') === 'project' ? _t('專案') : _t('一般（維運）'), proj ? _t('歸屬「{0}」', proj.title) : null, styleText()].filter(Boolean).join(DOT) });
    },
    editor: r => {
      const d = r.draft();
      const kind = d.kind || 'ops';
      const seg = el('div', { class: 'segmented', role: 'group', 'aria-label': _t('卡片類型') }, [['ops', _t('一般（維運）')], ['project', _t('專案')]].map(([v, l]) => {
        const b = el('button', { type: 'button', text: l, 'aria-pressed': String(v === kind) });
        b.addEventListener('click', () => {
          if (v === (V('kind') || 'ops')) return;
          if (dlg.task && (r.cmp().kind || 'ops') === 'project' && v === 'ops') {
            const n = tasks.filter(x => x.project_id === dlg.task.id).length;
            if (!confirm(_t('改成一般卡片後，這個專案就不再有專案頁') + (n ? '\n' + _t('歸屬這個專案的 {0} 張卡片會不再屬於任何專案。', n) : '') + '\n\n' + _t('確定要改嗎？'))) return;
          }
          commit('kind', v === 'project' ? { kind: 'project' } : { kind: 'ops' }, { view: v === 'project' ? { kind: v, project_id: null } : { kind: v },
            match: r.match(['kind']), onOk: r.ok });
          paintNow(r.part);
          r.row.querySelector('.segmented button[aria-pressed="true"]')?.focus();     // the repaint must not drop the keyboard focus
        });
        return b;
      }));
      const kindHint = kind === 'project' ? el('span', { class: 'kb-ed-hint', text: _t('專案有自己的專案頁（甘特圖、專案看板、清單），在待辦看板上以一張專案卡出現') }) : null;
      const projSel = kind === 'project' ? null : el('select', { class: 'select input-sm', 'aria-label': _t('歸屬專案') },
        el('option', { value: '', text: _t('不歸屬任何專案') }),
        ...tasks.filter(x => isProject(x) && x.id !== dlg.task?.id).map(x => el('option', { value: x.id, text: x.title, selected: x.id === d.project_id })));
      projSel?.addEventListener('change', () => {
        const v = Number(projSel.value) || null;
        commit('project_id', { project_id: v || 0 }, { view: { project_id: v }, match: r.match(['project_id']), onOk: r.ok });
        paintNow(r.part);
        r.row.querySelector('select[aria-label]')?.focus();
      });
      const proj = kind !== 'project' && d.project_id && tasks.find(x => x.id === d.project_id);
      const styleSel = el('select', { class: 'select input-sm', 'aria-label': _t('階層前綴') },
        ...(proj ? [el('option', { value: '', text: _t('跟隨專案（{0}）', _t('{0}：{1}', STYLE_NAMES[TT.wbs.styleOf(proj)], (TT.wbs.STYLES.find(s => s[0] === TT.wbs.styleOf(proj)) || [])[1] || '—')) })] : []),
        ...TT.wbs.STYLES.map(([k, ex]) => el('option', { value: k, text: ex ? _t('{0}：{1}', STYLE_NAMES[k], ex) : STYLE_NAMES[k] })));
      styleSel.value = proj ? (d.outline_style || '') : (d.outline_style || 'alpha');
      if (styleSel.selectedIndex < 0) styleSel.value = proj ? '' : 'alpha';
      styleSel.addEventListener('change', () => commit('outline_style', { outline_style: styleSel.value }, { match: r.match(['outline_style']), onOk: r.ok }));
      const sub = (lab, tip, ctl, hint) => el('label', { class: 'kb-ed-sub' }, el('span', { class: 'kb-ed-sub-l' }, el('span', { text: lab }), TT.helpTip(TIPS[tip])), ctl, hint ? el('span', { class: 'kb-ed-hint', text: hint }) : null);
      return [seg, kindHint,
        projSel ? sub(_t('歸屬專案'), 'project', projSel, _t('這張卡片也會出現在該專案的甘特圖與專案看板')) : null,
        sub(_t('階層前綴'), 'style', styleSel, kind === 'project' ? _t('選一次，整個專案（含歸屬的卡片）的每一層都套用這個前綴') : proj ? _t('預設跟隨專案；也可以只讓這張卡片用別的前綴') : _t('這張卡片底下每一層顯示的前綴'))];
    } });

  // 標籤: Enter / , / ， adds, Backspace in an empty box removes the last; each change saves the whole list
  let tagPending = null;               // the tag editor's text box (a word typed but not added yet is added on leaving)
  const tagRow = propRow({ label: _t('標籤'), keys: ['tags'], fields: ['tags'],
    onClose: () => { if (tagPending?.value.trim()) { tagPending.add(tagPending.value); tagPending.value = ''; } },
    text: () => (V('tags') || []).length ? el('span', { class: 'kb-ed-tags' }, (V('tags') || []).map(x => tagChip(x))) : muted(_t('沒有標籤')),
    editor: r => {
      let list = [...(r.draft().tags || [])];
      const input = el('input', { class: 'kb-tag-input', type: 'text', maxlength: '24', placeholder: _t('輸入標籤後按 Enter'), autocomplete: 'off', list: 'kb-tag-list', 'aria-label': _t('新增標籤') });
      const data = el('datalist', { id: 'kb-tag-list' });
      const box = el('div', { class: 'kb-tag-edit' });
      const sugs = el('div', { class: 'kb-tag-sugs' });
      const send = () => commit('tags', { tags: [...list] }, { match: r.match(['tags']), onOk: r.ok });
      input.add = raw => {
        const v = String(raw || '').trim().replace(/^[#＃]+/, '').replace(/\s+/g, ' ').trim();
        if (!v) return;
        if (v.length > 24) { toast(_t('標籤最多 24 個字'), true); return; }
        if (list.some(x => x.toLowerCase() === v.toLowerCase())) return;
        if (list.length >= 8) { toast(_t('一張卡片最多 8 個標籤'), true); return; }
        list.push(v); send(); paintTags();
      };
      tagPending = input;
      function paintTags() {
        const typing = document.activeElement === input;           // moving the box's input would drop the focus
        box.replaceChildren(...list.map(x => tagChip(x, { onRemove: n => { list = list.filter(y => y !== n); send(); paintTags(); input.focus(); } })), input);
        if (typing) input.focus();
        const used = new Set(list.map(x => x.toLowerCase()));
        const free = knownTags().filter(x => !used.has(x.toLowerCase()));
        data.replaceChildren(...free.map(x => el('option', { value: x })));
        sugs.replaceChildren(...(free.length ? [el('span', { class: 'hint', text: _t('常用：') }), ...free.slice(0, 8).map(x => {
          const b = tagChip(x, { onClick: () => { input.add(x); input.focus(); } });
          b.classList.add('kb-tag-sug');
          b.title = _t("加上 #{0}", x);
          return b;
        })] : []));
      }
      input.addEventListener('keydown', e => {
        if ((e.key === 'Enter' || e.key === ',' || e.key === '，') && !ime(e)) { e.preventDefault(); e.stopPropagation(); input.add(input.value); input.value = ''; }
        else if (e.key === 'Backspace' && !input.value && list.length) { list.pop(); send(); paintTags(); }
      });
      input.addEventListener('change', () => { if (knownTags().some(x => x === input.value)) { input.add(input.value); input.value = ''; } });
      box.addEventListener('click', e => { if (e.target === box) input.focus(); });
      paintTags();
      return [box, sugs, data];
    } });

  // 提醒 + 重複 (one row: "1 天前・每週一")
  const remindText = () => {
    const rm = V('remind'), due = V('due_at');
    const a = !due ? _t('不提醒') : (REMINDS.find(x => x[0] === (rm == null ? '' : String(rm))) || REMINDS[0])[1];
    const b = V('repeat') ? repeatText(V('repeat'), V('repeat_every') || 1, due) : _t('不重複');
    return a + DOT + b;
  };
  const remindRow = propRow({ label: _t('提醒'), tip: 'remind', keys: ['remind', 'repeat'], fields: ['remind', 'repeat', 'repeat_every'],
    text: () => el('span', { class: V('remind') == null && !V('repeat') ? 'kb-ed-muted' : '', text: remindText() }),
    editor: r => {
      const d = r.draft(), due = V('due_at');
      const remind = el('select', { class: 'select input-sm', disabled: !due, 'aria-label': _t('提醒') }, REMINDS.map(([v, l]) => el('option', { value: v, text: l })));
      remind.value = d.remind == null ? '' : String(d.remind);
      const rmHint = el('span', { class: 'kb-ed-hint' });
      const paintRm = () => {
        const m = due ? remindMoment({ due_at: due, remind: remind.value === '' ? null : Number(remind.value) }) : null;
        rmHint.textContent = !due ? _t('沒有到期日就不會提醒：先在「期間」設定到期日') : m ? _t("提醒：{0}", fmtMoment(m)) : _t('不提醒');
      };
      paintRm();
      remind.addEventListener('change', () => {
        paintRm();
        const v = remind.value === '' ? null : Number(remind.value);
        commit('remind', { remind: v }, { match: r.match(['remind']), onOk: f => { r.ok(f); if (f.due_at && f.remind != null) askPermission(true); } });
      });
      // 重複
      const kind0 = (d.repeat || '').split(':')[0];
      const sel = el('select', { class: 'select input-sm', disabled: !due && !kind0, 'aria-label': _t('重複') }, REPEATS.map(([v, l]) => el('option', { value: v, text: l })));
      sel.value = kind0;
      const every = el('input', { class: 'input input-sm kb-every', type: 'number', min: '1', max: '365', value: d.repeat_every || 1, 'aria-label': _t('每幾個單位重複一次') });
      const unit = el('span', { class: 'kb-every-unit' });
      const everyBox = el('label', { class: 'kb-every-box' }, el('span', { text: _t('每') }), every, unit);
      let days = kind0 === 'weekly' && d.repeat.includes(':') ? d.repeat.split(':')[1].split(',').map(Number) : [];
      const week = el('div', { class: 'kb-weekdays', role: 'group', 'aria-label': _t('星期') }, [1, 2, 3, 4, 5, 6, 7].map(n => {
        const b = el('button', { type: 'button', class: 'kb-wd', dataset: { d: n }, text: WEEK[n % 7] });
        b.addEventListener('click', () => { days = days.includes(n) ? days.filter(x => x !== n) : [...days, n].sort((a, c) => a - c); paintRep(); send(); });
        return b;
      }));
      const repHint = el('p', { class: 'kb-repeat-hint' });
      const rule = () => {
        const k = sel.value;
        if (!k) return null;
        if (k === 'weekly') { const dd = due ? new Date(due.slice(0, 10) + 'T00:00') : null; const l = days.length ? days : dd ? [dd.getDay() || 7] : []; return l.length ? `weekly:${l.join(',')}` : 'weekly'; }
        return k;
      };
      function paintRep() {
        const k = sel.value;
        everyBox.hidden = !k || k === 'weekdays';
        unit.textContent = UNIT[k] || '';
        week.hidden = k !== 'weekly';
        if (k === 'weekly' && !days.length && due) days = [new Date(due.slice(0, 10) + 'T00:00').getDay() || 7];
        week.querySelectorAll('.kb-wd').forEach(b => b.setAttribute('aria-pressed', String(days.includes(Number(b.dataset.d)))));
        const rl = rule(), n = Math.max(1, Number(every.value) || 1);
        if (!k) repHint.textContent = due ? '' : _t('⚠ 重複需要到期日：先在「期間」設定到期日');
        else if (!due) repHint.textContent = _t('⚠ 重複需要到期日：下一次依到期日推算');
        else {
          const r2 = rl === 'monthly' ? `monthly:${Number(due.slice(8, 10))}` : rl;
          repHint.textContent = _t("{0}。到期時會問你是否結案；結案後下一張（{1}）會自動排進「週期工作」。", repeatText(r2, n, due), fmt(nextDue(due, r2, n), true));
        }
      }
      const send = () => {
        const rl = rule(), n = Math.min(365, Math.max(1, Number(every.value) || 1));
        if (rl && !due) return saver.fail('repeat', _t('重複的卡片需要設定到期日'), { view: { repeat: rl, repeat_every: n } });
        commit('repeat', { repeat: rl, repeat_every: n }, { match: r.match(['repeat', 'repeat_every']), onOk: r.ok });
      };
      sel.addEventListener('change', () => { if (sel.value !== 'weekly') days = []; paintRep(); send(); });
      every.addEventListener('change', () => { paintRep(); send(); });
      paintRep();
      return [el('div', { class: 'kb-ed-sub' }, remind, rmHint),
        el('div', { class: 'kb-ed-sub' }, el('span', { class: 'kb-ed-sub-l' }, el('span', { text: _t('重複') }), TT.helpTip(TIPS.repeat)), el('div', { class: 'kb-repeat' }, sel, everyBox), week, repHint)];
    } });

  // 排程（甘特）: collapsible; closed it says what is set
  let schedOpen = TT.store.get('kb-sched-open', false) === true;
  let schedBase = null;
  const schedSec = el('section', { class: 'kb-ed-sched kb-ed-errable' });
  const schedErr = errSlot(['milestone', 'deps', 'win', 'started_at'], 'sched');
  schedSec.addEventListener('keydown', e => {
    const bad = ['milestone', 'deps', 'win', 'started_at'].filter(k => failOf(k) && failOf(k).kind !== 'conflict');
    if (e.key !== 'Escape' || !bad.length || e.defaultPrevented) return;
    e.preventDefault(); e.stopPropagation();
    bad.forEach(k => saver.drop(k)); paintNow(schedPart); repaint();
  });
  const SCHED = ['milestone', 'deps', 'win', 'started_at', 'base_start', 'base_due'];
  function schedSummary() {
    const st = V('started_at'), deps = V('deps') || [];
    return [st ? _t('實際開始 {0}', md(st)) : _t('還沒開始'), deps.length ? _t('{0} 個前置任務', deps.length) : _t('無前置任務'), V('milestone') ? _t('里程碑') : _t('非里程碑')].join(DOT);
  }
  function slipText() {
    if (!dlg.t.base_due || !V('due_at')) return null;
    const slip = dayNum(V('due_at')) - dayNum(dlg.t.base_due);
    return slip > 0 ? [_t('基準線延誤 {0} 天', slip), 'is-late'] : slip < 0 ? [_t('基準線提前 {0} 天', -slip), ''] : [_t('基準線準時'), ''];
  }
  function commitSched(part) {
    const k = Object.keys(part)[0];
    if (k === 'milestone' && part.milestone && !V('due_at')) return saver.fail('milestone', _t('里程碑需要到期日：先在「期間」設定到期日'), { view: part });
    if (k === 'milestone' && !part.milestone && failOf('milestone')?.kind === 'local') { saver.drop('milestone'); return; }
    const field = k === 'deps' ? 'deps' : k;
    commit(k, k === 'win' ? { win: part.win || null } : part, { view: k === 'deps' ? { deps: part.deps.map(x => ({ ...x, title: (schedBase.deps || []).concat(dlg.t.deps || []).find(y => y.key === x.key)?.title })) } : part,
      match: () => ({ [field]: field === 'deps' ? depsOut(schedBase.deps) : schedBase[field] ?? null }),
      onOk: f => { schedBase = { ...schedBase, ...pick(f, SCHED) }; } });
  }
  function paintSched() {
    const toggle = el('button', { class: 'kb-ed-sched-toggle', type: 'button', 'aria-expanded': String(schedOpen) },
      el('span', { class: 'kb-ed-chev', 'aria-hidden': 'true', text: schedOpen ? '▾' : '▸' }), el('span', { class: 'kb-ed-sched-name', text: _t('排程（甘特）') }),
      TT.helpTip(TIPS.sched));
    const slip = slipText();
    if (slip) toggle.append(el('span', { class: 'kb-ed-slip ' + slip[1], text: slip[0] }));
    toggle.addEventListener('click', e => {
      if (e.target.closest('.help-tip')) return;
      schedOpen = !schedOpen; TT.store.set('kb-sched-open', schedOpen); paintNow(schedPart);
    });
    const kids = [toggle];
    if (schedOpen) {
      schedBase = pick(dlg.t, SCHED);
      const blk = scheduleBlock({ key: dlg.task ? `t:${dlg.task.id}` : null, item: { ...dlg.t, ...Object.fromEntries(SCHED.map(k => [k, V(k) ?? null])), deps: V('deps') || [] }, editable: canEdit(), card: dlg.task || null,
        onChange: commitSched, onBaseline: () => { const f = find(dlg.task.id); if (f) applyFresh(f); } });
      kids.push(el('div', { class: 'kb-ed-sched-body' }, blk.el));
    } else kids.push(el('div', { class: 'kb-ed-sched-sum', text: schedSummary() }));
    kids.push(schedErr);
    schedSec.replaceChildren(...kids);
  }
  const schedPart = part(() => [schedOpen, ...SCHED.map(k => V(k) ?? null), V('due_at'), canEdit(), !!dlg.task], paintSched,
    () => schedOpen && schedSec.contains(document.activeElement));

  // meta: "X 建立於 …・完成於 …・協作：…"
  const meta = el('p', { class: 'kb-ed-meta' });
  part(() => [!!dlg.task, dlg.t.owner, dlg.t.created_at, dlg.t.completed_at, dlg.t.mentions], () => {
    meta.hidden = !dlg.task;
    if (!dlg.task) return;
    meta.textContent = (dlg.t.owner ? _t("{0} 建立於 ", TT.nameOf(dlg.t.owner)) : _t('建立於 ')) + (dlg.t.created_at ? TT.utcLocalFull(dlg.t.created_at) : '')
      + (dlg.t.completed_at ? _t(" · 完成於 {0}", TT.utcLocalFull(dlg.t.completed_at)) : '')
      + (dlg.t.mentions?.length ? _t(" · 協作：{0}", dlg.t.mentions.map(TT.nameOf).join(SEP)) : '');
  });

  const left = el('div', { class: 'kb-ed-left' },
    descSec,
    el('section', { class: 'kb-ed-sec kb-ed-props' }, el('h2', { class: 'kb-ed-h', text: _t('屬性') }), ownerRow?.row, dateRow.row, kindRow.row, tagRow.row, remindRow.row),
    schedSec, meta);
  const right = el('div', { class: 'kb-ed-right' });
  Object.assign(dlg, { rows, closeEditorsOf, dateRow, schedPart, left, right });
}
