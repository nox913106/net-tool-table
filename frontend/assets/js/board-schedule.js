/* IPMS — task board: the 排程 block (milestone, predecessors, shared window, actual start, baseline) and the Gantt rows it needs. */

import { SEP, tasks, settings } from './board-core.js';
import { fmt } from './board-dates.js';
import { load, projHealth } from './board-data.js';

const { api, el, svg, toast } = TT;

// --------------------------------------------------------- subtask editor
/** Everything a card has, for one subtask: title, description, attachments, status, priority,
 *  start / due (date + time), reminder, assignee, estimate. The comment's text is the description. */
// ----------------------------------------------------------------- schedule (Gantt fields)
// every subtask of the visible cards, for the predecessor picker and the Gantt view (short cache)
export let ganttCache = { at: 0, rows: null, wait: null };
export async function ganttRows(force = false) {
  if (force) ganttCache.wait = null;
  else if (ganttCache.rows && Date.now() - ganttCache.at < 15000) return ganttCache.rows;
  if (!ganttCache.wait) {
    // no longer the one that is waited for: something has changed since it was asked for, so the next one has the answer
    const late = () => ganttCache.wait !== wait;
    const wait = ganttCache.wait = api('/api/tasks/gantt').then(r => {
      if (late()) return ganttRows();
      ganttCache = { at: Date.now(), rows: r, wait: null };
      return r;
    }, e => {
      if (late()) return ganttRows();
      ganttCache.wait = null;
      throw e;
    });
  }
  return ganttCache.wait;
}
export const dayNum = v => { if (!v) return null; const [y, m, d] = v.slice(0, 10).split('-').map(Number); return Date.UTC(y, m - 1, d) / 864e5; };
/** "原定 12/1–12/31，延誤 3 天" from the planned (baseline) and the current dates. */
/** the predecessors as the server takes them */
export const depsOut = list => (list || []).map(x => ({ key: x.key, lag: x.lag || 0 }));

export function baselineText(x) {
  if (!x.base_due && !x.base_start) return '';
  const md = v => v ? `${+v.slice(5, 7)}/${+v.slice(8, 10)}` : '—';
  const slip = x.base_due && x.due_at ? dayNum(x.due_at) - dayNum(x.base_due) : null;
  return _t("原定 {0}", x.milestone || x.base_start === x.base_due ? md(x.base_due) : `${md(x.base_start)}–${md(x.base_due)}`)
    + (slip == null ? '' : slip > 0 ? _t("，延誤 {0} 天", slip) : slip < 0 ? _t("，提前 {0} 天", -slip) : _t('，準時'));
}
/** Milestone, predecessors, actual start and baseline of a card ("t:id") or subtask ("s:id").
 *  opts: { key, item, editable, started (false: 實際開始 is only shown, for the PM of its project), card (for the baseline buttons),
 *  onChange(body) → saves at once; omitted → value() } */
