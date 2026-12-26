/* The pages of the administration (admin.html). */
import provide from './mount.js';
import Audit from './admin/Audit.vue';
import Backup from './admin/Backup.vue';
import Reports from './admin/Reports.vue';
import Status from './admin/Status.vue';
import SysInfo from './admin/SysInfo.vue';
import Tutorials from './admin/Tutorials.vue';
import Users from './admin/Users.vue';
import Versions from './admin/Versions.vue';

provide({ audit: Audit, backup: Backup, reports: Reports, status: Status, sysinfo: SysInfo, tutorials: Tutorials, users: Users, versions: Versions });
