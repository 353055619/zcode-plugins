#!/usr/bin/env node
// 写入一套演示数据：四名学生各自做到不同阶段，教师端各个队列里都有东西可看、可操作。
//
//   李明    食堂   全程走完：假设 → 委托三个 Agent → 带证据驳回 → 两版方案 → 提交被退回 → 重交通过 → 答辩 → 已签发凭证
//   赵雨桐  热水   做到「作品待评审」：教师可以退回或通过
//   陈浩    食堂   模糊假设 + 不看证据直接采纳策略师 → 被识别出误区，教师已下发微任务，等他完成
//   孙倩    图书馆 做到「答辩待签发」：教师可以逐维调整后签发
//
// 用法：node scripts/seed-demo.mjs    （通常由 scripts/reset.sh --seed 在重置后调用；要求服务已启动且数据是空的）
import { api, login, ACCOUNTS, journey1, journey3, journey5, journey6, runSandbox, TRAP_PARAMS } from '../tests/lib.mjs';

const T = {};
for (const [k, acc] of Object.entries(ACCOUNTS)) T[k] = await login(acc);
T.teacher2 = await login({ username: 'teacher2', password: 'teacher2' }); // 第二位教师，负责图书馆挑战的评审
const CN = { normal: '常规周' };
const spikeWord = { canteen: '突发客流', hotwater: '寒潮', library: '考试周' };

async function must(r, what) {
  if (r.status !== 200) throw new Error(`${what}失败：HTTP ${r.status} ${JSON.stringify(r.json).slice(0, 240)}`);
  return r.data;
}
const metaOf = async (token, theme) => must(await api('GET', `/api/learn/sandbox/themes/${theme}`, { token }), '读取主题');

/** 三个情境各跑一次并保存，归到指定方案版本下，返回运行 ID。 */
async function evidenceRuns(token, project, meta, params, planId, prefix) {
  const ids = [];
  for (const sc of meta.scenarios) {
    const r = await runSandbox(token, project.id, params, sc.code, { planId, label: `${prefix} · ${sc.name}` });
    ids.push(r.runId);
  }
  return ids;
}

/** 在一组候选里找出三个情境都能过的参数（试运行不保存）。 */
async function findRobust(token, project, meta) {
  const codes = meta.scenarios.map((s) => s.code);
  for (const ratio of [1.0, 0.98, 1.02]) {
    for (const buffer of [0.03, 0.06]) {
      for (const serviceInvest of [0.2, 0.3]) {
        const params = { forecast: 'realtime', ratio, buffer, batches: 4, surgeReserve: 0.3, serviceInvest, simplify: 0.2 };
        let ok = true;
        for (const code of codes) {
          const r = await runSandbox(token, project.id, params, code, { save: false });
          if (!r.result.passed) { ok = false; break; }
        }
        if (ok) return params;
      }
    }
  }
  throw new Error(`主题 ${meta.code} 没找到三个情境都通过的参数`);
}

/**
 * 一名学生的标准前半程：领取 + 诊断 → 写假设 → 委托研究员、质疑者、策略师 → 裁决。
 * verdict = reject 时附上策略师方案在突发情境下的运行证据；adopt 时不看证据直接采纳。
 */
async function firstHalf(studentKey, { challengeId, hypothesis, verdict, answers, note }) {
  const s = T[studentKey];
  const j1 = await journey1(T, { challengeId, student: studentKey, answers });
  const project = j1.project;
  const meta = await metaOf(s, project.challenge.theme);
  const spike = meta.scenarios[1];
  const hyp = await must(await api('POST', `/api/learn/projects/${project.id}/hypotheses`, { token: s, body: { text: hypothesis.text, metric: hypothesis.metric } }), '记录假设');
  for (const [agent, taskType] of [['researcher', 'analyze_hypothesis'], ['questioner', 'challenge_hypothesis'], ['strategist', 'optimize']]) {
    await must(await api('POST', `/api/learn/projects/${project.id}/agent-tasks`, { token: s, body: { agent, taskType, hypothesisId: hyp.id } }), `委托 ${agent}`);
  }
  const tasks = await must(await api('GET', `/api/learn/projects/${project.id}/agent-tasks`, { token: s }), '读取委托');
  const strat = tasks.find((t) => t.agent === 'strategist');
  const spikeRun = verdict === 'reject'
    ? (await runSandbox(s, project.id, strat.output.suggestion.params, spike.code, { label: `策略师方案 · ${spike.name}`, agentTaskId: strat.id })).runId
    : null;
  await must(await api('POST', `/api/learn/agent-tasks/${strat.id}/verdict`, {
    token: s,
    body: { verdict, reasoning: note, evidenceRunIds: spikeRun ? [spikeRun] : [] },
  }), '裁决');
  const detail = await must(await api('GET', `/api/learn/projects/${project.id}`, { token: s }), '读取项目');
  return { s, project: detail, meta, hyp, strat, spikeRun };
}