/** 「!」 explanations for the fields that are not obvious (shown next to their labels). */
export const TIPS = {
  milestone: _t('里程碑是一個時間點，不是一段工作：例如「設備到貨」「驗收完成」。只看到期日，甘特圖畫成菱形，用來標出重要的檢查點。'),
  deps: _t('要等哪些工作完成才能開始。例如「上架」要等「到貨」，就把「到貨」設為前置。「+N 天」是前置完成後隔幾天才開始（0 = 隔天就開始）。排得比前置還早開始時，甘特圖的箭頭會變紅（排程衝突）。'),
  win: _t('停電、機房維護窗口這類大家要共用的時段（管理員在後台設定）。選了之後，系統會檢查同一個時段是否排了太多工作；「凍結期」裡不應該排工作。'),
  started: _t('真正動工的日子。第一次改成「進行中」或第一次記工時時自動記下來，也可以手動修正。用來和計畫的開始日比較，看是否晚開工。'),
  baseline: _t('把目前排好的日期「拍照存起來」當作原定計畫。之後日期再怎麼改，系統都會拿基準線來算延誤或提前幾天；甘特圖長條下方的細線就是基準線。通常在計畫核定後設定一次，計畫重新核定時再「重設」。'),
  sched: _t('這一區給甘特圖與排程用：里程碑、前置任務、共用時段、實際開始與基準線。一般的日常工作可以不用填。'),
  kind: _t('一般（維運）是日常工作；專案有自己的專案頁（甘特圖、專案看板、清單、雷達），在看板上顯示成一張專案卡，底下用子任務拆成階段與工作。'),
  project: _t('把這張一般卡片掛到某個專案底下：它會出現在該專案的甘特圖與專案看板，並算進專案進度。卡片本身還是留在你的看板上。'),
  style: _t('標題前面顯示的層級標示，方便一眼看出是第幾層（例如 A / A1 / A1-1，或 一、/（一）/ 1.）。在專案卡選一次，整個專案都套用。'),
  owner: _t('負責這項工作的人：看板、儀表板與提醒都算在他身上。被 @ 提到的人是「協作」，可以看到並收到通知，但不算負責人。'),
  remind: _t('到期前多久提醒負責人：右上角 🔔 會出現提醒，瀏覽器允許通知的話也會跳出通知。'),
  repeat: _t('週期工作：完成後依規則自動建立下一次（例如每週一、每月 5 號）。需要設定到期日。'),
  pct: _t('沒有下層的項目依狀態估算（完成 100%、進行中 50%、待確認 30%…）；有下層的項目是下層的平均（取消的不算）。'),
  derived: _t('這個項目底下還有工作，它的期間、狀態和完成度都由下層彙總：改下層的日期或狀態，這裡會跟著變。'),
  below: _t('直接在這個項目底下的工作數；點左邊表格的 › 可以展開。'),
  status: _t('沒有下層的項目可以直接改狀態；有下層的項目由下層彙總，不能在這裡改。'),
  timelog: _t('這項工作實際花的時間：按 ▶ 開始計時、■ 停止，或直接記錄時數。和預估工時比較，也算進每個人的負載。'),
};

