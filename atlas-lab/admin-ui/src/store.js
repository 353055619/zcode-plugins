// 会话：工服控制台只对管理员开放。
import { reactive, computed } from 'vue';
import { api, setToken, onAuthLost } from './api.js';

export const state = reactive({ user: null, ready: false });
export const user = computed(() => state.user);
export const isAdmin = computed(() => !!state.user && state.user.role === 'admin');

export async function login(username, password) {
  const d = await api('POST', '/auth/login', { username, password });
  setToken(d.token);
  state.user = d.user;
  return d.user;
}

export async function restore() {
  if (!localStorage.getItem('atlas.admin.token')) { state.ready = true; return; }
  try {
    state.user = await api('GET', '/auth/me');
  } catch {
    setToken('');
    state.user = null;
  }
  state.ready = true;
}

export function logout() {
  setToken('');
  state.user = null;
}

onAuthLost(() => { setToken(''); state.user = null; });
