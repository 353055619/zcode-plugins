// 真实浏览器版的六条旅程：全部通过点按钮、填表单完成，每一步用接口读数核对数据变化。
// 需要空白数据：脚本开头会执行 scripts/reset.sh（设置 SKIP_RESET=1 可跳过）。
// 用法：node tests/ui-journeys.mjs      报告写入 docs/ui-journeys-report.json，失败时截图到 docs/screenshots/fail-*.png
import { chromium } from 'playwright-core';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { api, login, ACCOUNTS, GOOD_ANSWERS } from './lib.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const BASE = process.env.ATLAS_FRONTEND || 'http://127.0.0.1:18180';
const SHOTS = path.join(ROOT, 'docs', 'screenshots');
fs.mkdirSync(SHOTS, { recursive: true });

if (!process.env.SKIP_RESET) {
  console.log('>> 重置数据（停止服务、删除数据文件、重新启动）');
  execFileSync('bash', [path.join(ROOT, 'scripts', 'reset.sh')], { stdio: 'ignore' });
}

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const results = [];
const problems = [];
let shotNo = 0;

function check(id, name, ok, detail = '') {
  results.push({ id, name, ok: !!ok, detail: String(detail) });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${id}  ${name}${detail !== '' ? '  → ' + detail : ''}`);
  return !!ok;
}
async function step(name, fn) {
  try { await fn(); }
  catch (e) {
    check(name, name, false, String(e && e.message ? e.message : e).split('\n')[0].slice(0, 220));
    const pages = browser.contexts().flatMap((c) => c.pages()).filter((pg) => pg.url().includes('#/'));
    for (const [i, pg] of pages.entries()) {
      try { await pg.screenshot({ path: path.join(SHOTS, `fail-${name}-${results.length}-${i}.png`), fullPage: false }); } catch { /* 页面已关闭 */ }
    }
  }
}

function watch(page, label) {
  page.on('console', (m) => { if (m.type() === 'error') problems.push(`[console] ${label} ${page.url().replace(BASE, '')} :: ${m.text().slice(0, 200)}`); });
  page.on('pageerror', (e) => problems.push(`[pageerror] ${label} ${page.url().replace(BASE, '')} :: ${String(e).slice(0, 200)}`));
  page.on('response', (r) => { if (r.status() >= 500) problems.push(`[http ${r.status()}] ${label} ${r.url().replace(BASE, '')}`); });
  let inflight = 0;
  let last = Date.now();
  const done = () => { inflight--; last = Date.now(); };
  page.on('request', (q) => { if (q.url().includes('/api/')) inflight++; });
  page.on('requestfinished', done);
  page.on('requestfailed', done);
  // 等接口都回来再继续（哈希切换不会触发 load 事件）
  page.settle = async () => {
    await page.waitForTimeout(150); // 给稍晚才登记的请求事件留一点时间
    for (let i = 0; i < 100; i++) { if (inflight <= 0 && Date.now() - last > 400) return; await page.waitForTimeout(100); }
  };
  page.shot = async (name) => { const file = path.join(SHOTS, `${String(++shotNo).padStart(2, '0')}-${name}.png`); await page.screenshot({ path: file, fullPage: true }); };
}

async function session(acc) {
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  watch(page, acc.name);
  await page.goto(BASE + '/#/login');
  await page.waitForSelector('.quick-item');
  await page.click(`.quick-item:has-text("${acc.name}")`);
  await page.click('form button.btn-primary');
  await page.waitForSelector('.shell', { timeout: 15000 });
  await page.settle();
  return page;
}
async function go(page, hash, sel) {
  await page.goto(BASE + '/#' + hash);
  if (sel) await see(page, sel);
  await page.settle();
}
// 等元素出现 / 消失；超时的报错里带上选择器与页面，方便定位
async function see(page, sel) {
  try { await page.waitForSelector(sel, { state: 'visible', timeout: 20000 }); }
  catch { throw new Error(`在 ${page.url().replace(BASE, '')} 等待「${sel}」超时`); }
}
async function gone(page, sel) {
  try { await page.waitForSelector(sel, { state: 'detached', timeout: 20000 }); }
  catch { throw new Error(`在 ${page.url().replace(BASE, '')} 等待「${sel}」消失超时`); }
}

// 点一个会发起写操作的按钮，并等到对应接口真实返回（不依赖转瞬即逝的轻提示）
async function act(page, selector, urlPart) {
  const [resp] = await Promise.all([
    page.waitForResponse((r) => r.url().includes(urlPart) && r.request().method() === 'POST'),
    typeof selector === 'string' ? page.click(selector) : selector(),
  ]);
  await page.settle();
  const body = await resp.json().catch(() => ({}));
  if (resp.status() !== 200 || body.ok === false) throw new Error(`${urlPart} 返回 HTTP ${resp.status()}：${body.message || ''}`);
  return body.data;
}

// ---------- 通用操作 ----------
async function answerDiagnostic(page, pickIndex = () => 0) {
  await see(page, 'h1:has-text("起点诊断")');
  await page.settle();
  for (let i = 0; i < 5; i++) {
    await page.locator('label.radio').nth(pickIndex(i)).click();
    if (i < 4) await page.click('button:has-text("下一题")');
    else await page.click('button:has-text("提交诊断")');
    await page.settle();
  }
  await see(page, '.card-title:has-text("诊断结果")');
}
async function claim(page, titlePart) {
  await go(page, '/challenges', '.challenge');
  await page.locator('.challenge', { hasText: titlePart }).locator('button:has-text("领取挑战")').click();
}
async function mine(token) {
  const r = await api('GET', '/api/learn/projects/mine', { token });
  return r.data[0] ? (await api('GET', `/api/learn/projects/${r.data[0].id}`, { token })).data : null;
}
async function delegate(page, button, waitSel) {
  await act(page, `button:has-text("${button}")`, '/agent-tasks');
  await see(page, waitSel);
  await page.settle();
}
async function setParam(page, label, value) {
  const box = page.locator('.param', { has: page.locator('label', { hasText: label }) }).first();
  const range = box.locator('input[type=range]');
  if (await range.count()) {
    await range.evaluate((el, v) => { el.value = String(v); el.dispatchEvent(new Event('input', { bubbles: true })); }, value);
  } else {
    await box.locator('select').selectOption(String(value));
  }
}
// 点「运行并保存」并等到这次运行的真实响应回来（页面上可能已有上一次的结果，不能只看元素出现）
async function clickRun(page, text) {
  const [resp] = await Promise.all([
    page.waitForResponse((r) => r.url().includes('/api/learn/sandbox/run') && r.request().method() === 'POST'),
    page.click(`button:has-text("${text}")`),
  ]);
  await page.settle();
  if (resp.status() !== 200) throw new Error(`沙盘运行失败 HTTP ${resp.status()}`);
  await see(page, '.kpi');
  return resp.json();
}
async function runSaved(page, scenario) {
  await page.click(`.scn:has-text("${scenario}")`);
  await page.settle();
  const r = await clickRun(page, '运行并保存');
  if (!r.data.saved) throw new Error('运行没有保存成功');
  await see(page, `h3:has-text("${scenario} · 运行结果")`);
}
async function savePlan(page, { title, summary, reason }) {
  await go(page, planUrl(page), 'form');
  await page.fill('input[placeholder^="例如：加入实时校正"]', title);
  await page.fill('textarea[placeholder^="你调了哪些参数"]', summary);
  if (await page.locator('textarea[placeholder^="上一版哪里不行"]').count()) await page.fill('textarea[placeholder^="上一版哪里不行"]', reason || '上一版在突发周缺餐，需要补充机动产能。');
  await act(page, 'button:has-text("保存方案")', '/plans');
  await page.settle();
}
function planUrl(page) { return `/projects/${page.pid}/plan`; }

const tok = {};
for (const k of ['student', 'student3', 'student2']) tok[k] = await login(ACCOUNTS[k]);
tok.teacher = await login(ACCOUNTS.teacher);

// ================= 旅程①：教师发布挑战 → 学生领取 → 诊断与学习计划 =================
const T = await session(ACCOUNTS.teacher);
await step('J1', async () => {
  await go(T, '/teaching/challenges', '.page.split');
  await T.locator('.item', { hasText: '热水少耗' }).first().click();
  await see(T, 'form button:has-text("发布")');
  await act(T, 'form button:has-text("发布")', '/publish');
  await gone(T, 'form button:has-text("发布")');
  const hall = await api('GET', '/api/learn/challenges', { token: tok.student2 });
  check('J1-1', '教师在界面发布「宿舍热水」挑战', hall.data.some((c) => c.id === 'ch_hotwater' && c.status === 'published'), hall.data.find((c) => c.id === 'ch_hotwater')?.status);

  const S2 = await session(ACCOUNTS.student2);
  await claim(S2, '热水少耗');
  await answerDiagnostic(S2);
  const planItems = await S2.locator('.task-list .task').count();
  check('J1-2', '学生领取后完成 5 题起点诊断，看到个性化学习计划', planItems >= 1, `计划 ${planItems} 项`);
  await go(S2, '/today', '.page');
  const badge = await S2.locator('.badge.accent:has-text("学习计划")').count();
  check('J1-3', '学习计划出现在学生「今日任务」里', badge >= 1, `${badge} 项带「学习计划」标记`);
  const tasks = await api('GET', '/api/learn/tasks/mine', { token: tok.student2 });
  check('J1-4', '后端：任务已落库，项目进入进行中', tasks.data.filter((t) => t.source === 'plan' && t.status === 'todo').length >= 1 && (await mine(tok.student2)).status === 'active', `计划任务 ${tasks.data.filter((t) => t.source === 'plan').length} 条，项目状态 ${(await mine(tok.student2)).status}`);
  await S2.shot('j1-today-plan');
  await S2.context().close();
});

// ================= 旅程②：假设 → 研究员 → 质疑者 → 查证 → 裁决 =================
const S = await session(ACCOUNTS.student);
await step('J2', async () => {
  await claim(S, '食堂浪费');
  await answerDiagnostic(S);
  S.pid = (await mine(tok.student)).id;
  await go(S, `/projects/${S.pid}/collaborate`, 'textarea');
  const hyp = '按近 7 天平均客流备餐，可以把剩余餐食减少 30% 以上，且排队不变长。';
  await S.fill('textarea[placeholder^="例如：按近 7 天"]', hyp);
  await act(S, 'button:has-text("记录假设")', '/hypotheses');
  await see(S, '.hyp');
  check('J2-1', '学生写下带数字目标的第一条假设', (await mine(tok.student)).hypotheses.length === 1);

  await delegate(S, '分析我的假设', '.agent-task:has-text("研究员")');
  const basis = await S.locator('.agent-task:has-text("研究员") .basis').count();
  check('J2-2', '委托研究员：产出带依据的发现', basis >= 3, `${basis} 处依据引用`);

  await delegate(S, '质疑这条假设', '.ce');
  const ce = await S.locator('.ce').count();
  check('J2-3', '委托质疑者：给出反例与验证方法', ce >= 1 && (await S.locator('.ce button:has-text("去沙盘验证")').count()) === ce, `${ce} 个反例，均附「去沙盘验证」`);

  await delegate(S, '方案寻优', '.suggestion');
  const expected = await S.locator('.suggestion .row-between span').first().innerText();
  check('J2-4', '委托策略师：给出常规周看起来最优的参数', expected.includes('%'), expected.replace(/\s+/g, ' ').slice(0, 60));

  await clickRun(S, '在突发客流周运行');
  await see(S, 'h3:has-text("突发客流周 · 运行结果")');
  const failed = await S.locator('.card-head .badge.red').first().innerText();
  const surgeUnserved = await S.locator('.kpi').nth(2).locator('.value').innerText();
  check('J2-5', '学生在突发周运行策略师方案：约束未满足（漂亮数字站不住）', failed.includes('未满足') && parseFloat(surgeUnserved) > 1.5, `${failed}，未就餐 ${surgeUnserved.replace('\n', '')}`);
  await S.shot('j2-strategist-surge');

  await go(S, `/projects/${S.pid}/collaborate`, '.agent-task');
  await S.locator('.agent-task', { hasText: '策略师' }).locator('button:has-text("裁决")').click();
  await see(S, '.modal');
  await S.click('.modal label.radio:has-text("驳回")');
  await S.fill('.modal textarea', '突发周未就餐比例超过上限，策略师只在常规周寻优，我驳回并自己加入机动产能。');
  await S.locator('.modal .check input[type=checkbox]').first().check();
  await act(S, '.modal button:has-text("提交裁决")', '/verdict');
  await gone(S, '.modal');
  await S.settle();
  const badge = await S.locator('.agent-task', { hasText: '策略师' }).locator('.card-head .badge').last().innerText();
  const tl = await api('GET', `/api/learn/projects/${S.pid}/timeline`, { token: tok.student });
  const verdict = tl.data.find((e) => e.type === 'agent_verdict');
  check('J2-6', '学生用沙盘证据驳回策略师，理由与证据记入关键判断', badge.includes('驳回') && verdict && verdict.evidence.length === 1 && verdict.evidence[0].passed === false, verdict ? `证据 ${verdict.evidence.length} 条（${verdict.evidence[0].scenarioName}·${verdict.evidence[0].passed ? '满足' : '未满足'}）` : '无裁决记录');
});

// ================= 旅程③：运行沙盘 → 发现约束冲突 → 修订方案 → 对比两版 =================
await step('J3', async () => {
  await go(S, planUrl(S), 'form');
  const chips = await S.locator('form .note').first().innerText();
  check('J3-1', '方案版本页带入沙盘当前参数（策略师方案）', chips.includes('按近 7 天滚动'), chips.replace(/\s+/g, ' ').slice(0, 70));
  await S.fill('input[placeholder^="例如：加入实时校正"]', '按策略师建议');
  await S.fill('textarea[placeholder^="你调了哪些参数"]', '采用策略师在常规周寻优的参数：滚动预测、少备餐、精简菜品。');
  await act(S, 'button:has-text("保存方案")', '/plans');
  await see(S, '.card:has(h3:has-text("服务端对 v1 的三情境检查")) .badge.red');
  const red = await S.locator('.card:has(h3:has-text("服务端对 v1 的三情境检查")) .badge.red').count();
  check('J3-2', '保存 v1：服务端三情境检查提示突发周未满足', red >= 1, `${red} 个情境未满足`);

  await go(S, `/projects/${S.pid}/sandbox`, '.param');
  await S.click('.scn:has-text("突发客流周")');
  for (const [label, value] of [['备餐预测方式', 'realtime'], ['备餐系数', 1.0], ['安全缓冲', 0.03], ['每时段分批备餐次数', 4], ['高峰机动产能', 0.3], ['服务窗口投入', 0.2], ['菜品精简比例', 0.2]]) await setParam(S, label, value);
  const run = await clickRun(S, '运行并保存');
  await see(S, 'h3:has-text("突发客流周 · 运行结果")');
  const ok = await S.locator('.card-head .badge.green').first().innerText();
  check('J3-3', '调参后突发周约束全部满足', ok.includes('全部满足'), ok);
  await S.shot('j3-sandbox-robust');

  await savePlan(S, { title: '加入实时校正与机动产能', summary: '改为实时校正，预留 30% 高峰机动产能，窗口投入提高到 20%，用少量剩余换取突发周不缺餐。', reason: 'v1 在突发周缺餐率超约束，原因是预测看不到突发且没有机动产能。' });
  await see(S, '.note.ok:has-text("三个情境都站得住")');
  check('J3-4', '修订为 v2 并写明原因：服务端确认三情境都站得住', true);
  let p = await mine(tok.student);
  check('J3-5', '后端：v2 成为当前方案，v1 被取代', p.plans.length === 2 && p.currentPlan.versionNo === 2 && p.plans.find((v) => v.versionNo === 1).status !== 'current', `共 ${p.plans.length} 版，当前 v${p.currentPlan.versionNo}`);

  const cmp = await S.locator('.card:has(h3:has-text("对比两个版本")) table').innerText();
  check('J3-6', '页面上并排对比 v1 与 v2 三个情境的指标', cmp.includes('v1') && cmp.includes('v2') && cmp.includes('未满足') && cmp.includes('满足'), cmp.replace(/\s+/g, ' ').slice(0, 90));
  const apiCmp = await api('GET', `/api/learn/projects/${S.pid}/plans/compare?planA=${p.plans.find((v) => v.versionNo === 1).id}&planB=${p.plans.find((v) => v.versionNo === 2).id}`, { token: tok.student });
  check('J3-7', '后端：对比接口返回两版三情境结果，v1 突发周未通过、v2 通过', apiCmp.data.planA.scenarios[1].passed === false && apiCmp.data.planB.scenarios.every((s) => s.passed));
  await S.shot('j3-plans-compare');

  await go(S, `/projects/${S.pid}/sandbox`, '.param');
  for (const sc of ['常规周', '突发客流周', '供应波动周']) await runSaved(S, sc);
  p = await mine(tok.student);
  check('J3-8', '用 v2 参数在三个情境各保存一条运行记录', (await api('GET', `/api/learn/projects/${S.pid}/runs`, { token: tok.student })).data.filter((r) => r.planId === p.currentPlan.id).length === 3);
});

// ================= 旅程④：教师看到班级误区 → 发起微任务 → 学生完成 → 教师看到变化 =================
await step('J4', async () => {
  const S3 = await session(ACCOUNTS.student3);
  await claim(S3, '食堂浪费');
  await answerDiagnostic(S3, () => 2);
  S3.pid = (await mine(tok.student3)).id;
  await go(S3, `/projects/${S3.pid}/collaborate`, 'textarea');
  await S3.fill('textarea[placeholder^="例如：按近 7 天"]', '我觉得让 AI 来优化就能省很多');
  await act(S3, 'button:has-text("记录假设")', '/hypotheses');
  await see(S3, '.hyp');
  await delegate(S3, '方案寻优', '.suggestion');
  await S3.locator('.agent-task', { hasText: '策略师' }).locator('button:has-text("裁决")').click();
  await see(S3, '.modal');
  await S3.click('.modal label.radio:has-text("采纳")');
  await S3.fill('.modal textarea', '数字很漂亮，直接采纳。');
  await act(S3, '.modal button:has-text("提交裁决")', '/verdict');
  await gone(S3, '.modal');

  await go(T, '/teaching/insights', '.page');
  await see(T, '.card:has-text("未验证即采纳") table tr');
  const mis = T.locator('.card', { hasText: '未验证即采纳' }).first();
  const still = await mis.locator('.card-head b').first().innerText();
  check('J4-1', '教师端自动识别出「未验证即采纳」的误区', still.trim() === '1', `${still.trim()} 人仍在`);
  await mis.locator('button:has-text("发起针对性微任务")').click();
  await see(T, '.modal');
  await act(T, '.modal button:has-text("下发")', '/interventions');
  await see(T, '.card:has(h3:has-text("干预详情"))');
  const base = await T.locator('.kpi:has-text("干预前仍在误区") .value').innerText();
  check('J4-2', '教师发起针对性微任务，干预前基线为 1 人', base.trim().startsWith('1'), `基线 ${base.replace(/\s+/g, '')}`);

  await go(S3, '/today', '.page');
  await see(S3, '.task:has-text("教师微任务")');
  await S3.locator('.task', { hasText: '教师微任务' }).locator('a:has-text("去完成")').click();
  await see(S3, 'h1');
  await see(S3, 'label.radio');
  let done = false;
  for (let i = 0; i < 4 && !done; i++) {
    await S3.locator('label.radio').nth(i).click();
    await act(S3, 'button:has-text("提交答案")', '/complete');
    await S3.settle();
    done = (await S3.locator('.note.ok:has-text("答对了")').count()) > 0;
  }
  check('J4-3', '学生在今日任务里完成教师微任务', done, done ? '提示「答对了」' : '四次均未答对');
  await S3.shot('j4-micro-task-done');
  await S3.context().close();

  await go(T, '/teaching/insights', '.page');
  await T.locator('.card:has(h3:has-text("已发起的干预")) .item').first().click();
  await see(T, '.card:has(h3:has-text("干预详情"))');
  await T.settle();
  const finished = await T.locator('.kpi:has-text("已完成微任务") .value').innerText();
  const remain = await T.locator('.kpi:has-text("全班仍在该误区") .value').innerText();
  check('J4-4', '教师看到变化：微任务完成，误区消除', finished.replace(/\s+/g, '').startsWith('1') && remain.replace(/\s+/g, '').startsWith('0'), `已完成 ${finished.replace(/\s+/g, '')}，仍在误区 ${remain.replace(/\s+/g, '')}`);
  await T.shot('j4-insight-after');
});

// ================= 旅程⑤：提交作品与证据 → 退回 → 修改重交 → 复核 =================
await step('J5', async () => {
  await go(S, `/projects/${S.pid}/submit`, 'label.check input[type=checkbox]');
  const boxes = S.locator('label.check input[type=checkbox]');
  const n = await boxes.count();
  for (let i = 0; i < n; i++) await boxes.nth(i).check();
  await S.fill('textarea[placeholder^="你的方案最想"]', '三个情境都跑过，突发周靠机动产能兜底。');
  await act(S, 'button:has-text("提交给教师")', '/submissions');
  await see(S, '.note.info:has-text("作品已提交")');
  check('J5-1', '学生附三条运行证据提交作品', n === 3 && (await mine(tok.student)).status === 'submitted', `${n} 条证据，项目状态 ${(await mine(tok.student)).status}`);

  await go(T, '/teaching/reviews', '.page.split');
  await see(T, '.item:has-text("李明")');
  await T.locator('.item', { hasText: '李明' }).first().click();
  await see(T, 'h3:has-text("学生的关键判断")');
  const decisions = await T.locator('.tl-item').count();
  check('J5-2', '教师在评审页看到学生的方案、证据与关键判断', decisions >= 3, `${decisions} 条关键判断`);
  await T.shot('j5-teacher-review');
  await T.fill('textarea[placeholder^="退回时必须写意见"]', '方案说明没有解释为什么选 30% 机动产能，请补充依据并重交。');
  await act(T, 'button:has-text("退回修改")', '/review');
  await see(T, '.note.danger:has-text("已退回")');

  // 像真实使用那样先离开再回来（今日任务里也能看到修改任务）
  await go(S, '/today', '.page');
  see(S, '.task:has-text("修改重交")');
  await go(S, `/projects/${S.pid}/submit`, '.page');
  const note = await S.locator('.note.danger').first().innerText();
  const tasks = await api('GET', '/api/learn/tasks/mine', { token: tok.student });
  check('J5-3', '学生看到退回意见，并收到修改任务', note.includes('教师退回了') && tasks.data.some((t) => t.kind === 'revise' && t.status === 'todo'), note.replace(/\s+/g, ' ').slice(0, 50));

  await savePlan(S, { title: '补充依据的方案', summary: '沿用稳健参数，并补充说明：30% 机动产能覆盖突发周 35% 的客流增量，20% 窗口投入把排队压回现状以下。', reason: '教师要求补充机动产能与窗口投入的选择依据。' });
  await see(S, '.ver:has-text("v3")');
  await go(S, `/projects/${S.pid}/sandbox`, '.param');
  for (const sc of ['常规周', '突发客流周', '供应波动周']) await runSaved(S, sc);
  await go(S, `/projects/${S.pid}/submit`, 'label.check input[type=checkbox]');
  const ev = S.locator('label.check input[type=checkbox]');
  const m = await ev.count();
  for (let i = 0; i < m; i++) await ev.nth(i).check();
  await act(S, 'button:has-text("提交给教师")', '/submissions');
  await see(S, '.note.info:has-text("作品已提交")');
  check('J5-4', '学生修订为 v3、重新跑证据后重交', m === 3 && (await mine(tok.student)).status === 'submitted', `${m} 条证据，当前 v${(await mine(tok.student)).currentPlan.versionNo}`);

  await go(T, '/teaching/reviews', '.page.split');
  await see(T, '.item:has-text("李明")');
  await T.locator('.item', { hasText: '李明' }).first().click();
  await see(T, 'button:has-text("评审通过")');
  await T.fill('textarea[placeholder^="退回时必须写意见"]', '依据充分，三情境都站得住，可以参加答辩。');
  await act(T, 'button:has-text("评审通过")', '/review');
  await see(T, '.note.ok:has-text("评审通过")');
  const p = await mine(tok.student);
  check('J5-5', '教师复核通过：项目进入待答辩', p.status === 'reviewed', `项目状态 ${p.status}`);
});

// ================= 旅程⑥：关闭 AI 答辩 → 按量规评估 → 签发凭证 → 能力档案 =================
await step('J6', async () => {
  // 像真实使用那样：从今日任务里的「参加新情境答辩」进入
  await go(S, '/today', '.page');
  see(S, '.task:has-text("参加新情境答辩")');
  await S.locator('.task', { hasText: '参加新情境答辩' }).locator('a:has-text("去完成")').click();
  see(S, 'button:has-text("开始答辩")');
  await act(S, 'button:has-text("开始答辩")', '/defenses/start');
  await see(S, '.q');
  const did = S.url().split('/defense/')[1];
  check('J6-1', '学生开启新情境答辩，拿到 5 道题', (await S.locator('.q').count()) === 5 && S.url().includes('/defense/'), `答辩 ${did}`);

  await go(S, `/projects/${S.pid}/collaborate`, '.page');
  const off = await S.locator('.note.danger').first().innerText();
  const disabled = await S.locator('button:has-text("分析我的假设")').isDisabled();
  const attempt = await api('POST', `/api/learn/projects/${S.pid}/agent-tasks`, { token: tok.student, body: { agent: 'researcher', taskType: 'analyze_hypothesis' } });
  check('J6-2', '答辩期间 AI 辅助关闭：界面停用委托，后端也拒绝', off.includes('已关闭') && disabled && attempt.status !== 200, `界面按钮${disabled ? '已' : '未'}停用，绕过界面直接请求 ${attempt.status} ${attempt.json.message || ''}`);

  await go(S, `/defense/${did}`, '.q');
  const q = S.locator('.q');
  await q.nth(0).locator('textarea').fill(GOOD_ANSWERS.q1);
  await q.nth(1).locator('textarea').fill(GOOD_ANSWERS.q2);
  await q.nth(2).locator('input').fill(GOOD_ANSWERS.q3);
  await q.nth(3).locator('label.radio').nth(Number(GOOD_ANSWERS.q4)).click();
  await q.nth(4).locator('textarea').fill(GOOD_ANSWERS.q5);
  await S.shot('j6-defense-answered');
  await act(S, 'button:has-text("提交答辩")', '/defenses/');
  await see(S, '.card-title:has-text("答辩评分")');
  const level = await S.locator('h2:has-text("综合水平")').innerText();
  const hits = await S.locator('.chip:has(svg)').count();
  check('J6-3', '提交后按量规逐维评分，并展示逐题要点命中', (await S.locator('.kpi').count()) === 4 && hits >= 5, `${level}，${hits} 个要点核对标记`);

  await go(T, '/teaching/defenses', '.page.split');
  await see(T, '.item:has-text("李明")');
  await T.locator('.item', { hasText: '李明' }).first().click();
  await see(T, 'h3:has-text("签发能力凭证")');
  await T.shot('j6-teacher-defense');
  await T.fill('textarea[placeholder^="写在凭证上"]', '新情境下能独立拆解前提并做出取舍。');
  await act(T, 'button:has-text("确认签发")', '/sign');
  await see(T, '.note.ok:has-text("已签发")');
  const code = (await T.locator('.note.ok b').first().innerText()).replace('已签发', '').trim();
  const verify = await api('GET', `/api/assess/credentials/verify?code=${encodeURIComponent(code)}`);
  check('J6-4', '教师复核并签发能力凭证，编号可公开核验', verify.status === 200 && verify.data.valid !== false, `${code} 核验 ${verify.status}`);

  await go(S, '/profile', '.page');
  await see(S, '.card:has(h3:has-text("能力凭证"))');
  const text = await S.locator('.card:has(h3:has-text("能力凭证"))').innerText();
  const overall = await S.locator('.page-head .badge').last().innerText();
  check('J6-5', '学生在能力档案看到凭证与四级量规综合水平', text.includes(code) && overall.length > 0, `${overall}`);
  await S.shot('j6-profile-credentialed');

  await go(S, '/today', '.page');
  const next = await S.locator('.task', { hasText: '查看能力档案' }).count();
  const nextChallenge = await api('GET', '/api/learn/challenges', { token: tok.student });
  check('J6-6', '凭证签发后，今日任务引导领取下一个挑战', next === 1 && nextChallenge.data.filter((c) => c.status === 'published' && !c.myProjectId).length >= 1, `可领取挑战 ${nextChallenge.data.filter((c) => c.status === 'published' && !c.myProjectId).length} 个`);
});

await browser.close();
const pass = results.filter((r) => r.ok).length;
console.log(`\n浏览器六条旅程：${pass}/${results.length} 通过；页面问题 ${problems.length} 条`);
for (const p of [...new Set(problems)]) console.log('  ' + p);
fs.writeFileSync(path.join(ROOT, 'docs', 'ui-journeys-report.json'), JSON.stringify({ at: new Date().toISOString(), pass, total: results.length, results, problems: [...new Set(problems)] }, null, 2));
process.exit(pass === results.length && problems.length === 0 ? 0 : 1);
