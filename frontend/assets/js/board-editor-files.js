/* IPMS — task board, card editor: the 檔案 and 活動 tabs. */
import { now, tasks } from './board-core.js';
import { fmt, hm, isoDay } from './board-dates.js';
import { changed, openTask } from './board-data.js';
import { LOG_REF, logDate, logText } from './board-editor-text.js';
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
  const { tabBtns } = dlg;

  // ================================================================ 活動紀錄: who changed what and when, newest first, by day
  const logPane = el('div', { class: 'kb-ed-log' });
  dlg.log = { items: [], more: false, created: null, since: null, loaded: false, busy: false, err: null, seq: 0 };
  /** an entry's text; the other card of a 轉成卡片 entry as #id, a link that opens it when the viewer can see it */
  function logLine(x) {
    const text = logText(x, dlg.threads?.code);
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
    if (dlg.log.busy) { dlg.log[older ? 'further' : 'again'] = true; return; }   // one at a time: what is asked for meanwhile runs after it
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
        else if (dlg.log.further) { dlg.log.further = false; if (dlg.log.more) loadLog(true); }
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
