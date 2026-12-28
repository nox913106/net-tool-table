/* IPMS — task board, card editor: field names and values, and the entries of 活動紀錄, as people read them. */
import { meInfo, PRIORITIES, REMINDS, SEP, settings, STATUS, tasks } from './board-core.js';
import { fmt, fmtMin, repeatText } from './board-dates.js';

export const FIELD_NAMES = { title: _t('標題'), description: _t('說明'), status: _t('狀態'), priority: _t('優先'), assignees: _t('負責人'), start_at: _t('開始'),
  due_at: _t('到期'), tags: _t('標籤'), remind: _t('提醒'), repeat: _t('重複'), repeat_every: _t('重複'), kind: _t('類型'), project_id: _t('歸屬專案'),
  outline_style: _t('階層前綴'), milestone: _t('里程碑'), deps: _t('前置任務'), win: _t('共用時段'), started_at: _t('實際開始') };
export const STYLE_NAMES = { alpha: _t('英數階層'), num: _t('數字大綱'), zh: _t('中文公文'), pts: _t('階段／工作'), none: _t('不加前綴') };
export const stText = s => (TT_LANG === 'en' ? s.label : `${s.label} ${s.zh}`);
/** the value v of field k of the card t, as people read it */
export const showVal = (k, v, t) => {
  if (v == null || v === '' || (Array.isArray(v) && !v.length)) return _t('（空白）');
  if (k === 'start_at' || k === 'due_at' || k === 'started_at') return fmt(v);
  if (k === 'status') return stText(STATUS[v] || STATUS.new);
  if (k === 'priority') return (PRIORITIES.find(p => p[0] === v) || [, v])[1];
  if (k === 'assignees') return v.map(p => (typeof p === 'string' ? p : TT.nameOf(p))).join(SEP);
  if (k === 'tags') return v.map(x => '#' + x).join(' ');
  if (k === 'remind') return (REMINDS.find(r => r[0] === String(v)) || [, v])[1];
  if (k === 'repeat') return repeatText(v, t.repeat_every, t.due_at);
  if (k === 'kind') return v === 'project' ? _t('專案') : _t('一般（維運）');
  if (k === 'project_id') return tasks.find(x => x.id === v)?.title || `#${v}`;
  if (k === 'outline_style') return STYLE_NAMES[v] || v;
  if (k === 'milestone') return v ? _t('是') : _t('否');
  if (k === 'deps') return _t('{0} 個前置任務', v.length);
  if (k === 'description' || k === 'title') return String(v).replace(/\s+/g, ' ').slice(0, 40);
  return String(v).slice(0, 60);
};