/** 两版方案：v1 照策略师建议（只在常规情境好看），v2 三个情境都站得住。 */
async function twoVersions(ctx, { v1Title, v2Title, v2Reason }) {
  const { s, project, meta, hyp, strat } = ctx;
  const v1 = await must(await api('POST', `/api/learn/projects/${project.id}/plans`, { token: s, body: { title: v1Title, summary: '采用策略师在常规周寻优的参数：滚动预测、少备一点、精简品类。', params: strat.output.suggestion.params, hypothesisIds: [hyp.id] } }), '保存 v1');
  await evidenceRuns(s, project, meta, strat.output.suggestion.params, v1.id, 'v1');
  const robust = await findRobust(s, project, meta);
  const v2 = await must(await api('POST', `/api/learn/projects/${project.id}/plans`, { token: s, body: { title: v2Title, summary: '改为实时校正，预留高峰机动产能并提高服务投入，用少量剩余换取突发情境不出现缺口。', params: robust, revisionReason: v2Reason, hypothesisIds: [hyp.id] } }), '保存 v2');
  const runIds = await evidenceRuns(s, project, meta, robust, v2.id, 'v2');
  return { v1, v2, runIds, robust };
}

/** 按主题的标签与数据生成一份像样的答辩作答（数值题取自该情境的估算事实）。 */
function defenseAnswers(meta) {
  const L = meta.paramLabels;
  const spike = meta.scenarios[1];
  const fact = meta.defenseFacts[1];
  return {
    q1: `「${spike.name}」让${spikeWord[meta.code] || '需求'}在 ${fact.slot} 这个时段比平时多出不少（约 ${Math.round((fact.demandFactor - 1) * 100)}%）。我首先守住${meta.waitLabel}不高于现状，以及${meta.unservedLabel}不超过上限。`,
    q2: `把${L.surgeReserve}从 0 调到 25%，客流集中时启用机动产能，代价是加急带来的成本上升；再把${L.forecast}改成实时校正，并把${L.ratio}降到 1.0 附近、多分几批安排，人工会略增。`,
    q3: String(fact.expectedDemand),
    q4: '1',
    q5: `盯住${meta.waitLabel}，超过 6 分钟就要改；还有${meta.unservedLabel}占比，超过 1.5% 就要改。`,
  };
}

const say = (m) => console.log(`  ${m}`);
const started = Date.now();

