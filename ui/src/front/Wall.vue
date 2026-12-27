<script setup>
/* 公開進度看板: counts only, read only, no sign-in.
   Views (all in the address, so a screen on the wall can be bookmarked):
     /dashboard                 總覽: every department
     /dashboard?dept=資訊部       鎖定一個部門 (department head)
     /dashboard?rotate=1        輪播: 總覽 → each department → … (the boss's screen); &sec=30 per page
     &tv=1                      wall screen: larger type, no buttons, cursor hidden when still
     &scope=ops | project:<id>  一般維運 only, or one project's work items (all = every card)
     &status=<key>              one status picked out (click a total; click again to clear)
   Departments, people, statuses and projects are clickable (narrow the page, or a person's summary);
   the ↗ links open the same thing in the board (sign-in and the board's own permissions apply). */
import { computed, onBeforeUnmount, onMounted, provide, reactive, ref, shallowRef, watchEffect } from 'vue';
import { _t, api, cycleTheme, themePref } from '../tt.js';
import IconBtn from '../parts/IconBtn.vue';
import Tile from '../parts/Tile.vue';
import { readSite, site } from './site.js';
import Controls from './wall/Controls.vue';
import Dept from './wall/Dept.vue';
import Due from './wall/Due.vue';
import Health from './wall/Health.vue';
import Load from './wall/Load.vue';
import Person from './wall/Person.vue';
import Projects from './wall/Projects.vue';
import Round from './wall/Round.vue';
import Totals from './wall/Totals.vue';
import { LABEL, pad } from './wall/words.js';

const q = new URLSearchParams(location.search), root = document.documentElement;
const view = reactive({
  dept: q.get('dept') || '', rotate: q.get('rotate') === '1', tv: q.get('tv') === '1', sec: Math.max(0, parseInt(q.get('sec'), 10) || 0),
  scope: q.get('scope') || 'all', status: q.get('status') in LABEL ? q.get('status') : '',
});
const accounts = ref(false), signIn = ref(true);
const data = shallowRef(null);                    // null: not read yet, or closed by an administrator
const known = shallowRef(null);                   // the last answer, for the lists at the top
const closed = ref(false), away = ref(false), told = ref('—');
const page = ref(0);                              // in turn: 0 = 總覽, 1… = departments
const round = ref(0);                             // 輪播 pressed again starts from the beginning
const who = ref(null);                            // the person whose summary is open
const main = ref(null);

const siteTitle = computed(() => site.value.site_title || 'IPMS');
const deptOf = name => data.value?.departments.find(d => d.department === name);
const pages = computed(() => (data.value ? [null, ...data.value.departments.map(d => d.department)] : []));
const dep = computed(() => (view.rotate ? pages.value[page.value] && deptOf(pages.value[page.value]) : view.dept && deptOf(view.dept)) || null);
const nothing = computed(() => !!view.dept && !view.rotate && !dep.value);      // locked to a department that has nothing (yet)
const title = computed(() => {
  const name = nothing.value ? view.dept : dep.value?.label;
  return !data.value ? _t('任務進度看板') : name ? _t('{0} · {1}', siteTitle.value, name) : _t('{0} · 任務進度', siteTitle.value);
});
const about = computed(() => {
  const d = data.value, sc = d?.scopes.find(o => o.key === d.scope);
  return d?.scope === 'ops' ? _t('一般維運卡片：各部門、各帳號的狀態統計（不含週期工作）')
    : sc?.label ? _t('專案「{0}」：最下層的工作項目與歸屬這個專案的卡片', sc.label)
      : _t('各部門、各帳號的卡片狀態統計（不含週期工作）');
});
watchEffect(() => { if (data.value && !nothing.value) document.title = dep.value ? `${dep.value.label} · ${siteTitle.value}` : _t('任務進度 · {0}', siteTitle.value); });
watchEffect(() => root.classList.toggle('dash-tv', view.tv));

function saveUrl() {
  const p = new URLSearchParams();
  if (view.rotate) p.set('rotate', '1');
  else if (view.dept) p.set('dept', view.dept);
  if (view.sec) p.set('sec', view.sec);
  if (view.scope !== 'all') p.set('scope', view.scope);
  if (view.status) p.set('status', view.status);
  if (view.tv) p.set('tv', '1');
  history.replaceState(null, '', '/dashboard' + (p.toString() ? '?' + p : ''));
}
function lockDept(name) { view.dept = name; view.rotate = false; saveUrl(); }
function setMode(m) {
  view.dept = '';
  view.rotate = m === 'rotate';
  if (view.rotate) { page.value = 0; round.value += 1; }
  saveUrl();
}
function setScope(sc) { view.scope = sc; version = null; saveUrl(); refresh(); }
function setStatus(st) { view.status = view.status === st ? '' : st; saveUrl(); }
/** The whole page comes in anew: the next one of the round, or new numbers. */
function swap() { main.value.classList.remove('dash-swap'); void main.value.offsetWidth; main.value.classList.add('dash-swap'); }
function turn(i) { page.value = i; swap(); }

/** A page of the app (board, project): through the sign-in page when there are accounts (it goes straight on when signed in) */
const appUrl = path => (accounts.value ? '/login?next=' + encodeURIComponent(path) : path);
const kind = computed(() => (view.scope === 'ops' ? '&kind=ops' : view.scope.startsWith('project:') ? '&kind=all' : ''));
provide('wall', { view, data, deptOf, accounts, appUrl, kind, lockDept, setScope, setStatus, openPerson: id => { who.value = id; } });

