// 工服管理界面的浏览器验收：真实点击走一遍登录、路由表、数据字典、账号，并核对改动在网关与业务服务上生效。
// 用法：node tests/admin-tour.mjs     截图输出到 docs/screenshots/admin-*.png
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { api, ACCOUNTS } from './lib.mjs';

// 账号没有删除接口，每次运行用不同的登录名，重复跑不会撞名
const RUN_TAG = 'tour_stu_' + Date.now().toString(36).slice(-5);

const BASE = process.env.ATLAS_ADMIN || 'http://127.0.0.1:18110/admin/';
const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'docs', 'screenshots');
fs.mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
const problems = [];
const results = [];
page.on('console', (m) => { if (m.type() === 'error') problems.push(`[console] ${page.url()} :: ${m.text().slice(0, 200)}`); });
page.on('pageerror', (e) => problems.push(`[pageerror] ${page.url()} :: ${String(e).slice(0, 200)}`));
page.on('response', (r) => { if (r.status() >= 500) problems.push(`[http ${r.status()}] ${r.url()}`); });
page.on('dialog', (d) => d.accept());
page.on('requestfailed', (q) => { if (!q.url().includes('/gateway/')) problems.push(`[netfail] ${q.url()}`); });

async function shot(name) { await page.waitForTimeout(450); await page.screenshot({ path: path.join(OUT, `${name}.png`), fullPage: true }); }
function check(id, name, ok, detail = '') {
  results.push({ id, name, ok: !!ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${id}  ${name}${detail !== '' ? '  → ' + detail : ''}`);
}
async function step(name, fn) {
  try { await fn(); } catch (e) { check(name, name, false, String(e).split('\n')[0].slice(0, 160)); }
}

// 轮询网关的匹配结果，直到满足条件（网关每 5 秒拉取一次工服路由表）
async function waitGateway(pred) {
  for (let i = 0; i < 40; i++) {
    const r = await api('GET', '/gateway/routes/lookup?path=/api/workbench/sandbox/themes', { token: adminToken });
    if (r.status === 200 && pred(r.data)) return r.data;
    await page.waitForTimeout(500);
  }
  throw new Error('网关在 20 秒内没有加载工服的最新路由表');
}

// ---------- 登录 ----------
await page.goto(BASE);
await page.waitForSelector('form.card');
await shot('admin-00-login');
await page.click('form button[type=submit]');
await page.waitForSelector('.shell', { timeout: 15000 });
await page.waitForSelector('.kpi', { timeout: 15000 });
await page.waitForTimeout(1200);
await shot('admin-01-overview');
const serviceRows = await page.locator('.card:has(h3:has-text("服务状态")) tbody tr').count();
check('A-1', '管理员登录后进入总览，四个服务健康', serviceRows === 4 && (await page.locator('.badge.green:has-text("运行中")').count()) === 4, `健康 ${await page.locator('.badge.green:has-text("运行中")').count()} / 4`);
check('A-2', '总览显示路由已同步到网关', await page.locator('.kpi.ok:has-text("路由同步")').count() === 1);

// ---------- 路由表 ----------
await page.click('.nav-item:has-text("路由表")');
await page.waitForSelector('table.table tbody tr');
await page.waitForSelector('text=网关已加载工服当前版本', { timeout: 15000 });
await shot('admin-02-routes');
const admin = await api('POST', '/api/common/auth/login', { body: { username: ACCOUNTS.admin.username, password: ACCOUNTS.admin.password } });
const adminToken = admin.data.token;
const teacherToken = await (async () => (await api('POST', '/api/common/auth/login', { body: { username: ACCOUNTS.teacher.username, password: ACCOUNTS.teacher.password } })).data.token)();

// 上次运行中断可能留下临时数据，先清掉，保证可以重复运行
for (const r of (await api('GET', '/api/common/routes', { token: adminToken })).data.routes) {
  if (r.name === '巡检临时路由') await api('DELETE', `/api/common/routes/${r.id}`, { token: adminToken });
}
for (const i of (await api('GET', '/api/common/dicts', { token: adminToken })).data.items['challenge.level'] || []) {
  if (i.code === 'tour_level') await api('DELETE', `/api/common/dicts/items/${i.id}`, { token: adminToken });
}
await page.reload();

await step('A-3', async () => {
  const before = await api('GET', '/api/workbench/sandbox/themes', { token: teacherToken });
  await page.click('button:has-text("新增路由")');
  await page.fill('input[placeholder="例如：学习任务与智能协作"]', '巡检临时路由');
  await page.fill('input[placeholder="/api/xxx"]', '/api/workbench');
  await page.selectOption('.modal select', 'learn');
  await page.fill('input[placeholder="这条路由负责什么"]', '浏览器巡检创建，验证后会删除');
  await page.click('.modal-foot button.btn-primary');
  await page.waitForSelector('tr:has-text("巡检临时路由")', { timeout: 10000 });
  // 等网关真正加载（它每 5 秒拉一次），再发真实请求
  const lookup = await waitGateway((l) => l.route && l.route.name === '巡检临时路由');
  // 新前缀经网关可用：/api/workbench/sandbox/themes → 学习服务收到 /sandbox/themes
  const viaAlias = await api('GET', '/api/workbench/sandbox/themes', { token: teacherToken });
  check('A-3', '新增路由后新前缀经网关可用（5 秒内生效）', before.status === 404 && viaAlias.status === 200 && viaAlias.data.length === 3 && lookup.route.name === '巡检临时路由', `新增前 ${before.status}，新增后 ${viaAlias.status}；命中 ${lookup.route.name}，服务收到 ${lookup.targetPath}`);
});

await step('A-4', async () => {
  await page.fill('input[placeholder="例如 /api/learn/projects/mine"]', '/api/assess/profile');
  await page.click('button:has-text("看会转到哪")');
  const hit = page.locator('.note.ok:has-text("实践评估与能力档案")');
  await hit.waitFor({ timeout: 10000 });
  const text = await hit.innerText();
  check('A-4', '路由匹配测试由网关实时计算', text.includes('/api/assess') && text.includes('assess') && text.includes('/profile'), text.replace(/\s+/g, ' ').slice(0, 90));
});

await step('A-5', async () => {
  await page.locator('tr:has-text("巡检临时路由") .switch input').click({ force: true });
  await page.waitForSelector('tr.off:has-text("巡检临时路由")', { timeout: 8000 });
  const lookup = await waitGateway((l) => l.matched === false);
  const gone = await api('GET', '/api/workbench/sandbox/themes', { token: teacherToken });
  await page.waitForSelector('text=网关已加载工服当前版本', { timeout: 15000 });
  check('A-5', '停用路由后网关不再转发该前缀', lookup.matched === false && gone.status === 404, `匹配 ${lookup.matched}，请求 ${gone.status}`);
});

await step('A-6', async () => {
  await page.locator('tr:has-text("巡检临时路由") button:has-text("删除")').click();
  await page.waitForSelector('tr:has-text("巡检临时路由")', { state: 'detached', timeout: 10000 });
  const list = await api('GET', '/api/common/routes', { token: adminToken });
  check('A-6', '删除路由后工服路由表里不再有它', !list.data.routes.some((r) => r.name === '巡检临时路由'), `剩余 ${list.data.routes.length} 条`);
});

await step('A-7', async () => {
  const denied = await api('POST', '/api/common/routes', { token: teacherToken, body: { name: '越权尝试', prefix: '/api/x', targetService: 'learn' } });
  const bad = await api('POST', '/api/common/routes', { token: adminToken, body: { name: '未知服务', prefix: '/api/zzz', targetService: 'nope' } });
  check('A-7', '后端角色校验：教师不能改路由；目标服务只能是已知服务', denied.status === 403 && bad.status === 400, `教师 ${denied.status}，未知服务 ${bad.status}`);
});

// ---------- 数据字典 ----------
await page.click('.nav-item:has-text("数据字典")');
await page.waitForSelector('.list-item');
await page.click('.list-item:has-text("challenge.level")');
await page.waitForSelector('tr:has-text("入门"), tr:has-text("进阶")');
await shot('admin-03-dicts');

const newChallenge = (difficulty) => api('POST', '/api/learn/challenges', { token: teacherToken, body: { title: '巡检字典验证用挑战', theme: 'canteen', difficulty, rubricId: 'rub_practice', brief: '这是一条用于验证字典生效的临时挑战，验证后会归档。', goal: '验证字典项停用后教师无法再选它。' } });

await step('A-8', async () => {
  await page.click('button:has-text("添加选项")');
  await page.fill('input[placeholder="例如 in_review"]', 'tour_level');
  await page.fill('input[placeholder="例如 评审中"]', '巡检难度');
  await page.click('.modal-foot button.btn-primary');
  await page.waitForSelector('tr:has-text("tour_level")', { timeout: 10000 });
  // 学习服务对字典有 30 秒缓存：新选项最多 30 秒后才被它读到
  let ok = await newChallenge('tour_level');
  for (let i = 0; i < 45 && ok.status !== 200; i++) { await page.waitForTimeout(1000); ok = await newChallenge('tour_level'); }
  check('A-8', '新增字典项后，教师可以用它作为挑战难度（最多 30 秒生效）', ok.status === 200, ok.status === 200 ? `挑战 ${ok.data.id} 的难度标签为 ${ok.data.difficulty}` : JSON.stringify(ok.json));
});

await step('A-9', async () => {
  await page.locator('tr:has-text("tour_level") .switch input').click();
  await page.waitForSelector('tr:has-text("tour_level").off, tr.off:has-text("tour_level")', { timeout: 8000 }).catch(() => {});
  await page.waitForTimeout(32000); // 学习服务对字典有 30 秒缓存
  const rejected = await newChallenge('tour_level');
  check('A-9', '停用字典项后，学习服务拒绝该难度（缓存 30 秒后生效）', rejected.status === 400, `HTTP ${rejected.status} ${rejected.json && rejected.json.message}`);
});

await step('A-10', async () => {
  await page.locator('tr:has-text("tour_level") button:has-text("删除")').click();
  await page.waitForSelector('tr:has-text("tour_level")', { state: 'detached', timeout: 10000 });
  const dicts = await api('GET', '/api/common/dicts', { token: adminToken });
  check('A-10', '删除字典项', !dicts.data.items['challenge.level'].some((i) => i.code === 'tour_level'));
});

// ---------- 账号 ----------
await page.click('.nav-item:has-text("账号")');
await page.waitForSelector('table.table tbody tr');
await shot('admin-04-users');

await step('A-11', async () => {
  await page.click('button:has-text("新增账号")');
  await page.fill('.modal input[maxlength="64"]', '巡检同学');
  await page.fill('.modal input[placeholder^="英文、数字"]', `${RUN_TAG}`);
  await page.fill('.modal .field:has(label:has-text("班级")) input', '巡检2401');
  await page.fill('.modal input[type="password"]', 'tour123');
  await page.click('.modal-foot button.btn-primary');
  await page.waitForSelector(`tr:has-text("${RUN_TAG}")`, { timeout: 10000 });
  const login = await api('POST', '/api/common/auth/login', { body: { username: `${RUN_TAG}`, password: 'tour123' } });
  const mine = login.status === 200 ? await api('GET', '/api/learn/tasks/mine', { token: login.data.token }) : { status: 0 };
  check('A-11', '新增账号后可立即登录业务端并按学生身份访问', login.status === 200 && login.data.user.role === 'student' && mine.status === 200, `登录 ${login.status}，任务接口 ${mine.status}`);
});

await step('A-12', async () => {
  await page.locator(`tr:has-text("${RUN_TAG}") button:has-text("编辑")`).click();
  await page.fill('.modal .field:has(label:has-text("姓名")) input', '巡检同学（已改名）');
  await page.fill('.modal input[type="password"]', 'tour456');
  await page.click('.modal-foot button.btn-primary');
  await page.locator('input[placeholder="按姓名、登录名或班级筛选"]').fill(`${RUN_TAG}`);
  await page.waitForSelector('tr:has-text("巡检同学（已改名）")', { timeout: 10000 });
  const oldPw = await api('POST', '/api/common/auth/login', { body: { username: `${RUN_TAG}`, password: 'tour123' } });
  const newPw = await api('POST', '/api/common/auth/login', { body: { username: `${RUN_TAG}`, password: 'tour456' } });
  check('A-12', '编辑账号可改名并重置密码', oldPw.status !== 200 && newPw.status === 200, `旧密码 ${oldPw.status}，新密码 ${newPw.status}`);
});

await shot('admin-05-users-after');

// ---------- 越权：非管理员进不了控制台 ----------
await step('A-13', async () => {
  await page.evaluate(() => localStorage.removeItem('atlas.admin.token'));
  await page.goto(BASE + '#/login');
  await page.waitForSelector('form.card');
  await page.fill('input[placeholder="例如 admin"]', ACCOUNTS.teacher.username);
  await page.fill('input[placeholder="密码"]', ACCOUNTS.teacher.password);
  await page.click('form button[type=submit]');
  await page.waitForSelector('.note.danger', { timeout: 10000 });
  const stillLogin = await page.locator('form.card').count();
  const users = await api('GET', '/api/common/users', { token: teacherToken });
  check('A-13', '教师账号进不了工服控制台，后端同样拒绝', stillLogin === 1 && users.status === 403, `users 接口 ${users.status}`);
});

await browser.close();
const pass = results.filter((r) => r.ok).length;
console.log(`\n工服界面验收：${pass}/${results.length} 通过；页面问题 ${problems.length} 条`);
for (const p of [...new Set(problems)]) console.log('  ' + p);
fs.writeFileSync(path.join(OUT, '..', 'admin-tour-report.json'), JSON.stringify({ at: new Date().toISOString(), pass, total: results.length, results, problems: [...new Set(problems)] }, null, 2));
process.exit(pass === results.length && problems.length === 0 ? 0 : 1);