export function scheduleBlock(opts) {
  const { key, item, editable } = opts;
  if (!editable) return scheduleText(item, opts);
  let milestone = !!item.milestone;
  let deps = (item.deps || []).map(d => ({ key: d.key, lag: d.lag || 0, title: d.title }));
  let started = item.started_at || '';
  const changed = {};
  const emit = part => { Object.assign(changed, part); opts.onChange?.(part, { deps: deps.map(d => ({ ...d })) }); };
  const box = el('div', { class: 'kb-sched' });
  const ms = el('label', { class: 'kb-sched-ms' }, el('input', { type: 'checkbox', checked: milestone, disabled: !editable }),
    el('span', { html: svg('flag') + _t('里程碑') }), TT.helpTip(TIPS.milestone), el('small', { class: 'hint', text: _t('只看到期日，甘特圖畫成菱形') }));
  ms.querySelector('input').addEventListener('change', e => { milestone = e.target.checked; emit({ milestone }); });
  const chips = el('div', { class: 'kb-dep-chips' });
  const paintChips = () => {
    chips.replaceChildren(...deps.map((d, i) => {
      const lag = el('input', { class: 'input input-sm kb-dep-lag', type: 'number', min: '-365', max: '365', value: String(d.lag || 0), disabled: !editable,
        title: _t('前置完成後間隔幾天才開始（0 = 隔天就開始；可為負數）') });
      lag.addEventListener('change', () => { deps[i].lag = parseInt(lag.value, 10) || 0; emit({ deps: deps.map(({ key: k, lag: l }) => ({ key: k, lag: l })) }); });
      const x = editable ? el('button', { class: 'kb-person-x', type: 'button', 'aria-label': _t('移除前置任務'), html: svg('x') }) : null;
      x?.addEventListener('click', () => { deps.splice(i, 1); paintChips(); emit({ deps: deps.map(({ key: k, lag: l }) => ({ key: k, lag: l })) }); });
      return el('span', { class: 'kb-dep-chip' }, el('span', { class: 'kb-dep-kind', text: d.key.startsWith('t:') ? _t('卡') : _t('子') }),
        depTitle(d, opts.onDep), el('span', { class: 'hint', text: '+' }), lag, el('span', { class: 'hint', text: _t('天') }), x);
    }));
    if (!deps.length) chips.append(el('span', { class: 'hint', text: _t('沒有前置任務') }));
  };
  paintChips();
  const find = editable ? el('input', { class: 'input input-sm kb-dep-find', placeholder: _t('＋ 前置任務：輸入名稱搜尋卡片或子任務') }) : null;
  const sug = el('div', { class: 'kb-dep-sug', hidden: true });
  let pool = null;
  async function candidates() {
    if (pool) return pool;
    const rows = await ganttRows().catch(() => []);
    const byCard = new Map(tasks.map(t => [t.id, t]));
    pool = [...tasks.map(t => ({ key: `t:${t.id}`, title: t.title, where: _t('卡片') })),
      ...rows.map(r => ({ key: `s:${r.id}`, title: r.title, where: _t("「{0}」的子任務", byCard.get(r.card)?.title || _t('卡片')) }))]
      .filter(x => x.key !== key);
    return pool;
  }
  find?.addEventListener('input', async () => {
    const q = find.value.trim().toLowerCase();
    const list = (await candidates()).filter(x => !deps.some(d => d.key === x.key) && (!q || x.title.toLowerCase().includes(q))).slice(0, 8);
    sug.replaceChildren(...list.map(x => {
      const b = el('button', { type: 'button', class: 'kb-dep-opt' }, el('span', { text: x.title }), el('small', { class: 'hint', text: x.where }));
      b.addEventListener('mousedown', e => {
        e.preventDefault();
        deps.push({ key: x.key, lag: 0, title: x.title });
        find.value = ''; sug.hidden = true; paintChips();
        emit({ deps: deps.map(({ key: k, lag: l }) => ({ key: k, lag: l })) });
      });
      return b;
    }));
    sug.hidden = !list.length;
  });
  find?.addEventListener('focus', () => find.dispatchEvent(new Event('input')));
  find?.addEventListener('blur', () => setTimeout(() => { sug.hidden = true; }, 150));
  find?.addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); sug.hidden = true; } });
  const wins = settings.board_windows || [];
  const winSel = el('select', { class: 'select input-sm kb-win-sel', disabled: !editable, title: _t('這項工作要用的共用時段（停電、維護窗口）；排進凍結期也在這裡標記') },
    el('option', { value: '', text: _t('不使用共用時段') }),
    ...wins.map(w => el('option', { value: w.id, selected: w.id === item.win,
      text: w.title + _t('（{0}）', `${w.from.slice(5).replace('-', '/')}${w.to !== w.from ? '–' + w.to.slice(5).replace('-', '/') : ''}${w.kind === 'freeze' ? _t('，凍結期') : _t("，可容納 {0}", w.capacity)}`) })));
  if (item.win && !wins.some(w => w.id === item.win)) winSel.append(el('option', { value: item.win, selected: true, text: _t('（已刪除的時段）') }));
  winSel.addEventListener('change', () => emit({ win: winSel.value }));
  const st = opts.started === false ? el('span', { class: 'kb-sched-val', text: started ? fmt(started, true) : '—' }) : el('input', { class: 'input input-sm', type: 'date', value: started.slice(0, 10), title: _t('第一次改成進行中或第一次記工時時自動記錄，也可以修正') });
  if (opts.started !== false) TT.onDateCommit(st, v => { started = v; emit({ started_at: started || null }); });
  const base = el('span', { class: 'kb-sched-base', text: baselineText(item) || _t('還沒有設定基準線') });
  let baseBtns = null, baseRow = null;
  if (opts.sub) {
    // a subtask on its own: set it to its dates now, type the planned dates, or clear it (the card's button sets the whole tree)
    let bs = (item.base_start || '').slice(0, 10), bd = (item.base_due || '').slice(0, 10);
    const dayOf = v => (v || '').slice(0, 10);
    const dateIn = (v, title) => el('input', { class: 'input input-sm kb-base-date', type: 'date', value: v, title, 'aria-label': title });
    const inS = dateIn(bs, _t('原定開始')), inD = dateIn(bd, _t('原定到期'));
    const set = el('button', { class: 'kb-link-btn', type: 'button', html: svg('flag') + `<span>${bs || bd ? _t('重設基準線') : _t('設定基準線')}</span>`,
      title: _t('把這一項目前的開始／到期日存成原定日期，不影響其他項目') });
    const clear = el('button', { class: 'kb-link-btn', type: 'button', html: svg('x') + _t('<span>清除</span>') });
    const show = () => {
      base.textContent = baselineText({ ...item, base_start: bs || null, base_due: bd || null }) || _t('還沒有設定基準線');
      inS.value = bs; inD.value = bd;
      set.querySelector('span').textContent = bs || bd ? _t('重設基準線') : _t('設定基準線');
      clear.hidden = !(bs || bd);
    };
    const save = (ns, nd) => {
      if (ns && nd && ns > nd) { toast(_t('原定開始不能晚於原定到期'), true); show(); return; }
      bs = ns; bd = nd; item.base_start = bs || null; item.base_due = bd || null;
      show(); emit({ base_start: bs || null, base_due: bd || null });
    };
    TT.onDateCommit(inS, v => save(dayOf(v), bd));
    TT.onDateCommit(inD, v => save(bs, dayOf(v)));
    set.addEventListener('click', () => {
      const due = dayOf(item.due_at);
      if (!due) { toast(_t('這一項沒有到期日，請先設定日期，或直接填原定日期'), true); return; }
      if ((bs || bd) && !confirm(_t('用目前的日期取代原本的基準線？'))) return;
      save(item.milestone ? due : (dayOf(item.start_at) || due), due);
    });
    clear.addEventListener('click', () => save('', ''));
    show();
    baseBtns = el('span', { class: 'kb-sched-btns' }, set, clear);
    baseRow = el('div', { class: 'kb-sched-row kb-sched-base-row' },
      el('span', { class: 'kb-sched-label', html: svg('calendar') + _t('基準線') }, TT.helpTip(TIPS.baseline)), base,
      el('span', { class: 'kb-base-dates' }, inS, el('span', { class: 'hint', text: '–' }), inD), baseBtns);
  }
  if (opts.card && editable) {
    const set = el('button', { class: 'kb-link-btn', type: 'button', html: svg('flag') + `<span>${item.base_due || item.base_start ? _t('重設基準線') : _t('設定基準線')}</span>`,
      title: _t('把這張卡片與所有子任務目前的開始／到期日存成原定日期，之後可以看延誤天數') });
    const clear = item.base_due || item.base_start ? el('button', { class: 'kb-link-btn', type: 'button', html: svg('x') + _t('<span>清除</span>') }) : null;
    const run = async clearIt => {
      if (!clearIt && (item.base_due || item.base_start) && !confirm(_t('用目前的日期取代原本的基準線？'))) return;
      try {
        const fresh = await api(`/api/tasks/${opts.card.id}/baseline`, { method: 'POST', body: { clear: !!clearIt } });
        Object.assign(item, { base_start: fresh.base_start, base_due: fresh.base_due });
        base.textContent = baselineText(fresh) || _t('還沒有設定基準線');
        ganttCache.at = 0; load(true).catch(() => {}); opts.onBaseline?.();
        toast(clearIt ? _t('已清除基準線') : _t('已設定基準線（卡片與所有子任務）'));
      } catch (e) { toast(e.message, true); }
    };
    set.addEventListener('click', () => run(false));
    clear?.addEventListener('click', () => run(true));
    baseBtns = el('span', { class: 'kb-sched-btns' }, set, clear);
  }
  box.append(...[
    el('div', { class: 'kb-sched-row' }, ms),
    el('div', { class: 'kb-sched-row' }, el('span', { class: 'kb-sched-label', html: svg('link') + _t('前置任務') }, TT.helpTip(TIPS.deps)), el('div', { class: 'kb-dep-box' }, chips, find, sug)),
    wins.length || item.win ? el('div', { class: 'kb-sched-row' }, el('span', { class: 'kb-sched-label', html: svg('zap') + _t('共用時段') }, TT.helpTip(TIPS.win)), winSel) : null,
    el('div', { class: 'kb-sched-row' }, el('span', { class: 'kb-sched-label', html: svg('play') + _t('實際開始') }, TT.helpTip(TIPS.started)), st,
      baseRow ? null : el('span', { class: 'kb-sched-label', html: svg('calendar') + _t('基準線') }, TT.helpTip(TIPS.baseline)), baseRow ? null : base, baseRow ? null : baseBtns),
    baseRow].filter(Boolean));
  return { el: box, value: () => ({ ...changed }) };
}

