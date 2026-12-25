<script setup>
import { ref, computed, watch, onMounted, onBeforeUnmount } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { user, role, isStudent, isTeacher, logout, login, DEMO_ACCOUNTS } from './store.js';
import { get, trail, toast } from './api.js';
import { TrailDrawer } from './components/base.js';

const route = useRoute();
const router = useRouter();
const collapsed = ref(localStorage.getItem('atlas.sidebar') === '1');
const trailOpen = ref(false);
const menuOpen = ref(false);
const myProjects = ref([]);
const whoOpen = ref(false);

const STUDENT_NAV = [
  { to: '/today', icon: 'sun', title: '今日任务' },
  { to: '/challenges', icon: 'compass', title: '挑战大厅' },
  { to: '/profile', icon: 'award', title: '能力档案' },
];
const TEACHER_NAV = [
  { to: '/teaching', icon: 'grid', title: '教学总览' },
  { to: '/teaching/challenges', icon: 'flag', title: '挑战与 AI 边界' },
  { to: '/teaching/rubrics', icon: 'layers', title: '评价量规' },
  { to: '/teaching/insights', icon: 'activity', title: '学情与误区' },
  { to: '/teaching/reviews', icon: 'file', title: '作品评审' },
  { to: '/teaching/defenses', icon: 'shield', title: '答辩评审' },
  { to: '/teaching/students', icon: 'users', title: '学生画像' },
  { to: '/teaching/trace', icon: 'route', title: '调用追踪' },
];
const nav = computed(() => (isTeacher.value ? TEACHER_NAV : STUDENT_NAV));
const title = computed(() => route.meta.title || '');
const roleName = computed(() => ({ student: '学生', teacher: '教师', admin: '管理员' }[role.value] || ''));
const switchTargets = computed(() => DEMO_ACCOUNTS.filter((a) => a.username !== (user.value && user.value.username)));
const pending = computed(() => myProjects.value.filter((p) => p.status !== 'credentialed').length);

async function loadProjects() {
  if (!isStudent.value) { myProjects.value = []; return; }
  try { myProjects.value = await get('/api/learn/projects/mine', { silent: true }); } catch { myProjects.value = []; }
}
// 身份或页面变化时刷新侧栏的项目列表（切到学生身份、领了新挑战都能及时看到）
watch([isStudent, () => route.fullPath], () => { menuOpen.value = false; loadProjects(); }, { immediate: true });

function toggleSidebar() {
  collapsed.value = !collapsed.value;
  localStorage.setItem('atlas.sidebar', collapsed.value ? '1' : '0');
}
async function switchTo(acc) {
  menuOpen.value = false;
  try {
    await login(acc.username, acc.password, { silent: true });
    toast(`已切换为${acc.role === 'student' ? '学生' : '教师'} ${acc.name}`, 'ok');
    router.push('/');
  } catch (e) { /* 已由接口客户端提示 */ }
}
function signOut() { logout(); router.push('/login'); }
const initials = (n) => (n || '?').slice(-2);
const onKey = (e) => { if (e.key === 'Escape') { trailOpen.value = false; menuOpen.value = false; } };
onMounted(() => window.addEventListener('keydown', onKey));
onBeforeUnmount(() => window.removeEventListener('keydown', onKey));
</script>

