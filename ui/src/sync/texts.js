/* What is said about the connection of a standalone copy with its server (app/syncclient.py: status()). */
import { _t, i18n } from '../tt.js';

export const ago = s => {
  if (!s) return _t('尚未同步');
  const d = Math.max(0, Math.round(Date.now() / 1000 - s));
  return d < 10 ? _t('剛剛') : d < 60 ? _t('{0} 秒前', d) : d < 3600 ? _t('{0} 分鐘前', Math.round(d / 60)) : new Date(s * 1000).toLocaleString(i18n.locale, { hour12: false });
};
export const hhmm = t => new Date(t * 1000).toLocaleTimeString(i18n.locale, { hour: '2-digit', minute: '2-digit', hour12: false });
export const size = n => (n == null ? '?' : n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : n >= 1024 ? `${Math.round(n / 1024)} KB` : `${n} B`);
export const percent = (a, b) => (b ? Math.min(100, Math.floor(a * 100 / b)) : 0);

/** How things stand: { cls, text, title } of the button in the bar. */
export function look(s) {
  if (!s.linked) return { cls: 'is-local', text: _t('單機'), title: _t('尚未連線到伺服器：點這裡設定同步') };
  const u = s.update?.state;
  if (u === 'downloading' || u === 'restarting') return { cls: 'is-busy', text: _t('更新中…'), title: _t('正在更新到伺服器的版本') };
  if (u) return { cls: 'is-err', text: _t('需要更新'), title: s.update.error || _t('這份 IPMS 的版本與伺服器不同') };
  if (s.syncing) return { cls: 'is-busy', text: _t('同步中…'), title: _t('正在與伺服器同步') };
  if (s.online === false) return { cls: 'is-off', text: s.pending ? _t('離線 · {0} 筆待同步', s.pending) : _t('離線'), title: (s.error || _t('連不到伺服器')) + _t('\n恢復連線後會自動送出') };
  if (s.error) return { cls: 'is-err', text: _t('同步錯誤'), title: s.error };
  if (s.pending) return { cls: 'is-busy', text: _t('{0} 筆待同步', s.pending), title: _t('稍後自動送出') };
  return { cls: 'is-ok', text: _t('已同步'), title: _t('已與 {0} 同步（{1}）', s.server, ago(s.last_ok)) };
}

/** The attachments that are still to come (app/syncfiles.py: summary()): what is being fetched, how many wait, what failed. */
export function filesText(f) {
  if (!f) return '';
  const parts = [], waiting = f.left - (f.active ? 1 : 0) - f.failed;
  if (f.active) parts.push(_t('下載中：{0}　{1}／{2}', f.active.name || '', size(f.active.done), size(f.active.size)));
  if (waiting > 0) parts.push(_t('{0} 個等待下載', waiting));
  if (f.failed) parts.push(_t('{0} 個下載失敗，{1} 重試（{2}）', f.failed, f.next_retry ? hhmm(f.next_retry) : '—', f.error || ''));
  if (f.bad) parts.push(_t('{0} 個無法使用（見同步紀錄）', f.bad));
  return parts.join(_t('；'));
}

/** The network this computer is on, who says so, and the speed that follows from it. */
export function netText(st) {
  const net = ['lan', 'vpn'].includes(st.net) ? st.net : 'unknown', by = st.net_source === 'server' ? _t('（依伺服器設定的網段）') : '';
  if ((st.files?.rate || 'auto') === 'auto') return { lan: _t('目前：內網，不限速'), vpn: _t('目前：VPN，最高 2 MB/s'), unknown: _t('目前：無法判斷是內網或 VPN，最高 2 MB/s') }[net] + by;
  return { lan: _t('目前：內網'), vpn: _t('目前：VPN'), unknown: _t('目前：無法判斷是內網或 VPN') }[net] + by + _t('；使用上面選的速度');
}

/** A line of the records that asks for nothing (any more). */
export function pastText(r) {
  if (r.kind === 'conflict') return r.status === 'kept-mine' ? _t('衝突已處理：保留我的版本（{0}）', r.field) : _t('衝突已處理：保留對方的版本（{0}）', r.field);
  if (r.kind === 'refused') return _t('伺服器拒絕：{0}{1}', r.note || '', r.field ? _t('（{0}：{1} → 維持 {2}）', r.field, r.mine, r.theirs) : '');
  return r.note || r.kind;
}
