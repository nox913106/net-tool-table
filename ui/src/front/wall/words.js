/* What the progress board calls things, and their colours. */
import { _t, _tc } from '../../tt.js';

export const LABEL = {
  overdue: [_tc('status', '過期未結案'), '#e11d48'], planning: [_tc('status', '規劃中'), '#4f46e5'], new: [_tc('status', '新建'), '#64748b'], ongoing: [_tc('status', '進行中'), '#3b82f6'],
  pending: [_tc('status', '待確認'), '#f59e0b'], onhold: [_tc('status', '暫緩'), '#a855f7'], complete: [_tc('status', '完成'), '#10b981'],
  canceled: [_tc('status', '取消'), '#ef4444'],
};
export const DUE = [['overdue', _t('已過到期日'), '#e11d48'], ['today', _t('今天到期'), '#f59e0b'], ['soon', _t('3 天內'), '#3b82f6'], ['week', _t('7 天內'), '#64748b']];
const NONE = '未設定部門';          // not translated: what the server calls people without a department
export const deptName = d => (d === NONE ? _t('未設定部門') : d);
export const pad = n => String(n).padStart(2, '0');
