/* IPMS — task board: what the card editor and the task window made with Vue (ui/src/editor, ui/src/window) use of these files. They must not import them
   themselves: the build would put a second copy of them, with a state of its own, into its file. What changes while the page is open is read through a getter. */
import { afterPress, canceledAbove, CLOSED, confirmClosing, DOT, alongBelow, choosing, alongSubs, ime, isSummary, knownTags, meInfo, now, openBelow, openSubs, pad, PRIORITIES, REMINDS,
  REPEATS, SEP, STATUS, STATUSES, stName, SUMMARY_HINT, tagColor, tagFilter, tasks, UNIT, WEEK } from './board-core.js';
import { blockedText, dayDiff, fmt, fmtMin, fmtMoment, hm, isoDay, nextDue, parse, remindMoment, repeatText, timing } from './board-dates.js';
import { assignProjects, changed, deleteCard, find, historyText, isProject, load, openTask, otherPms, remember, reread, save } from './board-data.js';
import { attachFiles, EXT_COLOR, extOf, localItem, openFile, pendingFile, pickFiles, sizeText, thumbs, uploadFile, viewImages } from './board-files.js';
import { afterDelete, askBox, askDeleteComment, askDeleteSub, canMoveSub, fieldSaver, leaving, menuButton, movePicker, refocus, tabInside, toCard } from './board-controls.js';
import { askPermission } from './board-alerts.js';
import { baselineText, dayNum, depsOut, ganttRows, scheduleBlock, scheduleText, TIPS } from './board-schedule.js';
import { SUB_NAMES, SUB_STATUSES, subtaskSaver, subValue, timerOff } from './board-subtask.js';
import { exportReport } from './board-export.js';
import { openEditor } from './board-editor.js';
import { openNavigator, openTaskWindow } from './board-window.js';
import { FIELD_NAMES, LOG_REF, logDate, logText, showVal, stText, STYLE_NAMES } from './board-editor-text.js';

let kit = null;
/** Made when it is first asked for: these files import each other in a circle, so not all of them are ready while this one is read. */
export const editorKit = () => (kit ||= {
  CLOSED, DOT, EXT_COLOR, FIELD_NAMES, LOG_REF, PRIORITIES, REMINDS, REPEATS, SEP, STATUS, STATUSES, STYLE_NAMES, SUB_NAMES, SUB_STATUSES, SUMMARY_HINT, TIPS, UNIT, WEEK,
  get tasks() { return tasks; }, get meInfo() { return meInfo; }, get tagFilter() { return tagFilter; },
  // the cards
  assignProjects, changed, deleteCard, exportReport, find, isProject, ganttRows, isSummary, knownTags, load, openEditor, openNavigator, openSubs, openTask, openTaskWindow, otherPms, remember,
  reread, save, tagColor,
  // as people read them
  baselineText, blockedText, dayDiff, dayNum, fmt, fmtMin, fmtMoment, historyText, hm, isoDay, logDate, logText, nextDue, now, pad, parse, remindMoment, repeatText, showVal, stName, statusText: stText, subValue, timing,
  // saving, questions, menus, the keyboard
  afterDelete, afterPress, askBox, askDeleteComment, askDeleteSub, askPermission, canceledAbove, canMoveSub, confirmClosing, alongBelow, choosing, alongSubs, depsOut, fieldSaver, ime, leaving, menuButton, movePicker,
  openBelow, refocus, scheduleBlock, scheduleText, subtaskSaver, tabInside, timerOff, toCard,
  // files
  attachFiles, extOf, localItem, openFile, pendingFile, pickFiles, sizeText, thumbs, uploadFile, viewImages,
});
