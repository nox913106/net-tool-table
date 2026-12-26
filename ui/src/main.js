/* The pages made with Vue. The rest of the portal shows one with TTVue.show(view, 'help', { … }).
   route() in portal.js and in admin.js calls TTVue.leave() before every page change: the other pages only replace what is in the
   view, which would leave the Vue page running. */
import { createApp } from 'vue';
import Help from './pages/Help.vue';
import Tutorials from './pages/Tutorials.vue';
import Users from './pages/Users.vue';

const PAGES = { help: Help, tutorials: Tutorials, users: Users };
let app = null;

function leave() {
  app?.unmount();
  app = null;
}

function show(view, name, props) {
  leave();
  const box = document.createElement('div');
  box.className = 'vue-page';                    // display: contents, so the page's parts are laid out as if they were in the view itself
  view.replaceChildren(box);
  app = createApp(PAGES[name], props);
  app.config.errorHandler = e => reportError(e);  // as any other script error (Vue only writes a line in the console); the page goes on
  app.mount(box);
}

window.TTVue = { show, leave };
