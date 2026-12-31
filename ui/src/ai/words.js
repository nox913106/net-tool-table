/* The words for the codes in what 賈維斯 and the AI answer (app/aipm.py, app/ai_assist.py). */
import { _t } from '../tt.js';

export const SEVERITY = { high: _t('高'), medium: _t('中'), low: _t('低') };
export const ACTION = { append_note: _t('補充說明'), add_subtask: _t('新增工作'), set_dates: _t('調整日期'), set_status: _t('變更狀態'),
  set_assignee: _t('指派負責人'), set_priority: _t('調整優先度'), set_blocked: _t('標記卡住') };
export const SOURCE = { chat: _t('對話'), manual: _t('手動檢視'), event: _t('變動後'), patrol: _t('每日巡檢') };
export const DONE = { applied: _t('已採用'), dismissed: _t('已略過'), undone: _t('已復原'), resolved: _t('已完成'), answered: _t('已回答') };
export const STATUS = { recurring: _t('週期工作'), overdue: _t('過期未結案'), planning: _t('規劃中'), new: _t('新建'), ongoing: _t('進行中'), pending: _t('待確認'), onhold: _t('暫緩'), complete: _t('完成'), canceled: _t('取消') };

/** "2026-12-20 09:30:00" → "12-20 09:30" */
export const when = at => at.slice(5, 16);
/** An item of a list to choose from, moved in by its level. */
export const indent = (level, text) => '　'.repeat(Math.max(0, level - 1)) + text;
/** A date as the boxes for dates have it: "2026-12-20". */
export const isoDay = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