// ----------------------------------------------------------------- 活動紀錄
const LOG_NAMES = { ...FIELD_NAMES, assignee: _t('負責人'), estimate_minutes: _t('預估時間'), baseline: _t('基準線'), blocked: _t('卡住') };
export const logDate = v => { const d = new Date(String(v || '').replace(' ', 'T').replace(/Z?$/, 'Z')); return isNaN(d) ? null : d; };
/** a field's value as people read it (statuses, dates, choices); null / empty → （空白） */
function logVal(f, v) {
  if (f === 'repeat' && !v) return _t('不重複');
  if (f === 'remind' && (v == null || v === '')) return _t('不提醒');
  if (v == null || v === '') return _t('（空白）');
  if (f === 'status') { const s = STATUS[v]; return s ? (TT_LANG === 'en' ? s.label : s.zh) : v; }
  if (f === 'priority') return (PRIORITIES.find(p => p[0] === v) || [, v])[1];
  if (f === 'start_at' || f === 'due_at' || f === 'started_at') return fmt(v) || v;
  if (f === 'remind') return (REMINDS.find(r => r[0] === String(v)) || [, v])[1];
  if (f === 'repeat') { const [rule, every] = String(v).split('|'); return repeatText(rule, Number(every) || 1); }
  if (f === 'kind') return v === 'project' ? _t('專案') : _t('一般（維運）');
  if (f === 'outline_style') return STYLE_NAMES[v] || v;
  if (f === 'estimate_minutes') return fmtMin(Number(v));
  if (f === 'win') return (settings.board_windows || []).find(w => w.id === v)?.title || _t('（已刪除的時段）');
  if (f === 'baseline') { const [a, b] = String(v).split('|'); return `${fmt(a) || '—'} → ${fmt(b) || '—'}`; }
  return String(v).replace(/\s+/g, ' ').slice(0, 80);
}
const listOf = v => { try { const x = JSON.parse(v || '[]'); return Array.isArray(x) ? x : []; } catch { return []; } };
export const LOG_REF = '\u0001';                 // where a 轉成卡片 entry's link to the other card goes
/** one entry as a sentence: 王小明 把「到期」從 12/10 改成 12/20. codeOf(id): the number of a subtask, once those are read */
export function logText(x, codeOf) {
  const who = x.auto === 1 ? _t('系統 依子任務') : x.auto ? _t('系統') : x.actor ? TT.nameOf(x.actor) : meInfo.people ? _t('（已移除的帳號）') : _t('你');
  const code = x.sub?.id ? codeOf?.(x.sub.id) : '';
  const sub = x.sub ? `${code ? code + ' ' : ''}${x.sub.title || ''}`.trim() : '';
  const f = x.field, name = LOG_NAMES[f] || f, o = x.old, n = x.new;
  const change = () => {                   // 把「到期」從 A 改成 B / 設為 B / 清除了（原本是 A）
    if (o == null || o === '') return sub ? _t('{0} 把子任務「{1}」的「{2}」設為 {3}', who, sub, name, logVal(f, n)) : _t('{0} 把「{1}」設為 {2}', who, name, logVal(f, n));
    if (n == null || n === '') return sub ? _t('{0} 清除了子任務「{1}」的「{2}」（原本是 {3}）', who, sub, name, logVal(f, o)) : _t('{0} 清除了「{1}」（原本是 {2}）', who, name, logVal(f, o));
    return sub ? _t('{0} 把子任務「{1}」的「{2}」從 {3} 改成 {4}', who, sub, name, logVal(f, o), logVal(f, n)) : _t('{0} 把「{1}」從 {2} 改成 {3}', who, name, logVal(f, o), logVal(f, n));
  };
  if (x.kind === 't' || x.kind === 's') {
    if (x.kind === 's') {
      if (f === '+') return o ? _t('{0} 在「{1}」下新增子任務「{2}」', who, o, sub) : _t('{0} 新增子任務「{1}」', who, sub);
      if (f === '-') return _t('{0} 刪除子任務「{1}」', who, sub);
      if (f === 'is_task') return Number(n) ? _t('{0} 把留言轉成子任務「{1}」', who, sub) : _t('{0} 把子任務「{1}」改回一般留言', who, sub);
      if (f === 'task_parent_id') return _t('{0} 把子任務「{1}」從 {2} 移到 {3}', who, sub, o || _t('最上層'), n || _t('最上層'));
      if (f === 'title') return _t('{0} 把子任務標題從「{1}」改成「{2}」', who, o || '', n || '');
      if (f === 'body') return _t('{0} 修改了子任務「{1}」的說明', who, sub);
      if (f === 'milestone') return Number(n) ? _t('{0} 把子任務「{1}」設為里程碑', who, sub) : _t('{0} 取消子任務「{1}」的里程碑', who, sub);
    } else {
      if (f === 'title') return _t('{0} 把標題從「{1}」改成「{2}」', who, o || '', n || '');
      if (f === 'description') return _t('{0} 修改了說明', who);
      if (f === 'milestone') return Number(n) ? _t('{0} 設為里程碑', who) : _t('{0} 取消里程碑', who);
      if (f === 'blocked') return n == null ? _t('{0} 解除卡住', who) : o == null ? _t('{0} 標記卡住：{1}', who, n) : _t('{0} 修改卡住原因：{1}', who, n);
      if (f === 'baseline') return n == null ? _t('{0} 清除基準線', who) : _t('{0} 設定基準線（{1}）', who, logVal(f, n));
      if (f === 'tags') {
        const a = listOf(o), b = listOf(n), add = b.filter(x => !a.includes(x)).map(x => '#' + x).join(' '), del = a.filter(x => !b.includes(x)).map(x => '#' + x).join(' ');
        return add && del ? _t('{0} 加上標籤 {1}，移除 {2}', who, add, del) : add ? _t('{0} 加上標籤 {1}', who, add) : _t('{0} 移除標籤 {1}', who, del);
      }
      if (f === 'project_id') return change();
    }
    if (f === 'deps') return sub ? _t('{0} 修改了子任務「{1}」的前置任務（{2} → {3} 個）', who, sub, listOf(o).length, listOf(n).length)
      : _t('{0} 修改了前置任務（{1} → {2} 個）', who, listOf(o).length, listOf(n).length);
    if (f in LOG_NAMES) return change();
    return _t('{0} 修改了「{1}」', who, name);
  }
  if (x.kind === 'c') {
    if (f === '-') return sub ? _t('{0} 刪除子任務「{1}」的一則留言', who, sub) : _t('{0} 刪除一則留言', who);
    if (f === 'reply') return _t('{0} 回覆留言', who);
    return sub ? _t('{0} 在子任務「{1}」留言', who, sub) : _t('{0} 留言', who);
  }
  if (x.kind === 'm') {
    if (f === 'done') return n ? _t('{0} 把 {1} 的部分標為完成', who, n) : _t('{0} 把 {1} 的部分改回未完成', who, o);
    if (f === 'pm') return n ? _t('{0} 把 {1} 設為專案的 PM', who, n) : _t('{0} 取消 {1} 的 PM', who, o);
    if (f === 'member') return n ? _t('{0} 把 {1} 加入專案成員', who, n) : _t('{0} 把 {1} 移出專案成員', who, o);
    return n ? _t('{0} 加入負責人 {1}', who, n) : _t('{0} 移除負責人 {1}', who, o);
  }
  if (x.kind === 'time') {
    const s2 = sub || _t('（已刪除的子任務）');
    if (f === '-') return _t('{0} 刪除子任務「{1}」的一筆工時（{2}）', who, s2, fmtMin(Number(o)));
    if (f === 'minutes') return _t('{0} 把子任務「{1}」的一筆工時從 {2} 改成 {3}', who, s2, fmtMin(Number(o)), fmtMin(Number(n)));
    return o === 'timer' ? _t('{0} 停止計時，在子任務「{1}」記錄工時 {2}', who, s2, fmtMin(Number(n))) : _t('{0} 在子任務「{1}」記錄工時 {2}', who, s2, fmtMin(Number(n)));
  }
  if (x.kind === 'file') {
    if (f === '-') return sub ? _t('{0} 移除子任務「{1}」的附件「{2}」', who, sub, o || '') : _t('{0} 移除附件「{1}」', who, o || '');
    return sub ? _t('{0} 在子任務「{1}」加入附件「{2}」', who, sub, n || '') : _t('{0} 加入附件「{1}」', who, n || '');
  }
  if (x.kind === 'conv') {                 // 轉成卡片: the other card as a link (LOG_REF marks where it goes)
    const was = x.sub?.path?.length ? TT.wbs.label(x.sub.style, x.sub.path) : '';   // its number on the card it left
    const item = `${was ? was + ' ' : ''}${x.sub?.title || ''}`.trim();
    if (f === 'out') return x.card ? _t('{0} 把子任務「{1}」轉成卡片 {2}', who, item, LOG_REF) : _t('{0} 把子任務「{1}」轉成卡片（那張卡片已刪除）', who, item);
    return x.card ? _t('由 {0} 的子任務「{1}」轉成', LOG_REF, item) : _t('由已刪除卡片的子任務「{0}」轉成', item);
  }
  return _t('{0} 修改了「{1}」', who, name || x.kind);
}