// ------------------------------------------------------------ the numbers
let version = null;
async function refresh() {
  try {
    const want = view.scope;
    const d = await api('/api/public/dashboard?scope=' + encodeURIComponent(want));
    if (want !== view.scope) return;              // the scope changed while this was on its way
    if (d.scope !== view.scope) { view.scope = d.scope; saveUrl(); }   // a project that is gone: back to all
    away.value = closed.value = false;
    const t = new Date();
    told.value = _t('更新於 {0}:{1}:{2}', pad(t.getHours()), pad(t.getMinutes()), pad(t.getSeconds()));
    if (d.version === version) return;            // nothing changed: the page keeps still
    const first = !data.value;
    version = d.version;
    data.value = known.value = d;
    if (page.value >= pages.value.length) page.value = 0;
    if (first) saveUrl(); else swap();
  } catch (e) {
    away.value = true;
    closed.value = e.status === 404;
    told.value = closed.value ? _t('公開看板已關閉') : _t('連線中斷，稍後重試');
    if (closed.value) { data.value = version = who.value = null; }       // the numbers are gone, also for the next page of the round
  }
}

// ------------------------------------------------------------ the top of the page
const theme = ref('auto'), clock = ref('');
const THEMES = { auto: 'monitor', light: 'sun', dark: 'moon' };
function nextTheme() { cycleTheme(site.value); theme.value = themePref(site.value); }
function wall() {
  view.tv = !view.tv;
  if (view.tv && root.requestFullscreen) root.requestFullscreen().catch(() => {});
  if (!view.tv && document.fullscreenElement) document.exitFullscreen().catch(() => {});
  saveUrl();
}
const tick = () => { const t = new Date(); clock.value = `${pad(t.getHours())}:${pad(t.getMinutes())}`; };
tick();
let idle;
function moved() {                                // a screen on the wall: the pointer goes when it rests
  root.classList.remove('dash-idle');
  clearTimeout(idle);
  idle = setTimeout(() => view.tv && root.classList.add('dash-idle'), 3000);
}
const seen = () => { if (!document.hidden) refresh(); };
const timers = [setInterval(tick, 10000), setInterval(refresh, 15000)];
document.addEventListener('mousemove', moved);
document.addEventListener('visibilitychange', seen);
onBeforeUnmount(() => {
  timers.forEach(clearInterval);
  clearTimeout(idle);
  document.removeEventListener('mousemove', moved);
  document.removeEventListener('visibilitychange', seen);
});
onMounted(async () => {
  api('/api/auth/status').then(st => { accounts.value = signIn.value = !!st.auth; }, () => { signIn.value = false; });
  await readSite();
  theme.value = themePref(site.value);
  refresh();
});
</script>

<template>
  <header class="dash-head">
    <div class="dash-brand">
      <span id="dash-mark"><Tile :icon="site.favicon || ''" :name="site.site_title || 'T'" /></span>
      <div>
        <h1 id="dash-title">{{ title }}</h1>
        <p id="dash-sub">{{ about }}</p>
      </div>
    </div>
    <div id="dash-controls" class="dash-controls"><Controls v-if="known" :known="known" @mode="setMode" /></div>
    <div class="dash-right">
      <span id="dash-clock" class="dash-clock">{{ clock }}</span>
      <span id="dash-live" class="dash-live" :class="{ 'is-error': away }" :title="_t('每 15 秒自動更新')"><span class="dot"></span><span id="dash-time">{{ told }}</span></span>
      <IconBtn id="tv-btn" icon="maximize" :title="_t('壁掛模式（全螢幕、放大字體）')" @click="wall" />
      <IconBtn id="theme-btn" :icon="THEMES[theme]" :title="_t('切換主題')" @click="nextTheme" />
      <a id="dash-login" class="btn btn-sm" href="/" :hidden="!signIn">{{ _t('登入') }}</a>
    </div>
  </header>
  <Round v-if="view.rotate && data" :key="round" :page="page" :names="pages.map(p => (p === null ? _t('總覽') : deptOf(p).label))"
         :seconds="view.sec || data.rotate_seconds || site.dashboard_rotate_seconds || 20" :keys="who === null" @turn="turn" />
  <main id="dash-main" ref="main" class="dash-main">
    <div v-if="closed" class="empty"><div class="empty-icon">🔒</div><h3>{{ _t('公開進度看板已被管理員關閉') }}</h3></div>
    <div v-else-if="data && nothing" class="dash-empty">{{ _t('「{0}」目前沒有任何卡片', view.dept) }}</div>
    <template v-else-if="data">
      <Totals :of="dep" />
      <div class="dash-row2" :class="{ one: !data.projects }"><Due :of="dep" /><Projects v-if="data.projects" :of="dep" /></div>
      <Dept v-if="dep" :of="dep" wide />
      <div v-else-if="!data.departments.length" class="dash-empty">{{ _t('目前沒有任何卡片') }}</div>
      <section v-else class="dash-grid" :class="{ one: data.departments.length === 1 }"><Dept v-for="d in data.departments" :key="d.department" :of="d" :wide="data.departments.length === 1" /></section>
      <div v-if="data.load || data.health" class="dash-row3" :class="{ one: !(data.load && data.health) }"><Load v-if="data.load" :of="dep" /><Health v-if="data.health" /></div>
    </template>
  </main>
  <Person v-if="data && who !== null" :key="who" :id="who" @close="who = null" />
</template>