// ---------- 李明：全程 ----------
say('李明（食堂）：走完六条旅程');
await journey1(T, { challengeId: 'ch_canteen', student: 'student', answers: { q1: 1, q2: 0, q3: 1, q4: 3, q5: 1 } });
{
  const s = T.student;
  const project = (await api('GET', '/api/learn/projects/mine', { token: s })).data.find((p) => p.challengeId === 'ch_canteen');
  const hyp = await must(await api('POST', `/api/learn/projects/${project.id}/hypotheses`, { token: s, body: { text: '按近 7 天平均客流备餐，可以把剩余餐食减少 30% 以上，且排队不变长。', metric: '常规周剩余餐食、平均排队时间' } }), '李明记录假设');
  for (const [agent, taskType] of [['researcher', 'analyze_hypothesis'], ['questioner', 'challenge_hypothesis'], ['strategist', 'optimize']]) {
    await must(await api('POST', `/api/learn/projects/${project.id}/agent-tasks`, { token: s, body: { agent, taskType, hypothesisId: hyp.id } }), `李明委托 ${agent}`);
  }
  const strat = (await must(await api('GET', `/api/learn/projects/${project.id}/agent-tasks`, { token: s }), '读取委托')).find((t) => t.agent === 'strategist');
  const surge = await runSandbox(s, project.id, strat.output.suggestion.params, 'surge', { label: '策略师方案 · 突发客流周', agentTaskId: strat.id });
  await must(await api('POST', `/api/learn/agent-tasks/${strat.id}/verdict`, { token: s, body: { verdict: 'reject', reasoning: '突发周未就餐比例超过上限，策略师只在常规周寻优，我驳回并自己加入机动产能。', evidenceRunIds: [surge.runId] } }), '李明裁决');
  const detail = await must(await api('GET', `/api/learn/projects/${project.id}`, { token: s }), '读取李明的项目');
  const j3 = await journey3(T, { project: detail, v1Params: TRAP_PARAMS });
  const runs = await must(await api('GET', `/api/learn/projects/${project.id}/runs`, { token: s }), '读取运行');
  const evidence = runs.filter((r) => r.planId === j3.v2.id).map((r) => r.id);
  const j5 = await journey5(T, { project: detail, plan: j3.v2, evidenceRunIds: evidence });
  const j6 = await journey6(T, { project: detail });
  say(`  → 已签发凭证 ${j6.signed.credential.code}，方案 ${j3.v2.versionNo} → v${j5.plan.versionNo}`);
}

// ---------- 赵雨桐：做到待评审 ----------
say('赵雨桐（热水）：做到作品待评审');
{
  const ctx = await firstHalf('student2', {
    challengeId: 'ch_hotwater',
    hypothesis: { text: '按固定时间表整箱加热，夜里剩余的热水靠余热回收就能把能耗降两成，晚高峰也不会断供。', metric: '多余热水、平均等水时间' },
    verdict: 'reject',
    note: '寒潮那天等水时间超过现状，策略师的方案只看了常规周，我驳回并加上机动加热。',
    answers: { q1: 0, q2: 1, q3: 0, q4: 2, q5: 0 },
  });
  const { v2, runIds } = await twoVersions(ctx, { v1Title: '按策略师建议', v2Title: '加机动加热与实时校正', v2Reason: 'v1 在寒潮来袭时等水时间超标，没有机动产能兜底。' });
  const sub = await must(await api('POST', '/api/assess/submissions', { token: ctx.s, body: { projectId: ctx.project.id, planId: v2.id, evidenceRunIds: runIds, note: '三个情境都跑过了，寒潮那天靠机动加热顶住。' } }), '赵雨桐提交');
  say(`  → 作品待评审（第 ${sub.round} 次，v${v2.versionNo}）`);
}

// ---------- 陈浩：误区 + 微任务 ----------
say('陈浩（食堂）：不验证就采纳，等微任务');
{
  const ctx = await firstHalf('student3', {
    challengeId: 'ch_canteen',
    hypothesis: { text: '我觉得让 AI 来优化就能省很多' },
    verdict: 'adopt',
    note: '数字很漂亮，直接采纳。',
    answers: { q1: 2, q2: 2, q3: 0, q4: 0, q5: 2 },
  });
  const v1 = await must(await api('POST', `/api/learn/projects/${ctx.project.id}/plans`, { token: ctx.s, body: { title: '直接用策略师的方案', summary: '策略师说常规周能减 57%，我就用这组参数。', params: ctx.strat.output.suggestion.params, hypothesisIds: [ctx.hyp.id] } }), '陈浩保存 v1');
  await evidenceRuns(ctx.s, ctx.project, ctx.meta, ctx.strat.output.suggestion.params, v1.id, 'v1');
  // 教师从误区列表里发现他，下发一道针对性微任务
  const mis = (await must(await api('GET', '/api/assess/insights/misconceptions', { token: T.teacher }), '读取误区')).find((m) => m.code === 'blind-adopt');
  const tpl = (await must(await api('GET', '/api/assess/insights/templates', { token: T.teacher }), '读取模板'))['blind-adopt'];
  const students = mis.students.filter((x) => x.studentId === ACCOUNTS.student3.id).map((x) => x.studentId);
  if (!students.length) throw new Error('没有识别到陈浩的「未验证即采纳」误区');
  await api('POST', '/api/assess/interventions', { token: T.teacher, body: { code: 'blind-adopt', title: tpl.title, taskText: tpl.taskText, question: tpl.question, options: tpl.options, correctIndex: tpl.correctIndex, studentIds: students, className: ACCOUNTS.student3.className } });
  say(`  → 已采纳策略师、只存了 v1；教师已下发微任务「${tpl.title}」`);
}

