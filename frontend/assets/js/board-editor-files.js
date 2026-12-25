/* IPMS — task board, card editor: the 檔案 and 活動 tabs. */
import { meInfo, now, PRIORITIES, REMINDS, settings, STATUS, tasks } from './board-core.js';
import { fmt, fmtMin, hm, isoDay, repeatText } from './board-dates.js';
import { changed, openTask } from './board-data.js';
import { EXT_COLOR, extOf, localItem, openFile, pendingFile, pickFiles, sizeText, uploadFile, viewImages } from './board-files.js';

const { api, el, svg, toast } = TT;

/** The 檔案 tab: the card's attachments. */
export function editorFiles(dlg) {
  const { canEdit, part, paintTabs } = dlg;

  // ================================================================ 附件
  dlg.cardImages = [...(dlg.t.images || []), ...(dlg.t.files || [])].map(x => ({ ...x }));
  const filesPane = el('div', { class: 'kb-ed-files' });
  const syncCache = () => {
    const cached = dlg.task && tasks.find(x => x.id === dlg.task.id);
    const saved = dlg.cardImages.filter(x => x.id && !x.uploading).map(({ id, name, url, kind, size }) => ({ id, name, url, kind, size }));
    dlg.t.images = saved.filter(x => x.kind !== 'file'); dlg.t.files = saved.filter(x => x.kind === 'file');
    if (!cached) return;
    cached.images = dlg.t.images; cached.files = dlg.t.files;
    changed();
  };
  function paintFiles() {
    const add = canEdit() ? el('button', { class: 'btn btn-sm', type: 'button', html: svg('paperclip') + TT.esc(_t('選擇檔案')) }) : null;
    add?.addEventListener('click', () => pickFiles(addCardImages));
    const drop = canEdit() ? el('div', { class: 'kb-ed-drop' }, el('div', {}, el('span', { text: _t('把檔案拖到這裡，或 ') }), add),
      el('div', { class: 'kb-ed-hint', text: _t('圖片、PDF、Office、md／json／yaml／toml／txt／py／rs／mermaid；也可以 Ctrl+V 貼上') + (dlg.task ? _t('，加入後立即儲存') : _t('，按「建立」時一起上傳')) })) : null;
    const images = dlg.cardImages.filter(x => x.kind !== 'file' && !x.missing);
    const list = dlg.cardImages.map(f => {
      const isImg = f.kind !== 'file', ext = extOf(f.name || '');
      const badge = isImg && !f.missing && (f.url || f.preview)
        ? el('img', { class: 'kb-ed-file-pic', src: f.url || f.preview, alt: '', loading: 'lazy' })
        : el('span', { class: 'kb-file-ext', style: { '--ext': EXT_COLOR[ext] || 'var(--text-3)' }, text: (ext || 'file').slice(0, 4).toUpperCase() });
      const name = f.missing ? el('button', { class: 'kb-ed-file-name', type: 'button', text: f.name || _t('檔案'), title: _t('{0}：尚未下載', f.name || '') })
        : isImg ? el('button', { class: 'kb-ed-file-name', type: 'button', text: f.name || _t('圖片'), title: _t('檢視') })
        : f.url ? el('a', { class: 'kb-ed-file-name', href: f.url, target: '_blank', rel: 'noopener', text: f.name || _t('檔案'), title: _t("開啟 {0}", f.name || '') })
        : el('span', { class: 'kb-ed-file-name', text: f.name || _t('檔案') });
      if (f.missing) name.addEventListener('click', () => pendingFile(f, isImg ? () => viewImages([{ ...f, missing: false }], 0) : openFile(f)));
      else if (isImg) name.addEventListener('click', () => viewImages(images, images.indexOf(f)));
      const dl = f.url && !f.missing ? el('a', { class: 'kb-file-dl', href: f.url + '?download=1', download: f.name || '', title: _t('下載'), 'aria-label': _t('下載'), html: svg('download') }) : null;
      const x = canEdit() && !f.uploading ? el('button', { class: 'kb-ed-file-x', type: 'button', 'aria-label': _t('移除附件'), title: _t('移除'), html: svg('x') }) : null;
      x?.addEventListener('click', () => removeCardImage(f));
      return el('div', { class: 'kb-ed-file' + (f.uploading ? ' is-uploading' : '') }, el('span', { class: 'kb-ed-file-kind' }, badge),
        name, el('span', { class: 'kb-ed-file-size' + (f.missing ? ' is-missing' : ''), text: f.uploading ? _t('上傳中…') : f.missing ? _t('{0} · 尚未下載', sizeText(f.size)) : sizeText(f.size) }), dl, x);
    });
    filesPane.replaceChildren(...[drop, list.length ? el('div', { class: 'kb-ed-file-list' }, list) : el('p', { class: 'kb-ed-muted', text: _t('沒有附件') })].filter(Boolean));
    paintTabs();
  }
  async function addCardImages(files) {
    if (!canEdit()) return;
    for (const f of files) {
      const item = { ...localItem(f), uploading: !!dlg.task };
      dlg.cardImages.push(item);
      paintFiles();
      if (!dlg.task) continue;
      try { Object.assign(item, await uploadFile(dlg.task.id, f), { uploading: false, file: null }); syncCache(); }
      catch (e) { toast(e.message, true); dlg.cardImages = dlg.cardImages.filter(x => x !== item); }
      paintFiles();
    }
  }
  async function removeCardImage(im) {
    if (dlg.task && im.id) {
      if (!confirm(_t("移除「{0}」？", im.name || _t('這個附件')))) return;
      try { await api(`/api/tasks/${dlg.task.id}/images/${im.id}`, { method: 'DELETE' }); }
      catch (e) { toast(e.message, true); return; }
    }
    dlg.cardImages = dlg.cardImages.filter(x => x !== im);
    if (im.preview) URL.revokeObjectURL(im.preview);
    paintFiles();
    syncCache();
  }
  part(() => [!!dlg.task, canEdit(), (dlg.t.images || []).map(x => x.id), (dlg.t.files || []).map(x => x.id)], () => {
    if (dlg.task && !dlg.cardImages.some(x => x.uploading || x.file)) dlg.cardImages = [...(dlg.t.images || []), ...(dlg.t.files || [])].map(x => ({ ...x }));
    paintFiles();
  }, () => dlg.cardImages.some(x => x.uploading));
  Object.assign(dlg, { filesPane, addCardImages });
}

