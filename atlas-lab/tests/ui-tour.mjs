// 浏览器巡检：用本机 Chrome 依次打开关键页面，截图并收集控制台报错与失败请求。
// 用法：node tests/ui-tour.mjs            输出到 docs/screenshots/
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const BASE = process.env.ATLAS_FRONTEND || 'http://127.0.0.1:18180';
const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'docs', 'screenshots');
fs.mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const problems = [];
const shots = [];

async function session(account, pages) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  // 开发模式下把 Vue 模板警告也记下来（生产包不输出警告）
  page.on('console', (m) => {
    if (m.type() === 'error') problems.push(`[console] ${page.url()} :: ${m.text().slice(0, 300)}`);
    else if (m.type() === 'warning' && process.env.WARNINGS) problems.push(`[vue-warn] ${page.url()} :: ${m.text().replace(/\[Vue warn\]:?/, '').replace(/\s+/g, ' ').slice(0, 300)}`);
  });
  page.on('pageerror', (e) => problems.push(`[pageerror] ${page.url()} :: ${String(e).slice(0, 200)}`));
  page.on('response', (r) => { if (r.status() >= 500) problems.push(`[http ${r.status()}] ${r.url()}`); });
  // 哈希切换不会重置 load 状态，所以自己数在途请求，等接口都回来再截图
  let inflight = 0, lastDone = Date.now();
  const done = () => { inflight--; lastDone = Date.now(); };
  page.on('request', (q) => { if (!/\.(js|css|png|svg|woff2?)(\?|$)/.test(q.url())) inflight++; });
  page.on('requestfinished', done); page.on('requestfailed', done);
  page.idle = async () => { for (let i = 0; i < 45; i++) { if (inflight === 0 && Date.now() - lastDone > 450) return; await page.waitForTimeout(100); } };
  await page.goto(BASE + '/#/login');
  await page.waitForSelector('.quick-item');
  if (account) {
    await page.click(`.quick-item:has-text("${account}")`);
    await page.click('button[type=submit], form button.btn-primary');
    await page.waitForSelector('.shell', { timeout: 15000 });
  }
  for (const [name, hash, wait] of pages) {
    await page.goto(BASE + '/#' + hash);
    try { if (wait) await page.waitForSelector(wait, { timeout: 12000 }); } catch { problems.push(`[wait] ${name}: ${wait} 未出现`); }
    await page.idle();
    await page.waitForTimeout(350);
    const file = path.join(OUT, `${name}.png`);
    await page.screenshot({ path: file, fullPage: true });
    shots.push(`${name}.png`);
  }
  await ctx.close();
}

await session(null, [['00-login', '/login', '.quick-item']]);
await session('李明', [
  ['01-today', '/today', '.page'],
  ['02-challenges', '/challenges', '.challenge'],
  ['03-challenge-detail', '/challenges/ch_library', '.page'],
  ['04-profile', '/profile', '.page'],
]);
// 学生一的项目（已签发凭证）各标签页
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const p = await ctx.newPage();
  await p.goto(BASE + '/#/login'); await p.click('.quick-item:has-text("李明")'); await p.click('form button.btn-primary'); await p.waitForSelector('.shell');
  const pid = await p.evaluate(async () => { const r = await fetch('/api/learn/projects/mine', { headers: { Authorization: 'Bearer ' + localStorage.getItem('atlas.token') } }); const j = await r.json(); return j.data[0].id; });
  await ctx.close();
  await session('李明', [
    ['05-project-overview', `/projects/${pid}/overview`, '.page'],
    ['06-project-collaborate', `/projects/${pid}/collaborate`, '.page'],
    ['07-project-sandbox', `/projects/${pid}/sandbox`, '.page'],
    ['08-project-plan', `/projects/${pid}/plan`, '.page'],
    ['09-project-submit', `/projects/${pid}/submit`, '.page'],
  ]);
}
await session('陈浩', [['10-micro-empty-today', '/today', '.page']]);
await session('王慧', [
  ['11-teaching-overview', '/teaching', '.page'],
  ['12-teaching-challenges', '/teaching/challenges', '.split'],
  ['13-teaching-rubrics', '/teaching/rubrics', '.split'],
  ['14-teaching-insights', '/teaching/insights', '.page'],
  ['15-teaching-reviews', '/teaching/reviews', '.split'],
  ['16-teaching-defenses', '/teaching/defenses', '.split'],
  ['17-teaching-students', '/teaching/students', '.page'],
  ['18-teaching-student-detail', '/teaching/students/s1', '.page'],
  ['19-teaching-trace', '/teaching/trace', '.page'],
]);
await browser.close();
console.log(`截图 ${shots.length} 张 -> docs/screenshots/`);
console.log(`问题 ${problems.length} 条`);
for (const p of [...new Set(problems)]) console.log('  ' + p);
process.exit(problems.length ? 1 : 0);
