// 接口客户端：所有请求同源发给前端微服务，再由它代理到网关。
// 每次响应的请求 ID 都记进"请求链路"，方便在界面上追踪与排错。
import { reactive } from 'vue';

export const trail = reactive([]);
export const toasts = reactive([]);

let getToken = () => null;
let onUnauthorized = () => {};

export function configure(opts) {
  getToken = opts.getToken || getToken;
  onUnauthorized = opts.onUnauthorized || onUnauthorized;
}

export function toast(text, kind = 'info', ms) {
  const id = Math.random().toString(36).slice(2);
  toasts.push({ id, kind, text });
  setTimeout(() => dismiss(id), ms || (kind === 'error' ? 6500 : 3000));
  return id;
}

export function dismiss(id) {
  const i = toasts.findIndex((t) => t.id === id);
  if (i >= 0) toasts.splice(i, 1);
}

export async function request(method, path, body, opts = {}) {
  const headers = { Accept: 'application/json' };
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const started = performance.now();
  const res = await fetch(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { json = null; }
  const entry = {
    id: res.headers.get('x-request-id') || (json && json.requestId) || '-',
    method, path, status: res.status, ms: Math.round(performance.now() - started), at: Date.now(),
    service: path.startsWith('/gateway/') ? 'gateway' : (path.match(/^\/api\/(common|learn|assess)/) || [])[1] || 'frontend',
  };
  trail.unshift(entry);
  if (trail.length > 60) trail.length = 60;
  const ok = res.ok && json && json.ok !== false;
  if (!ok) {
    const err = new Error((json && json.message) || `请求失败（HTTP ${res.status}）`);
    err.status = res.status;
    err.requestId = entry.id;
    err.code = json && json.code;
    if (res.status === 401 && !opts.silentAuth) onUnauthorized(err);
    if (!opts.silent) toast(`${err.message}${err.requestId && err.requestId !== '-' ? `（请求 ID ${err.requestId}）` : ''}`, 'error');
    throw err;
  }
  return json.data;
}

export const get = (path, opts) => request('GET', path, undefined, opts);
export const post = (path, body, opts) => request('POST', path, body, opts);
export const put = (path, body, opts) => request('PUT', path, body, opts);
export const del = (path, opts) => request('DELETE', path, undefined, opts);
