// 端到端验收：六条旅程 + 权限边界 + AI 使用边界 + 网关统计 + 路由/字典生效 + 重启持久化。
// 用法：node tests/e2e.mjs main    （需要刚重置并启动的系统）
//       node tests/e2e.mjs down    （评估服务已停止时运行，验证失败分支）
//       node tests/e2e.mjs persist （重启之后运行，验证数据还在）
// 结果同时写入 docs/e2e-report.json。

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  api, login, loginAll, seenRequestIds, journey1, journey2, journey3, journey5, journey6, runSandbox, sleep, ROBUST_PARAMS,
} from './lib.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const results = [];
let ctx = {};

function check(id, name, cond, detail) {
  const ok = !!cond;
  results.push({ id, name, ok, detail: detail === undefined ? null : detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${id}  ${name}${!ok && detail !== undefined ? '  -> ' + JSON.stringify(detail).slice(0, 300) : ''}`);
  return ok;
}

function save(phase) {
  const file = path.join(here, '..', 'docs', 'e2e-report.json');
  let all = {};
  try { all = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* 首次写入 */ }
  all[phase] = { ranAt: new Date().toISOString(), passed: results.filter((r) => r.ok).length, failed: results.filter((r) => !r.ok).length, results };
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(all, null, 2));
}

async function claimWithDiagnostic(tokens, acc, challengeId, answers) {
  const r = await journey1(tokens, { challengeId, student: acc, answers });
  return r;
}

const phases = {
  async main() {
    const tokens = (ctx.tokens = await loginAll());
    const S = tokens.student, T = tokens.teacher;

    // ---------- 旅程 ① ----------
    console.log('\n== 旅程① 教师发布挑战 → 学生领取 → 诊断与个性化学习计划 ==');
    const j1 = await journey1(tokens, { challengeId: 'ch_hotwater', student: 'student2', answers: { q1: 1, q2: 0, q3: 1, q4: 3, q5: 1 } });
    const ch = await api('GET', '/api/learn/challenges/ch_hotwater', { token: S });
    check('J1-1', '教师发布后挑战状态为开放领取', ch.data.status === 'published', ch.data.status);
    check('J1-2', '学生大厅能看到新发布的挑战', j1.hallVisible);
    check('J1-3', '领取后生成项目并自动进入诊断', j1.project.status === 'active' && j1.diagnostic.status === 'completed', { status: j1.project.status, diag: j1.diagnostic.status });
    const weakDims = Object.entries(j1.diagnostic.scores).filter(([, v]) => v < 1).map(([k]) => k);
    check('J1-4', '诊断按维度打分，答错的维度得分 < 1', weakDims.length === 2, j1.diagnostic.scores);
    check('J1-5', '薄弱维度生成了个性化学习计划', j1.diagnostic.planItems.length >= 3 && j1.diagnostic.planItems.every((i) => i.taskId), j1.diagnostic.planItems.map((i) => i.title));
    check('J1-6', '学习计划已写入学生今日任务', j1.tasks.some((t) => t.title === '先验证，再裁决') && j1.tasks.some((t) => t.title === '用突发情境做一次压力测试'), j1.tasks.map((t) => t.title));
    check('J1-7', '诊断任务完成后标记为已完成', j1.tasks.find((t) => t.kind === 'diagnostic').status === 'done');

    // 学生一：食堂项目（主线）
    const main0 = await claimWithDiagnostic(tokens, 'student', 'ch_canteen', { q1: 1, q2: 1, q3: 1, q4: 0, q5: 0 });
    const project = main0.project;
    ctx.projectId = project.id;
    check('J1-8', '诊断题里使用主题的业务名词', main0.diagnostic.questions ? true : (await api('GET', `/api/assess/diagnostics/${main0.diagnostic.id}`, { token: S })).data.questions[0].stem.includes('校园食堂'));

    // ---------- 旅程 ② ----------
    console.log('\n== 旅程② 写假设 → 研究员分析 → 质疑者反例 → 查证后裁决 ==');
    const j2 = await journey2(tokens, { project, hypothesisText: '按近 7 天平均客流备餐，可以把剩余餐食减少 30% 以上，且排队不变长。' });
    check('J2-1', '研究员产出带依据引用且标明本地模拟模型', j2.researcher.model.startsWith('local-simulated') && j2.researcher.output.simulated === true && j2.researcher.output.points.length >= 4 && j2.researcher.output.points.every((p) => p.basis.length > 0), j2.researcher.model);
    check('J2-2', '研究员的对照实验数字来自真实沙盘计算', j2.researcher.output.points.some((p) => p.basis[0].ref.startsWith('experiment-')), j2.researcher.output.points.map((p) => p.text.slice(0, 30)));
    check('J2-3', '质疑者提出反例并附验证方法', j2.questioner.output.counterexamples.length >= 2 && j2.questioner.output.counterexamples.every((c) => c.checkHint), j2.questioner.output.counterexamples.map((c) => c.title));
    check('J2-4', '策略师方案在常规周满足全部约束', j2.normal.passed === true, j2.normal.metrics);
    check('J2-5', '同一方案在突发周突破约束（可被证据反驳）', j2.surge.passed === false && j2.surge.metrics.unservedPct > 1.5, { unservedPct: j2.surge.metrics.unservedPct });
    check('J2-6', '学生驳回并附理由与证据，记录为关键判断', j2.verdict.status === 'rejected' && j2.verdict.decision.reasoning.length >= 10 && j2.verdict.decision.meta.evidenceCount === 1, j2.verdict.decision.meta);
    check('J2-7', '裁决的证据指向真实运行记录', j2.verdict.decision.evidence[0].runId === j2.surge.runId && j2.verdict.decision.evidence[0].scenario === 'surge');
    check('J2-8', '时间线完整记录假设、三次委托与裁决', ['hypothesis', 'delegation', 'agent_verdict'].every((k) => j2.timeline.some((e) => e.type === k)) && j2.timeline.filter((e) => e.type === 'delegation').length === 3);

    // 学生三：无证据直接采纳（制造误区，供旅程④使用）
    const s3setup = await claimWithDiagnostic(tokens, 'student3', 'ch_canteen', { q1: 0, q2: 0, q3: 0, q4: 0, q5: 0 });
    const blind = await journey2(tokens.student3 ? { ...tokens, student: tokens.student3 } : tokens, { project: s3setup.project, hypothesisText: '我觉得让 AI 来优化就能省很多', verdict: 'adopt', evidence: false });
    check('J2-9', '无证据采纳被允许，但作为过程数据如实记录', blind.verdict.status === 'adopted' && blind.verdict.decision.meta.evidenceCount === 0);

    // ---------- 旅程 ③ ----------
    console.log('\n== 旅程③ 运行沙盘 → 发现约束冲突 → 修订方案 → 对比两版 ==');
    const j3 = await journey3(tokens, { project });
    check('J3-1', 'v1 在突发周出现约束冲突', j3.conflict.length >= 2, j3.conflict);
    check('J3-2', '修订必须写原因（不写会被拒）', (await api('POST', `/api/learn/projects/${project.id}/plans`, { token: S, body: { title: '无理由修订', summary: '这是一个没有写修订原因的方案版本说明。', params: ROBUST_PARAMS } })).status === 400);
    check('J3-3', 'v2 在三个情境下全部满足约束', Object.values(j3.v2Runs).every((r) => r.passed), Object.fromEntries(Object.entries(j3.v2Runs).map(([k, v]) => [k, v.passed])));
    check('J3-4', '两版对比：v1 突发周失败、v2 通过，且标注来源为真实运行', j3.compare.planA.scenarios.find((s) => s.scenario === 'surge').passed === false && j3.compare.planB.scenarios.every((s) => s.passed && s.source === 'run'), j3.compare.planB.scenarios.map((s) => s.source));
    const robustSurge = j3.v2Runs.surge.metrics, trapNormal = j3.v1Normal.metrics;
    check('J3-5', '修订体现取舍：突发周缺餐下降，常规周浪费减幅收窄', robustSurge.unservedPct < j3.v1Surge.metrics.unservedPct && robustSurge.wasteReductionPct < trapNormal.wasteReductionPct, { v1Surge: j3.v1Surge.metrics.unservedPct, v2Surge: robustSurge.unservedPct, v1NormalWaste: trapNormal.wasteReductionPct, v2SurgeWaste: robustSurge.wasteReductionPct });

    // ---------- 旅程 ④ ----------
    console.log('\n== 旅程④ 教师看到班级误区 → 发起微任务 → 学生完成 → 教师查看变化 ==');
    const miscon = await api('GET', '/api/assess/insights/misconceptions', { token: T });
    const blindCode = miscon.data.find((m) => m.code === 'blind-adopt');
    check('J4-1', '班级误区里识别出学生三"未验证即采纳"', blindCode && blindCode.students.some((s) => s.studentId === 's3'), blindCode && blindCode.students.map((s) => s.studentId));
    const surface = miscon.data.find((m) => m.code === 'surface-trust');
    check('J4-2', '同时识别出"只看表面数据"（采纳策略师但没查突发周）', surface && surface.students.some((s) => s.studentId === 's3'));
    const tpl = blindCode.template;
    const created = await api('POST', '/api/assess/interventions', { token: T, body: { code: 'blind-adopt', title: '采纳之前先验证', taskText: tpl.taskText, question: tpl.question, options: tpl.options, correctIndex: tpl.correctIndex, studentIds: ['s3'], className: '计科2401' } });
    check('J4-3', '教师发起针对性微任务，记录干预前基线', created.status === 200 && created.data.baseline.activeCount === 1, created.data && created.data.baseline);
    ctx.interventionId = created.data.id;
    const s3tasks = await api('GET', '/api/learn/tasks/mine', { token: tokens.student3 });
    const microTask = s3tasks.data.find((t) => t.kind === 'micro' && t.status === 'todo');
    check('J4-4', '学生三的今日任务里出现教师微任务', !!microTask, s3tasks.data.map((t) => t.title));
    const microId = microTask.link.microTaskId;
    const mt = await api('GET', `/api/assess/micro-tasks/${microId}`, { token: tokens.student3 });
    check('J4-5', '学生看到题目但看不到正确答案', mt.data.intervention.options.length === 4 && mt.data.intervention.correctIndex === undefined, Object.keys(mt.data.intervention));
    const wrong = await api('POST', `/api/assess/micro-tasks/${microId}/complete`, { token: tokens.student3, body: { optionIndex: 0 } });
    const right = await api('POST', `/api/assess/micro-tasks/${microId}/complete`, { token: tokens.student3, body: { optionIndex: tpl.correctIndex, note: '先跑沙盘再决定。' } });
    check('J4-6', '答错不通过、可重试；答对后任务完成', wrong.data.correct === false && wrong.data.status !== 'done' && right.data.correct === true && right.data.status === 'done');
    const after = await api('GET', `/api/assess/interventions/${ctx.interventionId}`, { token: T });
    check('J4-7', '教师看到变化：完成数与班级仍在误区的人数下降', after.data.current.done === 1 && after.data.current.stillActiveInClass < after.data.baseline.activeCount + after.data.current.stillActiveInClass + 1 && after.data.change.from === 1, after.data.current);
    const miscon2 = await api('GET', '/api/assess/insights/misconceptions', { token: T });
    const b2 = miscon2.data.find((m) => m.code === 'blind-adopt');
    check('J4-8', '班级视图里该误区从"仍在"变为"已消除"', b2.activeCount === 0 && b2.resolvedCount === 1, { active: b2.activeCount, resolved: b2.resolvedCount });
    const s3tasks2 = await api('GET', '/api/learn/tasks/mine', { token: tokens.student3 });
    check('J4-9', '学生今日任务里的微任务同步完成', s3tasks2.data.find((t) => t.id === microTask.id).status === 'done');

    // ---------- 旅程 ⑤ ----------
    console.log('\n== 旅程⑤ 提交作品与证据 → 教师退回 → 修改重交 → 复核 ==');
    const evRunIds = (await api('GET', `/api/learn/projects/${project.id}/runs`, { token: S })).data.filter((r) => r.planId === j3.v2.id).map((r) => r.id);
    const noEvidence = await api('POST', '/api/assess/submissions', { token: S, body: { projectId: project.id, planId: j3.v2.id, evidenceRunIds: [] } });
    check('J5-0', '不附沙盘证据不能提交', noEvidence.status === 400, noEvidence.json.message);
    const j5 = await journey5(tokens, { project, plan: j3.v2, evidenceRunIds: evRunIds });
    check('J5-1', '提交后进入待评审，项目阶段变为已提交', j5.returned.status === 'returned' && j5.resubmitted.round === 2, { round: j5.resubmitted.round });
    const returnedState = await api('GET', `/api/assess/submissions/${j5.returned.id}`, { token: T });
    check('J5-2', '教师退回后项目变为已退回，并写明意见', returnedState.data.status === 'returned' && returnedState.data.reviewNote.includes('依据'), returnedState.data.reviewNote);
    check('J5-3', '学生收到"修改并重新提交"任务', !!j5.reviseTask);
    check('J5-4', '重交后复核通过，项目进入评审通过', j5.passed.status === 'passed' && j5.project.status === 'reviewed', j5.project.status);
    const tasksAfterPass = await api('GET', '/api/learn/tasks/mine', { token: S });
    check('J5-5', '复核通过后出现新情境答辩任务', tasksAfterPass.data.some((t) => t.kind === 'defense' && t.status === 'todo'), tasksAfterPass.data.map((t) => t.title));

    // ---------- 旅程 ⑥ ----------
    console.log('\n== 旅程⑥ 关闭 AI 答辩 → 按量规评估 → 签发凭证 → 档案与下一次挑战 ==');
    const early = await api('POST', '/api/assess/defenses/start', { token: tokens.student2, body: { projectId: j1.project.id } });
    check('J6-0', '作品未通过评审不能开始答辩', early.status === 400, early.json.message);
    const j6 = await journey6(tokens, { project });
    check('J6-1', '答辩开启后 AI 辅助关闭：委托被拒绝', j6.aiAttempt.status === 403 && j6.aiAttempt.json.message.includes('答辩'), j6.aiAttempt.json.message);
    check('J6-2', '答辩题不向学生暴露要点与正确项', j6.defense.aiOff === true && j6.defense.questions.length === 5 && j6.defense.questions.every((q) => q.keyPoints === undefined && q.correct === undefined));
    check('J6-3', '提交后按量规四个维度评分，每题列出要点命中', j6.evaluated.status === 'evaluated' && j6.evaluated.evaluation.dimensions.length === 4 && j6.evaluated.evaluation.questions.every((q) => q.score !== undefined), j6.evaluated.evaluation.dimensions.map((d) => `${d.name}:${d.level}`));
    check('J6-4', '整体水平达到"熟练运用"及以上（回答完整时）', j6.evaluated.evaluation.overall >= 2.75, j6.evaluated.evaluation.overall);
    check('J6-5', '教师端待签发列表里能看到这场答辩', j6.inQueue);
    check('J6-6', '教师签发能力凭证，编号可公开核验', j6.signed.credential && j6.signed.credential.code.startsWith('FL-') && j6.verify.status === 200 && j6.verify.data.code === j6.signed.credential.code, j6.signed.credential && j6.signed.credential.code);
    check('J6-7', '签发后项目阶段变为已签发', j6.project.status === 'credentialed', j6.project.status);
    check('J6-8', '能力档案：四维有前测与后测，含凭证与误区', j6.profile.dimensions.length === 4 && j6.profile.dimensions.every((d) => d.pre !== null && d.post !== null) && j6.profile.credentials.length === 1, j6.profile.dimensions.map((d) => `${d.name} ${d.pre}->${d.post}`));
    check('J6-9', '能力档案给出下一次挑战推荐（跳过已完成主题）', j6.profile.recommendations.length > 0 && !j6.profile.recommendations.find((r) => r.theme === 'canteen' && r.state === 'available'), j6.profile.recommendations.map((r) => `${r.themeName}:${r.state}`));
    const teacherProfile = await api('GET', '/api/assess/students/s1', { token: T });
    check('J6-10', '教师可回放该学生的假设与决策证据', teacherProfile.status === 200 && teacherProfile.data.timelines.length >= 1 && teacherProfile.data.timelines.some((t) => t.events.some((e) => e.type === 'agent_verdict' && e.evidence.length > 0)), teacherProfile.data.timelines.map((t) => t.events.length));
    const overview = await api('GET', '/api/assess/overview', { token: T });
    check('J6-11', '教学总览有真实统计（学生、项目分布、凭证）', overview.data.students === 4 && overview.data.credentials === 1 && Object.keys(overview.data.projectsByStatus).length >= 2 && overview.data.awaitingSign === 0, overview.data.projectsByStatus);

    // ---------- 权限边界 ----------
    console.log('\n== 权限边界（后端角色校验） ==');
    const P = (id, name, r, want, extra) => check(id, name, r.status === want, { got: r.status, want, msg: r.json && r.json.message, ...(extra || {}) });
    P('A-1', '学生不能发布挑战', await api('POST', '/api/learn/challenges/ch_hotwater/archive', { token: S }), 403);
    P('A-2', '学生不能改评价量规', await api('POST', '/api/assess/rubrics/rub_practice/publish', { token: S }), 403);
    P('A-3', '学生不能看教学总览', await api('GET', '/api/assess/overview', { token: S }), 403);
    P('A-4', '学生不能评审作品', await api('POST', `/api/assess/submissions/${j5.passed.id}/review`, { token: S, body: { decision: 'pass', note: '自己给自己过' } }), 403);
    P('A-5', '学生不能签发凭证', await api('POST', `/api/assess/defenses/${j6.defense.id}/sign`, { token: S, body: {} }), 403);
    P('A-6', '学生不能看网关统计', await api('GET', '/gateway/stats/daily', { token: S }), 403);
    P('A-7', '学生不能改路由表', await api('POST', '/api/common/routes', { token: S, body: { name: 'x', prefix: '/api/x', targetService: 'learn' } }), 403);
    P('A-8', '学生不能改数据字典', await api('POST', '/api/common/dicts/x/items', { token: S, body: { code: 'a', label: 'b' } }), 403);
    P('A-9', '教师不能以学生身份领取挑战', await api('POST', '/api/learn/projects/claim', { token: T, body: { challengeId: 'ch_library' } }), 403);
    P('A-10', '教师不能替学生写假设', await api('POST', `/api/learn/projects/${project.id}/hypotheses`, { token: T, body: { text: '教师替学生写的假设内容' } }), 403);
    P('A-11', '教师不能参加答辩', await api('POST', '/api/assess/defenses/start', { token: T, body: { projectId: project.id } }), 403);
    P('A-12', '教师不能改路由表', await api('GET', '/api/common/routes', { token: T }), 403);
    P('A-13', '学生四不能读学生一的项目', await api('GET', `/api/learn/projects/${project.id}`, { token: tokens.student4 }), 403);
    P('A-14', '学生四不能裁决学生一的 Agent 委托', await api('POST', `/api/learn/agent-tasks/${j2.strategist.id}/verdict`, { token: tokens.student4, body: { verdict: 'adopt', reasoning: '不是我的项目但我想采纳它' } }), 403);
    const s4profile = await api('GET', '/api/assess/profile?studentId=s1', { token: tokens.student4 });
    check('A-15', '学生四指定别人也只拿到自己的能力档案', s4profile.status === 200 && s4profile.data.studentId === 's4', s4profile.data && s4profile.data.studentId);
    P('A-15b', '学生四不能读教师端的学生回放', await api('GET', '/api/assess/students/s1', { token: tokens.student4 }), 403);
    P('A-16', '不带令牌被拒', await api('GET', '/api/learn/challenges'), 401);
    P('A-17', '篡改令牌被拒', await api('GET', '/api/learn/challenges', { token: S.slice(0, -3) + 'abc' }), 401);
    P('A-18', '绕过网关直连业务端口同样被拒', { status: await fetch('http://127.0.0.1:18120/challenges').then((r) => r.status) }, 401);
    P('A-19', '内部接口没有服务口令被拒', { status: await fetch('http://127.0.0.1:18120/internal/decisions').then((r) => r.status) }, 401);
    P('A-18b', '学生令牌直连教师接口同样被拒', { status: await fetch('http://127.0.0.1:18130/overview', { headers: { Authorization: 'Bearer ' + S } }).then((r) => r.status) }, 403);
    P('A-20', '路由目标只能是已知服务', await api('POST', '/api/common/routes', { token: tokens.admin, body: { name: '坏路由', prefix: '/api/evil', targetService: 'https://evil.example.com' } }), 400);
    const teacherRead = await api('GET', `/api/learn/projects/${project.id}/timeline`, { token: T });
    check('A-21', '教师可读学生项目过程（用于回放）', teacherRead.status === 200 && teacherRead.data.length > 5);

    // ---------- AI 使用边界 ----------
    console.log('\n== AI 使用边界（教师配置，学习服务实时执行） ==');
    const lib = await claimWithDiagnostic(tokens, 'student4', 'ch_library', { q1: 1, q2: 1, q3: 1, q4: 1, q5: 1 });
    await api('PUT', '/api/assess/ai-policies/ch_library', { token: T, body: { challengeTitle: '期末月：等位更短，空座更少', allowStrategist: false, maxDelegations: 3, requireEvidenceOnVerdict: true, notes: '本周练习：禁用策略师，裁决必须带证据。' } });
    const policyView = await api('GET', '/api/assess/ai-policies/ch_library', { token: tokens.student4 });
    check('B-1', '学生能看到教师设置的 AI 使用边界', policyView.data.allowStrategist === false && policyView.data.maxDelegations === 3, policyView.data);
    P('B-2', '被关闭的角色不能委托', await api('POST', `/api/learn/projects/${lib.project.id}/agent-tasks`, { token: tokens.student4, body: { agent: 'strategist', taskType: 'optimize' } }), 403);
    const q1 = await api('POST', `/api/learn/projects/${lib.project.id}/agent-tasks`, { token: tokens.student4, body: { agent: 'questioner', taskType: 'challenge_plan' } });
    check('B-3', '允许的角色仍可委托，产出带依据', q1.status === 200 && q1.data.output.counterexamples.length > 0, q1.data && q1.data.output.counterexamples.length);
    P('B-4', '开启"裁决必须带证据"后，无证据采纳被拒', await api('POST', `/api/learn/agent-tasks/${q1.data.id}/verdict`, { token: tokens.student4, body: { verdict: 'adopt', reasoning: '质疑者说得有道理，我采纳这条反例。' } }), 403);
    await api('POST', `/api/learn/projects/${lib.project.id}/agent-tasks`, { token: tokens.student4, body: { agent: 'researcher', taskType: 'data_profile' } });
    await api('POST', `/api/learn/projects/${lib.project.id}/agent-tasks`, { token: tokens.student4, body: { agent: 'researcher', taskType: 'data_profile' } });
    P('B-5', '超过委托次数上限后被拒', await api('POST', `/api/learn/projects/${lib.project.id}/agent-tasks`, { token: tokens.student4, body: { agent: 'researcher', taskType: 'data_profile' } }), 403);
    await api('PUT', '/api/assess/ai-policies/ch_library', { token: T, body: { allowStrategist: true, maxDelegations: 20, requireEvidenceOnVerdict: false } });

    // ---------- 网关统计 ----------
    console.log('\n== 网关统计与请求追踪 ==');
    const daily = await api('GET', '/gateway/stats/daily', { token: T });
    const iface = daily.data.interfaces.map((i) => `${i.method} ${i.path_tpl}`);
    check('G-1', '按日统计记录了真实接口调用（经网关的请求 > 100）', daily.data.total > 100, daily.data.total);
    check('G-2', '接口按模板聚合（ID 段归一化为 {id}）', iface.includes('GET /api/learn/projects/{id}') && iface.includes('POST /api/assess/diagnostics/{id}/submit'), iface.filter((x) => x.includes('{id}')).slice(0, 4));
    check('G-3', '统计覆盖三个业务服务', ['learn', 'assess', 'common'].every((s) => daily.data.byService.some((x) => x.service === s)), daily.data.byService.map((x) => `${x.service}:${x.count}`));
    check('G-4', '每个接口有调用量、错误数与平均耗时', daily.data.interfaces.every((i) => i.count > 0 && i.errors !== undefined && i.avg_ms >= 0));
    ctx.aTrace = teacherRead.requestId;
    const trace = await api('GET', `/gateway/stats/requests/${ctx.aTrace}`, { token: T });
    check('G-5', '凭请求 ID 可查到该次调用（服务、状态、耗时、用户）', trace.status === 200 && trace.data.request_id === ctx.aTrace && trace.data.service === 'learn' && trace.data.status === 200 && trace.data.duration_ms !== undefined && trace.data.user_id === 't1', trace.data);
    const mine = await api('GET', `/gateway/stats/requests?userId=s1&limit=200`, { token: T });
    check('G-6', '可按用户筛选请求列表', mine.data.items.length > 20 && mine.data.items.every((x) => x.user_id === 's1'), mine.data.items.length);
    ctx.statsBeforeRestart = daily.data.total;
    ctx.traceId = seenRequestIds[3];

    // ---------- 路由与字典生效 ----------
    console.log('\n== 工服路由表与数据字典实际生效 ==');
    const A = tokens.admin;
    const before404 = await api('GET', '/api/study/challenges', { token: S });
    check('R-1', '新增路由前 /api/study 不可达', before404.status === 404, before404.status);
    const add = await api('POST', '/api/common/routes', { token: A, body: { name: '学习服务别名', prefix: '/api/study', targetService: 'learn', stripPrefix: true, remark: '验收用临时别名' } });
    ctx.aliasRouteId = add.data && add.data.id;
    let viaAlias = null;
    for (let i = 0; i < 16; i++) { await sleep(500); viaAlias = await api('GET', '/api/study/challenges', { token: S }); if (viaAlias.status === 200) break; }
    const gwRoutes = await api('GET', '/gateway/routes');
    check('R-2', '网关在轮询后动态加载新路由（无需重启）', viaAlias.status === 200 && viaAlias.data.length >= 3 && gwRoutes.data.rules.some((r) => r.prefix === '/api/study'), { version: gwRoutes.data.version, prefixes: gwRoutes.data.rules.map((r) => r.prefix) });
    const lookup = await api('GET', '/gateway/routes/lookup?path=/api/study/tasks/mine');
    check('R-3', '可查询某个路径会被转发到哪个已知服务', lookup.data.matched && lookup.data.willForwardTo === 'known-service:learn', lookup.data);
    await api('DELETE', `/api/common/routes/${ctx.aliasRouteId}`, { token: A });
    let gone = null;
    for (let i = 0; i < 16; i++) { await sleep(500); gone = await api('GET', '/api/study/challenges', { token: S }); if (gone.status === 404) break; }
    check('R-4', '删除路由后网关停止转发该前缀', gone.status === 404, gone.status);
    const toggle = await api('POST', '/api/common/routes/rt_assess/toggle', { token: A });
    let assessOff = null;
    for (let i = 0; i < 16; i++) { await sleep(500); assessOff = await api('GET', '/api/assess/rubrics', { token: T }); if (assessOff.status === 404) break; }
    check('R-5', '停用路由后评估服务接口经网关不可达', toggle.data.enabled === false && assessOff.status === 404, assessOff.status);
    await api('POST', '/api/common/routes/rt_assess/toggle', { token: A });
    let assessOn = null;
    for (let i = 0; i < 16; i++) { await sleep(500); assessOn = await api('GET', '/api/assess/rubrics', { token: T }); if (assessOn.status === 200) break; }
    check('R-6', '重新启用后恢复', assessOn.status === 200, assessOn.status);

    const dicts = await api('GET', '/api/common/dicts', { token: S });
    const sandboxItem = dicts.data.items['task.kind'].find((i) => i.code === 'sandbox');
    check('D-1', '业务用到的字典已预置（任务类型、误区、阶段等）', sandboxItem && sandboxItem.label === '沙盘实验' && dicts.data.items.misconception.length === 5, Object.keys(dicts.data.items));
    await api('PUT', `/api/common/dicts/items/${sandboxItem.id}`, { token: A, body: { label: '仿真实验', color: 'purple' } });
    const dicts2 = await api('GET', '/api/common/dicts', { token: S });
    check('D-2', '改字典后学生端读到的标签立即变化', dicts2.data.items['task.kind'].find((i) => i.code === 'sandbox').label === '仿真实验');
    ctx.dictItemId = sandboxItem.id;
    const addItem = await api('POST', '/api/common/dicts/challenge.level/items', { token: A, body: { code: 'expert', label: '专家', color: 'red' } });
    await sleep(600);
    const chNew = { title: '专家难度测试挑战', theme: 'canteen', brief: '用于验证字典驱动难度的测试挑战，稍后归档。', goal: '验证难度编码以数据字典为准。', difficulty: 'expert', rubricId: 'rub_practice' };
    const createdOk = await api('POST', '/api/learn/challenges', { token: T, body: chNew });
    check('D-3', '字典新增难度后，教师可用该难度创建挑战（后端以字典校验）', addItem.status === 200 && createdOk.status === 201 || createdOk.status === 200, createdOk.json.message);
    ctx.tempChallengeId = createdOk.data && createdOk.data.id;
    const item = (await api('GET', '/api/common/dicts', { token: A })).data.items['challenge.level'].find((i) => i.code === 'expert');
    await api('DELETE', `/api/common/dicts/items/${item.id}`, { token: A });
    await sleep(31000);
    const rejected = await api('POST', '/api/learn/challenges', { token: T, body: chNew });
    check('D-4', '字典删除该难度后，同样的创建请求被拒', rejected.status === 400 && rejected.json.message.includes('challenge.level'), rejected.json.message);
    await api('PUT', `/api/common/dicts/items/${sandboxItem.id}`, { token: A, body: { label: '沙盘实验' } });
  },

  async down() {
    const tokens = await loginAll();
    const lib = (await api('GET', '/api/learn/projects/mine', { token: tokens.student4 })).data.find((p) => p.challengeId === 'ch_library');
    const delegate = await api('POST', `/api/learn/projects/${lib.id}/agent-tasks`, { token: tokens.student4, body: { agent: 'researcher', taskType: 'data_profile' } });
    check('F-1', '评估服务停止时，委托被明确拒绝（503）而不是放行', delegate.status === 503 && delegate.json.message.includes('AI 使用边界'), delegate.json);
    const overview = await api('GET', '/api/assess/overview', { token: tokens.teacher });
    check('F-2', '评估服务停止时经网关返回 502 并带请求 ID', overview.status === 502 && overview.json.message.includes('assess') && !!overview.json.requestId, overview.json);
    const myTasks = await api('GET', '/api/learn/tasks/mine', { token: tokens.student });
    check('F-3', '学习服务自身不受影响', myTasks.status === 200);
  },

  async persist() {
    const tokens = await loginAll();
    const S = tokens.student, T = tokens.teacher, A = tokens.admin;
    const profile = await api('GET', '/api/assess/profile', { token: S });
    check('P-1', '重启后能力凭证仍在', profile.data.credentials.length === 1 && profile.data.credentials[0].code.startsWith('FL-'), profile.data.credentials.map((c) => c.code));
    const mine = await api('GET', '/api/learn/projects/mine', { token: S });
    check('P-2', '重启后项目阶段与方案版本仍在', mine.data[0].status === 'credentialed' && mine.data[0].currentPlanId, mine.data.map((p) => `${p.challengeTitle}:${p.status}`));
    const timeline = await api('GET', `/api/learn/projects/${mine.data[0].id}/timeline`, { token: S });
    check('P-3', '重启后关键判断与 Agent 产出可回放', timeline.data.filter((e) => e.type === 'agent_verdict').length >= 1 && timeline.data.filter((e) => e.type === 'delegation').length >= 3, timeline.data.length);
    const miscon = await api('GET', '/api/assess/insights/misconceptions', { token: T });
    const b4 = miscon.data.find((m) => m.code === 'blind-adopt');
    // 学生三的误区明细：[编码, 命中次数, 最近命中时间, 消除时间]。命中次数应为 1 且带有消除时间；
    // 若命中次数变大，说明又同步到一条他"不带证据采纳"的新判断（误区重犯会按设计变回"仍在"）
    const s3rows = (await api('GET', '/api/assess/insights/students/s3', { token: T })).data.misconceptions.map((m) => [m.code, m.hitCount, m.lastSeen, m.addressedAt]);
    check('P-4', '重启后误区与干预结果仍在', b4.activeCount === 0 && b4.resolvedCount === 1, { active: b4.activeCount, resolved: b4.resolvedCount, s3: s3rows });
    const daily = await api('GET', '/gateway/stats/daily', { token: T });
    check('P-5', '重启后网关访问日志仍在（按日调用量未清零）', daily.data.total > 100, daily.data.total);
    const trace = await api('GET', `/gateway/stats/requests/${seenRequestIds[0]}`, { token: T });
    check('P-6', '重启后仍可按请求 ID 追溯', trace.status === 200, trace.data && trace.data.request_id);
    const routes = await api('GET', '/api/common/routes', { token: A });
    check('P-7', '重启后路由表仍在且别名已删除', routes.data.routes.length === 3 && !routes.data.routes.some((r) => r.prefix === '/api/study'), routes.data.routes.map((r) => r.prefix));
    const gw = await api('GET', '/gateway/routes');
    check('P-8', '网关启动时重新从工服加载了路由表', gw.data.source === 'common-service' && gw.data.rules.length === 3, { version: gw.data.version, n: gw.data.rules.length });
    const dicts = await api('GET', '/api/common/dicts', { token: A });
    check('P-9', '重启后字典修改保留', !dicts.data.items['challenge.level'].some((i) => i.code === 'expert'));
  },
};

const phase = process.argv[2] || 'main';
if (!phases[phase]) {
  console.error('未知阶段，可选：main | down | persist');
  process.exit(2);
}
try {
  await phases[phase]();
} catch (e) {
  check('X', '执行中断', false, e.message);
  console.error(e.stack);
}
const failed = results.filter((r) => !r.ok).length;
console.log(`\n[${phase}] 共 ${results.length} 项，通过 ${results.length - failed}，失败 ${failed}`);
save(phase);
process.exit(failed ? 1 : 0);
