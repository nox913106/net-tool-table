/* The pages of their own: the progress board (dashboard.html), the sign-in page (login.html) and link.html. They are small and need nothing of the portal. */
import provide from './mount.js';
import Link from './front/Link.vue';
import Login from './front/Login.vue';
import Wall from './front/Wall.vue';

provide({ wall: Wall, login: Login, link: Link });
