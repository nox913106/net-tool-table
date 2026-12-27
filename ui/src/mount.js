/* Shows the pages made with Vue: window.TTVue.show(view, 'help', { … }) from the scripts of the portal and of the administration,
   and the dialogs: TTVue.open('editor', { … }).
   false: the page could not be drawn, and the script shows the one before it instead (the switch that goes back to those is on such a page itself).
   Their route() calls TTVue.leave() before every page change: the other pages only replace what is in the view, which would
   leave the Vue page running. */
import { createApp } from 'vue';

export default function provide(pages) {
  let app = null;

  function leave() {
    app?.unmount();
    app = null;
  }

  function show(view, name, props) {
    leave();
    if (!Object.hasOwn(pages, name)) return false;              // the script is newer than this file (read while the server was being upgraded)
    const box = document.createElement('div');
    box.className = 'vue-page';                  // display: contents, so the page's parts are laid out as if they were in the view itself
    view.replaceChildren(box);
    app = createApp(pages[name], props);
    let failed = false;
    app.config.errorHandler = e => { failed = true; reportError(e); };   // as any other script error (Vue only writes a line in the console); the page goes on
    app.mount(box);
    if (failed) { leave(); box.remove(); }
    return !failed;
  }

  /** A dialog over the page, in an app of its own: the page behind it stays, and route() does not take the dialog away.
      The dialog closes itself: end() in its props. */
  function open(name, props) {
    if (!Object.hasOwn(pages, name)) return false;
    const box = document.createElement('div');
    box.className = 'vue-page';
    box.dataset.page = name;
    document.body.append(box);
    const dialog = createApp(pages[name], { ...props, end });
    let failed = false;
    dialog.config.errorHandler = e => { failed = true; reportError(e); };
    function end() { dialog.unmount(); box.remove(); }
    dialog.mount(box);
    if (failed) end();
    return !failed;
  }

  window.TTVue = { show, leave, open, has: name => Object.hasOwn(pages, name) };
}