// ---------- 孙倩：做到答辩待签发 ----------
say('孙倩（图书馆）：做到答辩待签发');
{
  const ctx = await firstHalf('student4', {
    challengeId: 'ch_library',
    hypothesis: { text: '按平时到馆人数平均开放区域，就能把空置座位时段减少两成，考试周等位也不变长。', metric: '空置座位时段、平均等位时间' },
    verdict: 'reject',
    note: '考试周高峰等位时间超过现状，策略师没看这个情境，我驳回并预留机动座位。',
    answers: { q1: 1, q2: 1, q3: 1, q4: 1, q5: 1 },
  });
  const { v2, runIds } = await twoVersions(ctx, { v1Title: '按策略师建议', v2Title: '预留机动座位与实时引导', v2Reason: 'v1 在考试周高峰等位超标，没有预留机动座位。' });
  const sub = await must(await api('POST', '/api/assess/submissions', { token: ctx.s, body: { projectId: ctx.project.id, planId: v2.id, evidenceRunIds: runIds, note: '考试周靠机动座位和引导顶住。' } }), '孙倩提交');
  await must(await api('POST', `/api/assess/submissions/${sub.id}/review`, { token: T.teacher2, body: { decision: 'pass', note: '三情境都有运行记录，考试周的取舍讲清楚了，可以答辩。' } }), '刘洋评审');
  const defense = await must(await api('POST', '/api/assess/defenses/start', { token: ctx.s, body: { projectId: ctx.project.id } }), '孙倩开始答辩');
  const filled = {};
  // 答辩题用的标签与估算事实在挑战详情的主题元数据里
  const tm = (await must(await api('GET', `/api/learn/challenges/${ctx.project.challengeId}`, { token: ctx.s }), '读取挑战')).themeMeta;
  const answers = defenseAnswers(tm);
  for (const q of defense.questions) filled[q.id] = answers[q.id] ?? '';
  const done = await must(await api('POST', `/api/assess/defenses/${defense.id}/submit`, { token: ctx.s, body: { answers: filled } }), '孙倩提交答辩');
  say(`  → 答辩已评分，待教师复核签发（综合 ${done.evaluation.overall}，${done.evaluation.levelLabel}）`);
}

// ---------- 核对 ----------
const pending = await must(await api('GET', '/api/assess/submissions?status=pending', { token: T.teacher }), '读取待评审');
const awaiting = await must(await api('GET', '/api/assess/defenses?status=evaluated', { token: T.teacher }), '读取待签发');
const open = await must(await api('GET', '/api/assess/interventions', { token: T.teacher }), '读取干预');
const credentials = await must(await api('GET', `/api/assess/credentials?studentId=${ACCOUNTS.student.id}`, { token: T.teacher }), '读取凭证');
const mine3 = await must(await api('GET', '/api/learn/tasks/mine', { token: T.student3 }), '读取陈浩任务');
const microTodo = mine3.filter((t) => t.kind === 'micro' && t.status === 'todo').length;
const overview = await must(await api('GET', '/api/assess/overview', { token: T.teacher }), '读取总览');

console.log('\n演示数据核对：');
const rows = [
  ['待评审作品', pending.length, 1], ['待签发答辩', awaiting.length, 1], ['进行中的干预', open.filter((i) => i.status === 'open').length, 1],
  ['已签发凭证', credentials.length, 1], ['陈浩的待办微任务', microTodo, 1], ['参与的学生', overview.students, 4],
];
let bad = 0;
for (const [name, got, want] of rows) { const ok = got === want; if (!ok) bad++; console.log(`  ${ok ? 'OK ' : 'BAD'}  ${name}：${got}（应为 ${want}）`); }
console.log(`  学生分布：${Object.entries(overview.projectsByStatus).map(([k, v]) => `${k} ${v}`).join('，')}；用时 ${Math.round((Date.now() - started) / 1000)} 秒`);
if (bad) { console.error('演示数据与预期不符'); process.exit(1); }