/** A predecessor's name; with onDep(d) a button that goes to it (the task window). */
function depTitle(d, onDep) {
  if (!onDep) return el('span', { class: 'kb-dep-title', text: d.title || d.key });
  const b = el('button', { class: 'kb-dep-title is-link', type: 'button', text: d.title || d.key, title: _t('前往「{0}」', d.title || d.key) });
  b.addEventListener('click', () => onDep(d));
  return b;
}

/** The same block for someone who may only look: text, not a row of disabled boxes. opts: { onDep(d) } */
export function scheduleText(item, opts = {}) {
  const wins = settings.board_windows || [];
  const win = item.win ? wins.find(w => w.id === item.win) : null;
  const deps = (item.deps || []).map(d => el('span', { class: 'kb-dep-chip' }, el('span', { class: 'kb-dep-kind', text: d.key.startsWith('t:') ? _t('卡') : _t('子') }),
    depTitle(d, opts.onDep), d.lag ? el('span', { class: 'hint', text: _t('+{0} 天', d.lag) }) : null));
  const label = (icon, text, tip) => el('span', { class: 'kb-sched-label', html: svg(icon) + TT.esc(text) }, TT.helpTip(TIPS[tip]));
  const box = el('div', { class: 'kb-sched is-ro' },
    el('div', { class: 'kb-sched-row' }, label('flag', _t('里程碑'), 'milestone'), el('span', { class: 'kb-sched-val', text: item.milestone ? _t('是（只看到期日）') : _t('否') })),
    el('div', { class: 'kb-sched-row' }, label('link', _t('前置任務'), 'deps'), el('div', { class: 'kb-dep-chips' }, deps.length ? deps : el('span', { class: 'hint', text: _t('沒有前置任務') }))),
    wins.length || item.win ? el('div', { class: 'kb-sched-row' }, label('zap', _t('共用時段'), 'win'),
      el('span', { class: 'kb-sched-val', text: !item.win ? _t('不使用共用時段') : win ? win.title : _t('（已刪除的時段）') })) : null,
    el('div', { class: 'kb-sched-row' }, label('play', _t('實際開始'), 'started'), el('span', { class: 'kb-sched-val', text: item.started_at ? fmt(item.started_at, true) : '—' }),
      label('calendar', _t('基準線'), 'baseline'), el('span', { class: 'kb-sched-base', text: baselineText(item) || _t('還沒有設定基準線') })));
  return { el: box, value: () => ({}) };
}

