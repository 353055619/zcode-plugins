// 会话与字典。角色切换 = 用另一个演示账号重新登录（后端按令牌里的角色校验）。
import { reactive, computed } from 'vue';
import { get, post, configure } from './api.js';

const state = reactive({
  token: localStorage.getItem('atlas.token') || '',
  user: null,
  dicts: null,
  ready: false,
  dictsLoadedAt: 0,
});

export const DEMO_ACCOUNTS = [
  { key: 'student', username: 'student', password: 'student123', name: '李明', role: 'student', className: '计科2401' },
  { key: 'student2', username: 'student2', password: 'student2', name: '赵雨桐', role: 'student', className: '软件2402' },
  { key: 'student3', username: 'student3', password: 'student3', name: '陈浩', role: 'student', className: '计科2401' },
  { key: 'student4', username: 'student4', password: 'student4', name: '孙倩', role: 'student', className: '大数据2401' },
  { key: 'teacher', username: 'teacher', password: 'teacher123', name: '王慧', role: 'teacher', title: '计算机学院 · 实践教学' },
  { key: 'teacher2', username: 'teacher2', password: 'teacher2', name: '刘洋', role: 'teacher', title: '计算机学院 · 学习科学' },
];

configure({
  getToken: () => state.token,
  onUnauthorized: () => logout(true),
});

export async function login(username, password, opts = {}) {
  const d = await post('/api/common/auth/login', { username, password }, { silent: !!opts.silent });
  state.token = d.token;
  state.user = d.user;
  localStorage.setItem('atlas.token', d.token);
  await loadDicts(true);
  return d.user;
}

export async function restore() {
  if (!state.token) { state.ready = true; return; }
  try {
    state.user = await get('/api/common/auth/me', { silent: true, silentAuth: true });
    await loadDicts(true);
  } catch {
    state.token = '';
    state.user = null;
    localStorage.removeItem('atlas.token');
  }
  state.ready = true;
}

export function logout(silent) {
  state.token = '';
  state.user = null;
  localStorage.removeItem('atlas.token');
  if (!silent) window.location.hash = '#/login';
}

export async function loadDicts(force) {
  if (state.dicts && !force && Date.now() - state.dictsLoadedAt < 30000) return state.dicts;
  try {
    state.dicts = await get('/api/common/dicts', { silent: true, silentAuth: true });
    state.dictsLoadedAt = Date.now();
  } catch { /* 字典暂时拿不到时沿用旧值 */ }
  return state.dicts;
}

export function dictItems(type) {
  const items = state.dicts && state.dicts.items ? state.dicts.items[type] : null;
  return (items || []).filter((i) => i.enabled !== false);
}

export function dictLabel(type, code, fallback) {
  const item = dictItems(type).find((i) => i.code === code);
  return item ? item.label : (fallback || code || '—');
}

export function dictColor(type, code) {
  const item = dictItems(type).find((i) => i.code === code);
  return item && item.color ? item.color : 'gray';
}

export const user = computed(() => state.user);
export const role = computed(() => (state.user && state.user.role) || 'guest');
export const isStudent = computed(() => role.value === 'student');
export const isTeacher = computed(() => role.value === 'teacher' || role.value === 'admin');
export const isReady = computed(() => state.ready);
export { state };
