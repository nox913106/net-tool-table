/* The pages of the portal (index.html), and the dialogs over them. */
import Jarvis from './ai/Panel.vue';
import Suggest from './ai/Suggest.vue';
import Editor from './editor/Editor.vue';
import provide from './mount.js';
import Assistant from './pages/Assistant.vue';
import Board from './pages/Board.vue';
import AddDropped from './pages/links/AddDropped.vue';
import EditMine from './pages/links/EditMine.vue';
import Folder from './pages/Folder.vue';
import Found from './pages/Found.vue';
import Help from './pages/Help.vue';
import History from './pages/History.vue';
import Home from './pages/Home.vue';
import Links from './pages/Links.vue';
import Mine from './pages/Mine.vue';
import MyJarvis from './pages/MyJarvis.vue';
import Project from './pages/Project.vue';
import Projects from './pages/Projects.vue';
import Tutorials from './pages/Tutorials.vue';
import Weekly from './pages/Weekly.vue';
import ByPeople from './report/ByPeople.vue';
import Export from './report/Export.vue';
import Import from './report/Import.vue';
import SelBar from './report/SelBar.vue';
import Window from './window/Window.vue';

provide({ home: Home, folder: Folder, links: Links, found: Found, board: Board, help: Help, tutorials: Tutorials, weekly: Weekly, projects: Projects, project: Project, mine: Mine, history: History, editor: Editor, window: Window, addDropped: AddDropped, editMine: EditMine, jarvis: Jarvis, myJarvis: MyJarvis, assistant: Assistant, suggest: Suggest, selBar: SelBar, exportReport: Export, exportByPeople: ByPeople, importReport: Import });
