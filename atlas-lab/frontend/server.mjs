// 业务前端微服务：托管打包后的 Vue 单页应用，并把 /api 与 /gateway 反向代理到网关。
// 浏览器只和本服务同源通信，所有业务请求都经网关转发（不直连任何后端）。
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PORT = Number(process.env.ATLAS_PORT) || 18180;
const GATEWAY = (process.env.ATLAS_GATEWAY_URL || 'http://127.0.0.1:18100').replace(/\/+$/, '');
const DIST = path.join(path.dirname(fileURLToPath(import.meta.url)), 'dist');
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon',
  '.woff2': 'font/woff2', '.map': 'application/json', '.txt': 'text/plain; charset=utf-8',
};
const HOP = new Set(['host', 'connection', 'content-length', 'transfer-encoding', 'keep-alive', 'upgrade', 'te', 'trailer', 'expect']);

const log = (line) => console.log(`${new Date().toISOString()} ${line}`);

function proxy(req, res, url) {
  const started = Date.now();
  const upstream = http.request(`${GATEWAY}${url.pathname}${url.search}`, {
    method: req.method,
    headers: Object.fromEntries(Object.entries(req.headers).filter(([k]) => !HOP.has(k.toLowerCase()))),
    timeout: 60000,
  }, (up) => {
    res.writeHead(up.statusCode, Object.fromEntries(Object.entries(up.headers).filter(([k]) => !HOP.has(k.toLowerCase()))));
    up.pipe(res);
    res.on('finish', () => log(`${req.method} ${url.pathname} ${up.statusCode} ${Date.now() - started}ms rid=${up.headers['x-request-id'] || '-'}`));
  });
  upstream.on('timeout', () => upstream.destroy(new Error('timeout')));
  upstream.on('error', (e) => {
    if (!res.headersSent) res.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ ok: false, code: 'BAD_GATEWAY', message: '网关暂时无法访问，请确认服务已启动', data: null, requestId: null }));
    log(`${req.method} ${url.pathname} 502 ${Date.now() - started}ms (${e.code || e.message})`);
  });
  req.pipe(upstream);
}

function serveStatic(res, url) {
  let rel = decodeURIComponent(url.pathname);
  if (rel === '/' || rel === '') rel = '/index.html';
  const file = path.normalize(path.join(DIST, rel));
  if (!file.startsWith(DIST)) { res.writeHead(403); return res.end(); }
  const target = fs.existsSync(file) && fs.statSync(file).isFile() ? file : path.join(DIST, 'index.html');
  if (!fs.existsSync(target)) {
    res.writeHead(503, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('前端尚未构建：请先执行 atlas-lab/scripts/build.sh');
  }
  const ext = path.extname(target);
  const cache = target.endsWith('index.html') ? 'no-cache' : 'public, max-age=3600';
  res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': cache });
  fs.createReadStream(target).pipe(res);
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname === '/healthz') {
    const probe = http.get(`${GATEWAY}/actuator/health`, { timeout: 2000 }, (up) => {
      let body = '';
      up.on('data', (c) => (body += c));
      up.on('end', () => res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ ok: true, service: 'atlas-frontend', gateway: up.statusCode === 200 && body.includes('"UP"') })));
    });
    probe.on('error', () => res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ ok: true, service: 'atlas-frontend', gateway: false })));
    probe.on('timeout', () => { probe.destroy(); res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ ok: true, service: 'atlas-frontend', gateway: false })); });
    return;
  }
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/gateway/')) return proxy(req, res, url);
  serveStatic(res, url);
});

// 默认只监听本机回环地址；在容器里通过 ATLAS_BIND=0.0.0.0 放开（端口仍只发布到宿主机回环地址）
const BIND = process.env.ATLAS_BIND || '127.0.0.1';
server.listen(PORT, BIND, () => log(`atlas-frontend 已启动 http://${BIND}:${PORT}  网关 ${GATEWAY}`));
