import { createRouter, createWebHashHistory } from 'vue-router';
import { state, isStudent, isTeacher, loadDicts } from './store.js';

export const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    { path: '/login', name: 'login', component: () => import('./views/Login.vue'), meta: { title: '登录', public: true } },
    { path: '/', name: 'home', component: () => import('./views/Home.vue'), meta: { title: '首页' } },
    { path: '/today', name: 'today', component: () => import('./views/student/Today.vue'), meta: { title: '今日任务', role: 'student' } },
    { path: '/challenges', name: 'challenges', component: () => import('./views/Challenges.vue'), meta: { title: '挑战大厅' } },
    { path: '/challenges/:id', name: 'challenge', component: () => import('./views/ChallengeDetail.vue'), meta: { title: '挑战详情' } },
    { path: '/projects/:id', name: 'project', component: () => import('./views/student/Project.vue'), meta: { title: '项目工作台', tab: 'overview' } },
    { path: '/projects/:id/:tab', name: 'project-tab', component: () => import('./views/student/Project.vue'), meta: { title: '项目工作台' } },
    { path: '/diagnostic/:id', name: 'diagnostic', component: () => import('./views/student/Diagnostic.vue'), meta: { title: '起点诊断', role: 'student' } },
    { path: '/defense/:id', name: 'defense', component: () => import('./views/student/Defense.vue'), meta: { title: '新情境答辩', role: 'student' } },
    { path: '/micro/:id', name: 'micro', component: () => import('./views/student/MicroTask.vue'), meta: { title: '教师微任务', role: 'student' } },
    { path: '/profile', name: 'profile', component: () => import('./views/student/Profile.vue'), meta: { title: '能力档案', role: 'student' } },
    { path: '/teaching', name: 'teaching', component: () => import('./views/teacher/Overview.vue'), meta: { title: '教学总览', role: 'teacher' } },
    { path: '/teaching/challenges', name: 't-challenges', component: () => import('./views/teacher/ChallengeAdmin.vue'), meta: { title: '挑战与 AI 边界', role: 'teacher' } },
    { path: '/teaching/rubrics', name: 't-rubrics', component: () => import('./views/teacher/Rubrics.vue'), meta: { title: '评价量规', role: 'teacher' } },
    { path: '/teaching/insights', name: 't-insights', component: () => import('./views/teacher/Insights.vue'), meta: { title: '学情与误区', role: 'teacher' } },
    { path: '/teaching/reviews', name: 't-reviews', component: () => import('./views/teacher/Reviews.vue'), meta: { title: '作品评审', role: 'teacher' } },
    { path: '/teaching/defenses', name: 't-defenses', component: () => import('./views/teacher/Defenses.vue'), meta: { title: '答辩评审', role: 'teacher' } },
    { path: '/teaching/students', name: 't-students', component: () => import('./views/teacher/Students.vue'), meta: { title: '学生画像', role: 'teacher' } },
    { path: '/teaching/students/:id', name: 't-student', component: () => import('./views/teacher/StudentDetail.vue'), meta: { title: '学生回放', role: 'teacher' } },
    { path: '/teaching/trace', name: 't-trace', component: () => import('./views/teacher/Trace.vue'), meta: { title: '调用追踪', role: 'teacher' } },
    { path: '/:pathMatch(.*)*', redirect: '/' },
  ],
});

router.beforeEach(async (to) => {
  while (!state.ready) await new Promise((r) => setTimeout(r, 30));
  if (to.meta.public) return true;
  if (!state.user) return { path: '/login', query: { redirect: to.fullPath } };
  if (to.meta.role === 'student' && !isStudent.value) return { path: '/teaching' };
  if (to.meta.role === 'teacher' && !isTeacher.value) return { path: '/today' };
  return true;
});

router.afterEach(async (to) => {
  document.title = `${to.meta.title || '工坊'} · 第二课堂之外`;
  // 工服里改了字典，页面切换时就能看到新标签
  if (state.user) await loadDicts(false);
});
