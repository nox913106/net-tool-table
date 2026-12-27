/* The pages of the administration (admin.html). */
import provide from './mount.js';
import Ai from './admin/Ai.vue';
import Audit from './admin/Audit.vue';
import Auth from './admin/Auth.vue';
import Backup from './admin/Backup.vue';
import Content from './admin/content/Content.vue';
import Delivery from './admin/Delivery.vue';
import Frame from './admin/frame/Frame.vue';
import Home from './admin/settings/Home.vue';
import Icons from './admin/Icons.vue';
import Org from './admin/org/Org.vue';
import Quick from './admin/Quick.vue';
import Reports from './admin/Reports.vue';
import Settings from './admin/settings/Settings.vue';
import Status from './admin/Status.vue';
import SysInfo from './admin/SysInfo.vue';
import Tls from './admin/Tls.vue';
import Tutorials from './admin/Tutorials.vue';
import Users from './admin/Users.vue';
import Versions from './admin/Versions.vue';

provide({
  ai: Ai, audit: Audit, auth: Auth, backup: Backup, content: Content, delivery: Delivery, home: Home, icons: Icons, org: Org, quick: Quick, reports: Reports, settings: Settings, status: Status,
  frame: Frame, sysinfo: SysInfo, tls: Tls, tutorials: Tutorials, users: Users, versions: Versions,
});
