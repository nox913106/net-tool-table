/* The pages of the portal (index.html). */
import provide from './mount.js';
import Help from './pages/Help.vue';
import Projects from './pages/Projects.vue';
import Tutorials from './pages/Tutorials.vue';
import Weekly from './pages/Weekly.vue';

provide({ help: Help, tutorials: Tutorials, weekly: Weekly, projects: Projects });