<template>
  <router-view v-if="route.path === '/login'" />
  <div v-else class="shell" :class="[{ 'is-collapsed': collapsed }, isTeacher ? 'role-teacher' : 'role-student']">
    <button v-if="menuOpen" class="drawer-mask" @click="menuOpen = false"></button>
    <aside class="side" :class="{ open: menuOpen }">
      <RouterLink to="/" class="brand">
        <svg width="30" height="30" viewBox="0 0 32 32" aria-hidden="true">
          <rect x="2" y="2" width="28" height="28" rx="8" fill="var(--accent)" />
          <path d="M10 22V10h3v9h9v3z" fill="#fff" opacity=".92" />
          <circle cx="21.5" cy="12.5" r="3.2" fill="#fff" opacity=".92" />
        </svg>
        <div v-if="!collapsed" class="brand-text">
          <div class="brand-name">未来学习工坊</div>
          <div class="brand-sub">第二课堂之外</div>
        </div>
      </RouterLink>
      <nav class="nav">
        <RouterLink v-for="item in nav" :key="item.to" :to="item.to" class="nav-item" :class="{ on: route.path === item.to || (item.to !== '/' && route.path.startsWith(item.to) && item.to !== '/teaching') || (item.to === '/teaching' && route.path === '/teaching') }" :title="item.title">
          <Icon :name="item.icon" :size="18" /><span v-if="!collapsed">{{ item.title }}</span>
        </RouterLink>
        <template v-if="isStudent">
          <div v-if="!collapsed" class="nav-group">我的项目</div>
          <RouterLink v-for="p in myProjects.slice(0, 4)" :key="p.id" :to="`/projects/${p.id}`" class="nav-item sub" :class="{ on: route.path.startsWith('/projects/' + p.id) }" :title="p.challengeTitle">
            <Icon :name="p.status === 'credentialed' ? 'check' : 'flask'" :size="16" /><span v-if="!collapsed" class="ellipsis">{{ p.challengeTitle }}</span>
          </RouterLink>
          <RouterLink v-if="!collapsed && !myProjects.length" to="/challenges" class="nav-item sub"><Icon name="plus" :size="16" /><span>领取第一个挑战</span></RouterLink>
        </template>
      </nav>
      <button class="collapse" @click="toggleSidebar" :aria-label="collapsed ? '展开侧栏' : '收起侧栏'"><Icon :name="collapsed ? 'chevron-right' : 'arrow-left'" :size="16" /></button>
    </aside>

    <div class="main">
      <header class="topbar">
        <button class="btn btn-ghost btn-sm menu" @click="menuOpen = !menuOpen" aria-label="菜单"><Icon name="menu" /></button>
        <h1 class="page-title">{{ title }}</h1>
        <div class="grow"></div>
        <span class="badge accent model" title="Agent 产出由本地规则与真实沙盘计算生成，不调用外部大模型"><Icon name="cpu" :size="13" />Agent：本地模拟</span>
        <button class="btn btn-ghost btn-sm" @click="trailOpen = true" title="查看本页的接口调用与请求 ID"><Icon name="route" :size="15" /><span class="trail-label">请求链路</span><span class="count">{{ trail.length }}</span></button>
        <div class="who" @click="menuOpen = false">
          <button class="who-btn" @click.stop="whoOpen = !whoOpen">
            <span class="avatar">{{ initials(user && user.name) }}</span>
            <span class="who-text"><b>{{ user && user.name }}</b><small>{{ roleName }}<template v-if="user && user.className"> · {{ user.className }}</template></small></span>
            <Icon name="chevron-down" :size="14" />
          </button>
          <div v-if="whoOpen" class="menu-pop" @click.stop>
            <div class="menu-title">切换身份（演示账号）</div>
            <button v-for="a in switchTargets" :key="a.username" class="menu-item" @click="switchTo(a)">
              <span class="avatar sm">{{ a.name.slice(-2) }}</span>
              <span class="grow"><b>{{ a.name }}</b><small>{{ a.role === 'student' ? a.className : a.title }}</small></span>
              <span class="badge" :class="a.role === 'student' ? 'blue' : 'teal'">{{ a.role === 'student' ? '学生' : '教师' }}</span>
            </button>
            <div class="divider"></div>
            <button class="menu-item" @click="signOut"><Icon name="logout" :size="16" /><span>退出登录</span></button>
          </div>
        </div>
      </header>
      <main class="content">
        <RouterView />
      </main>
    </div>
    <TrailDrawer :open="trailOpen" @close="trailOpen = false" />
    <Toasts />
  </div>
</template>

