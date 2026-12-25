import { createRouter, createWebHashHistory } from 'vue-router';
import { state, isAdmin } from './store.js';

export const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    { path: '/login', name: 'login', component: () => import('./views/Login.vue'), meta: { public: true, title: '登录' } },
    { path: '/', name: 'overview', component: () => import('./views/Overview.vue'), meta: { title: '总览' } },
    { path: '/routes', name: 'routes', component: () => import('./views/Routes.vue'), meta: { title: '路由表' } },
    { path: '/dicts', name: 'dicts', component: () => import('./views/Dicts.vue'), meta: { title: '数据字典' } },
    { path: '/users', name: 'users', component: () => import('./views/Users.vue'), meta: { title: '账号' } },
    { path: '/:pathMatch(.*)*', redirect: '/' },
  ],
});

router.beforeEach(async (to) => {
  while (!state.ready) await new Promise((r) => setTimeout(r, 30));
  if (to.meta.public) return true;
  if (!isAdmin.value) return { path: '/login', query: to.fullPath !== '/' ? { redirect: to.fullPath } : {} };
  return true;
});
router.afterEach((to) => { document.title = `${to.meta.title || '控制台'} · 工服控制台`; });
