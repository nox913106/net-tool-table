/* The page that is open reads its data again as soon as it has changed on the server, whoever changed it: another administrator, another
   window, a scheduled job. useLive('users', load) in the setup of a component; the topics are those of app/live.py ('users', 'org', 'audit' …,
   an internal setting by its key: '_sys_backup'). `read` must keep what is typed and not saved yet: see follow() in draft.js. */
import { onBeforeUnmount } from 'vue';
import { api } from '../tt.js';

const watching = new Set();                       // { topics, read }
const news = new Set();                           // what has changed and was not read again yet
let first = 0, timer = 0, dragging = false, wake = null;

function tell() {
  clearTimeout(timer);
  timer = first = 0;
  if (dragging) return;                           // what is dragged must stay in the page until it is dropped
  const now = new Set(news);
  news.clear();
  for (const w of [...watching]) if (now.has('db') || w.topics.some(t => now.has(t))) w.read();         // db: another database is in its place, after a restore
}
/** Several changes one after the other are read once, but not later than two seconds after the first of them. */
function note(topics) {
  if (!topics.length) return;
  topics.forEach(t => news.add(t));
  first ||= Date.now();
  clearTimeout(timer);
  timer = setTimeout(tell, Math.min(300, Math.max(0, first + 2000 - Date.now())));
}
// While something is dragged the mouse does not report moving: when it does, that drag is over, or was called off as it began.
document.addEventListener('dragstart', () => { dragging = true; }, true);
for (const end of ['dragend', 'drop', 'mousemove']) document.addEventListener(end, () => { if (!dragging) return; dragging = false; if (news.size && !timer) setTimeout(tell); }, true);

// Nobody has touched the page for a minute: what it reads by itself is no use of it, and the server signs it out after 閒置登出 as ever.
let touched = Date.now();
for (const by of ['pointerdown', 'pointermove', 'keydown', 'wheel']) document.addEventListener(by, () => { touched = Date.now(); }, { capture: true, passive: true });
api.unattended = () => Date.now() - touched > 60000;

const sleep = ms => new Promise(r => { setTimeout(r, ms); });
async function watch() {
  let seen = null, fails = 0;
  for (;;) {
    if (seen && document.hidden) await new Promise(r => { document.addEventListener('visibilitychange', r, { once: true }); });
    if (seen && !watching.size) await new Promise(r => { wake = r; });          // nothing here is made with Vue (the switch in 外觀與設定)
    try {
      const got = await api('/api/system/live?seen=' + (seen?.v || ''));
      const was = seen?.topics;
      seen = got;
      fails = 0;
      if (was) note([...new Set([...Object.keys(was), ...Object.keys(got.topics)])].filter(t => was[t] !== got.topics[t]));
    } catch (e) {
      if (e.signedOut || e.status === 403 || e.status === 404) return;           // signed out (api() goes to the login page: who stays, to copy what is not saved, is asked once), not an administrator any more, an older server
      await sleep(Math.min(30000, 2000 * ++fails));                              // the service starts again: what has changed meanwhile is told then
    }
  }
}
watch();                                          // from the start, also in a tab behind: whatever a page reads is read after the first question was asked

/** Reads an address and hands the answer to `take`; one that was overtaken by a later reading does not count. What is shown stays when it cannot be read. */
export function reader(path, take) {
  let turn = 0;
  return () => { const my = ++turn; return api(path).then(got => { if (my === turn) take(got); }, () => {}); };
}

export function useLive(topics, read) {
  const w = { topics: [topics].flat(), read };
  watching.add(w);
  wake?.();
  onBeforeUnmount(() => { watching.delete(w); });
}
