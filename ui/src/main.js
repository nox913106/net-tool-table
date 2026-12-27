/* The pages of the portal (index.html). */
import provide from './mount.js';
import Board from './pages/Board.vue';
import Help from './pages/Help.vue';
import History from './pages/History.vue';
import Mine from './pages/Mine.vue';
import Project from './pages/Project.vue';
import Projects from './pages/Projects.vue';
import Tutorials from './pages/Tutorials.vue';
import Weekly from './pages/Weekly.vue';

provide({ board: Board, help: Help, tutorials: Tutorials, weekly: Weekly, projects: Projects, project: Project, mine: Mine, history: History });