/** The 活動 tab: what was changed, by whom. */
export function editorLog(dlg) {
  const { NAMES, STYLE_NAMES, tabBtns } = dlg;

  // ================================================================ 活動紀錄: who changed what and when, newest first, by day
  const logPane = el('div', { class: 'kb-ed-log' });
  dlg.log = { items: [], more: false, created: null, since: null, loaded: false, busy: false, err: null, seq: 0 };
  const LOG_NAMES = { ...NAMES, assignee: _t('負責人'), estimate_minutes: _t('預估時間'), baseline: _t('基準線'), blocked: _t('卡住') };
  const logDate = v => { const d = new Date(String(v || '').replace(' ', 'T').replace(/Z?$/, 'Z')); return isNaN(d) ? null : d; };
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
  const LOG_REF = '\u0001';                 // where a 轉成卡片 entry's link to the other card goes
  /** one entry as a sentence: 王小明 把「到期」從 12/10 改成 12/20 */
  function logText(x) {
    const who = x.auto === 1 ? _t('系統 依子任務') : x.auto ? _t('系統') : x.actor ? TT.nameOf(x.actor) : meInfo.people ? _t('（已移除的帳號）') : _t('你');
    const code = x.sub?.id ? dlg.threads?.code?.(x.sub.id) : '';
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
  /** an entry's text; the other card of a 轉成卡片 entry as #id, a link that opens it when the viewer can see it */
  function logLine(x) {
    const text = logText(x);
    if (x.kind !== 'conv' || !x.card || !text.includes(LOG_REF)) return text.replaceAll(LOG_REF, '');
    const [a, b] = text.split(LOG_REF);
    const ref = x.card.title != null
      ? el('button', { class: 'kb-log-link', type: 'button', text: `#${x.card.id}`, title: _t('開啟卡片：{0}', x.card.title) })
      : el('span', { class: 'kb-log-ref', text: `#${x.card.id}`, title: _t('你看不到這張卡片') });
    if (x.card.title != null) ref.addEventListener('click', () => dlg.requestClose(() => openTask(x.card.id)));
    return [a, ref, b];
  }
  /** the newest page, or the next older one (more); a refresh keeps the older pages already shown */
  async function loadLog(older = false) {
    if (!dlg.task) return;
    if (dlg.log.busy) { if (!older) dlg.log.again = true; return; }   // one at a time: a refresh asked meanwhile runs after it
    const id = dlg.task.id, my = ++dlg.log.seq, last = older ? dlg.log.items[dlg.log.items.length - 1] : null;
    dlg.log.busy = true;
    paintLog();
    try {
      const r = await api(`/api/tasks/${id}/activity?limit=50${last ? `&before=${last.id}` : ''}`);
      if (my !== dlg.log.seq || dlg.task?.id !== id) return;
      const seen = new Set(dlg.log.items.map(x => x.id));
      if (older) { dlg.log.items.push(...r.items.filter(x => !seen.has(x.id))); dlg.log.more = r.more; }
      else if (dlg.log.loaded && r.more && r.items.some(x => seen.has(x.id))) {
        // the newest page again: it replaces the part it covers (in the server's order), older pages shown stay
        const got = new Set(r.items.map(x => x.id)), edge = r.items[r.items.length - 1].at;
        dlg.log.items = [...r.items, ...dlg.log.items.filter(x => !got.has(x.id) && x.at <= edge)];
      } else { dlg.log.items = r.items; dlg.log.more = r.more; }
      dlg.log.created = r.created; dlg.log.since = r.since; dlg.log.loaded = true; dlg.log.err = null;
    } catch (e) {
      if (my === dlg.log.seq) dlg.log.err = e.message;
    } finally {
      if (my === dlg.log.seq) {
        dlg.log.busy = false;
        paintLog();
        if (dlg.log.again) { dlg.log.again = false; loadLog(); }
      }
    }
  }
  function paintLog() {
    if (!dlg.task) { logPane.replaceChildren(el('p', { class: 'kb-ed-muted', text: _t('建立卡片後才有活動紀錄') })); return; }
    if (!dlg.log.loaded) {
      const retry = dlg.log.err ? el('button', { class: 'btn btn-sm', type: 'button', text: _t('重試') }) : null;
      retry?.addEventListener('click', () => loadLog());
      logPane.replaceChildren(el('p', { class: 'kb-ed-muted', text: dlg.log.err ? _t('活動紀錄載入失敗：{0}', dlg.log.err) : _t('載入中…') }), ...(retry ? [retry] : []));
      return;
    }
    const rows = dlg.log.items.map(x => ({ at: x.at, text: logLine(x), auto: !!x.auto }));
    if (!dlg.log.more && dlg.log.created?.at) {         // the start of the card (and, for an older card, where the log begins)
      const made = String(dlg.log.created.at).replace('T', ' ');
      if (dlg.log.since && made < String(dlg.log.since).replace('T', ' ')) rows.push({ note: _t('紀錄從 v26.5.0 開始') });
      rows.push({ at: made, text: dlg.log.created.actor ? _t('{0} 建立卡片', TT.nameOf(dlg.log.created.actor)) : _t('卡片建立'), made: true });
    }
    const list = el('div', { class: 'kb-log', role: 'list' });
    const today = now(), yest = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
    let day = null;
    for (const r of rows) {
      if (r.note) { list.append(el('p', { class: 'kb-log-note', role: 'listitem', text: r.note })); continue; }
      const d = logDate(r.at);
      const k = d ? isoDay(d) : '';
      if (k !== day) {
        day = k;
        list.append(el('h3', { class: 'kb-log-day', text: !d ? '' : k === isoDay(today) ? _t('今天') : k === isoDay(yest) ? _t('昨天') : fmt(k, true) }));
      }
      list.append(el('div', { class: 'kb-log-row' + (r.auto ? ' is-auto' : '') + (r.made ? ' is-made' : ''), role: 'listitem' },
        el('span', { class: 'kb-log-at', text: d ? hm(d) : '', title: d ? `${isoDay(d)} ${hm(d)}` : '' }),
        typeof r.text === 'string' ? el('span', { class: 'kb-log-text', text: r.text }) : el('span', { class: 'kb-log-text' }, ...r.text)));
    }
    const kids = [list];
    if (dlg.log.more) {
      const more = el('button', { class: 'btn btn-sm kb-log-more', type: 'button', 'aria-disabled': String(dlg.log.busy), text: dlg.log.busy ? _t('載入中…') : _t('載入更早的') });
      more.addEventListener('click', () => loadLog(true));
      kids.push(more);
    }
    if (dlg.log.err) kids.push(el('p', { class: 'kb-ed-muted', text: _t('活動紀錄載入失敗：{0}', dlg.log.err) }));
    const refocus = document.activeElement?.classList.contains('kb-log-more') && logPane.contains(document.activeElement);
    logPane.replaceChildren(...kids);
    if (refocus) (logPane.querySelector('.kb-log-more') || tabBtns.log).focus({ preventScroll: true });   // keyboard: stay on it
  }
  Object.assign(dlg, { logPane, loadLog, paintLog });
}
