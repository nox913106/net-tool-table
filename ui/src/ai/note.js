/* What somebody is telling 賈維斯: the text and up to six screenshots. Kept until 賈維斯 has it; what is written meanwhile is the next note. */
import { reactive } from 'vue';
import { _t, toast } from '../tt.js';

const MOST = 6;
export const newNote = () => reactive({ text: '', pics: [] });
export const isImage = f => /^image\//.test(f.type);
export const isEmpty = note => !note.text.trim() && !note.pics.length;

export function addPictures(note, files) {
  for (const file of files) {
    if (!isImage(file)) continue;
    if (note.pics.length >= MOST) { toast(_t('一次最多 6 張截圖'), true); break; }
    note.pics.push({ file, preview: URL.createObjectURL(file) });
  }
}
export function dropPictures(note, pics) {
  pics.forEach(p => URL.revokeObjectURL(p.preview));
  note.pics = note.pics.filter(p => !pics.includes(p));
}
/** 賈維斯 has it. `was`: the note as it was sent ({ text, pics }). */
export function told(note, was) {
  if (note.text === was.text) note.text = '';
  dropPictures(note, was.pics);
}
export const asSent = note => ({ text: note.text, pics: [...note.pics] });