<style>
.shell { display: flex; height: 100%; min-height: 100vh; }
.side { width: 236px; flex: none; background: var(--surface); border-right: 1px solid var(--border); display: flex; flex-direction: column; position: sticky; top: 0; height: 100vh; transition: width 0.18s ease; z-index: 30; }
.is-collapsed .side { width: 64px; }
.brand { display: flex; align-items: center; gap: 10px; padding: 16px 16px 12px; color: var(--text); }
.brand:hover { text-decoration: none; }
.brand-name { font-weight: 700; font-size: 15px; letter-spacing: 0.01em; line-height: 1.2; }
.brand-sub { font-size: 12px; color: var(--text-3); }
.nav { padding: 6px 10px; flex: 1; overflow-y: auto; }
.nav-group { font-size: 11px; color: var(--text-3); letter-spacing: 0.08em; padding: 14px 10px 6px; font-weight: 600; }
.nav-item { display: flex; align-items: center; gap: 10px; height: 38px; padding: 0 10px; border-radius: 8px; color: var(--text-2); font-weight: 500; margin-bottom: 2px; font-size: 14px; }
.nav-item:hover { background: var(--surface-2); color: var(--text); text-decoration: none; }
.nav-item.on { background: var(--accent-soft); color: var(--accent); }
.nav-item.sub { font-size: 13px; color: var(--text-2); }
.ellipsis { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.collapse { margin: 8px 10px 12px; height: 32px; border-radius: 8px; border: 1px solid var(--border); background: var(--surface-2); color: var(--text-3); cursor: pointer; display: flex; align-items: center; justify-content: center; }
.collapse:hover { color: var(--text); }
.main { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.topbar { height: 58px; display: flex; align-items: center; gap: 10px; padding: 0 20px; background: rgba(243, 245, 249, 0.86); backdrop-filter: blur(8px); border-bottom: 1px solid var(--border); position: sticky; top: 0; z-index: 20; }
.page-title { font-size: 16px; font-weight: 650; }
.model { height: 26px; }
.count { background: var(--surface-3); color: var(--text-2); border-radius: 999px; padding: 0 7px; font-size: 12px; font-variant-numeric: tabular-nums; }
.menu { display: none; }
.who { position: relative; }
.who-btn { display: flex; align-items: center; gap: 8px; border: none; background: none; cursor: pointer; font: inherit; padding: 4px 6px; border-radius: 8px; color: var(--text); }
.who-btn:hover { background: var(--surface-3); }
.who-text { display: flex; flex-direction: column; align-items: flex-start; line-height: 1.2; }
.who-text small { color: var(--text-3); font-size: 12px; }
.menu-pop { position: absolute; right: 0; top: calc(100% + 6px); width: 280px; background: var(--surface); border: 1px solid var(--border); border-radius: 12px; box-shadow: var(--shadow-lg); padding: 6px; z-index: 25; animation: pop 0.14s ease; }
.menu-title { font-size: 12px; color: var(--text-3); padding: 8px 10px 6px; font-weight: 600; }
.menu-item { display: flex; align-items: center; gap: 10px; width: 100%; padding: 8px 10px; border: none; background: none; border-radius: 8px; cursor: pointer; font: inherit; text-align: left; color: var(--text); }
.menu-item:hover { background: var(--surface-2); }
.menu-item small { display: block; color: var(--text-3); font-size: 12px; }
.content { flex: 1; }
@media (max-width: 900px) {
  .side { position: fixed; left: 0; top: 0; transform: translateX(-100%); transition: transform 0.18s ease; box-shadow: var(--shadow-lg); }
  .side.open, .is-collapsed .side { width: 236px; }
  .side.open { transform: none; }
  .is-collapsed .side { transform: translateX(-100%); }
  .side.open .brand-text, .side.open .nav-item span, .side.open .nav-group { display: block; }
  .menu { display: inline-flex; }
  .topbar { padding: 0 12px; gap: 8px; }
  .page-title { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .who-text { display: none; }
  /* .badge.accent 的优先级更高，这里要带上 .badge 才能隐藏 */
  .badge.model { display: none; }
  .trail-label { display: none; }
}
</style>
