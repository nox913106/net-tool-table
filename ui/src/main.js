/* The pages of the portal (index.html). */
import provide from './mount.js';
import Help from './pages/Help.vue';
import Tutorials from './pages/Tutorials.vue';

provide({ help: Help, tutorials: Tutorials });
