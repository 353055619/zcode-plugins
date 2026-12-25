// 工服控制台的接口客户端。
// 工服自己的接口同源调用；网关接口跨端口直连（网关已允许本机来源跨域）。
import { reactive } from 'vue';

const host = `${location.protocol}//${location.hostname}`;
export const GATEWAY = window.ATLAS_GATEWAY || `${host}:${import.meta.env.VITE_GATEWAY_PORT || '18100'}`;
export const FRONTEND = `${host}:${import.meta.env.VITE_FRONTEND_PORT || '18180'}`;

const KEY = 'atlas.admin.token';
let token = localStorage.getItem(KEY) || '';
export const getToken = () => token;
export function setToken(t) {
  token = t || '';
  if (token) localStorage.setItem(KEY, token);
  else localStorage.removeItem(KEY);
}
let onUnauthorized = () => {};
export function onAuthLost(fn) { onUnauthorized = fn; }

export const trail = reactive([]);
export const toasts = reactive([]);

export function toast(text, kind = 'ok') {
  const id = Math.random().toString(36).slice(2);
  toasts.push({ id, text, kind });
  setTimeout(() => dismiss(id), kind === 'error' ? 5200 : 2600);
}
export function dismiss(id) {
  const i = toasts.findIndex((t) => t.id === id);
  if (i >= 0) toasts.splice(i, 1);
}

export function fail(e) { toast(e && e.message ? e.message : String(e), 'error'); }

async function call(base, method, path, body) {
  const started = performance.now();
  const headers = { Accept: 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  let res;
  try {
    res = await fetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch {
    throw new Error(base === GATEWAY ? '连不上网关，请确认网关服务已启动' : '连不上工服服务');
  }
  const text = await res.text();
  let j = null;
  try { j = JSON.parse(text); } catch { j = null; }
  const requestId = (j && j.requestId) || res.headers.get('x-request-id') || '';
  trail.unshift({ at: Date.now(), method, path: (base === GATEWAY ? '网关 ' : '') + path, status: res.status, ms: Math.round(performance.now() - started), id: requestId });
  if (trail.length > 60) trail.length = 60;
  if (res.status === 401) onUnauthorized();
  if (!j || !j.ok) throw new Error((j && j.message) || `请求失败（HTTP ${res.status}）`);
  return j.data;
}

/** 工服自身的接口（同源）。 */
export const api = (method, path, body) => call('', method, path, body);
/** 网关自己的接口（健康、已加载路由、路由匹配、访问量）。 */
export const gw = (method, path, body) => call(GATEWAY, method, path, body);