/** Project card on the board: health from the analysis (behind / ahead of the baseline, next milestone, problems) and my part. */
export function projectBlock(t) {
  const h = projHealth(t.id);
  const mine = (t.subtasks?.mine || []).length;
  const slip = h?.slip;
  const md = v => v ? `${+v.slice(5, 7)}/${+v.slice(8, 10)}` : '';
  return el('div', { class: 'kb-proj' },
    el('div', { class: 'kb-proj-row' },
      el('span', { class: 'kb-proj-badge', text: _t('◇ 專案') }),
      h?.rank ? el('span', { class: 'kb-proj-rank', title: _t('主管排序'), text: `#${h.rank}` }) : null,
      slip != null ? el('span', { class: 'kb-chip ' + (slip > 0 ? 'due-overdue' : 'kb-chip-ok'), text: slip > 0 ? _t("落後 {0} 天", slip) : slip < 0 ? _t("提前 {0} 天", -slip) : _t('準時') }) : null,
      h?.problem_items ? el('span', { class: 'kb-chip due-overdue', title: Object.entries(h.problems).filter(([, n]) => n).map(([k, n]) => `${PROBLEM_ZH[k]} ${n}`).join(SEP), text: _t("問題 {0}", h.problem_items) }) : null),
    h?.next ? el('div', { class: 'kb-proj-next', text: `◆ ${h.next.title} ${md(h.next.due)}` }) : null,
    el('div', { class: 'kb-proj-row' },
      el('span', { class: 'kb-proj-bar' }, el('i', { style: { width: `${h?.pct ?? 0}%` } })), el('span', { class: 'kb-proj-pct', text: `${h?.pct ?? 0}%` })),
    mine ? el('div', { class: 'kb-proj-mine', text: _t("我在這個專案的工作 {0} 項 ›", mine) }) : null);
}
export const PROBLEM_ZH = { overdue: _t('逾期'), blocked: _t('卡住'), conflict: _t('排程衝突'), xdep: _t('跨專案前置'), window: _t('時段衝突'), overload: _t('超載') };
