/* IPMS — task board: attachments: choosing, uploading, thumbnails and the picture viewer. */

const { api, el, svg, toast } = TT;

// ------------------------------------------------------------ attachments
// Images show as thumbnails (click → viewer); documents as a list (click → open / download).
// The server checks every file's content; these lists only spare a pointless upload.
const IMAGE_MAX = 10 * 1024 * 1024;
const FILE_MAX = 25 * 1024 * 1024;
const IMAGE_TYPES = /^image\/(png|jpeg|gif|webp)$/;
const FILE_EXT = ['pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'md', 'json', 'yaml', 'yml', 'toml', 'txt', 'py', 'rs', 'mmd', 'mermaid'];
const ACCEPT = ['image/png', 'image/jpeg', 'image/gif', 'image/webp', ...FILE_EXT.map(e => '.' + e)].join(',');
const ACCEPT_TEXT = _t('圖片（PNG、JPG、GIF、WebP，10 MB 內）、PDF、Word、Excel、PowerPoint、md、json、yaml、toml、txt、py、rs、mermaid（25 MB 內）');
export const extOf = name => ((name || '').includes('.') ? name.split('.').pop().toLowerCase() : '');
const isImageFile = f => IMAGE_TYPES.test(f.type);
export const sizeText = n => (n == null ? '' : n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(n < 10240 ? 1 : 0)} KB` : `${(n / 1048576).toFixed(1)} MB`);
export const EXT_COLOR = { pdf: '#dc2626', doc: '#2563eb', docx: '#2563eb', xls: '#16a34a', xlsx: '#16a34a', ppt: '#ea580c', pptx: '#ea580c' };

/** Accepted files out of a paste / drop / file-picker (others are skipped, with a message). */
export function attachFiles(list) {
  const files = [...(list || [])].filter(f => f && f.kind !== 'string').map(f => (f.getAsFile ? f.getAsFile() : f)).filter(Boolean);
  const ok = files.filter(f => (isImageFile(f) ? f.size <= IMAGE_MAX : FILE_EXT.includes(extOf(f.name)) && f.size <= FILE_MAX));
  if (files.length > ok.length) toast(_t("略過 {0} 個檔案。可以加入：{1}", files.length - ok.length, ACCEPT_TEXT), true);
  return ok;
}

export function pickFiles(onFiles) {
  const input = el('input', { type: 'file', accept: ACCEPT, multiple: '' });
  input.addEventListener('change', () => { const f = attachFiles(input.files); if (f.length) onFiles(f); });
  input.click();
}

/** commentId: with target 'comment', added to that comment or subtask at once */
export async function uploadFile(taskId, file, target = 'card', commentId = null) {
  const form = new FormData();
  form.append('file', file, file.name || 'image.png');
  form.append('target', target);
  if (commentId) form.append('comment_id', String(commentId));
  return api(`/api/tasks/${taskId}/images`, { method: 'POST', form });
}

/** A local file waiting to upload, shaped like a server attachment. */
export const localItem = f => ({ name: f.name, kind: isImageFile(f) ? 'image' : 'file', size: f.size, preview: isImageFile(f) ? URL.createObjectURL(f) : null, file: f });

/** A standalone copy: an attachment whose file is still coming from the server (item.missing) — say so, offer
 *  「立即下載」 and open it once it is here (sync.js). */
export function pendingFile(item, open) {
  if (window.TTSync && TTSync.pendingFile) TTSync.pendingFile(item, open);
  else toast(_t('附件還在從伺服器下載，請稍後再開'), true);
}
// false when the browser blocked the new tab (no click behind it): the waiting dialog then offers 「開啟」
export const openFile = f => () => { const w = window.open(f.url, '_blank'); if (!w) return false; try { w.opener = null; } catch { /* other origin */ } return true; };

/** Thumbnails for images + rows for documents. onRemove(item) adds a × button. */
export function thumbs(list, { onRemove, size = 'md' } = {}) {
  const images = list.filter(x => x.kind !== 'file');
  const files = list.filter(x => x.kind === 'file');
  const ready = images.filter(x => !x.missing);
  const removeBtn = item => {
    const x = el('button', { type: 'button', class: 'kb-thumb-x', 'aria-label': _t('移除附件'), title: _t('移除'), html: svg('x') });
    x.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); onRemove(item); });
    return x;
  };
  const grid = images.length ? el('div', { class: `kb-thumbs size-${size}` }, images.map(im => {
    if (im.missing) {
      const wait = el('button', { type: 'button', class: 'kb-thumb-wait', 'aria-label': _t('{0}：尚未下載', im.name || _t('圖片')), html: svg('download') });
      const t = el('div', { class: 'kb-thumb is-missing', title: _t('{0}：尚未下載', im.name || '') }, wait);
      wait.addEventListener('click', e => { e.stopPropagation(); pendingFile(im, () => viewImages([{ ...im, missing: false }], 0)); });
      if (onRemove) t.append(removeBtn(im));
      return t;
    }
    const pic = el('img', { src: im.url || im.preview, alt: im.name || _t('圖片'), loading: 'lazy', draggable: 'false' });
    const t = el('div', { class: 'kb-thumb' + (im.uploading ? ' is-uploading' : ''), title: im.name || '' }, pic);
    pic.addEventListener('click', e => { e.stopPropagation(); viewImages(ready, ready.indexOf(im)); });
    if (onRemove && !im.uploading) t.append(removeBtn(im));
    return t;
  })) : null;
  const rows = files.length ? el('div', { class: 'kb-files' }, files.map(f => {
    const ext = extOf(f.name);
    const badge = el('span', { class: 'kb-file-ext', style: { '--ext': EXT_COLOR[ext] || 'var(--text-3)' }, text: (ext || 'file').slice(0, 4).toUpperCase() });
    const body = el('span', { class: 'kb-file-text' }, el('span', { class: 'kb-file-name', text: f.name || _t('檔案') }),
      el('small', { text: f.uploading ? _t('上傳中…') : f.missing ? _t('{0} · 尚未下載', sizeText(f.size)) : sizeText(f.size) }));
    const open = f.missing
      ? el('button', { type: 'button', class: 'kb-file-open', title: _t('{0}：尚未下載', f.name || '') }, badge, body)
      : f.url
      ? el('a', { class: 'kb-file-open', href: f.url, target: '_blank', rel: 'noopener', title: _t("開啟 {0}", f.name || '') }, badge, body)
      : el('span', { class: 'kb-file-open' }, badge, body);
    if (f.missing) open.addEventListener('click', e => { e.stopPropagation(); pendingFile(f, openFile(f)); });
    const row = el('div', { class: 'kb-file' + (f.url ? ' has-link' : '') + (f.uploading ? ' is-uploading' : '') + (f.missing ? ' is-missing' : '') }, open);
    if (f.url && !f.missing) {
      const dl = el('a', { class: 'kb-file-dl', href: f.url + '?download=1', download: f.name || '', title: _t('下載'), 'aria-label': _t('下載'), html: svg('download') });
      dl.addEventListener('click', e => e.stopPropagation());
      row.append(dl);
    }
    row.addEventListener('click', e => e.stopPropagation());
    if (onRemove && !f.uploading) row.append(removeBtn(f));
    return row;
  })) : null;
  return el('div', { class: 'kb-attach' }, grid, rows);
}

/** Full-size viewer (←/→ between images, Esc closes; does not close the card editor). */
export function viewImages(list, start = 0) {
  let i = start;
  const pic = el('img', { class: 'kb-viewer-img', alt: '' });
  const count = el('span', { class: 'kb-viewer-count' });
  const open = el('a', { class: 'btn btn-sm', target: '_blank', rel: 'noopener', html: svg('external') + _t('原圖') });
  const prev = el('button', { class: 'icon-btn kb-viewer-nav prev', type: 'button', 'aria-label': _t('上一張'), html: '‹' });
  const next = el('button', { class: 'icon-btn kb-viewer-nav next', type: 'button', 'aria-label': _t('下一張'), html: '›' });
  const closeBtn = el('button', { class: 'icon-btn', type: 'button', 'aria-label': _t('關閉視窗'), html: svg('x') });
  const box = el('div', { class: 'kb-viewer', role: 'dialog', 'aria-modal': 'true', 'aria-label': _t('圖片') },
    el('div', { class: 'kb-viewer-bar' }, count, el('span', { class: 'spacer' }), open, closeBtn),
    list.length > 1 ? prev : null, pic, list.length > 1 ? next : null);
  const show = () => {
    const im = list[i];
    pic.src = im.url || im.preview;
    pic.alt = im.name || _t('圖片');
    open.href = im.url || im.preview;
    count.textContent = (im.name ? im.name + _t('　') : '') + (list.length > 1 ? `${i + 1} / ${list.length}` : '');
  };
  const go = d => { i = (i + d + list.length) % list.length; show(); };
  const close = () => { box.remove(); window.removeEventListener('keydown', onKey, true); };
  const onKey = e => {
    if (e.key === 'Escape') close();
    else if (e.key === 'ArrowLeft') go(-1);
    else if (e.key === 'ArrowRight') go(1);
    else return;
    e.preventDefault(); e.stopImmediatePropagation();
  };
  prev.addEventListener('click', e => { e.stopPropagation(); go(-1); });
  next.addEventListener('click', e => { e.stopPropagation(); go(1); });
  closeBtn.addEventListener('click', close);
  box.addEventListener('click', e => { if (e.target === box || e.target === pic) close(); });
  window.addEventListener('keydown', onKey, true);
  show();
  document.body.append(box);
}
