/* The pages of the administration (admin.html). */
import provide from './mount.js';
import Audit from './admin/Audit.vue';
import Status from './admin/Status.vue';
import SysInfo from './admin/SysInfo.vue';
import Users from './admin/Users.vue';
import Versions from './admin/Versions.vue';

provide({ audit: Audit, status: Status, sysinfo: SysInfo, users: Users, versions: Versions });
